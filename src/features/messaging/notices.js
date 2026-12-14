// Which notices a person sees on Home (same rules as the Palouse Fellowship app):
// active, published (`publishAt` reached), not past `expiresAt`, audience allows them; pinned ones
// first, newest next.
const seconds = (ts) => ts?.seconds ?? (ts?.toMillis ? ts.toMillis() / 1000 : 0);

export function visibleNotices(list, { user, isAdmin, now = new Date() } = {}) {
  return list
    .filter((n) => {
      const notExpired = !n.expiresAt || seconds(n.expiresAt) * 1000 > now.getTime();
      if (n.publishAt && seconds(n.publishAt) * 1000 > now.getTime()) return false;
      const a = n.audience || "all";
      const allowed = a === "all" || (a === "users" && user) || (a === "admins" && isAdmin) || (a === "guests" && !user);
      return n.active !== false && notExpired && allowed;
    })
    .sort((a, b) => (b.pinned === true) - (a.pinned === true) || seconds(b.publishAt || b.createdAt) - seconds(a.publishAt || a.createdAt));
}

/** 'off', 'scheduled', 'expired' or 'live' — for the admin list. */
export function noticeState(n, now = Date.now()) {
  if (n.active === false) return "off";
  if (n.expiresAt && seconds(n.expiresAt) * 1000 <= now) return "expired";
  if (n.publishAt && seconds(n.publishAt) * 1000 > now) return "scheduled";
  return "live";
}
