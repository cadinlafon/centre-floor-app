import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';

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
const slideUp = keyframes`from { transform: translateY(100%); } to { transform: translateY(0); }`;

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(40, 18, 0, 0.45);
  z-index: 999;
  animation: ${fadeIn} 0.18s ease-out;

  @media (prefers-reduced-motion: reduce) { animation: none; }
`;

// Full-screen on every device. On iOS, position: fixed is laid out inside #app-shell (see
// GlobalStyles), so "inset: 0" is exactly the visible screen. Tiles grow to fill a phone screen;
// tablets and laptops get more columns and larger tiles.
const Sheet = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  background: var(--bg-card, white);
  padding: calc(16px + env(safe-area-inset-top)) calc(18px + env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: ${slideUp} 0.24s cubic-bezier(.2,.9,.3,1);

  @media (min-width: 600px) { padding-left: 32px; padding-right: 32px; }
  @media (prefers-reduced-motion: reduce) { animation: none; }
`;

const SheetHead = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  margin: 0 auto 16px;
  width: 100%;
  max-width: 1100px;
  flex-shrink: 0;
`;

const SheetTitle = styled.h2`
  text-align: center;
  font-family: Georgia, serif;
  font-weight: normal;
  font-size: 1.35rem;
  color: var(--brown-dark);
  margin: 0;
  letter-spacing: 0.02em;

  @media (min-width: 1024px) { font-size: 1.6rem; }
`;

const CloseX = styled.button`
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1.5px solid var(--border);
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 1.1rem;
  cursor: pointer;

  &:hover { border-color: #8ac1cb; transform: translateY(-50%); box-shadow: none; }
  &:focus-visible { outline: 2px solid #8ac1cb; outline-offset: 2px; }
`;

const Grid = styled.div`
  flex: 1;
  display: grid;
  gap: 12px;
  width: 100%;
  margin: 0 auto;

  /* Phone: two columns, tiles stretch to fill the screen. */
  grid-template-columns: repeat(2, 1fr);
  grid-auto-rows: minmax(96px, 1fr);

  /* Tablet */
  @media (min-width: 600px) {
    grid-template-columns: repeat(3, 1fr);
    grid-auto-rows: minmax(150px, 230px);
    align-content: center;
    gap: 16px;
  }

  /* Laptop / desktop: centered, generous tiles that don't stretch to absurd heights. */
  @media (min-width: 1024px) {
    flex: 0 1 auto;
    margin: auto;
    max-width: 1100px;
    grid-template-columns: repeat(${p => Math.min(5, Math.max(2, p.$count))}, 1fr);
    grid-auto-rows: 200px;
    gap: 20px;
  }

  /* Phone held sideways: short screen, so keep tiles compact. */
  @media (max-height: 500px) and (orientation: landscape) {
    grid-template-columns: repeat(4, 1fr);
    grid-auto-rows: minmax(84px, 1fr);
  }
`;

const SheetBtn = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 14px 10px;
  border-radius: 18px;
  border: 1.5px solid ${p => p.$active ? '#8ac1cb' : 'var(--border)'};
  background: ${p => p.$active ? 'var(--bg-secondary)' : 'var(--bg-primary)'};
  cursor: pointer;
  min-width: 0;
  transition: border-color 0.15s, background 0.15s, transform 0.12s;

  &:hover { border-color: #8ac1cb; }
  &:active { transform: scale(0.97); }
  &:focus-visible { outline: 2px solid #8ac1cb; outline-offset: 2px; }

  span.icon { font-size: 2.2rem; line-height: 1; }
  span.label {
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }

  @media (min-width: 600px) {
    gap: 14px;
    span.icon { font-size: 3rem; }
    span.label { font-size: 1.05rem; }
  }
`;

const CloseBtn = styled.button`
  flex-shrink: 0;
  margin: 18px auto 0;
  width: 100%;
  max-width: 1100px;
  padding: 14px;
  border-radius: 14px;
  border: 1.5px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-size: 0.95rem;
  cursor: pointer;

  &:focus-visible { outline: 2px solid #8ac1cb; outline-offset: 2px; }
`;

const MAIN_TABS = [
  { label: 'Home',       icon: '🏠', path: '/home' },
  { label: 'Calendar',   icon: '📅', path: '/schedule' },
  { label: 'Class Chat', icon: '💬', path: '/class-chat' },
  { label: 'Videos',     icon: '🎬', path: '/videos' },
  { label: 'Live classes', short: 'Live', icon: '🔴', path: '/live' },
];

const ADMIN_ITEM = { label: 'Admin',     icon: '🛡️', path: '/admin' };
const MORE_ITEMS = [
  { label: 'Live',     icon: '🔴', path: '/live' },
  { label: 'Dev Info', icon: '🧑‍💻', path: '/dev-info' },
  { label: 'About',    icon: 'ℹ️', path: '/about' },
  { label: 'Resources', icon: '📚', path: '/resources' },
];

export default function BottomNav({ isAdmin }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (!showMore) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setShowMore(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMore]);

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
        {MAIN_TABS.map(tab => {
          const active = isActive(tab.path);
          return (
            <Tab key={tab.path} $active={active}
              onClick={() => go(tab.path)}
              aria-label={tab.label}
              aria-current={active ? 'page' : undefined}
            >
              <TabIcon $active={active}>
                {tab.icon}
              </TabIcon>
              <TabLabel $active={active}>{tab.short || tab.label}</TabLabel>
            </Tab>
          );
        })}
        <Tab $active={moreActive} onClick={() => setShowMore(true)}
          aria-label="More" aria-haspopup="dialog" aria-expanded={showMore}
        >
          <TabIcon $active={moreActive}>⋯</TabIcon>
          <TabLabel $active={moreActive}>More</TabLabel>
        </Tab>
      </Nav>

      {showMore && (
        <>
          <Backdrop onClick={() => setShowMore(false)} />
          <Sheet role="dialog" aria-modal="true" aria-label="More">
            <SheetHead>
              <SheetTitle>More</SheetTitle>
              <CloseX type="button" onClick={() => setShowMore(false)} aria-label="Close">✕</CloseX>
            </SheetHead>

            <Grid $count={topItems.length}>
              {topItems.map(item => (
                <SheetBtn key={item.path} $active={isActive(item.path)} onClick={() => go(item.path)}>
                  <span className="icon">{item.icon}</span>
                  <span className="label">{item.label}</span>
                </SheetBtn>
              ))}
            </Grid>

            <CloseBtn onClick={() => setShowMore(false)}>Close</CloseBtn>
          </Sheet>
        </>
      )}
    </>
  );
}
