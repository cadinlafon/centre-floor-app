import { useEffect, useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { callLive } from '@shared/lib/live';
import { ANNOUNCEMENT_KINDS } from '@shared/features/live/shared/constants.js';
import { formatCompact } from '@shared/utils/countdown.js';
import { formatBytes, formatDuration } from '@shared/features/live/shared/summary.js';
import { useNow } from '@shared/hooks/useNow';
import { useCollection } from '../../hooks/useCollection';
import {
  addCaption, clearAnnouncement, clearTimer, patchSession, pinMessage, postAnnouncement, setCaptionsLive, setEndsAt, setSegment, startTimer,
} from '../../lib/actions';
import { Banner, Btn, BtnRow, Check, ErrorText, Field, Pill, Small, Stat, toMs } from '../../ui';

const SEGMENTS = ['Warm-up', 'Cardio', 'Strength', 'Core', 'Barre', 'Stretch', 'Cool-down'];
const EMERGENCY = [
  'We’re having a technical problem — back in a minute.',
  'The stream may be choppy. We’re working on it.',
  'We’re taking a short break and will resume shortly.',
  'Audio problem — fixing it now.',
];

function Section({ title, children }) {
  return <div style={{ padding: '0.8rem 0', borderTop: '1px solid var(--border)' }}><div style={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>{title}</div>{children}</div>;
}

/** Speech-to-text on this device → live captions for members. Only where the browser supports it. */
function useCaptions(session, enabled) {
  const [supported] = useState(() => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition));
  useEffect(() => {
    if (!enabled || !supported || !session) return undefined;
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Rec();
    rec.continuous = true; rec.interimResults = false; rec.lang = 'en-US';
    let stopped = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) { const text = e.results[i][0].transcript.trim(); if (text) addCaption(session.id, text).catch(() => {}); }
      }
    };
    rec.onend = () => { if (!stopped) { try { rec.start(); } catch { /* already running */ } } };
    try { rec.start(); } catch { /* needs a user gesture on some browsers */ }
    return () => { stopped = true; try { rec.stop(); } catch { /* already stopped */ } };
  }, [enabled, supported, session]);
  return supported;
}

export function ClassControls({ session, broadcasting }) {
  const now = useNow(1000);
  const [title, setTitle] = useState(session.title);
  const [segment, setSeg] = useState(session.segment?.label || '');
  const [timerLabel, setTimerLabel] = useState('Interval');
  const [timerMin, setTimerMin] = useState(1);
  const [timerSec, setTimerSec] = useState(0);
  const [pin, setPin] = useState('');
  const [recError, setRecError] = useState('');
  const [busy, setBusy] = useState(false);
  const recs = useCollection(() => query(collection(db, 'liveRecordings'), where('sessionId', '==', session.id)), [session.id]);
  const activeRec = recs.rows.find(r => r.status === 'recording');
  const captionsSupported = useCaptions(session, Boolean(session.captionsOn) && broadcasting);

  const timer = session.timer;
  const timerLeft = timer ? Math.max(0, toMs(timer.startedAt) + timer.durationSec * 1000 - now) : 0;
  const endsIn = session.endsAt ? session.endsAt - now : null;

  async function recording(action) {
    setRecError(''); setBusy(true);
    try {
      const data = await callLive(action === 'start' ? 'recording-start' : 'recording-stop', action === 'start' ? { sessionId: session.id } : { recordingId: activeRec.id });
      if (data.ok === false) setRecError(data.error);
    } catch (err) { setRecError(err.message); } finally { setBusy(false); }
  }

  return (
    <div>
      <Section title="Class settings">
        <Field><label htmlFor="cc-title">Title</label><input id="cc-title" type="text" value={title} onChange={e => setTitle(e.target.value)} onBlur={() => title.trim() && title !== session.title && patchSession(session.id, { title: title.trim() })} /></Field>
        <Check><input type="checkbox" checked={session.chatEnabled !== false} onChange={e => patchSession(session.id, { chatEnabled: e.target.checked })} />Chat is on</Check>
        <Check><input type="checkbox" checked={session.questionsEnabled !== false} onChange={e => patchSession(session.id, { questionsEnabled: e.target.checked })} />Questions are on</Check>
        <Field style={{ marginTop: '0.5rem' }}><label htmlFor="cc-slow">Slow mode (seconds between messages)</label><input id="cc-slow" type="number" min="0" max="120" value={session.slowModeSec || 0} onChange={e => patchSession(session.id, { slowModeSec: Number(e.target.value) || 0 })} /></Field>
        <Field><label htmlFor="cc-rec">Recording mode</label>
          <select id="cc-rec" value={session.recordingMode || 'manual'} onChange={e => patchSession(session.id, { recordingMode: e.target.value })}>
            <option value="manual">Manual</option><option value="auto">Automatic</option><option value="off">Off</option>
          </select>
        </Field>
      </Section>

      <Section title="Time">
        <Stat><span>On air for</span><span>{session.startedAt ? formatDuration((now - session.startedAt) / 1000) : '—'}</span></Stat>
        <Stat><span>Ends</span><span>{endsIn == null ? 'When you end it' : endsIn > 0 ? `in ${formatCompact(endsIn)}` : 'ending…'}</span></Stat>
        <BtnRow style={{ marginTop: '0.5rem' }}>
          {[5, 10, 15].map(m => <Btn key={m} $sm onClick={() => setEndsAt(session.id, Math.max(now, session.endsAt || now) + m * 60_000)}>＋{m} min</Btn>)}
          {session.endsAt && <Btn $sm onClick={() => setEndsAt(session.id, null)}>Remove auto-end</Btn>}
          {!session.endsAt && <Btn $sm onClick={() => setEndsAt(session.id, now + 45 * 60_000)}>Auto-end in 45 min</Btn>}
        </BtnRow>
      </Section>

      <Section title="Workout segment">
        <BtnRow style={{ marginBottom: '0.5rem' }}>{SEGMENTS.map(s => <Btn key={s} $sm $v={session.segment?.label === s ? 'primary' : undefined} onClick={() => { setSeg(s); setSegment(session.id, s); }}>{s}</Btn>)}</BtnRow>
        <BtnRow><input type="text" aria-label="Segment label" value={segment} onChange={e => setSeg(e.target.value)} placeholder="Custom label…" style={{ flex: 1, minWidth: 0, padding: '0.45rem 0.7rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} /><Btn $sm onClick={() => setSegment(session.id, segment)}>Show</Btn>{session.segment && <Btn $sm onClick={() => { setSeg(''); setSegment(session.id, ''); }}>Clear</Btn>}</BtnRow>
      </Section>

      <Section title="Workout timer (members see it count down)">
        {timer && timerLeft > 0 ? (
          <BtnRow><Pill $tone="info">{timer.label}: {formatDuration(timerLeft / 1000)}</Pill><Btn $sm onClick={() => clearTimer(session.id)}>Stop</Btn></BtnRow>
        ) : (
          <BtnRow>
            <input type="text" aria-label="Timer label" value={timerLabel} onChange={e => setTimerLabel(e.target.value)} style={{ width: 110, padding: '0.4rem 0.6rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
            <input type="number" aria-label="Minutes" min="0" max="60" value={timerMin} onChange={e => setTimerMin(Number(e.target.value) || 0)} style={{ width: 56, padding: '0.4rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} /><Small>min</Small>
            <input type="number" aria-label="Seconds" min="0" max="59" value={timerSec} onChange={e => setTimerSec(Number(e.target.value) || 0)} style={{ width: 56, padding: '0.4rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} /><Small>sec</Small>
            <Btn $sm $v="primary" onClick={() => startTimer(session.id, { label: timerLabel, durationSec: timerMin * 60 + timerSec })}>Start</Btn>
          </BtnRow>
        )}
      </Section>

      <Section title="Pinned message">
        {session.pinned && <Banner $tone="info" style={{ marginBottom: '0.5rem' }}>📌 {session.pinned.text} <Btn $sm style={{ marginLeft: '0.5rem' }} onClick={() => pinMessage(session.id, '')}>Unpin</Btn></Banner>}
        <BtnRow><input type="text" aria-label="Pinned message" value={pin} onChange={e => setPin(e.target.value)} maxLength={300} placeholder="Pin something for everyone (e.g. “Grab a mat and water”)" style={{ flex: 1, minWidth: 0, padding: '0.45rem 0.7rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)' }} /><Btn $sm onClick={() => { pinMessage(session.id, pin, 'Instructor'); setPin(''); }} disabled={!pin.trim()}>Pin</Btn></BtnRow>
      </Section>

      <Section title="Recording">
        {activeRec ? <BtnRow><Pill $tone="live" $dot>RECORDING</Pill><Btn $sm onClick={() => recording('stop')} disabled={busy}>■ Stop recording</Btn></BtnRow>
          : <BtnRow><Btn $sm $v="danger" onClick={() => recording('start')} disabled={busy || !broadcasting}>● Start recording</Btn>{!broadcasting && <Small>Start the camera first.</Small>}</BtnRow>}
        {recError && <ErrorText role="alert">{recError}</ErrorText>}
        {recs.rows.filter(r => r.status !== 'recording').map(r => <Small key={r.id} style={{ display: 'block', marginTop: '0.3rem' }}>⏺ {r.status}{r.sizeBytes ? ` · ${formatBytes(r.sizeBytes)}` : ''}{r.durationSec ? ` · ${formatDuration(r.durationSec)}` : ''}</Small>)}
        <Small style={{ display: 'block', marginTop: '0.4rem' }}>Finished recordings appear under Recordings for you to review before publishing.</Small>
      </Section>

      <Section title="Live captions (experimental)">
        <Check><input type="checkbox" checked={Boolean(session.captionsOn)} onChange={e => setCaptionsLive(session.id, e.target.checked)} disabled={!captionsSupported} />Turn speech into captions for members</Check>
        <Small>{captionsSupported ? 'Uses this device’s speech recognition while you broadcast. Accuracy varies.' : 'This browser doesn’t offer speech recognition, so captions aren’t available here.'}</Small>
      </Section>
    </div>
  );
}

export function AnnouncePanel({ session, profile }) {
  const [kind, setKind] = useState('info');
  const [text, setText] = useState('');
  const a = session.announcement;
  const post = (t, k) => postAnnouncement(session.id, { text: t, kind: k }, profile?.name);
  return (
    <div>
      {a ? <Banner $tone={a.kind === 'emergency' ? 'bad' : 'warn'} style={{ marginBottom: '0.8rem' }}>Showing to members: <strong>{ANNOUNCEMENT_KINDS[a.kind]?.label}</strong> — {a.text} <Btn $sm style={{ marginLeft: '0.5rem' }} onClick={() => clearAnnouncement(session.id)}>Clear</Btn></Banner>
        : <Small style={{ display: 'block', marginBottom: '0.8rem' }}>Nothing is being announced right now.</Small>}
      <Field><label htmlFor="an-text">Message to everyone watching</label><textarea id="an-text" value={text} maxLength={240} onChange={e => setText(e.target.value)} placeholder="Appears as a banner over the video" /></Field>
      <Field><label htmlFor="an-kind">Style</label><select id="an-kind" value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(ANNOUNCEMENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
      <BtnRow><Btn $v="primary" disabled={!text.trim()} onClick={() => { post(text.trim(), kind); setText(''); }}>Send announcement</Btn></BtnRow>
      <div style={{ marginTop: '1.2rem', paddingTop: '0.8rem', borderTop: '1px solid var(--border)' }}>
        <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.5rem', color: '#dc2626' }}>🚨 Emergency notices — one tap</div>
        <BtnRow style={{ flexDirection: 'column', alignItems: 'stretch' }}>{EMERGENCY.map(m => <Btn key={m} $sm onClick={() => post(m, 'emergency')} style={{ justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left' }}>{m}</Btn>)}</BtnRow>
      </div>
    </div>
  );
}
