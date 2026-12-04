import { useState } from 'react';
import { CATEGORIES } from '@shared/features/live/shared/constants.js';
import { AUDIENCE_OPTIONS, TEACHERS } from '@shared/utils/videoVisibility.js';
import { useLiveAdmin } from '../context/contexts';
import { Btn, BtnRow, Check, ErrorText, Field, Grid } from '../ui';

const toLocalInput = (ms) => {
  if (!ms) return '';
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

/**
 * Create or edit a class. `mode`: 'create' shows "Go live now / Schedule"; 'edit' shows "Save".
 * onSubmit(values, action) where action is 'live' | 'schedule' | 'save'.
 */
export default function ClassForm({ initial = {}, mode = 'create', onSubmit, onCancel, busy }) {
  const { instructors } = useLiveAdmin();
  const names = instructors.length ? instructors.map(i => i.name) : TEACHERS;
  const [v, setV] = useState(() => ({
    title: '', instructor: names[0] || '', category: '', description: '', visibleTo: ['all'],
    durationMin: 45, autoEnd: false, recordingMode: 'auto', chatEnabled: true, questionsEnabled: true, slowModeSec: 0,
    ...initial, scheduledFor: toLocalInput(initial.scheduledFor),
  }));
  const [error, setError] = useState('');
  const set = (patch) => setV(prev => ({ ...prev, ...patch }));
  const toggleAudience = (value) => set({ visibleTo: v.visibleTo.includes(value) ? v.visibleTo.filter(x => x !== value) : [...v.visibleTo, value] });

  function submit(action) {
    if (!v.title.trim()) return setError('Give the class a title.');
    if (!v.visibleTo.length) return setError('Choose who can watch.');
    if (action === 'schedule' && !v.scheduledFor) return setError('Pick the date and time to schedule it.');
    if (action === 'schedule' && Number.isNaN(new Date(v.scheduledFor).getTime())) return setError('That date and time isn’t valid.');
    setError('');
    const inst = instructors.find(i => i.name === v.instructor);
    onSubmit({ ...v, instructorId: inst?.id || null }, action);
  }

  return (
    <div>
      <Grid $cols="repeat(auto-fit, minmax(260px, 1fr))">
        <div>
          <Field><label htmlFor="cf-title">Title</label><input id="cf-title" type="text" value={v.title} onChange={e => set({ title: e.target.value })} placeholder="e.g. Saturday Morning Barre" /></Field>
          <Field><label htmlFor="cf-inst">Instructor</label>
            <select id="cf-inst" value={v.instructor} onChange={e => set({ instructor: e.target.value })}>{names.map(n => <option key={n}>{n}</option>)}</select>
            {!instructors.length && <small>Add instructors under Settings to give each a profile members can open.</small>}
          </Field>
          <Field><label htmlFor="cf-cat">Category</label>
            <select id="cf-cat" value={v.category} onChange={e => set({ category: e.target.value })}><option value="">—</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
          </Field>
          <Field><label htmlFor="cf-desc">Description</label><textarea id="cf-desc" value={v.description} onChange={e => set({ description: e.target.value })} placeholder="What to bring, what to expect…" /></Field>
        </div>
        <div>
          <Field><span className="l">Who can watch</span>
            {AUDIENCE_OPTIONS.map(o => <Check key={o.value}><input type="checkbox" checked={v.visibleTo.includes(o.value)} onChange={() => toggleAudience(o.value)} />{o.label}</Check>)}
            <small>“Everyone” means every approved member. Pick groups to restrict it to members-only classes.</small>
          </Field>
          <Field><label htmlFor="cf-when">Scheduled start {mode === 'create' && '(optional)'}</label><input id="cf-when" type="datetime-local" value={v.scheduledFor} onChange={e => set({ scheduledFor: e.target.value })} /></Field>
          <Field><label htmlFor="cf-dur">Length (minutes)</label><input id="cf-dur" type="number" min="5" max="240" value={v.durationMin} onChange={e => set({ durationMin: e.target.value })} />
            <Check><input type="checkbox" checked={v.autoEnd} onChange={e => set({ autoEnd: e.target.checked })} />End the class automatically after this length</Check>
          </Field>
          <Field><label htmlFor="cf-rec">Recording</label>
            <select id="cf-rec" value={v.recordingMode} onChange={e => set({ recordingMode: e.target.value })}>
              <option value="manual">Manual — I’ll press Record</option><option value="auto">Automatic — record as soon as the video starts</option><option value="off">Don’t record</option>
            </select>
          </Field>
          <Check><input type="checkbox" checked={v.chatEnabled} onChange={e => set({ chatEnabled: e.target.checked })} />Allow chat</Check>
          <Check><input type="checkbox" checked={v.questionsEnabled} onChange={e => set({ questionsEnabled: e.target.checked })} />Allow questions</Check>
          <Field style={{ marginTop: '0.6rem' }}><label htmlFor="cf-slow">Slow mode (seconds between messages)</label><input id="cf-slow" type="number" min="0" max="120" value={v.slowModeSec} onChange={e => set({ slowModeSec: e.target.value })} /></Field>
        </div>
      </Grid>
      {error && <ErrorText role="alert">{error}</ErrorText>}
      <BtnRow style={{ marginTop: '0.8rem' }}>
        {mode === 'create' ? (
          <>
            <Btn $v="danger" disabled={busy} onClick={() => submit('live')}>🔴 Go live now</Btn>
            <Btn disabled={busy} onClick={() => submit('schedule')}>🗓 Schedule class</Btn>
          </>
        ) : <Btn $v="primary" disabled={busy} onClick={() => submit('save')}>Save changes</Btn>}
        {onCancel && <Btn $v="ghost" onClick={onCancel}>Cancel</Btn>}
      </BtnRow>
    </div>
  );
}
