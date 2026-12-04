import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getOverlayRoot } from '../lib/viewport';
import { isInstalled, openInstallPrompt } from '../utils/install';
import styled from 'styled-components';
import { useNotifications } from '../hooks/notificationsContext';
import { useTheme } from '../hooks/useTheme';

// What the profile icon opens: a full-height panel sliding in from the right.
//   top      who you are + a close button
//   quick    Account and Report, side by side
//   middle   notifications (new notices and chat) with their actions
//   bottom   Admin (admins only) and Log out
// Rendered through a portal so the top bar's styling can never clip it.

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 800;
  background: rgba(40, 18, 0, 0.45);
  opacity: ${p => (p.$entered ? 1 : 0)};
  transition: opacity 0.25s ease;
`;

const Panel = styled.aside`
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 801;
  width: min(340px, 88vw);
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding: calc(env(safe-area-inset-top, 0px) + 1.1rem) 1.1rem calc(env(safe-area-inset-bottom, 0px) + 1.1rem);
  background: var(--bg-card);
  border-left: 1.5px solid var(--border);
  box-shadow: -12px 0 40px rgba(40, 18, 0, 0.28);
  overflow-y: auto;
  overscroll-behavior: contain;
  transform: translateX(${p => (p.$entered ? '0' : '100%')});
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
`;

const Avatar = styled.div`
  width: 46px;
  height: 46px;
  border-radius: 50%;
  flex-shrink: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #78350f, #d97706);
  color: white;
  font-family: Georgia, serif;
  font-weight: 700;
  font-size: 1.15rem;

  img { width: 100%; height: 100%; object-fit: cover; display: block; }
`;

const Identity = styled.div`
  min-width: 0;
  flex: 1;

  .name {
    font-family: Georgia, serif;
    font-size: 1.1rem;
    color: var(--brown-dark);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .email {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

const CloseBtn = styled.button`
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1.5px solid var(--border);
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 0.9rem;
  line-height: 1;
  cursor: pointer;
`;

const Divider = styled.div`
  height: 1px;
  flex-shrink: 0;
  background: var(--border);
  opacity: 0.7;
`;

const InstallLink = styled.button`
  display: block; width: 100%; margin-top: 0.6rem; padding: 0.6rem; border-radius: 12px; border: 1.5px dashed var(--amber);
  background: transparent; color: var(--brown-dark); font-weight: 700; font-size: 0.85rem; cursor: pointer;
`;

const QuickRow = styled.div`
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.6rem;
`;

const QuickBlock = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  padding: 0.9rem 0.4rem 0.75rem;
  border-radius: 14px;
  border: 1.5px solid var(--border);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;

  .icon { font-size: 1.7rem; line-height: 1; }
`;

const SectionHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;

  h4 {
    margin: 0;
    font-family: inherit;
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .count {
    font-size: 0.68rem;
    font-weight: 700;
    color: white;
    background: #dc2626;
    border-radius: 999px;
    padding: 0.05rem 0.45rem;
    margin-left: 0.4rem;
  }
`;

const Pills = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
`;

const Pill = styled.button`
  border: 1px solid var(--border);
  background: ${p => (p.$primary ? 'var(--amber)' : 'var(--bg-secondary)')};
  color: ${p => (p.$primary ? 'white' : 'var(--text-secondary)')};
  border-radius: 999px;
  padding: 0.35rem 0.8rem;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;

  &:disabled { opacity: 0.45; cursor: default; }
`;

const NotifList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
`;

const NotifItem = styled.button`
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  text-align: left;
  border: 1px solid var(--border);
  background: var(--bg-secondary);
  border-radius: 12px;
  padding: 0.6rem 0.7rem;
  cursor: pointer;
  color: var(--text-primary);

  .dot { width: 8px; height: 8px; border-radius: 50%; background: #dc2626; margin-top: 0.45rem; flex-shrink: 0; }
  .icon { font-size: 1.05rem; flex-shrink: 0; margin-top: 0.1rem; }
  .body { min-width: 0; flex: 1; }
  .title { font-size: 0.85rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .text { font-size: 0.76rem; color: var(--text-secondary); line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .time { font-size: 0.66rem; color: var(--text-muted); margin-top: 0.1rem; }
`;

const CaughtUp = styled.p`
  text-align: center;
  font-size: 0.82rem;
  color: var(--text-muted);
  margin: 0.2rem 0 0.4rem;
`;

const ThemeRow = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  border: 1.5px solid var(--border);
  background: var(--bg-secondary);
  color: var(--text-primary);
  border-radius: 12px;
  padding: 0.7rem 0.85rem;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
`;

const Bottom = styled.div`
  display: flex;
  gap: 0.6rem;
`;

const BottomBtn = styled.button`
  flex: 1;
  padding: 0.8rem;
  border-radius: 12px;
  font-size: 0.9rem;
  font-weight: 700;
  cursor: pointer;
  border: 1.5px solid ${p => (p.$variant === 'logout' ? '#dc2626' : 'var(--amber)')};
  background: ${p => (p.$variant === 'logout' ? 'transparent' : 'var(--warning-bg)')};
  color: ${p => (p.$variant === 'logout' ? '#dc2626' : 'var(--brown-light)')};
`;

function timeAgo(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default function ProfileSidebar({ userProfile, avatar, isAdmin, onClose, onGo, onLogout }) {
  const { items, unreadCount, markAllRead, markItemRead } = useNotifications();
  const { isDark, toggleTheme } = useTheme();
  const [entered, setEntered] = useState(false);
  const closeRef = useRef(null);

  // Slide in, lock the page behind it, focus Close, and put focus back on close.
  useEffect(() => {
    const returnTo = document.activeElement;
    const raf = requestAnimationFrame(() => { setEntered(true); closeRef.current?.focus(); });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      returnTo?.focus?.();
    };
  }, [onClose]);

  return createPortal(
    <>
      <Backdrop $entered={entered} onClick={onClose} />
      <Panel $entered={entered} role="dialog" aria-modal="true" aria-label="Account menu">
        <Head>
          <Avatar>{avatar}</Avatar>
          <Identity>
            <p className="name" title={userProfile?.name}>{userProfile?.name || 'Account'}</p>
            <p className="email" title={userProfile?.email}>{userProfile?.email}</p>
          </Identity>
          <CloseBtn ref={closeRef} type="button" onClick={onClose} aria-label="Close sidebar" title="Close sidebar">✕</CloseBtn>
        </Head>

        <Divider />

        <QuickRow>
          <QuickBlock type="button" onClick={() => onGo('/account')}><span className="icon">👤</span>Account</QuickBlock>
          <QuickBlock type="button" onClick={() => onGo('/stats')}><span className="icon">📊</span>Stats</QuickBlock>
          <QuickBlock type="button" onClick={() => onGo('/billing')}><span className="icon">💳</span>Billing</QuickBlock>
          <QuickBlock type="button" onClick={() => onGo('/report')}><span className="icon">🚩</span>Report</QuickBlock>
        </QuickRow>
        {!isInstalled() && (
          <InstallLink type="button" onClick={() => { onClose(); openInstallPrompt(); }}>📲 Install the app on your phone</InstallLink>
        )}

        <Divider />

        <SectionHead>
          <h4>Notifications{unreadCount > 0 && <span className="count">{unreadCount}</span>}</h4>
        </SectionHead>
        <Pills>
          <Pill type="button" $primary disabled={!unreadCount} onClick={markAllRead}>Mark all as read</Pill>
          <Pill type="button" onClick={() => onGo('/notifications')}>See all</Pill>
          <Pill type="button" onClick={() => onGo('/notifications?tab=settings')}>🔔 Settings</Pill>
        </Pills>

        {unreadCount === 0 ? (
          <CaughtUp>🎉 You're all caught up</CaughtUp>
        ) : (
          <NotifList>
            {items.map(item => (
              <NotifItem key={item.id} type="button" onClick={() => { markItemRead(item); onGo(item.path); }}>
                <span className="dot" />
                <span className="icon">{item.icon}</span>
                <span className="body">
                  <div className="title">{item.title}</div>
                  {item.body && <div className="text">{item.body}</div>}
                  <div className="time">{timeAgo(item.time)}</div>
                </span>
              </NotifItem>
            ))}
          </NotifList>
        )}

        <Divider />

        <ThemeRow type="button" onClick={toggleTheme}>
          <span>🌙 Dark mode</span>
          <span aria-hidden="true">{isDark ? 'On' : 'Off'}</span>
        </ThemeRow>

        <div style={{ flex: 1 }} />
        <Divider />

        <Bottom>
          {isAdmin && <BottomBtn type="button" onClick={() => onGo('/admin')}>Admin</BottomBtn>}
          <BottomBtn type="button" $variant="logout" onClick={() => { onClose(); onLogout(); }}>Log out</BottomBtn>
        </Bottom>
      </Panel>
    </>,
    getOverlayRoot(),
  );
}
