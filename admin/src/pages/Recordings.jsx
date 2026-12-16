import { useMemo, useState } from 'react';
import PartsPlayer from '@shared/components/PartsPlayer';
import { collection, doc, orderBy, query, updateDoc } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { callLive } from '@shared/lib/live';
import { formatBytes, formatDuration } from '@shared/features/live/shared/summary.js';
import { useLiveAdmin } from '../context/contexts';
import { useCollection } from '../hooks/useCollection';
import { Banner, Bar, Btn, BtnRow, Card, Empty, ErrorText, Field, Modal, Page, PageHead, Pill, Small, Table, TableScroll, Tile, Tiles, fmtTime, toMs } from '../ui';

const STATUS = {
  recording: ['live', 'Recording'], processing: ['warn', 'Processing'], review: ['info', 'Ready to review'], published: ['good', 'Published'], failed: ['bad', 'Failed'],
};

export default function Recordings() {
  const { server, adminSettings } = useLiveAdmin();
  const recs = useCollection(() => query(collection(db, 'liveRecordings'), orderBy('startedAt', 'desc')), []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [publishing, setPublishing] = useState(null);
  const [form, setForm] = useState({ title: '', description: '' });
  const [merge, setMerge] = useState(null);   // { order: [ids], name }

  const used = recs.rows.reduce((n, r) => n + (r.sizeBytes || 0), 0);
  const quotaGb = Number(adminSettings.recordingQuotaGb) || 50;
  const pct = (used / (quotaGb * 1024 ** 3)) * 100;

  async function run(id, fn) {
    setBusy(id); setError('');
    try { await fn(); } catch (err) { setError(err.message || 'Something went wrong.'); } finally { setBusy(''); }
  }
  const open = (r, download) => run(r.id, async () => {
    const { url, urls } = await callLive('recording-url', { recordingId: r.id, download });
    if (download) (urls || [url]).forEach(u => window.open(u, '_blank', 'noopener'));
    else setPreview({ r, url, urls });
  });
  const rename = (r) => { const name = prompt('Rename recording:', r.name || ''); if (name && name.trim()) run(r.id, () => updateDoc(doc(db, 'liveRecordings', r.id), { name: name.trim().slice(0, 120) })); };
  const del = (r) => { if (confirm(`Permanently delete “${r.name}”?${r.status === 'published' ? '\n\nIt will also be removed from the class library.' : ''}\n\nThis can’t be undone.`)) run(r.id, () => callLive('recording-delete', { recordingId: r.id })); };
  const ready = useMemo(() => recs.rows.filter(r => ['review', 'published'].includes(r.status)), [recs.rows]);
  const byId = useMemo(() => Object.fromEntries(recs.rows.map(r => [r.id, r])), [recs.rows]);
  const startMerge = (r) => setMerge({ order: [r.id], name: `${r.name || 'Class'} (merged)` });
  const toggleInMerge = (id) => setMerge(m => ({ ...m, order: m.order.includes(id) ? m.order.filter(x => x !== id) : [...m.order, id] }));
  const moveTo = (id, pos) => setMerge(m => { const rest = m.order.filter(x => x !== id); rest.splice(pos, 0, id); return { ...m, order: rest }; });
  const doMerge = () => run('merge', async () => { await callLive('recording-merge', { recordingIds: merge.order, name: merge.name }); setMerge(null); });
  const publish = () => run(publishing.id, async () => { await callLive('recording-publish', { recordingId: publishing.id, title: form.title, description: form.description }); setPublishing(null); });

  return (
    <Page>
      <PageHead title="Recordings" sub="Review each class recording, then publish it to the class library for members." />
      {server && server.recordingConfigured === false && (
        <Banner $tone="warn">
          ⏺ Recording isn’t set up yet. In Backblaze create an application key limited to this bucket’s <code>recordings/</code> folder (write access only), then add <code>LIVE_RECORDING_B2_KEY_ID</code> and <code>LIVE_RECORDING_B2_APP_KEY</code> as secrets on the Cloudflare Worker. The app’s main storage key is deliberately never given to the recording service.
        </Banner>
      )}
      {error && <ErrorText role="alert">{error}</ErrorText>}

      <Tiles>
        <Tile label="Recordings" value={recs.rows.length} />
        <Tile label="Storage used" value={formatBytes(used)} sub={`of ${quotaGb} GB planned`} tone={pct > 90 ? 'bad' : pct > 70 ? 'warn' : undefined} />
        <Tile label="Awaiting review" value={recs.rows.filter(r => r.status === 'review').length} />
        <Tile label="Published" value={recs.rows.filter(r => r.status === 'published').length} />
      </Tiles>
      <Card><Small>Storage plan</Small><Bar pct={pct} color={pct > 90 ? '#dc2626' : pct > 70 ? '#d97706' : undefined} h="10px" /><Small>{formatBytes(used)} used · the planned size can be changed under Settings → Recording storage.</Small></Card>

      <Card title="All recordings">
        {recs.rows.length === 0 ? <Empty>No recordings yet. Turn on Automatic recording for a class, or press Record in the Studio.</Empty> : (
          <TableScroll>
            <Table>
              <thead><tr><th>Name</th><th>Class</th><th>Status</th><th>Length</th><th>Size</th><th>Recorded</th><th /></tr></thead>
              <tbody>
                {recs.rows.map(r => {
                  const [tone, label] = STATUS[r.status] || ['off', r.status];
                  const ready = ['review', 'published'].includes(r.status);
                  return (
                    <tr key={r.id}>
                      <td><strong>{r.name}</strong>{r.auto && <Small> · auto</Small>}{r.merged && <> <Pill $tone="info">Merged · {r.parts?.length} parts</Pill></>}{r.error && <div style={{ color: 'var(--error)', fontSize: '0.78rem' }}>{r.error}</div>}</td>
                      <td>{r.sessionTitle || '—'}</td>
                      <td><Pill $tone={tone} $dot={r.status === 'recording'}>{label}</Pill></td>
                      <td>{r.durationSec ? formatDuration(r.durationSec) : '—'}</td>
                      <td>{r.sizeBytes ? formatBytes(r.sizeBytes) : '—'}</td>
                      <td>{fmtTime(toMs(r.startedAt))}</td>
                      <td>
                        <BtnRow>
                          {ready && <Btn $sm disabled={busy === r.id} onClick={() => open(r, false)}>▶ Preview</Btn>}
                          {r.status === 'review' && <Btn $sm $v="primary" disabled={busy === r.id} onClick={() => { setForm({ title: r.name, description: '' }); setPublishing(r); }}>Publish</Btn>}
                          {ready && <Btn $sm disabled={busy === r.id} onClick={() => open(r, true)}>⬇ Download</Btn>}
                          {ready && <Btn $sm disabled={busy === r.id} onClick={() => startMerge(r)}>⧉ Merge</Btn>}
                          {r.status === 'recording' && <Btn $sm $v="danger" disabled={busy === r.id} onClick={() => run(r.id, () => callLive('recording-stop', { recordingId: r.id }))}>■ Stop</Btn>}
                          {r.status !== 'recording' && <Btn $sm disabled={busy === r.id} onClick={() => rename(r)}>Rename</Btn>}
                          {r.status !== 'recording' && <Btn $sm disabled={busy === r.id} onClick={() => del(r)}>🗑</Btn>}
                        </BtnRow>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Card>

      {preview && (
        <Modal title={preview.r.name} width="860px" onClose={() => setPreview(null)}>
          {preview.urls?.length > 1
            ? <div style={{ background: '#1c1410', padding: '0.6rem', borderRadius: 12 }}><PartsPlayer urls={preview.urls} durations={(preview.r.parts || []).map(p => p.durationSec || 0)} /></div>
            : <video src={preview.url} controls autoPlay playsInline style={{ width: '100%', borderRadius: 10, background: '#000' }} />}
          <BtnRow style={{ marginTop: '0.8rem' }}><Btn onClick={() => setPreview(null)}>Close</Btn></BtnRow>
        </Modal>
      )}
      {merge && (
        <Modal title="Merge recordings" width="760px" onClose={() => busy !== 'merge' && setMerge(null)}>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', margin: '0 0 0.8rem' }}>
            Tick the recordings to join, then set the order. They play as one video — between parts a short “Merging…” screen shows while the next part starts. The original recordings are kept.
          </p>
          <Field><label htmlFor="mg-name">Name of the merged video</label><input id="mg-name" type="text" value={merge.name} maxLength={120} onChange={e => setMerge({ ...merge, name: e.target.value })} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.9rem' }}>
            <div>
              <Small>Choose recordings ({merge.order.length} selected)</Small>
              <div style={{ maxHeight: 300, overflowY: 'auto', border: '1.5px solid var(--border)', borderRadius: 12, marginTop: '0.35rem' }}>
                {ready.map(r => (
                  <label key={r.id} style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', padding: '0.55rem 0.7rem', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: '0.86rem' }}>
                    <input type="checkbox" checked={merge.order.includes(r.id)} onChange={() => toggleInMerge(r.id)} style={{ accentColor: '#d97706' }} />
                    <span style={{ flex: 1, minWidth: 0 }}><strong>{r.name}</strong><br /><Small>{r.merged ? `Merged · ${r.parts?.length} parts` : r.sessionTitle || '—'} · {r.durationSec ? formatDuration(r.durationSec) : '—'} · {fmtTime(toMs(r.startedAt))}</Small></span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <Small>Order (row 1 plays first)</Small>
              <ol style={{ listStyle: 'none', margin: '0.35rem 0 0', padding: 0, display: 'grid', gap: '0.4rem' }}>
                {merge.order.map((id, i) => (
                  <li key={id} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', border: '1.5px solid var(--border)', borderRadius: 10, padding: '0.45rem 0.55rem', background: 'var(--bg-secondary)' }}>
                    <select aria-label={`Row for ${byId[id]?.name}`} value={i} onChange={e => moveTo(id, Number(e.target.value))} style={{ width: 'auto', padding: '0.2rem 0.3rem' }}>
                      {merge.order.map((_, k) => <option key={k} value={k}>Row {k + 1}</option>)}
                    </select>
                    <span style={{ flex: 1, minWidth: 0, fontSize: '0.86rem' }}>{byId[id]?.name || 'Recording'}</span>
                    <Btn $sm aria-label="Move up" disabled={i === 0} onClick={() => moveTo(id, i - 1)}>↑</Btn>
                    <Btn $sm aria-label="Move down" disabled={i === merge.order.length - 1} onClick={() => moveTo(id, i + 1)}>↓</Btn>
                    <Btn $sm aria-label="Remove" onClick={() => toggleInMerge(id)}>✕</Btn>
                  </li>
                ))}
              </ol>
              <Small style={{ display: 'block', marginTop: '0.5rem' }}>Total: {formatDuration(merge.order.reduce((t, id) => t + (byId[id]?.durationSec || 0), 0))} · {merge.order.length} recording{merge.order.length === 1 ? '' : 's'}</Small>
            </div>
          </div>
          <BtnRow style={{ marginTop: '0.9rem' }}>
            <Btn $v="primary" disabled={merge.order.length < 2 || merge.order.length > 10 || !merge.name.trim() || busy === 'merge'} onClick={doMerge}>{busy === 'merge' ? 'Merging…' : `Merge ${merge.order.length} recordings`}</Btn>
            <Btn onClick={() => setMerge(null)} disabled={busy === 'merge'}>Cancel</Btn>
          </BtnRow>
          {merge.order.length < 2 && <Small>Pick at least one more recording.</Small>}
        </Modal>
      )}
      {publishing && (
        <Modal title="Publish to the class library" onClose={() => setPublishing(null)}>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>It will appear on the Videos page for the same members who could watch the live class.</p>
          <Field><label htmlFor="pt">Title</label><input id="pt" type="text" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></Field>
          <Field><label htmlFor="pd">Description</label><textarea id="pd" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></Field>
          <BtnRow><Btn $v="primary" disabled={!form.title.trim() || busy === publishing.id} onClick={publish}>Publish</Btn><Btn onClick={() => setPublishing(null)}>Cancel</Btn></BtnRow>
        </Modal>
      )}
    </Page>
  );
}
