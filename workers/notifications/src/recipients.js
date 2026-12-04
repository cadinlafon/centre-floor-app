// Who may receive what — decided here from the authoritative records (users/{uid}.role and
// .status), never from anything the browser sends.
import { firestore } from './firestore.js';
import { cache } from './cache.js';
import { canViewVideo, isAdminProfile } from '../../../src/utils/videoVisibility.js';

/** Same idea as isApproved() in firestore.rules: an approved member, or an admin. */
export const isMember = (u) => Boolean(u) && (u.status === 'approved' || isAdminProfile(u)) && u.status !== 'denied' && u.disabled !== true;

// Only what deciding "who gets this" needs — names, emails, photos etc. are never loaded.
const FIELDS = ['role', 'status', 'class', 'disabled'];
const PREF_FIELDS = ['enabled', 'categories', 'previews', 'quietHours', 'timeZone'];
export const ROSTER_KEY = 'roster:v1';
const ROSTER_TTL_SEC = 180;

/**
 * Every member, with their notification preferences. Cached for 3 minutes (shared across Worker
 * instances), so a role/class change can take up to 3 minutes to apply — except admin alerts,
 * which always re-check who is an admin (see loadAdmins).
 */
export async function loadMembers(ctx) {
  const c = cache(ctx);
  const hit = await c.get(ROSTER_KEY);
  if (Array.isArray(hit)) return hit;
  const users = (await firestore(ctx).query('users', { select: FIELDS })).filter(isMember);
  const roster = await withPrefs(ctx, users);
  await c.put(ROSTER_KEY, roster, ROSTER_TTL_SEC);
  return roster;
}

/** Current admins, read live every time (a handful of documents). */
export async function loadAdmins(ctx) {
  const users = await firestore(ctx).query('users', { where: [['role', 'in', ['admin', 'superadmin']]], select: FIELDS });
  return withPrefs(ctx, users.filter(isMember));
}

/** Only these people (missing or non-member ids are dropped). */
export async function loadPeople(ctx, uids) {
  const ids = [...new Set(uids.filter(Boolean))];
  if (!ids.length) return [];
  const docs = await firestore(ctx).getMany(ids.map(id => `users/${id}`), { fields: FIELDS });
  return withPrefs(ctx, ids.map(id => docs[`users/${id}`]).filter(isMember));
}

async function withPrefs(ctx, users) {
  if (!users.length) return [];
  const prefs = await firestore(ctx).getMany(users.map(u => `notificationPrefs/${u.id}`), { fields: PREF_FIELDS });
  return users.map(u => ({
    uid: u.id, isAdmin: isAdminProfile(u),
    profile: { uid: u.id, role: u.role || null, status: u.status || null, class: u.class || null },
    prefs: prefs[`notificationPrefs/${u.id}`] || {},
  }));
}

export const admins = (people) => people.filter(p => p.isAdmin);
export const except = (people, uid) => people.filter(p => p.uid !== uid);

/** Notice audience (notices use 'all' | 'users' | 'admins' | 'guests'). */
export function noticeAudience(people, audience = 'all') {
  if (audience === 'admins') return admins(people);
  if (audience === 'guests') return [];
  return people;
}

/** Live classes and admin sends use the video-style rules ('all', 'class:monwed', 'user:<uid>'…). */
export const byVisibility = (people, visibleTo) => people.filter(p => canViewVideo(visibleTo, p.profile));
