import { useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';

// Recorded videos and live classes are one tab in the app; this switches between them.

const pulse = keyframes`0%, 100% { opacity: 1; } 50% { opacity: 0.3; }`;
const Switch = styled.div`
  position: relative; display: grid; grid-template-columns: 1fr 1fr; padding: 4px; border-radius: 999px;
  background: var(--bg-card); border: 1.5px solid var(--border); box-shadow: 0 1px 6px var(--shadow);
  &::before { content: ''; position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: 999px;
    background: linear-gradient(135deg, #78350f, #d97706); transform: translateX(${p => (p.$live ? '100%' : '0')}); transition: transform 0.28s cubic-bezier(0.2, 0.9, 0.3, 1); }
  button { position: relative; z-index: 1; border: none; background: none; padding: 0.55rem; font-weight: 700; font-size: 0.88rem; color: var(--text-secondary); cursor: pointer; border-radius: 999px; }
  button:hover:not(:disabled) { transform: none; box-shadow: none; filter: none; }
  button[aria-selected='true'] { color: white; }
  i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #dc2626; margin-left: 0.35rem; box-shadow: 0 0 0 2px white; animation: ${pulse} 1.3s ease-in-out infinite; }
`;

export default function WatchTabs({ tab, isLive }) {
  const navigate = useNavigate();
  return (
    <Switch role="tablist" aria-label="Watch" $live={tab === 'live'}>
      <button type="button" role="tab" aria-selected={tab === 'videos'} onClick={() => navigate('/videos', { replace: true })}>🎬 Videos</button>
      <button type="button" role="tab" aria-selected={tab === 'live'} onClick={() => navigate('/live', { replace: true })}>🔴 Live{isLive && <i aria-label="on air" />}</button>
    </Switch>
  );
}
