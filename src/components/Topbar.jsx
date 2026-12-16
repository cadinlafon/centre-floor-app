import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState, useCallback } from 'react';
import styled from 'styled-components';
import GlobalSearch from './GlobalSearch';
import ProfileSidebar from './ProfileSidebar';
import { useNotifications } from '../hooks/notificationsContext';
import { useTheme } from '../hooks/useTheme';
import { openChooser } from '../lib/appChooser';

const Bar = styled.header`
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: var(--topbar-height);
  background: var(--topbar-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 1rem;
  z-index: 100;
  box-shadow: 0 2px 8px var(--shadow);
`;

const Title = styled(Link)`
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 1.25rem;
  font-weight: 700;
  color: white;
  text-decoration: none;
`;

const RightSide = styled.div`
  display: flex;
  align-items: center;
  gap: 0.6rem;
`;

const IconBtn = styled.button`
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.15);
  color: white;
  font-size: 1.05rem;
  position: relative;
  transition: background 0.15s, transform 0.15s;

  &:hover { background: rgba(255, 255, 255, 0.28); }
  &:active { transform: scale(0.92); }
  &:focus-visible { outline: 2px solid white; outline-offset: 2px; }
`;

const Dot = styled.span`
  position: absolute;
  top: -1px;
  right: -1px;
  min-width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #dc2626;
  border: 2px solid #8ac1cb;
  box-sizing: content-box;
`;

const AvatarButton = styled.button`
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  background: white;
  color: var(--brown-dark);
  font-weight: 700;
  font-family: Georgia, serif;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;

  &:hover {
    opacity: 0.9;
  }

  img {
    border-radius: 50%;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
`;

export default function TopBar({ userProfile, isAdmin, handleSignOut }) {
  const navigate = useNavigate();
  const { unreadCount } = useNotifications();
  const { isDark, toggleTheme } = useTheme();

  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Tracks which specific photoURL failed to load, rather than a plain
  // boolean, so a new photo (e.g. after re-upload) automatically gets a
  // fresh chance to load without needing an effect to reset the flag.
  const [erroredPhotoUrl, setErroredPhotoUrl] = useState(null);
  const photoError = erroredPhotoUrl === userProfile?.photoURL;

  const firstLetter = userProfile?.name?.[0]?.toUpperCase() || '?';

  // Cmd/Ctrl+K opens search from anywhere; "/" does too unless you're typing.
  useEffect(() => {
    function onKey(e) {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  function go(path) {
    setMenuOpen(false);
    navigate(path);
  }

  const avatar = userProfile?.photoURL && !photoError ? (
    <img
      key={userProfile.photoURL}
      src={userProfile.photoURL}
      alt={userProfile?.name || 'Account'}
      onError={() => setErroredPhotoUrl(userProfile.photoURL)}
    />
  ) : firstLetter;

  return (
    <Bar>
      <Title to="/home">Élan Fitness Method</Title>

      <RightSide>
        {isAdmin && (
          <IconBtn type="button" onClick={openChooser} aria-label="Switch app" title="Switch between Member App and Admin">
            ⇄
          </IconBtn>
        )}
        <IconBtn type="button" onClick={() => setSearchOpen(true)} aria-label="Search" title="Search (Ctrl/⌘ K)">
          🔍
        </IconBtn>

        <IconBtn
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Light mode' : 'Dark mode'}
        >
          {isDark ? '☀️' : '🌙'}
        </IconBtn>

        {/* ─── ACCOUNT SIDEBAR ─── */}
        <AvatarButton
          onClick={() => setMenuOpen(true)}
          aria-label={unreadCount ? `Account menu, ${unreadCount} unread` : 'Account menu'}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
        >
          {avatar}
          {unreadCount > 0 && <Dot />}
        </AvatarButton>
      </RightSide>

      {menuOpen && (
        <ProfileSidebar
          userProfile={userProfile}
          avatar={avatar}
          isAdmin={isAdmin}
          onClose={closeMenu}
          onGo={go}
          onLogout={handleSignOut}
        />
      )}

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} userProfile={userProfile} />
    </Bar>
  );
}
