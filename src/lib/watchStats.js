// Who watched which video, and how much (Admin → Video stats; the member's own Stats page).
//
//   videoViews/{videoId}_{uid}
//     videoId, videoTitle, uid, duration (s), maxPosition (furthest point reached, s),
//     lastPosition (s), watchedSeconds (time actually spent playing), plays,
//     completed (reached 90%), firstWatchedAt, lastWatchedAt
//
// Seeking ahead doesn't count as watching — only real playback time adds up.
import { doc, getDoc, increment, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

const FLUSH_MS = 15_000;
export const COMPLETE_AT = 0.9;

/** Starts recording playback of `el` (an <audio>/<video>) for `video`. Returns a stop function. */
export function trackWatching(el, video) {
  const uid = auth.currentUser?.uid;
  if (!el || !uid || !video?.id) return () => {};
  const ref = doc(db, 'videoViews', `${video.id}_${uid}`);
  let prev = null;                   // what was saved before this session
  const loaded = getDoc(ref).then(s => { prev = s.exists() ? s.data() : {}; }).catch(() => { prev = {}; });
  let pendingSeconds = 0; let pendingPlays = 0; let sessionMax = 0; let lastTime = null; let dirty = false; let started = false;

  const onPlay = () => { if (!started) { started = true; pendingPlays += 1; dirty = true; } lastTime = el.currentTime; };
  const onTime = () => {
    const t = el.currentTime;
    if (lastTime != null && !el.paused && !el.seeking) {
      const step = t - lastTime;
      if (step > 0 && step < 2.5) { pendingSeconds += step; dirty = true; }   // bigger jumps are seeks
    }
    lastTime = t;
    if (t > sessionMax) { sessionMax = t; dirty = true; }
  };
  const onSeeked = () => { lastTime = el.currentTime; };

  async function flush() {
    if (!dirty) return;
    await loaded;
    dirty = false;
    const seconds = Math.round(pendingSeconds); const plays = pendingPlays;
    pendingSeconds -= seconds; pendingPlays = 0;
    const duration = Number.isFinite(el.duration) ? Math.round(el.duration) : (prev.duration || 0);
    const maxPosition = Math.round(Math.max(prev.maxPosition || 0, sessionMax));
    try {
      await setDoc(ref, {
        videoId: video.id, videoTitle: String(video.title || '').slice(0, 200), uid, duration, maxPosition,
        lastPosition: Math.round(el.currentTime || 0),
        watchedSeconds: increment(seconds), plays: increment(plays),
        completed: Boolean(prev.completed) || (duration > 0 && maxPosition / duration >= COMPLETE_AT),
        lastWatchedAt: serverTimestamp(), ...(prev.firstWatchedAt ? {} : { firstWatchedAt: serverTimestamp() }),
      }, { merge: true });
      prev = { ...prev, maxPosition, firstWatchedAt: prev.firstWatchedAt || true, completed: prev.completed || (duration > 0 && maxPosition / duration >= COMPLETE_AT) };
    } catch { dirty = true; /* try again on the next flush */ }
  }

  const timer = setInterval(flush, FLUSH_MS);
  const onPause = () => { flush(); };
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  el.addEventListener('play', onPlay);
  el.addEventListener('timeupdate', onTime);
  el.addEventListener('seeked', onSeeked);
  el.addEventListener('pause', onPause);
  el.addEventListener('ended', onPause);
  document.addEventListener('visibilitychange', onHide);
  return () => {
    clearInterval(timer);
    el.removeEventListener('play', onPlay); el.removeEventListener('timeupdate', onTime); el.removeEventListener('seeked', onSeeked);
    el.removeEventListener('pause', onPause); el.removeEventListener('ended', onPause);
    document.removeEventListener('visibilitychange', onHide);
    flush();
  };
}

export function formatWatchTime(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m`;
  return `${s}s`;
}
