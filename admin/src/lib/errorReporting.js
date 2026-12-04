import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@shared/lib/firebase';

// "Automatic error reporting": uncaught errors in the control center are written to the
// live activity log so problems show up later, not just in a console nobody is watching.
let installed = false;
const recent = new Map();   // message → last reported time (stops one bug flooding the log)

export function reportError(type, message, extra = {}) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const key = `${type}:${message}`.slice(0, 200);
  const now = Date.now();
  if (now - (recent.get(key) || 0) < 60_000) return;
  recent.set(key, now);
  addDoc(collection(db, 'liveActivity'), {
    type, level: 'error', message: String(message).slice(0, 300), sessionId: extra.sessionId || null,
    actorId: uid, actorName: extra.actorName || 'Control center', system: false, at: serverTimestamp(),
    page: location.pathname,
  }).catch(() => {});
}

export function installErrorReporting() {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => reportError('app-error', e.message || 'Unknown error'));
  window.addEventListener('unhandledrejection', (e) => reportError('app-error', e.reason?.message || String(e.reason || 'Unhandled promise rejection')));
}
