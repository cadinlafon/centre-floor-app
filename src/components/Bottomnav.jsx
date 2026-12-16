import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import { useTeacherChatBadge } from '../lib/teacherChat';
import { useLiveSession } from '../hooks/useLiveSession';

// Phones and iPads (matches --nav-gap in GlobalStyles).
const FLOAT = '@media (max-width: 860px), (pointer: coarse) and (max-width: 1400px)';

const Nav = styled.nav`
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  height: var(--bottomnav-height);
  background: var(--nav-bg);
  border-top: 1.5px solid var(--border);
  display: flex;
  align-items: stretch;
  z-index: 100;
  box-shadow: 0 -2px 12px rgba(120, 53, 15, 0.07);

  ${FLOAT} {
    height: var(--nav-height);
    left: 12px;
    right: 12px;
    bottom: var(--nav-gap);
    max-width: 560px;
    margin: 0 auto;
    padding: 0 5px;
    border: 1.5px solid var(--border);
    border-radius: 999px;
    box-shadow: 0 10px 28px rgba(60, 30, 0, 0.18);
  }
`;

const Tab = styled.button`
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: none;
  background: none;
  cursor: pointer;
  padding: 0.25rem 0.125rem;
  transition: background 0.15s;
  position: relative;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 15%;
    right: 15%;
    height: 2.5px;
    border-radius: 0 0 3px 3px;
    background: ${p => p.$active ? '#8ac1cb' : 'transparent'};
    transition: background 0.2s;
  }

  &:hover { background: var(--bg-secondary); }
  &:hover:not(:disabled) { transform: none; box-shadow: none; filter: none; }
  &:focus-visible { outline: 2px solid #8ac1cb; outline-offset: -2px; }

  /* In the bubble: tabs take the room their names need, and the current one gets a soft pill. */
  ${FLOAT} {
    flex: 1 1 auto;
    min-width: 0;
    margin: 5px 0;
    border-radius: 999px;
    isolation: isolate;

    &::before {
      top: 0;
      bottom: 0;
      left: 1px;
      right: 1px;
      height: auto;
      z-index: -1;
      border-radius: 999px;
      background: ${p => p.$active ? 'rgba(138, 193, 203, 0.2)' : 'transparent'};
    }
    &:hover { background: none; }
  }
`;

const TabIcon = styled.span`
  position: relative;
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1), filter 0.2s;
  button:hover > & { transform: translateY(-2px) scale(1.1); }
  font-size: 1.2rem;
  line-height: 1;
  filter: ${p => p.$active ? 'none' : 'grayscale(0.4) opacity(0.6)'};
  transition: filter 0.2s;
`;

const TabLabel = styled.span`
  font-size: 0.62rem;
  font-weight: ${p => p.$active ? '700' : '500'};
  color: ${p => p.$active ? '#8ac1cb' : 'var(--text-muted)'};
  transition: color 0.2s;
  white-space: nowrap;
`;

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;
const popIn = keyframes`from { opacity: 0; transform: translateY(10px) scale(0.92); } to { opacity: 1; transform: none; }`;
const blink = keyframes`0%, 100% { opacity: 1; } 50% { opacity: 0.35; }`;

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(40, 18, 0, 0.18);
  z-index: 999;
  animation: ${fadeIn} 0.15s ease-out;
`;

// A small menu that grows out of the More button, not a full screen.
const Menu = styled.div`
  position: fixed;
  right: calc(8px + env(safe-area-inset-right));
  bottom: calc(var(--bottomnav-height) + 8px);
  z-index: 1000;
  width: min(264px, calc(100vw - 16px));
  padding: 8px;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  background: var(--bg-card, white);
  border: 1.5px solid var(--border);
  border-radius: 20px;
  box-shadow: var(--shadow-lg);
  transform-origin: bottom right;
  /* Lines up with the right end of the floating bar. */
  ${FLOAT} { right: max(12px, calc((100% - 560px) / 2)); }
  animation: ${popIn} 0.2s cubic-bezier(0.2, 0.9, 0.3, 1.15);

  @media (prefers-reduced-motion: reduce) { animation: none; }
`;

const MenuBtn = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 68px;
  padding: 8px 6px;
  border-radius: 14px;
  border: 1.5px solid ${p => p.$active ? '#8ac1cb' : 'transparent'};
  background: ${p => p.$active ? 'var(--bg-secondary)' : 'var(--bg-primary)'};
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s, transform 0.12s;

  &:hover { border-color: #8ac1cb; }
  &:active { transform: scale(0.96); }
  &:focus-visible { outline: 2px solid #8ac1cb; outline-offset: 2px; }

  span.icon { font-size: 1.5rem; line-height: 1; }
  span.label { font-size: 0.76rem; font-weight: 600; color: var(--text-primary); }
`;

// Unread (Teacher Chat) or on-air (Watch) marker on a tab icon.
const Marker = styled.span`
  position: absolute;
  top: -2px;
  right: -7px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #dc2626;
  border: 1.5px solid var(--nav-bg);
  animation: ${p => p.$pulse ? blink : 'none'} 1.3s ease-in-out infinite;
`;

const ADMIN_ITEM = { label: 'Admin', icon: '🛡️', path: '/admin' };
const MORE_ITEMS = [
  { label: 'Dev Info', icon: '🧑‍💻', path: '/dev-info' },
  { label: 'About', icon: 'ℹ️', path: '/about' },
  { label: 'Resources', icon: '📚', path: '/resources' },
];

export default function BottomNav({ userProfile, isAdmin }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showMore, setShowMore] = useState(false);
  const chat = useTeacherChatBadge(userProfile?.uid);
  const { live } = useLiveSession({ profile: userProfile });

  useEffect(() => {
    if (!showMore) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setShowMore(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMore]);

  const tabs = [
    { label: 'Home', icon: '🏠', path: '/home' },
    { label: 'Calendar', icon: '📅', path: '/schedule' },
    // Recorded videos and live classes share one tab.
    { label: 'Watch', icon: '🎬', path: '/videos', also: ['/live'], marker: Boolean(live), pulse: true, hint: live ? 'a class is live now' : '' },
    // The two chats sit next to each other.
    { label: 'Class Chat', icon: '💬', path: '/class-chat' },
    // The teacher sees their student list here; everyone else, their chat with the teacher.
    { label: chat.isTeacher ? 'Student Chat' : 'Teacher Chat', icon: '🎓', path: '/teacher-chat', marker: chat.unread > 0, hint: chat.unread ? 'unread messages' : '' },
  ];
  const topItems = [...(isAdmin ? [ADMIN_ITEM] : []), ...MORE_ITEMS];

  const path = location.pathname;
  const isActive = p => (p === '/home' ? path === '/home' : path.startsWith(p));
  const moreActive = showMore || topItems.some(item => isActive(item.path));

  function go(to) {
    setShowMore(false);
    navigate(to);
  }

  return (
    <>
      <Nav aria-label="Main">
        {tabs.map(tab => {
          const active = isActive(tab.path) || Boolean(tab.also?.some(isActive));
          return (
            <Tab key={tab.path} $active={active}
              onClick={() => go(tab.marker && tab.also ? tab.also[0] : tab.path)}
              aria-label={tab.hint ? `${tab.label}, ${tab.hint}` : tab.label}
              aria-current={active ? 'page' : undefined}
            >
              <TabIcon $active={active}>
                {tab.icon}
                {tab.marker && <Marker $pulse={tab.pulse} />}
              </TabIcon>
              <TabLabel $active={active}>{tab.label}</TabLabel>
            </Tab>
          );
        })}
        <Tab $active={moreActive} onClick={() => setShowMore(v => !v)}
          aria-label="More" aria-haspopup="menu" aria-expanded={showMore}
        >
          <TabIcon $active={moreActive}>⋯</TabIcon>
          <TabLabel $active={moreActive}>More</TabLabel>
        </Tab>
      </Nav>

      {showMore && (
        <>
          <Backdrop onClick={() => setShowMore(false)} />
          <Menu role="menu" aria-label="More">
            {topItems.map(item => (
              <MenuBtn key={item.path} type="button" role="menuitem" $active={isActive(item.path)} onClick={() => go(item.path)}>
                <span className="icon">{item.icon}</span>
                <span className="label">{item.label}</span>
              </MenuBtn>
            ))}
          </Menu>
        </>
      )}
    </>
  );
}
