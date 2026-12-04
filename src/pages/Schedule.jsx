import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import { INSTRUCTOR_NAME, REASONS, cancelAbsence, eventKey, reasonOf, sendAbsences, useMyAbsences } from '../lib/absences';
import { CALENDAR_ID, fetchUpcomingClasses } from '../lib/calendarFeed';
import { Skeleton } from '../components/ui';
import { useTheme } from '../hooks/useTheme';

const rise = keyframes`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; }`;

const Page = styled.div`padding: 1.25rem; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem;`;
const Header = styled.div`h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.2rem; } p { font-size: 0.85rem; color: var(--text-muted); margin: 0; }`;

const Hero = styled.div`
  position: relative; overflow: hidden; border-radius: 18px; padding: 1.15rem 1.2rem;
  background: linear-gradient(135deg, #78350f 0%, #d97706 100%); color: white;
  box-shadow: 0 6px 20px var(--shadow); animation: ${rise} 0.3s ease-out;
  display: flex; align-items: center; gap: 1rem;

  .icon { font-size: 2.2rem; flex-shrink: 0; }
  .label { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.85; margin: 0 0 0.15rem; }
  .day { font-family: Georgia, serif; font-size: 1.3rem; font-weight: 700; margin: 0; line-height: 1.2; }
  .time { font-size: 0.9rem; opacity: 0.92; margin: 0.15rem 0 0; }
  .when {
    display: inline-block; margin-top: 0.5rem; font-size: 0.72rem; font-weight: 700;
    background: rgba(255, 255, 255, 0.2); border-radius: 999px; padding: 0.15rem 0.65rem;
  }
`;
const HeroSkeleton = styled.div`
  border-radius: 18px; padding: 1.15rem 1.2rem; display: flex; align-items: center; gap: 1rem;
  background: var(--bg-card); border: 1.5px solid var(--border);
  .lines { flex: 1; display: flex; flex-direction: column; gap: 0.55rem; }
`;

const Card = styled.section`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px;
  box-shadow: 0 2px 10px var(--shadow); overflow: hidden; animation: ${rise} 0.3s ease-out;
`;
const CardHead = styled.div`
  padding: 0.85rem 1.1rem 0.6rem; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
  h2 { font-family: Georgia, serif; font-size: 1rem; color: var(--brown-dark); margin: 0; }
  small { font-size: 0.72rem; color: var(--text-muted); }
`;
const CardBody = styled.div`padding: 0 1.1rem 1.1rem;`;

const UpRow = styled.div`
  display: flex; align-items: center; gap: 0.85rem; padding: 0.6rem 1.1rem; border-top: 1px solid var(--border);
  .chip {
    width: 46px; flex-shrink: 0; text-align: center; border-radius: 10px; padding: 0.3rem 0;
    background: var(--bg-secondary); border: 1px solid var(--border);
    .m { font-size: 0.6rem; font-weight: 700; text-transform: uppercase; color: var(--amber); letter-spacing: 0.06em; }
    .d { font-family: Georgia, serif; font-size: 1.15rem; font-weight: 700; color: var(--text-primary); line-height: 1.1; }
  }
  .info { min-width: 0; .t { font-size: 0.9rem; font-weight: 600; color: var(--text-primary); } .s { font-size: 0.78rem; color: var(--text-muted); } }
`;
const UpSkeleton = styled(UpRow)`.info { flex: 1; display: flex; flex-direction: column; gap: 0.4rem; }`;
const Empty = styled.p`padding: 0.4rem 1.1rem 1.1rem; font-size: 0.85rem; color: var(--text-muted); margin: 0;`;

const BtnRow = styled.div`display: flex; flex-wrap: wrap; gap: 0.5rem;`;
const ActionBtn = styled.a`
  display: inline-flex; align-items: center; gap: 0.4rem; border-radius: 10px; padding: 0.55rem 0.9rem;
  font-size: 0.82rem; font-weight: 600; cursor: pointer; text-decoration: none; border: 1.5px solid var(--border);
  background: ${p => (p.$primary ? 'linear-gradient(135deg, #78350f, #d97706)' : 'var(--bg-secondary)')};
  color: ${p => (p.$primary ? 'white' : 'var(--text-primary)')};
  border-color: ${p => (p.$primary ? 'transparent' : 'var(--border)')};
  transition: transform 0.1s, opacity 0.15s; font-family: inherit;
  &:hover { opacity: 0.9; } &:active { transform: scale(0.97); }
`;

// "Can't make it?"
const Miss = styled(Card)`
  .intro { padding: 0 1.1rem 0.6rem; font-size: 0.85rem; color: var(--text-secondary); margin: 0; line-height: 1.45; }
  .list { display: flex; flex-direction: column; }
  .form { padding: 0.8rem 1.1rem 1.1rem; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.7rem; }
  .lbl { font-size: 0.78rem; font-weight: 700; color: var(--text-primary); }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  textarea { width: 100%; box-sizing: border-box; min-height: 64px; resize: vertical; padding: 0.55rem 0.7rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); font: inherit; font-size: 0.88rem; }
  textarea:focus { outline: none; border-color: var(--amber); }
  .count { font-size: 0.7rem; color: var(--text-muted); text-align: right; margin-top: -0.4rem; }
  .done { margin: 0 1.1rem 1.1rem; padding: 0.75rem 0.9rem; border-radius: 12px; background: var(--success-bg, #ecfdf5); color: var(--success, #047857); font-size: 0.85rem; line-height: 1.45; }
  .done a { color: inherit; font-weight: 700; }
  .more { border: none; background: none; color: var(--amber); font-weight: 700; font-size: 0.8rem; padding: 0.6rem 1.1rem; cursor: pointer; text-align: left; }
`;
const Pick = styled.label`
  display: flex; align-items: center; gap: 0.75rem; padding: 0.55rem 1.1rem; border-top: 1px solid var(--border); cursor: ${p => (p.$off ? 'default' : 'pointer')};
  background: ${p => (p.$on ? 'var(--warning-bg)' : 'transparent')}; transition: background 0.15s;
  input { width: 18px; height: 18px; accent-color: #d97706; flex-shrink: 0; margin: 0; }
  .chip { width: 42px; flex-shrink: 0; text-align: center; border-radius: 9px; padding: 0.22rem 0; background: var(--bg-secondary); border: 1px solid var(--border);
    .m { font-size: 0.56rem; font-weight: 700; text-transform: uppercase; color: var(--amber); letter-spacing: 0.06em; } .d { font-family: Georgia, serif; font-size: 1rem; font-weight: 700; color: var(--text-primary); line-height: 1.1; } }
  .info { flex: 1; min-width: 0; .t { font-size: 0.88rem; font-weight: 600; color: var(--text-primary); } .s { font-size: 0.75rem; color: var(--text-muted); } }
  .told { font-size: 0.72rem; color: var(--success, #047857); font-weight: 700; display: block; margin-top: 0.1rem; }
  .undo { border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.25rem 0.6rem; font-size: 0.72rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
`;
const Chip = styled.button`border: 1.5px solid ${p => (p.$on ? 'var(--amber)' : 'var(--border)')}; background: ${p => (p.$on ? 'var(--warning-bg)' : 'var(--bg-card)')}; color: var(--text-primary);
  border-radius: 999px; padding: 0.35rem 0.7rem; font-size: 0.8rem; font-weight: 600; cursor: pointer;`;
const SendBtn = styled.button`border: none; border-radius: 12px; padding: 0.75rem 1rem; font-size: 0.92rem; font-weight: 700; cursor: pointer; color: white;
  background: linear-gradient(135deg, #78350f, #d97706); &:disabled { opacity: 0.5; cursor: not-allowed; }`;
const HeroBtn = styled.button`margin-top: 0.55rem; margin-left: 0.4rem; border: 1.5px solid rgba(255,255,255,0.6); background: transparent; color: white; border-radius: 999px; padding: 0.15rem 0.65rem; font-size: 0.72rem; font-weight: 700; cursor: pointer;`;

const Note = styled.p`font-size: 0.78rem; margin: 0.7rem 0 0; color: ${p => (p.$error ? 'var(--error)' : 'var(--text-muted)')};`;

const EmbedWrap = styled.div`
  position: relative; height: 560px; background: var(--bg-secondary);
  iframe { width: 100%; height: 100%; border: none; display: block; opacity: ${p => (p.$ready ? 1 : 0)}; transition: opacity 0.3s; ${p => (p.$dark ? 'filter: invert(0.92) hue-rotate(180deg);' : '')} }
  .skel { position: absolute; inset: 0; padding: 1rem; display: flex; flex-direction: column; gap: 0.6rem; opacity: ${p => (p.$ready ? 0 : 1)}; pointer-events: none; transition: opacity 0.3s; }
  .grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.4rem; flex: 1; }
`;

const TZ_DEFAULT = 'America/Phoenix';
const ENC_ID = encodeURIComponent(CALENDAR_ID);
const GOOGLE_ADD_URL = `https://calendar.google.com/calendar/r?cid=${ENC_ID}`;
const ICS_URL = `https://calendar.google.com/calendar/ical/${ENC_ID}/public/basic.ics`;
const WEBCAL_URL = ICS_URL.replace('https://', 'webcal://');

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

function parts(date, timeZone) {
  const get = (opts) => new Intl.DateTimeFormat('en-US', { timeZone, ...opts }).format(date);
  return {
    weekday: get({ weekday: 'long' }),
    month: get({ month: 'long' }),
    monthShort: get({ month: 'short' }),
    day: Number(get({ day: 'numeric' })),
    time: get({ hour: 'numeric', minute: '2-digit' }),
  };
}

function relative(date) {
  const mins = Math.round((date.getTime() - Date.now()) / 60000);
  if (mins <= 0) return 'Happening now';
  if (mins < 60) return `In ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `In ${hrs} hr${hrs === 1 ? '' : 's'}`;
  const days = Math.round(mins / 1440);
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

function CantMakeIt({ userProfile, classes, timeZone, preselect, cardRef }) {
  const mine = useMyAbsences(userProfile?.uid);
  const [picked, setPicked] = useState(() => new Set());
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  // "Can't make it?" on the Next class card picks that class here.
  useEffect(() => {
    if (!preselect) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPicked(new Set([preselect.id])); setSent(null);
  }, [preselect]);

  if (!userProfile?.uid || !classes?.length) return null;
  const list = showAll ? classes : classes.slice(0, 6);
  const told = (c) => mine?.[eventKey(c.id)];
  const chosen = classes.filter(c => picked.has(c.id) && !told(c));
  const toggle = (c) => setPicked(p => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; });

  async function send() {
    if (!chosen.length || !reason) return;
    setBusy(true); setError('');
    try {
      await sendAbsences(userProfile, chosen, { reason, note });
      setSent(chosen.length); setPicked(new Set()); setReason(''); setNote('');
    } catch (err) {
      console.error(err);
      setError('That didn’t send. Check your connection and try again.');
    }
    setBusy(false);
  }
  async function undo(a) {
    if (!window.confirm(`Tell ${INSTRUCTOR_NAME} you can make it after all? This removes your note.`)) return;
    try { await cancelAbsence(a.id); } catch { setError('Couldn’t update that. Try again.'); }
  }

  return (
    <Miss ref={cardRef} id="cant-make-it">
      <CardHead><h2>Can’t make it?</h2><small>Only {INSTRUCTOR_NAME} sees this</small></CardHead>
      <p className="intro">Tick the classes you’ll miss and press the button — {INSTRUCTOR_NAME} gets a notification right away.</p>
      <div className="list">
        {list.map(c => {
          const p = parts(new Date(c.start.dateTime), timeZone);
          const a = told(c);
          return (
            <Pick key={c.id} $on={picked.has(c.id) && !a} $off={Boolean(a)}>
              {a ? <span style={{ width: 18, textAlign: 'center' }} aria-hidden="true">✅</span>
                : <input type="checkbox" checked={picked.has(c.id)} onChange={() => { toggle(c); setSent(null); }} aria-label={`${c.summary}, ${p.weekday} ${p.time}`} />}
              <div className="chip"><div className="m">{p.monthShort}</div><div className="d">{p.day}</div></div>
              <div className="info">
                <div className="t">{c.summary}</div>
                <div className="s">{p.weekday} · {p.time}</div>
                {a && <span className="told">{INSTRUCTOR_NAME} knows you can’t make it · {reasonOf(a.reason).icon} {reasonOf(a.reason).label}{a.seenAt ? ' · Seen ✓' : ''}</span>}
              </div>
              {a && <button type="button" className="undo" onClick={e => { e.preventDefault(); undo(a); }}>I can make it</button>}
            </Pick>
          );
        })}
        {classes.length > 6 && <button type="button" className="more" onClick={() => setShowAll(v => !v)}>{showAll ? 'Show fewer' : `Show more classes (${classes.length - 6})`}</button>}
      </div>
      {chosen.length > 0 && (
        <div className="form">
          <div>
            <div className="lbl" style={{ marginBottom: '0.4rem' }}>What’s up?</div>
            <div className="chips" role="radiogroup" aria-label="Reason">
              {REASONS.map(r => <Chip key={r.id} type="button" role="radio" aria-checked={reason === r.id} $on={reason === r.id} onClick={() => setReason(r.id)}>{r.icon} {r.label}</Chip>)}
            </div>
          </div>
          <div>
            <label className="lbl" htmlFor="miss-note">Anything {INSTRUCTOR_NAME} should know? <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(optional)</span></label>
            <textarea id="miss-note" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="e.g. Back next week!" style={{ marginTop: '0.35rem' }} />
            <div className="count">{note.length}/300</div>
          </div>
          <SendBtn type="button" onClick={send} disabled={busy || !reason}>
            {busy ? 'Sending…' : `Can’t make it — let ${INSTRUCTOR_NAME} know${chosen.length > 1 ? ` (${chosen.length} classes)` : ''}`}
          </SendBtn>
          {!reason && <Note style={{ margin: 0 }}>Pick a reason first.</Note>}
        </div>
      )}
      {error && <Note $error style={{ margin: '0 1.1rem 1rem' }}>{error}</Note>}
      {sent && (
        <div className="done" role="status">
          ✓ Sent — {INSTRUCTOR_NAME} knows you’ll miss {sent === 1 ? 'that class' : `those ${sent} classes`}. Thanks for the heads-up!
          <br />Missed a live class? Recordings show up in <Link to="/videos">Videos</Link>.
        </div>
      )}
    </Miss>
  );
}

export default function Schedule({ userProfile }) {
  const { isDark } = useTheme();
  const [classes, setClasses] = useState(null); // null = loading
  const [timeZone, setTimeZone] = useState(TZ_DEFAULT);
  const [feedFailed, setFeedFailed] = useState(false);
  const [embedReady, setEmbedReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preselect, setPreselect] = useState(null);
  const missRef = useRef(null);
  const myAbsences = useMyAbsences(userProfile?.uid);

  useEffect(() => {
    let cancelled = false;
    fetchUpcomingClasses({ limit: 20 }).then(({ upcoming, timeZone: tz, failed }) => {
      if (cancelled) return;
      setClasses(upcoming);
      setFeedFailed(failed);
      if (tz) setTimeZone(tz);
    });
    return () => { cancelled = true; };
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(ICS_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this calendar link:', ICS_URL);
    }
  }

  const next = classes?.[0];
  const nextStart = next ? new Date(next.start.dateTime) : null;
  const nextParts = nextStart ? parts(nextStart, timeZone) : null;
  const later = (classes || []).slice(1, 5);

  const embedSrc = `https://calendar.google.com/calendar/embed?src=${ENC_ID}&ctz=${encodeURIComponent(timeZone)}&showTitle=0&showNav=1&showDate=1&showPrint=0&showTabs=0&showCalendars=0&showTz=0&bgcolor=%23fdf6ec&color=%23d97706`;

  return (
    <Page>
      <Header>
        <h1>Calendar</h1>
        <p>Class times are shown in studio time ({timeZone.split('/').pop().replace('_', ' ')}).</p>
      </Header>

      {classes === null ? (
        <HeroSkeleton aria-hidden="true">
          <Skeleton $w="44px" $h="44px" $r="12px" />
          <div className="lines">
            <Skeleton $w="30%" $h="0.65rem" />
            <Skeleton $w="75%" $h="1.3rem" />
            <Skeleton $w="40%" $h="0.8rem" />
          </div>
        </HeroSkeleton>
      ) : next ? (
        <Hero>
          <span className="icon">🩰</span>
          <div>
            <p className="label">Next class</p>
            <p className="day">{nextParts.weekday}, {nextParts.month} {ordinal(nextParts.day)}</p>
            <p className="time">{next.summary} · {nextParts.time}</p>
            <span className="when">{myAbsences?.[eventKey(next.id)] ? `✓ ${INSTRUCTOR_NAME} knows you can’t make it` : relative(nextStart)}</span>
            {userProfile?.uid && !myAbsences?.[eventKey(next.id)] && (
              <HeroBtn type="button" onClick={() => { setPreselect({ id: next.id, at: Date.now() }); setTimeout(() => missRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}>Can’t make it?</HeroBtn>
            )}
          </div>
        </Hero>
      ) : (
        <Hero as="div">
          <span className="icon">🩰</span>
          <div>
            <p className="label">Next class</p>
            <p className="day">{feedFailed ? "Can't load the schedule" : 'Nothing scheduled yet'}</p>
            <p className="time">{feedFailed ? 'Check your connection and try again.' : 'New classes will show up here.'}</p>
          </div>
        </Hero>
      )}

      <CantMakeIt userProfile={userProfile} classes={classes} timeZone={timeZone} preselect={preselect} cardRef={missRef} />

      <Card>
        <CardHead><h2>Coming up</h2></CardHead>
        {classes === null ? (
          [0, 1, 2].map(i => (
            <UpSkeleton key={i} aria-hidden="true">
              <Skeleton $w="46px" $h="48px" $r="10px" />
              <div className="info"><Skeleton $w="60%" $h="0.9rem" /><Skeleton $w="35%" $h="0.7rem" /></div>
            </UpSkeleton>
          ))
        ) : later.length === 0 ? (
          <Empty>No other classes on the calendar yet.</Empty>
        ) : (
          later.map(c => {
            const p = parts(new Date(c.start.dateTime), timeZone);
            return (
              <UpRow key={c.id}>
                <div className="chip"><div className="m">{p.monthShort}</div><div className="d">{p.day}</div></div>
                <div className="info"><div className="t">{c.summary}</div><div className="s">{p.weekday} · {p.time}</div></div>
              </UpRow>
            );
          })
        )}
      </Card>

      <Card>
        <CardHead><h2>Add to your calendar</h2></CardHead>
        <CardBody>
          <BtnRow>
            <ActionBtn $primary href={GOOGLE_ADD_URL} target="_blank" rel="noreferrer">📅 Google Calendar</ActionBtn>
            <ActionBtn href={WEBCAL_URL}>🍎 Apple / Outlook</ActionBtn>
            <ActionBtn as="button" type="button" onClick={copyLink}>{copied ? '✓ Copied' : '🔗 Copy link'}</ActionBtn>
          </BtnRow>
          <Note>Subscribe once and every class stays up to date on your phone automatically.</Note>
        </CardBody>
      </Card>

      <Card>
        <CardHead><h2>Full calendar</h2><small>Tap an event for details</small></CardHead>
        <EmbedWrap $ready={embedReady} $dark={isDark}>
          <iframe src={embedSrc} title="Élan Schedule" loading="lazy" onLoad={() => setEmbedReady(true)} />
          <div className="skel" aria-hidden="true">
            <Skeleton $w="40%" $h="1.2rem" />
            <div className="grid">{Array.from({ length: 35 }, (_, i) => <Skeleton key={i} $h="100%" $r="6px" />)}</div>
          </div>
        </EmbedWrap>
      </Card>
    </Page>
  );
}
