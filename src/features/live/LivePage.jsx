import { useState } from 'react';
import { Link } from 'react-router-dom';
import { adminUrl } from '../../lib/adminSite';
import styled, { keyframes } from 'styled-components';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useNow } from '../../hooks/useNow';
import { pickUpcoming } from '../../utils/countdown';
import { isAdminProfile } from '../../utils/videoVisibility';
import Countdown from '../../components/Countdown';
import WatchTabs from '../../components/WatchTabs';
import { Skeleton } from '../../components/ui';
import { useLive } from './liveContext';
import { useClassFeeds, useInstructors, useOwnDoc } from './hooks';
import Player from './Player';
import { AnnouncementBanner, ClassInfo, EndingSoon, PinnedMessage, SegmentTimer } from './Info';
import { FloatingReactions, InteractionTabs, ReactionBar } from './Interaction';
import { AccessibilityModal, CastModal, DiagnosticsModal } from './Support';
import { ContrastStyles, TheaterStyles } from './pageStyles';
import EndScreen from './EndScreen';

const pulse = keyframes`0%, 100% { opacity: 1; } 50% { opacity: 0.4; }`;
const Page = styled.div`padding: ${p => (p.$theater ? '0.5rem' : '1.25rem')}; max-width: ${p => (p.$theater ? '1100px' : '760px')}; margin: 0 auto; display: flex; flex-direction: column; gap: 0.9rem;`;
const Head = styled.div`display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0; }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.3rem 1.25rem; box-shadow: 0 2px 10px var(--shadow); text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.65rem;
  h2 { font-family: Georgia, serif; color: var(--brown-dark); font-size: 1.2rem; margin: 0; } p { margin: 0; color: var(--text-muted); font-size: 0.9rem; line-height: 1.5; max-width: 440px; } .icon { font-size: 2.3rem; } .when { font-size: 0.85rem; color: var(--text-secondary); font-weight: 600; } a { color: var(--amber); font-weight: 600; }`;
const LiveBadge = styled.span`display: inline-flex; align-items: center; gap: 0.4rem; background: #dc2626; color: white; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.08em; padding: 0.25rem 0.65rem; border-radius: 999px; &::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: white; animation: ${pulse} 1.4s ease-in-out infinite; }`;
const JoinBtn = styled.button`width: min(100%, 320px); border: none; border-radius: 14px; padding: 0.9rem 1.2rem; font-size: 1rem; font-weight: 800; cursor: pointer; color: white; background: linear-gradient(135deg, #78350f, #d97706); box-shadow: 0 6px 16px rgba(120,53,15,0.25); &:disabled { background: var(--border); color: var(--text-muted); box-shadow: none; cursor: not-allowed; opacity: 0.75; }`;
const Small = styled.button`border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-primary); border-radius: 10px; padding: 0.4rem 0.7rem; font-size: 0.8rem; font-weight: 700; cursor: pointer;`;
const Notice = styled.div`background: var(--warning-bg); color: var(--warning); border: 1.5px solid var(--amber); border-radius: 12px; padding: 0.7rem 1rem; font-size: 0.88rem; line-height: 1.45;`;
const Stage = styled.div`position: relative;`;
const Scrim = styled.div`position: fixed; inset: 0; z-index: 400; background: rgba(0,0,0,0.55); display: flex; align-items: center; justify-content: center; padding: 1rem;`;
const Bio = styled.div`background: var(--bg-card); color: var(--text-primary); border-radius: 18px; padding: 1.3rem; max-width: 380px; width: 100%; text-align: center; img { width: 96px; height: 96px; border-radius: 50%; object-fit: cover; } h3 { font-family: Georgia, serif; margin: 0.5rem 0 0.2rem; color: var(--brown-dark); } p { font-size: 0.88rem; color: var(--text-secondary); line-height: 1.5; } button { border: none; background: var(--bg-secondary); color: var(--text-primary); border-radius: 10px; padding: 0.5rem 1rem; cursor: pointer; font-weight: 700; }`;

const PREF_KEY = 'live:page-prefs';
const loadPrefs = () => { try { return { contrast: false, bigText: false, theater: false, ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { return { contrast: false, bigText: false, theater: false }; } };
const formatWhen = (ms) => new Date(ms).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Inside the class: everything the member sees once they've joined. */
function InClass({ profile, upcoming }) {
  const { state, sessionDoc, leave, engine } = useLive();
  const sessionId = state.sessionId;
  const now = useNow(1000);
  const feeds = useClassFeeds(sessionId);
  const instructors = useInstructors();
  const pub = useOwnDoc('liveSettings/public');
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [modal, setModal] = useState(null);                // 'diag' | 'cast' | 'a11y' | 'coach'
  const setPrefs = (p) => { setPrefsState(p); try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* optional */ } };

  const info = state.session;
  const coach = instructors.find(i => i.name === (info?.instructor || sessionDoc?.instructor));
  const captionsText = sessionDoc?.captionsOn ? (feeds.captions[0]?.text || '') : undefined;
  const ended = state.status === 'ended';

  if (ended) return <EndScreen sessionId={sessionId} session={{ ...info, ...sessionDoc }} reason={state.endReason} profile={profile} watchedMs={state.watchedMs} upcoming={upcoming} onDone={() => engine.leave()} />;

  return (
    <>
      {prefs.contrast && <ContrastStyles />}
      {prefs.theater && <TheaterStyles />}
      {pub?.maintenanceNotice && <AnnouncementBanner maintenance={pub.maintenanceNotice} />}
      <AnnouncementBanner announcement={sessionDoc?.announcement} />
      <Stage>
        <Player theater={prefs.theater} onTheater={() => setPrefs({ ...prefs, theater: !prefs.theater })} onDiagnostics={() => setModal('diag')} onCast={() => setModal('cast')} captionsText={captionsText} bigText={prefs.bigText} />
        <FloatingReactions reactions={feeds.reactions} now={now} />
      </Stage>
      {state.status === 'error' && <Notice role="alert">{state.error} {state.errorCode === 'credits' && <Link to="/billing" style={{ fontWeight: 700, color: 'var(--amber)', marginRight: '0.5rem' }}>Buy sessions</Link>}<Small type="button" onClick={() => engine.reconnect()}>Try again</Small></Notice>}
      <EndingSoon doc={sessionDoc} now={now} />
      <SegmentTimer doc={sessionDoc} now={now} />
      <PinnedMessage pinned={sessionDoc?.pinned} />
      <ReactionBar sessionId={sessionId} profile={profile} />
      <ClassInfo info={info} doc={sessionDoc} now={now} viewers={state.viewers} onInstructor={() => setModal('coach')}
        actions={<div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}><Small type="button" aria-label="Accessibility options" onClick={() => setModal('a11y')}>Aa</Small><Small type="button" style={{ borderColor: '#dc2626', color: '#dc2626' }} onClick={() => leave()}>Leave</Small></div>} />
      <InteractionTabs sessionId={sessionId} profile={profile} sessionDoc={sessionDoc} feeds={feeds} sessionTitle={info?.title} bigText={prefs.bigText} />

      {modal === 'diag' && <DiagnosticsModal onClose={() => setModal(null)} sessionId={sessionId} profile={profile} />}
      {modal === 'cast' && <CastModal onClose={() => setModal(null)} />}
      {modal === 'a11y' && <AccessibilityModal onClose={() => setModal(null)} prefs={prefs} setPrefs={setPrefs} />}
      {modal === 'coach' && (
        <Scrim onClick={() => setModal(null)}>
          <Bio role="dialog" aria-modal="true" aria-label="Instructor" onClick={e => e.stopPropagation()}>
            {coach?.photoURL && <img src={coach.photoURL} alt="" />}
            <h3>{info?.instructor || sessionDoc?.instructor}</h3>
            {coach?.specialties && <p><b>{coach.specialties}</b></p>}
            <p>{coach?.bio || 'Your Élan instructor.'}</p>
            <button type="button" onClick={() => setModal(null)}>Close</button>
          </Bio>
        </Scrim>
      )}
      {prefs.theater && <Notice style={{ textAlign: 'center' }}>Theater mode is on. <Small type="button" onClick={() => setPrefs({ ...prefs, theater: false })}>Show the menus</Small></Notice>}
    </>
  );
}

export default function LivePage({ userProfile }) {
  const live = useLive();
  const { live: liveSession, scheduledList, loading } = useLiveSession({ profile: userProfile });
  const now = useNow(1000, !loading);
  const pub = useOwnDoc(userProfile?.uid ? 'liveSettings/public' : null);
  const [joining, setJoining] = useState(false);
  const upcoming = pickUpcoming(scheduledList, now);
  const session = liveSession || upcoming;
  const prefs = loadPrefs();
  const inClass = Boolean(live.state.sessionId) && live.state.status !== 'idle';
  const admin = isAdminProfile(userProfile);

  const startsAt = session?.status === 'scheduled' ? session.scheduledFor : null;
  const countingDown = Boolean(startsAt && now < startsAt);

  async function join() {
    if (!session || joining) return;
    setJoining(true);
    await live.join(session.id);
    setJoining(false);
  }

  let body;
  if (inClass) {
    body = <InClass profile={userProfile} upcoming={upcoming && upcoming.id !== live.state.sessionId ? upcoming : null} />;
  } else if (loading) {
    body = <><Skeleton $h="0" style={{ paddingTop: '56.25%', borderRadius: 14 }} /><Skeleton $w="55%" $h="1.2rem" /></>;
  } else if (session) {
    body = (
      <Card>
        <span className="icon">{liveSession ? '🔴' : '📅'}</span>
        {liveSession && <LiveBadge>LIVE NOW</LiveBadge>}
        <h2>{session.title}</h2>
        {session.instructor && <p>with {session.instructor}{session.category ? ` · ${session.category}` : ''}</p>}
        {startsAt && <div className="when">{formatWhen(startsAt)}</div>}
        {countingDown && <><p>Class starts in</p><Countdown to={startsAt} now={now} /></>}
        {startsAt && !countingDown && !liveSession && <p>Starting any moment…</p>}
        {session.description && <p style={{ whiteSpace: 'pre-wrap' }}>{session.description}</p>}
        <JoinBtn type="button" disabled={countingDown || joining} onClick={join}>
          {joining ? 'Joining…' : liveSession ? 'Join class' : countingDown ? 'Join (opens when the countdown ends)' : 'Join waiting room'}
        </JoinBtn>
        {countingDown && <p>The Join button turns on automatically when the countdown reaches zero.</p>}
      </Card>
    );
  } else {
    body = (
      <Card>
        <span className="icon">🎥</span>
        <h2>No live class right now</h2>
        <p>When a live class is scheduled or starts, it will show up here.{admin && <> <a href={adminUrl('/live/classes')} target="_blank" rel="noreferrer">Open Élan Admin → Live</a> to schedule one.</>}</p>
        <p><Link to="/videos">Browse recorded classes</Link></p>
      </Card>
    );
  }

  return (
    <Page className="live-page" $theater={inClass && prefs.theater}>
      {!inClass && <WatchTabs tab="live" isLive={Boolean(liveSession)} />}
      <Head><h1>Élan Live</h1></Head>
      {!inClass && pub?.maintenanceNotice && <AnnouncementBanner maintenance={pub.maintenanceNotice} />}
      {body}
    </Page>
  );
}
