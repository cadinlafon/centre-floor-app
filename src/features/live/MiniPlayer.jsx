import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styled from 'styled-components';
import { useLive } from './liveContext';

const Box = styled.div`position: fixed; right: 0.75rem; bottom: calc(var(--bottomnav-height, 72px) + 0.75rem); width: min(52vw, 230px); z-index: 150; background: #000; border-radius: 12px; overflow: hidden; box-shadow: 0 8px 28px rgba(0,0,0,0.45);
  .v { position: relative; aspect-ratio: 16 / 9; } .v .m { position: absolute; inset: 0; } .v video { width: 100%; height: 100%; object-fit: cover; display: block; }
  .live { position: absolute; top: 6px; left: 6px; background: #dc2626; color: white; font-size: 0.6rem; font-weight: 800; padding: 0.1rem 0.4rem; border-radius: 999px; letter-spacing: 0.06em; }
  .bar { display: flex; gap: 0.3rem; padding: 0.35rem; background: #1c1917; } .bar button { flex: 1; border: none; border-radius: 8px; padding: 0.35rem 0; font-size: 0.75rem; font-weight: 700; cursor: pointer; background: #d97706; color: white; } .bar .leave { background: #3f3a36; }
  .ended { padding: 0.8rem 0.8rem 0.2rem; color: white; font-size: 0.85rem; line-height: 1.4; b { display: block; font-family: Georgia, serif; font-size: 0.95rem; margin-bottom: 0.15rem; } }
  .wait { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: white; font-size: 0.75rem; text-align: center; padding: 0.5rem; background: rgba(0,0,0,0.5); }
`;

/** The class keeps playing (muted state and all) in a small window while the member browses the rest of the app. */
export default function MiniPlayer() {
  const live = useLive();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const mount = useRef(null);
  const show = Boolean(live) && live.engine.joined && !pathname.startsWith('/live') && live.state.status !== 'ended';
  const engine = live?.engine;

  useEffect(() => {
    if (!show || !engine) return undefined;
    engine.mountVideo(mount.current);
    return () => engine.mountVideo(null);
  }, [show, engine]);

  const ended = Boolean(live) && live.state.status === 'ended' && Boolean(live.state.sessionId) && !pathname.startsWith('/live');
  if (ended) {
    const cancelled = live.state.endReason === 'cancelled';
    return (
      <Box role="status" aria-label="Live class ended">
        <div className="ended"><b>{cancelled ? 'Class cancelled' : 'Class complete 🎉'}</b>{cancelled ? 'The instructor cancelled this class.' : 'Thanks for moving with us!'}</div>
        <div className="bar">
          <button type="button" onClick={() => navigate('/live')}>{cancelled ? 'Details' : 'Rate & replay'}</button>
          <button type="button" className="leave" onClick={() => live.leave()}>Dismiss</button>
        </div>
      </Box>
    );
  }
  if (!show) return null;
  const playing = live.state.status === 'playing';
  return (
    <Box role="region" aria-label="Live class mini player">
      <div className="v">
        <div className="m" ref={mount} />
        {playing && <span className="live">LIVE</span>}
        {!playing && <div className="wait">{live.state.status === 'waiting' ? 'Waiting for the instructor…' : 'Connecting…'}</div>}
      </div>
      <div className="bar">
        <button type="button" onClick={() => navigate('/live')}>Expand</button>
        <button type="button" className="leave" onClick={() => live.leave()}>Leave</button>
      </div>
    </Box>
  );
}
