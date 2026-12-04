import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";

////////////////////////////////////////////////////////////////
// Stats for notices and popups (views and button clicks), read by the
// admin "Stats" panels. Written to `contentEvents`; members can create their
// own events, only admins can read them. Never throws — stats are best-effort.
////////////////////////////////////////////////////////////////

export async function logEvent(event, data = {}) {
  try {
    const u = auth.currentUser;
    if (!u) return;
    const clean = {};
    for (const [k, v] of Object.entries(data)) {
      if (["noticeId", "noticeTitle", "popupId", "popupName", "buttonText", "via"].includes(k) && v != null) clean[k] = String(v).slice(0, 200);
    }
    await addDoc(collection(db, "contentEvents"), { event: String(event).slice(0, 40), userId: u.uid, email: u.email || null, ...clean, createdAt: serverTimestamp() });
  } catch {
    // ignore
  }
}
