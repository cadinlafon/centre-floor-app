import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { trackWatching } from '../lib/watchStats';

// Plays a merged live recording: several files back to back, as one video.
// Between parts a "Merging…" screen covers the switch while the next part loads.
// Watch tracking (Video Stats) sees one continuous video across all the parts.

const spin = keyframes`to { transform: rotate(360deg); }`;
const fade = keyframes`from { opacity: 0; } to { opacity: 1; }`;
const Wrap = styled.div`position: relative; width: 100%; background: #000; border-radius: 12px; overflow: hidden;
  video { width: 100%; max-height: calc(100vh - 9rem); display: block; background: #000; }`;
const Merging = styled.div`position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.7rem;
  background: rgba(20, 10, 0, 0.82); color: white; text-align: center; animation: ${fade} 0.2s ease-out;
  .spinner { width: 40px; height: 40px; border-radius: 50%; border: 3px solid rgba(255,255,255,0.25); border-top-color: #f59e0b; animation: ${spin} 0.8s linear infinite; }
  b { font-family: Georgia, serif; font-size: 1.25rem; } span { font-size: 0.85rem; opacity: 0.85; }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2s; } }`;
const Chip = styled.span`position: absolute; top: 0.6rem; left: 0.6rem; z-index: 1; background: rgba(0,0,0,0.6); color: white; font-size: 0.72rem; font-weight: 700; border-radius: 999px; padding: 0.2rem 0.6rem; pointer-events: none;`;
const Parts = styled.div`display: flex; gap: 0.35rem; flex-wrap: wrap; margin-top: 0.5rem;
  button { border: 1px solid rgba(255,255,255,0.3); background: rgba(255,255,255,0.12); color: white; border-radius: 999px; padding: 0.25rem 0.7rem; font-size: 0.75rem; font-weight: 600; cursor: pointer; }
  button[aria-current='true'] { background: #d97706; border-color: #d97706; }`;

const MIN_MERGING_MS = 1200;

const PartsPlayer = forwardRef(function PartsPlayer({ urls, durations = [], video, autoPlay = true, showParts = true }, outerRef) {
  const ref = useRef(null);
  const [index, setIndex] = useState(0);
  const [merging, setMerging] = useState(false);
  const state = useRef({ index: 0, measured: [], mergingSince: 0 });
  useImperativeHandle(outerRef, () => ref.current, []);

  const known = (i) => state.current.measured[i] || durations[i] || 0;
  const offsetOf = (i) => { let t = 0; for (let k = 0; k < i; k++) t += known(k); return t; };

  // Watch tracking across all parts: an object that looks like one long <video>.
  useEffect(() => {
    const el = ref.current;
    if (!el || !video) return undefined;
    const proxy = new EventTarget();
    Object.defineProperties(proxy, {
      currentTime: { get: () => offsetOf(state.current.index) + (el.currentTime || 0) },
      duration: { get: () => { const all = urls.map((_, i) => known(i)); return all.every(Boolean) ? all.reduce((a, b) => a + b, 0) : offsetOf(state.current.index) + (el.duration || 0); } },
      paused: { get: () => el.paused },
      seeking: { get: () => el.seeking },
    });
    const forward = (type) => () => proxy.dispatchEvent(new Event(type));
    const handlers = ['play', 'timeupdate', 'seeked', 'pause'].map(t => [t, forward(t)]);
    const onEnded = () => { if (state.current.index >= urls.length - 1) proxy.dispatchEvent(new Event('ended')); };
    handlers.forEach(([t, h]) => el.addEventListener(t, h));
    el.addEventListener('ended', onEnded);
    const stop = trackWatching(proxy, video);
    return () => { handlers.forEach(([t, h]) => el.removeEventListener(t, h)); el.removeEventListener('ended', onEnded); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, urls]);

  function go(i) {
    state.current.index = i;
    state.current.mergingSince = Date.now();
    setMerging(true);
    setIndex(i);
  }
  function onEnded() { if (index < urls.length - 1) go(index + 1); }
  function onMeta(e) { state.current.measured[index] = e.currentTarget.duration; }
  function onPlaying() {
    if (!merging) return;
    const wait = Math.max(0, MIN_MERGING_MS - (Date.now() - state.current.mergingSince));
    setTimeout(() => setMerging(false), wait);
  }

  return (
    <div>
      <Wrap>
        {urls.length > 1 && <Chip>Part {index + 1} of {urls.length}</Chip>}
        {/* One element for every part (just a new src), so controls and tracking carry on. */}
        <video ref={ref} src={urls[index]} controls autoPlay={autoPlay || index > 0} playsInline controlsList="nodownload"
          onEnded={onEnded} onLoadedMetadata={onMeta} onPlaying={onPlaying} />
        {merging && (
          <Merging role="status" aria-live="polite">
            <div className="spinner" aria-hidden="true" />
            <b>Merging…</b>
            <span>Starting part {index + 1} of {urls.length}</span>
          </Merging>
        )}
      </Wrap>
      {showParts && urls.length > 1 && (
        <Parts role="group" aria-label="Parts">
          {urls.map((_, i) => <button key={i} type="button" aria-current={i === index} onClick={() => go(i)}>Part {i + 1}</button>)}
        </Parts>
      )}
    </div>
  );
});

export default PartsPlayer;
