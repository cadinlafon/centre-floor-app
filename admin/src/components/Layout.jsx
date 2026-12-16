import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import { signOutAndForgetDevice } from '@shared/lib/push';
import { useTheme } from '@shared/hooks/useTheme';
import { watchStudio } from '@shared/lib/appChooser';
import { useTeacherChatBadge } from '@shared/lib/teacherChat';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { CHOOSER_URL, IN_MEMBER_APP, MEMBER_SITE_URL } from '../config';
import { useBroadcast, useLiveAdmin } from '../context/contexts';
import { markAdminBusy } from '@shared/lib/adminBusy';
import { useAdminLock } from '../lock/context';
import { clearUnlock, passkeysSupported } from '../lock/lockLogic';
import { Banner, Btn, Pill } from '../ui';

// Phones and iPads: the sidebar gives way to a floating bottom bar and a slide-up menu.
// Same rule as --nav-gap in GlobalStyles.
const PHONE = '@media (max-width: 860px), (pointer: coarse) and (max-width: 1400px)';

const Shell = styled.div`
  min-height: 100vh; background: var(--bg-primary); display: flex; flex-direction: column;
  --admin-top: calc(54px + env(safe-area-inset-top));
  --admin-tabs: calc(var(--nav-height) + var(--nav-gap)); /* the floating bar and the air under it */
`;
const Top = styled.header`
  position: sticky; top: 0; z-index: 100; display: flex; align-items: center; gap: 0.9rem; flex-wrap: wrap;
  padding: 0.6rem 1.1rem; background: var(--bg-card); border-bottom: 1.5px solid var(--border);
  .brand { font-family: Georgia, serif; font-weight: 700; font-size: 1.15rem; color: var(--brown-dark); white-space: nowrap; small { font-family: system-ui, sans-serif; font-size: 0.65rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); margin-left: 0.4rem; } }
  .grow { flex: 1; }
  ${PHONE} {
    min-height: var(--admin-top); gap: 0.5rem; row-gap: 0.25rem;
    padding: calc(0.45rem + env(safe-area-inset-top)) max(0.8rem, env(safe-area-inset-right)) 0.45rem max(0.8rem, env(safe-area-inset-left));
    .brand small, .wide { display: none !important; }
  }
`;
const Body = styled.div`display: flex; flex: 1; min-width: 0; ${PHONE} { flex-direction: column; }`;
const Side = styled.nav`
  width: 210px; flex-shrink: 0; padding: 1rem 0.7rem; border-right: 1.5px solid var(--border); background: var(--bg-card); position: sticky; top: 52px; align-self: flex-start; height: calc(100vh - 52px); overflow-y: auto;
  a { display: flex; align-items: center; gap: 0.65rem; padding: 0.6rem 0.75rem; border-radius: 10px; font-size: 0.88rem; font-weight: 600; color: var(--text-secondary); text-decoration: none; margin-bottom: 0.2rem; }
  a:hover { background: var(--bg-secondary); }
  a.active { background: linear-gradient(135deg, #78350f, #d97706); color: white; }
  .count { margin-left: auto; min-width: 19px; height: 19px; padding: 0 0.3rem; border-radius: 999px; background: #dc2626; color: white; font-size: 0.68rem; display: inline-flex; align-items: center; justify-content: center; }
  .label { font-size: 0.64rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); padding: 0.7rem 0.75rem 0.3rem; }
  .group:first-child .label { padding-top: 0; }
  ${PHONE} { display: none; }
`;
const Main = styled.main`
  flex: 1; min-width: 0; padding: 1.2rem; display: flex; flex-direction: column; gap: 0.8rem;
  ${PHONE} {
    padding: 0.8rem max(0.8rem, env(safe-area-inset-right)) calc(var(--admin-tabs) + 0.8rem) max(0.8rem, env(safe-area-inset-left));
    /* A chat fills exactly the room between the top bar and the bottom bar. */
    .chat-surface { height: calc(var(--vl-height, 100dvh) - var(--admin-top) - var(--admin-tabs) - 1.6rem); width: 100%; }
    html[data-keyboard-open] & { padding-bottom: 0.8rem; .chat-surface { height: calc(var(--vl-height, 100dvh) - var(--admin-top) - 1.6rem); } }
  }
`;

const Tabs = styled.nav`
  display: none;
  ${PHONE} {
    display: flex; position: fixed; z-index: 90; height: var(--nav-height); bottom: var(--nav-gap);
    left: max(12px, env(safe-area-inset-left)); right: max(12px, env(safe-area-inset-right)); max-width: 560px; margin: 0 auto; padding: 0 5px;
    background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 999px; box-shadow: 0 10px 28px rgba(60, 30, 0, 0.18);
  }
  html[data-keyboard-open] & { display: none; }
  a, button {
    flex: 1; min-width: 0; margin: 5px 0; border-radius: 999px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; position: relative;
    border: 0; background: none; cursor: pointer; text-decoration: none; color: var(--text-muted); font-size: 0.66rem; font-weight: 600;
    -webkit-tap-highlight-color: transparent;
  }
  .icon { font-size: 1.2rem; line-height: 1; padding: 2px 12px; border-radius: 999px; transition: background-color 0.18s ease; }
  .on { color: var(--brown-dark); font-weight: 800; }
  .on .icon { background: var(--bg-secondary); }
  .count { position: absolute; top: 1px; left: calc(50% + 8px); min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; background: #dc2626; color: white; font-size: 0.62rem; display: inline-flex; align-items: center; justify-content: center; }
`;

const fade = keyframes`from { opacity: 0; } to { opacity: 1; }`;
const slideUp = keyframes`from { transform: translateY(100%); } to { transform: none; }`;
const Scrim = styled.div`
  position: fixed; inset: 0; z-index: 500; background: rgba(30, 14, 0, 0.45); display: flex; align-items: flex-end; justify-content: center; animation: ${fade} 0.18s ease-out;
`;
const Sheet = styled.div`
  width: min(100%, 560px); max-height: 85%; overflow-y: auto; overscroll-behavior: contain;
  background: var(--bg-card); border-radius: 22px 22px 0 0; box-shadow: var(--shadow-lg);
  padding: 0.4rem max(0.9rem, env(safe-area-inset-right)) calc(1rem + env(safe-area-inset-bottom)) max(0.9rem, env(safe-area-inset-left));
  animation: ${slideUp} 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
  .head { position: sticky; top: -0.4rem; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.6rem 0 0.4rem; background: var(--bg-card); }
  .head b { font-size: 0.95rem; color: var(--text-primary); }
  .label { font-size: 0.64rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); margin: 0.6rem 0 0.4rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 0.5rem; }
  .grid a { position: relative; min-height: 76px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 0.5rem 0.25rem; text-align: center; border-radius: 14px; border: 1.5px solid var(--border); background: var(--bg-primary); color: var(--text-primary); text-decoration: none; font-size: 0.74rem; font-weight: 600; line-height: 1.2; }
  .grid a span { font-size: 1.4rem; line-height: 1; }
  .grid a.active { border-color: var(--amber); background: var(--bg-secondary); }
  .grid a .count { position: absolute; top: 6px; right: 8px; min-width: 18px; height: 18px; border-radius: 999px; background: #dc2626; color: white; font-size: 0.65rem; display: inline-flex; align-items: center; justify-content: center; }
  .foot { display: flex; gap: 0.6rem; margin-top: 1rem; }
  .foot > * { flex: 1; justify-content: center; text-align: center; min-height: 44px; }
  @media (prefers-reduced-motion: reduce) { animation: none; }
`;

// Élan Admin: the member app's admin tools, then everything for live classes.
const NAV = [
  { group: 'App', items: [
    ['/', '📊', 'Overview'], ['/users', '👥', 'Users'], ['/student-chat', '🎓', 'Student Chat'], ['/access', '✅', 'Access Approval'], ['/registration', '📝', 'Registration'], ['/absences', '🙋', 'Can’t Make It'], ['/analytics', '📈', 'App Analytics'],
    ['/videos', '🎬', 'Videos'], ['/video-stats', '📉', 'Video Stats'], ['/billing', '💳', 'Billing'], ['/notices', '📌', 'Notices'], ['/popups', '🪟', 'Popups'], ['/notifications', '🔔', 'Notifications'], ['/data', '🗄️', 'Data'], ['/advanced', '🔐', 'Advanced'],
  ] },
  { group: 'Live', live: true, items: [
    ['/live', '🎥', 'Studio'], ['/live/classes', '🗓', 'Classes'], ['/live/viewers', '🙋', 'Viewers'], ['/live/analytics', '📈', 'Live Analytics'],
    ['/live/recordings', '⏺', 'Recordings'], ['/live/infrastructure', '🖥', 'Infrastructure'], ['/live/doctor', '🩺', 'Stream Doctor'],
    ['/live/activity', '📋', 'Activity'], ['/live/settings', '⚙️', 'Live Settings'],
  ] },
];

/** One short beep, for alerts that need attention without anyone looking at the screen. */
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.frequency.value = 880; g.gain.value = 0.08; osc.connect(g); g.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.35); setTimeout(() => ctx.close(), 600);
  } catch { /* sound is a nicety */ }
}

export default function Layout({ children, liveAccess = true }) {
  const { liveSession, server, serverError, publicSettings, profile } = useLiveAdmin();
  // "Student Chat" shows for whoever was picked as the teacher on Users.
  const chat = useTeacherChatBadge(profile?.uid);
  const { state } = useBroadcast();
  const { isDark, toggleTheme } = useTheme();
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);

  // The phone menu closes as soon as a page is picked (and on Escape).
  const { pathname } = useLocation();
  const [menuFor, setMenuFor] = useState(null); // the page it was opened on
  const menuOpen = menuFor === pathname;
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = e => { if (e.key === 'Escape') setMenuFor(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const groups = NAV.filter(g => !g.live || liveAccess)
    .map(g => ({ ...g, items: g.items.filter(([to]) => to !== '/student-chat' || chat.isTeacher) }));
  // The four pages reached for most on a phone; everything else is under Menu.
  const tabs = [
    ['/', '📊', 'Overview'], ['/users', '👥', 'Users'], ['/videos', '🎬', 'Videos'],
    chat.isTeacher ? ['/student-chat', '🎓', 'Chat'] : ['/notices', '📌', 'Notices'],
  ];
  const onTab = to => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`));
  // Inside the member app this signs out there too, so this phone stops getting their notifications.
  const signOutSafely = () => { if (!broadcasting || confirm('You are broadcasting. Signing out will stop the camera. Continue?')) { clearUnlock(); signOutAndForgetDevice(); } };
  // Leaving the page stops a broadcast, so ask first.
  const leaveTo = (url) => { if (!broadcasting || confirm('You are broadcasting. Leaving this page will stop the camera. Continue?')) window.location.assign(url); };

  const broadcasting = ['live', 'reconnecting'].includes(state.phase);
  useEffect(() => (IN_MEMBER_APP ? watchStudio(() => broadcasting) : undefined), [broadcasting]);
  const onAir = Boolean(liveSession);
  // Running a class isn't inactivity, even with nobody touching the screen.
  const running = broadcasting || (onAir && pathname.startsWith('/live'));
  useEffect(() => (running ? markAdminBusy() : undefined), [running]);

  // Offer Face ID once on a device that doesn't have it yet.
  const lock = useAdminLock();
  const [hideFaceOffer, setHideFaceOffer] = useState(() => localStorage.getItem('elan:face-offer') === 'no');
  const offerFace = !hideFaceOffer && pathname !== '/advanced' && lock.settings.enabled && lock.settings.passkey
    && passkeysSupported() && !(lock.keys?.passkeys || []).some(p => p.host === lock.host);
  const elapsed = liveSession?.startedAt ? formatDuration((now - liveSession.startedAt) / 1000) : '';

  // Alerts: this device's own camera problems, or the server noticing the host vanished (other device).
  const alerts = [];
  if (state.phase === 'dropped') alerts.push({ id: 'dropped', tone: 'bad', text: state.recoverAttempt ? `Broadcast lost — reconnecting automatically (attempt ${state.recoverAttempt})…` : 'Broadcast lost.' });
  if (state.phase === 'reconnecting') alerts.push({ id: 'reconnecting', tone: 'warn', text: 'Connection unstable — reconnecting…' });
  if (liveSession?.hostOfflineAlerted && !broadcasting) alerts.push({ id: 'host-offline', tone: 'bad', text: `“${liveSession.title}” is marked live but no camera is broadcasting. Members are waiting.` });
  if (serverError) alerts.push({ id: 'server', tone: 'warn', text: `Can’t reach the Élan server: ${serverError}` });
  if (server && server.configured === false) alerts.push({ id: 'config', tone: 'warn', text: 'LiveKit isn’t configured on the server yet.' });
  if (server && server.reachable === false) alerts.push({ id: 'lk', tone: 'bad', text: 'The streaming service (LiveKit) isn’t reachable from the server.' });

  const beepedFor = useRef('');
  const bad = alerts.find(a => a.tone === 'bad');
  useEffect(() => {
    if (bad && beepedFor.current !== bad.id) { beepedFor.current = bad.id; if (localStorage.getItem('live:sound') !== 'off') beep(); }
    if (!bad) beepedFor.current = '';
  }, [bad]);

  const ann = publicSettings?.maintenanceNotice;

  return (
    <Shell>
      <Top>
        <span className="brand">Élan Admin<small>App &amp; Live</small></span>
        {onAir
          ? <Pill $tone={broadcasting ? 'live' : 'warn'} $dot={broadcasting}>{broadcasting ? 'ON AIR' : 'SESSION LIVE · NO CAMERA'}</Pill>
          : <Pill $tone="off">OFFLINE</Pill>}
        {onAir && <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>⏱ {elapsed}{server?.viewers != null ? ` · 👁 ${server.viewers}` : ''}</span>}
        <span className="grow" />
        <span className="wide" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{profile?.name}</span>
        <Btn $sm onClick={() => leaveTo(CHOOSER_URL)} aria-label="Switch app" title="Switch between Member App and Admin">⇄</Btn>
        <Btn $sm onClick={toggleTheme} aria-label="Toggle dark mode">{isDark ? '☀️' : '🌙'}</Btn>
        {IN_MEMBER_APP
          ? <Btn className="wide" $sm onClick={() => leaveTo('/home')}>Member app</Btn>
          : <Btn className="wide" as="a" $sm href={MEMBER_SITE_URL} target="_blank" rel="noreferrer">Member app ↗</Btn>}
        <Btn className="wide" $sm onClick={signOutSafely}>Sign out</Btn>
      </Top>
      <Body>
        <Side aria-label="Élan Admin">
          {groups.map(g => (
            <div key={g.group} className="group">
              <div className="label">{g.group}</div>
              {g.items.map(([to, icon, label]) => (
                <NavLink key={to} to={to} end={to === '/' || to === '/live'}>
                  <span>{icon}</span>{label}
                  {to === '/student-chat' && chat.unread > 0 && <b className="count">{chat.unread}</b>}
                </NavLink>
              ))}
            </div>
          ))}
        </Side>
        <Main>
          {ann && <Banner $tone="warn">🛠 {ann}</Banner>}
          {offerFace && (
            <Banner>
              Unlock Admin with Face ID next time. <Link to="/advanced">Set it up</Link>
              {' · '}<button type="button" onClick={() => { localStorage.setItem('elan:face-offer', 'no'); setHideFaceOffer(true); }} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>Not now</button>
            </Banner>
          )}
          {alerts.map(a => <Banner key={a.id} $tone={a.tone} role="alert">{a.text}</Banner>)}
          {children}
        </Main>
      </Body>

      <Tabs aria-label="Élan Admin tabs">
        {tabs.map(([to, icon, label]) => (
          <NavLink key={to} to={to} end={to === '/'} className={onTab(to) ? 'on' : ''}>
            <span className="icon">{icon}</span>{label}
            {to === '/student-chat' && chat.unread > 0 && <b className="count">{chat.unread}</b>}
          </NavLink>
        ))}
        <button type="button" className={menuOpen || !tabs.some(([to]) => onTab(to)) ? 'on' : ''} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuFor(pathname)}>
          <span className="icon">☰</span>Menu
        </button>
      </Tabs>

      {menuOpen && (
        <Scrim onClick={e => { if (e.target === e.currentTarget) setMenuFor(null); }}>
          <Sheet role="dialog" aria-modal="true" aria-label="Menu">
            <div className="head"><b>{profile?.name || 'Menu'}</b><Btn $sm onClick={() => setMenuFor(null)} aria-label="Close menu">✕</Btn></div>
            {groups.map(g => (
              <div key={g.group}>
                <div className="label">{g.group}</div>
                <div className="grid">
                  {g.items.map(([to, icon, label]) => (
                    // Picking the page already open should still close the menu.
                    <NavLink key={to} to={to} end={to === '/' || to === '/live'} onClick={() => setMenuFor(null)}>
                      <span>{icon}</span>{label}
                      {to === '/student-chat' && chat.unread > 0 && <b className="count">{chat.unread}</b>}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
            <div className="foot">
              {IN_MEMBER_APP
                ? <Btn onClick={() => leaveTo('/home')}>Member app</Btn>
                : <Btn as="a" href={MEMBER_SITE_URL} target="_blank" rel="noreferrer">Member app ↗</Btn>}
              <Btn onClick={signOutSafely}>Sign out</Btn>
            </div>
          </Sheet>
        </Scrim>
      )}
    </Shell>
  );
}
