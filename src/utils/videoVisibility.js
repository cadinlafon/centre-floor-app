// Used by both the browser and the server’s media endpoint, so the "who can see
// this" rule is defined exactly once.
//
// `visibleTo` is a list of audience rules; a viewer sees the item if ANY rule
// matches them. Rules:
//   'all'            everyone signed in
//   'admins'         admin / superadmin accounts
//   'students'       everyone who is not an admin
//   'class:monwed'   members of that class (also matches class 'both')
//   'class:tuethu'
//   'user:<uid>'     one specific person
// Items saved before this existed hold a single string ('all', 'monwed',
// 'tuethu', 'admins') — normalizeAudience() maps those onto the same rules.

export const AUDIENCE_OPTIONS = [
  { value: 'all', label: 'Everyone' },
  { value: 'admins', label: 'Admins' },
  { value: 'students', label: 'Users (students)' },
  { value: 'class:monwed', label: 'Mon/Wed class' },
  { value: 'class:tuethu', label: 'Tue/Thu class' },
  { value: 'class:online', label: 'Online members' },
];

export const TEACHERS = ['Jordyn LaFon'];

const LEGACY = { all: 'all', admins: 'admins', monwed: 'class:monwed', tuethu: 'class:tuethu' };

export function isAdminProfile(profile) {
  return ['admin', 'superadmin'].includes(profile?.role);
}

/** Always returns an array of rules. Missing value = created before visibility existed = public. */
export function normalizeAudience(visibleTo) {
  if (Array.isArray(visibleTo)) return visibleTo.filter(r => typeof r === 'string');
  if (!visibleTo) return ['all'];
  return [LEGACY[visibleTo] || 'all'];
}

function matchesRule(rule, profile) {
  const uid = profile?.uid || profile?.id;
  if (rule === 'all') return true;
  if (rule === 'admins') return isAdminProfile(profile);
  if (rule === 'students') return !isAdminProfile(profile);
  if (rule.startsWith('class:')) {
    const cls = rule.slice(6);
    return profile?.class === cls || profile?.class === 'both';
  }
  if (rule.startsWith('user:')) return !!uid && rule.slice(5) === uid;
  return false;
}

/** Strict: admins only see an item if the audience includes them. (The admin
 * panel lists every item regardless, so nothing becomes unmanageable.) */
export function canViewVideo(visibleTo, profile) {
  return normalizeAudience(visibleTo).some(rule => matchesRule(rule, profile));
}

/** Human-readable summary, e.g. "Admins, Mon/Wed class, 2 specific users". */
export function audienceLabel(visibleTo) {
  const rules = normalizeAudience(visibleTo);
  if (!rules.length) return 'Nobody';
  const parts = rules
    .filter(r => !r.startsWith('user:'))
    .map(r => AUDIENCE_OPTIONS.find(o => o.value === r)?.label || r);
  const users = rules.filter(r => r.startsWith('user:')).length;
  if (users) parts.push(`${users} specific user${users > 1 ? 's' : ''}`);
  return parts.join(', ');
}
