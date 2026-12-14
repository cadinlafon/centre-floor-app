import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import styled from 'styled-components';
import { signOut } from 'firebase/auth';
import { auth } from '@shared/lib/firebase';
import { useTheme } from '@shared/hooks/useTheme';
import { useTeacherChatBadge } from '@shared/lib/teacherChat';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { MEMBER_SITE_URL } from '../config';
import { useBroadcast, useLiveAdmin } from '../context/contexts';
import { Banner, Btn, Pill } from '../ui';

const Shell = styled.div`min-height: 100vh; background: var(--bg-primary); display: flex; flex-direction: column;`;
const Top = styled.header`
  position: sticky; top: 0; z-index: 100; display: flex; align-items: center; gap: 0.9rem; flex-wrap: wrap;
  padding: 0.6rem 1.1rem; background: var(--bg-card); border-bottom: 1.5px solid var(--border);
  .brand { font-family: Georgia, serif; font-weight: 700; font-size: 1.15rem; color: var(--brown-dark); white-space: nowrap; small { font-family: system-ui, sans-serif; font-size: 0.65rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); margin-left: 0.4rem; } }
  .grow { flex: 1; }
`;
const Body = styled.div`display: flex; flex: 1; min-width: 0; @media (max-width: 860px) { flex-direction: column; }`;
const Side = styled.nav`
  width: 210px; flex-shrink: 0; padding: 1rem 0.7rem; border-right: 1.5px solid var(--border); background: var(--bg-card); position: sticky; top: 52px; align-self: flex-start; height: calc(100vh - 52px); overflow-y: auto;
  a { display: flex; align-items: center; gap: 0.65rem; padding: 0.6rem 0.75rem; border-radius: 10px; font-size: 0.88rem; font-weight: 600; color: var(--text-secondary); text-decoration: none; margin-bottom: 0.2rem; }
  a:hover { background: var(--bg-secondary); }
  a.active { background: linear-gradient(135deg, #78350f, #d97706); color: white; }
  .count { margin-left: auto; min-width: 19px; height: 19px; padding: 0 0.3rem; border-radius: 999px; background: #dc2626; color: white; font-size: 0.68rem; display: inline-flex; align-items: center; justify-content: center; }
  .label { font-size: 0.64rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); padding: 0.7rem 0.75rem 0.3rem; }
  .group:first-child .label { padding-top: 0; }
  @media (max-width: 860px) { .group { display: flex; align-items: center; gap: 0.2rem; } .label { padding: 0 0.4rem; } }
  @media (max-width: 860px) { width: auto; height: auto; position: static; display: flex; overflow-x: auto; border-right: none; border-bottom: 1.5px solid var(--border); padding: 0.4rem; a { margin: 0; white-space: nowrap; } }
`;
const Main = styled.main`flex: 1; min-width: 0; padding: 1.2rem; display: flex; flex-direction: column; gap: 0.8rem;`;

// Élan Admin: the member app's admin tools, then everything for live classes.
const NAV = [
  { group: 'App', items: [
    ['/', '📊', 'Overview'], ['/users', '👥', 'Users'], ['/student-chat', '🎓', 'Student Chat'], ['/access', '✅', 'Access Approval'], ['/registration', '📝', 'Registration'], ['/absences', '🙋', 'Can’t Make It'], ['/analytics', '📈', 'App Analytics'],
    ['/videos', '🎬', 'Videos'], ['/video-stats', '📉', 'Video Stats'], ['/billing', '💳', 'Billing'], ['/notices', '📌', 'Notices'], ['/popups', '🪟', 'Popups'], ['/notifications', '🔔', 'Notifications'], ['/data', '🗄️', 'Data'],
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

  const broadcasting = ['live', 'reconnecting'].includes(state.phase);
  const onAir = Boolean(liveSession);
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
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{profile?.name}</span>
        <Btn $sm onClick={toggleTheme} aria-label="Toggle dark mode">{isDark ? '☀️' : '🌙'}</Btn>
        <Btn as="a" $sm href={MEMBER_SITE_URL} target="_blank" rel="noreferrer">Member app ↗</Btn>
        <Btn $sm onClick={() => { if (!broadcasting || confirm('You are broadcasting. Signing out will stop the camera. Continue?')) signOut(auth); }}>Sign out</Btn>
      </Top>
      <Body>
        <Side aria-label="Élan Admin">
          {NAV.filter(g => !g.live || liveAccess).map(g => (
            <div key={g.group} className="group">
              <div className="label">{g.group}</div>
              {g.items.filter(([to]) => to !== '/student-chat' || chat.isTeacher).map(([to, icon, label]) => (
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
          {alerts.map(a => <Banner key={a.id} $tone={a.tone} role="alert">{a.text}</Banner>)}
          {children}
        </Main>
      </Body>
    </Shell>
  );
}
