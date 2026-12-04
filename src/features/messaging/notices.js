// Which notices a person sees on Home (same rules as the Palouse Fellowship app):
// active, not past `expiresAt`, audience allows them; pinned ones first, newest next.
const seconds = (ts) => ts?.seconds ?? (ts?.toMillis ? ts.toMillis() / 1000 : 0);

export function visibleNotices(list, { user, isAdmin, now = new Date() } = {}) {
  return list
    .filter((n) => {
      const notExpired = !n.expiresAt || seconds(n.expiresAt) * 1000 > now.getTime();
      const a = n.audience || "all";
      const allowed = a === "all" || (a === "users" && user) || (a === "admins" && isAdmin) || (a === "guests" && !user);
      return n.active !== false && notExpired && allowed;
    })
    .sort((a, b) => (b.pinned === true) - (a.pinned === true) || seconds(b.createdAt) - seconds(a.createdAt));
}
