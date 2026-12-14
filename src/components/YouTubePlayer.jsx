import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import styled from 'styled-components';
import { trackWatching } from '../lib/watchStats';

// A YouTube video, played inside the app. Watch tracking (Video Stats) and chapters work the
// same as for uploaded files: the player is wrapped to look like a <video> element.

const Frame = styled.div`position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: calc(100vh - 9rem); background: #000; border-radius: 12px; overflow: hidden;
  iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }`;

let apiPromise = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ||= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = () => { apiPromise = null; };
    document.head.appendChild(tag);
  });
  return apiPromise;
}

const YouTubePlayer = forwardRef(function YouTubePlayer({ id, video, startAt = 0 }, outerRef) {
  const frame = useRef(null);
  const player = useRef(null);

  useImperativeHandle(outerRef, () => ({
    set currentTime(t) { player.current?.seekTo?.(t, true); player.current?.playVideo?.(); },
    get currentTime() { return player.current?.getCurrentTime?.() || 0; },
  }), []);

  useEffect(() => {
    let dead = false; let timer = null; let stop = () => {};
    const proxy = new EventTarget();
    let playing = false;
    Object.defineProperties(proxy, {
      currentTime: { get: () => player.current?.getCurrentTime?.() || 0 },
      duration: { get: () => player.current?.getDuration?.() || NaN },
      paused: { get: () => !playing },
      seeking: { get: () => false },
    });
    loadApi().then((YT) => {
      if (dead || !frame.current) return;
      player.current = new YT.Player(frame.current, {
        events: {
          onReady: () => { if (video) stop = trackWatching(proxy, video); },
          onStateChange: (e) => {
            playing = e.data === YT.PlayerState.PLAYING;
            clearInterval(timer);
            if (playing) {
              proxy.dispatchEvent(new Event('play'));
              timer = setInterval(() => proxy.dispatchEvent(new Event('timeupdate')), 500);
            } else proxy.dispatchEvent(new Event(e.data === YT.PlayerState.ENDED ? 'ended' : 'pause'));
          },
        },
      });
    });
    return () => { dead = true; clearInterval(timer); stop(); player.current = null; };
  }, [id, video]);

  const params = new URLSearchParams({ rel: '0', modestbranding: '1', playsinline: '1', enablejsapi: '1', autoplay: '1', origin: window.location.origin, ...(startAt ? { start: String(Math.floor(startAt)) } : {}) });
  return (
    <Frame>
      <iframe
        ref={frame}
        key={id}
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params}`}
        title={video?.title || 'YouTube video'}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </Frame>
  );
});

export default YouTubePlayer;
