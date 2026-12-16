import { useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { BROADCAST_PRESETS } from '@shared/features/live/shared/constants.js';
import { useLiveAdmin } from '../context/contexts';
import { useCollection } from '../hooks/useCollection';
import { deleteInstructor, saveInstructor, saveSettings } from '../lib/actions';
import { Banner, Btn, BtnRow, Card, Check, Empty, ErrorText, Field, Grid, Page, PageHead, Pill, Small, Stat } from '../ui';

import { PREF_KEY, loadPrefs } from './prefs';

export default function Settings() {
  const { profile, adminSettings, publicSettings, instructors, server } = useLiveAdmin();
  const isSuper = profile?.role === 'superadmin';
  const admins = useCollection(() => query(collection(db, 'users'), where('role', 'in', ['admin', 'superadmin'])), []);
  // Edits live in local state; until the admin types, the saved value is shown.
  const [noticeEdit, setNotice] = useState(null);
  const [managersEdit, setManagers] = useState(null);
  const notice = noticeEdit ?? publicSettings.maintenanceNotice ?? '';
  const managers = managersEdit ?? adminSettings.managers ?? [];
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [prefs, setPrefs] = useState(loadPrefs);

  async function save(fn, ok = 'Saved.') {
    setError(''); setMsg('');
    try { await fn(); setMsg(ok); setTimeout(() => setMsg(''), 2500); } catch (err) { setError(err.code === 'permission-denied' ? 'You don’t have permission to change that.' : err.message); }
  }
  const setPref = (patch) => { const next = { ...prefs, ...patch }; setPrefs(next); localStorage.setItem(PREF_KEY, JSON.stringify(next)); if ('sound' in patch) localStorage.setItem('live:sound', patch.sound ? 'on' : 'off'); };

  return (
    <Page>
      <PageHead title="Settings" sub="Stream configuration, access, notices, instructors and dashboard preferences." />
      {msg && <Banner $tone="good" role="status">{msg}</Banner>}
      {error && <ErrorText role="alert">{error}</ErrorText>}

      <Grid>
        <Card title="Stream configuration">
          <Stat><span>Video service</span><span>LiveKit Cloud</span></Stat>
          <Stat><span>Protocol</span><span>WebRTC (secure, encrypted)</span></Stat>
          <Stat><span>Connection details</span><span>Held on the server only</span></Stat>
          <Stat><span>Streaming set up</span><span>{server?.configured === false ? <Pill $tone="warn">Not yet</Pill> : <Pill $tone="good">Yes</Pill>}</span></Stat>
          <Stat><span>Recording set up</span><span>{server?.recordingConfigured ? <Pill $tone="good">Yes</Pill> : <Pill $tone="warn">Not yet</Pill>}</span></Stat>
          <Small style={{ display: 'block', marginTop: '0.5rem' }}>Stream addresses and keys are never shown here or sent to browsers. They are secrets on the Cloudflare server (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVE_RECORDING_B2_*).</Small>
        </Card>

        <Card title="Quality and defaults">
          <Field><label htmlFor="s-preset">Default video quality</label>
            <select id="s-preset" value={adminSettings.presetId || 'hd'} onChange={e => save(() => saveSettings('admin', { presetId: e.target.value }))}>
              {BROADCAST_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label} · {p.fps} fps · ~{(p.kbps / 1000).toFixed(1)} Mbps</option>)}
            </select>
            <small>The Stream Doctor suggests a preset for your connection before each class.</small>
          </Field>
          <Field><label htmlFor="s-rec">Default recording mode for new classes</label>
            <select id="s-rec" value={adminSettings.defaultRecordingMode || 'manual'} onChange={e => save(() => saveSettings('admin', { defaultRecordingMode: e.target.value }))}>
              <option value="manual">Manual</option><option value="auto">Automatic</option><option value="off">Off</option>
            </select>
          </Field>
          <Field><label htmlFor="s-quota">Recording storage plan (GB)</label>
            <input id="s-quota" type="number" min="1" defaultValue={adminSettings.recordingQuotaGb || 50} onBlur={e => save(() => saveSettings('admin', { recordingQuotaGb: Number(e.target.value) || 50 }))} />
            <small>Used for the “storage used” warning on the Recordings page.</small>
          </Field>
          <Check><input type="checkbox" checked={adminSettings.autoRecover !== false} onChange={e => save(() => saveSettings('admin', { autoRecover: e.target.checked }))} />Reconnect the broadcast automatically if it drops</Check>
        </Card>
      </Grid>

      <Card title="Access permissions">
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          Choose which admins and instructors can run live classes. With nobody selected, <strong>every admin</strong> can. Superadmins always can.
          {!isSuper && ' Only a superadmin can change this list.'}
        </p>
        {admins.rows.length === 0 ? <Empty>No admin accounts found.</Empty> : admins.rows.map(a => (
          <Check key={a.id}><input type="checkbox" disabled={!isSuper || a.role === 'superadmin'} checked={a.role === 'superadmin' || managers.includes(a.id)}
            onChange={e => setManagers(e.target.checked ? [...managers, a.id] : managers.filter(x => x !== a.id))} />
            {a.name || a.email} <Small>{a.role === 'superadmin' ? '· superadmin (always allowed)' : `· ${a.email || ''}`}</Small></Check>
        ))}
        {isSuper && <BtnRow style={{ marginTop: '0.7rem' }}><Btn $v="primary" onClick={() => save(async () => { await saveSettings('admin', { managers }); setManagers(null); }, 'Access updated.')}>Save access</Btn>{managers.length > 0 && <Btn onClick={() => save(async () => { await saveSettings('admin', { managers: [] }); setManagers(null); }, 'Every admin can now run live classes.')}>Allow all admins</Btn>}</BtnRow>}
        {isSuper && managers.length > 0 && <Banner $tone="warn" style={{ marginTop: '0.6rem' }}>Make sure you stay on this list (superadmins always do) — anyone not selected loses access to this control center.</Banner>}
      </Card>

      <Card title="Maintenance notice">
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>Shown as a banner on the Live page in the member app and here. Use it to announce downtime or schedule changes. Leave it empty to hide it.</p>
        <Field><textarea aria-label="Maintenance notice" value={notice} maxLength={240} onChange={e => setNotice(e.target.value)} placeholder="e.g. Live classes will be unavailable Sunday 2–4 PM for maintenance." /></Field>
        <BtnRow><Btn $v="primary" onClick={() => save(async () => { await saveSettings('public', { maintenanceNotice: notice.trim() }); setNotice(null); }, notice.trim() ? 'Notice is live.' : 'Notice cleared.')}>{notice.trim() ? 'Publish notice' : 'Clear notice'}</Btn></BtnRow>
      </Card>

      <Card title="Instructors" actions={<Btn $sm $v="primary" onClick={() => setEditing({ name: '', bio: '', photoURL: '', specialties: '' })}>＋ Add</Btn>}>
        <p style={{ margin: '0 0 0.6rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>Members can open an instructor’s profile from a live class.</p>
        {instructors.length === 0 ? <Empty>No instructors yet.</Empty> : instructors.map(i => (
          <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', padding: '0.5rem 0', borderBottom: '1px solid var(--border)', alignItems: 'center' }}>
            <div><strong>{i.name}</strong><br /><Small>{i.specialties || i.bio?.slice(0, 80) || '—'}</Small></div>
            <BtnRow><Btn $sm onClick={() => setEditing({ ...i })}>Edit</Btn><Btn $sm onClick={() => { if (confirm(`Remove ${i.name}?`)) save(() => deleteInstructor(i.id), 'Removed.'); }}>🗑</Btn></BtnRow>
          </div>
        ))}
        {editing && (
          <div style={{ marginTop: '0.8rem', padding: '0.9rem', border: '1.5px solid var(--border)', borderRadius: 12 }}>
            <Field><label htmlFor="i-name">Name</label><input id="i-name" type="text" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field><label htmlFor="i-spec">Specialties</label><input id="i-spec" type="text" value={editing.specialties || ''} onChange={e => setEditing({ ...editing, specialties: e.target.value })} placeholder="Barre, Pilates, Stretch" /></Field>
            <Field><label htmlFor="i-photo">Photo link (optional)</label><input id="i-photo" type="text" value={editing.photoURL || ''} onChange={e => setEditing({ ...editing, photoURL: e.target.value })} /></Field>
            <Field><label htmlFor="i-bio">About</label><textarea id="i-bio" value={editing.bio || ''} onChange={e => setEditing({ ...editing, bio: e.target.value })} /></Field>
            <BtnRow><Btn $v="primary" disabled={!editing.name.trim()} onClick={() => save(async () => { const { id, ...data } = editing; await saveInstructor(id, { name: data.name.trim(), bio: (data.bio || '').trim(), photoURL: (data.photoURL || '').trim(), specialties: (data.specialties || '').trim() }); setEditing(null); }, 'Instructor saved.')}>Save</Btn><Btn onClick={() => setEditing(null)}>Cancel</Btn></BtnRow>
          </div>
        )}
      </Card>

      <Card title="This device — dashboard preferences">
        <Check><input type="checkbox" checked={prefs.sound !== false} onChange={e => setPref({ sound: e.target.checked })} />Play a sound when the broadcast drops or a serious alert appears</Check>
        <Field style={{ marginTop: '0.6rem', maxWidth: 320 }}><label htmlFor="p-tab">Studio opens on</label>
          <select id="p-tab" value={prefs.studioTab || 'camera'} onChange={e => setPref({ studioTab: e.target.value })}>
            <option value="camera">Camera</option><option value="audio">Audio</option><option value="health">Health</option><option value="class">Class</option><option value="announce">Announce</option>
          </select>
        </Field>
        <Field style={{ maxWidth: 320 }}><label htmlFor="p-rtab">Right-hand panel opens on</label>
          <select id="p-rtab" value={prefs.sideTab || 'chat'} onChange={e => setPref({ sideTab: e.target.value })}>
            <option value="chat">Chat</option><option value="questions">Questions</option><option value="hands">Hands</option><option value="polls">Polls</option><option value="reports">Reports</option><option value="viewers">Viewers</option>
          </select>
        </Field>
        <Small>These are saved on this device only.</Small>
      </Card>
    </Page>
  );
}
