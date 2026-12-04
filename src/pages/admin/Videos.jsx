import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  addDoc, collection, deleteDoc, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where,
} from 'firebase/firestore';
import { db, auth } from '../../lib/firebase';
import { callMedia, contentTypeFor, uploadToSignedUrl } from '../../lib/media';
import { callLive } from '../../lib/live';
import { TEACHERS, AUDIENCE_OPTIONS, audienceLabel, normalizeAudience, isAdminProfile } from '../../utils/videoVisibility';

const Page = styled.div``;
const TopRow = styled.div`display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.4rem; flex-wrap: wrap;`;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.6rem; color: var(--brown-dark); margin: 0;`;
const Sub = styled.p`color: var(--text-muted); font-size: 0.875rem; margin: 0 0 1.5rem;`;
const AddBtn = styled.button`
  background: linear-gradient(135deg, #78350f, #d97706); color: white; border: none;
  border-radius: 10px; padding: 0.55rem 1rem; font-size: 0.85rem; font-weight: 600;
  cursor: pointer; transition: opacity 0.2s; &:hover { opacity: 0.9; }
`;

const Card = styled.div`
  display: flex; gap: 0.9rem; align-items: flex-start;
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px;
  padding: 0.9rem 1rem; margin-bottom: 0.75rem; box-shadow: 0 1px 6px var(--shadow);
`;
const Thumb = styled.div`
  width: 72px; height: 72px; border-radius: 10px; flex-shrink: 0; overflow: hidden;
  background: var(--bg-secondary); display: flex; align-items: center; justify-content: center;
  font-size: 1.6rem; img { width: 100%; height: 100%; object-fit: cover; display: block; }
`;
const CardMain = styled.div`flex: 1; min-width: 0;`;
const CardTitle = styled.h3`font-size: 1rem; color: var(--text-primary); margin: 0 0 0.2rem;`;
const CardMeta = styled.p`font-size: 0.78rem; color: var(--text-muted); margin: 0 0 0.35rem;`;
const Tags = styled.div`display: flex; gap: 0.35rem; flex-wrap: wrap;`;
const Tag = styled.span`
  font-size: 0.68rem; font-weight: 600; padding: 0.15rem 0.55rem; border-radius: 20px;
  background: var(--bg-secondary); color: var(--text-muted); border: 1px solid var(--border);
`;
const DeleteBtn = styled.button`
  background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 8px;
  width: 30px; height: 30px; cursor: pointer; flex-shrink: 0;
  &:hover { border-color: #fca5a5; background: #fef2f2; }
  &:disabled { opacity: 0.5; cursor: not-allowed; }
`;
const IconBtn = styled.button`
  background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 8px;
  width: 30px; height: 30px; cursor: pointer; flex-shrink: 0;
  &:hover { border-color: var(--amber); background: var(--warning-bg); }
`;
const CardActions = styled.div`display: flex; gap: 0.4rem; flex-shrink: 0;`;
// `&&` raises specificity above the Field's own `label` rule (uppercase, block).
const CheckRow = styled.label`
  && {
    display: flex; align-items: center; gap: 0.55rem; padding: 0.35rem 0; margin: 0; font-size: 0.9rem;
    color: var(--text-primary); cursor: pointer; text-transform: none; letter-spacing: 0; font-weight: 500;
  }
  input { width: 1.05rem; height: 1.05rem; accent-color: var(--amber); flex-shrink: 0; }
  small { margin: 0 0 0 auto; }
`;
const UserList = styled.div`
  max-height: 170px; overflow-y: auto; margin-top: 0.4rem; padding: 0.2rem 0.65rem;
  border: 1.5px solid var(--border); border-radius: 9px; background: var(--bg-secondary);
`;
const NoteSmall = styled.p`font-size: 0.78rem; color: var(--text-muted); margin: 0.4rem 0 0;`;
const LinkBtn = styled.button`
  background: none; border: none; padding: 0; margin-top: 0.4rem; font-size: 0.78rem;
  color: #b91c1c; cursor: pointer; text-decoration: underline;
`;
const Empty = styled.div`text-align: center; padding: 3rem; color: var(--text-muted); font-size: 0.95rem;`;
const ErrorNote = styled.p`color: #b91c1c; font-size: 0.85rem; margin: 0 0 1rem;`;

const Modal = styled.div`
  position: fixed; inset: 0; background: rgba(0,0,0,0.4);
  display: flex; align-items: center; justify-content: center; z-index: 200; padding: 1.25rem;
  overflow-y: auto;
`;
const ModalCard = styled.div`
  background: var(--bg-card); border-radius: 16px; padding: 1.75rem;
  width: 100%; max-width: 480px; box-shadow: 0 8px 32px rgba(0,0,0,0.15); margin: auto;
  h2 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 1.25rem; font-size: 1.25rem; }
`;
const Field = styled.div`
  margin-bottom: 1rem;
  label { display: block; font-size: 0.78rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.35rem; }
  small { display: block; font-size: 0.72rem; color: var(--text-muted); margin-top: 0.3rem; }
  input[type="text"], input[type="date"], textarea, select {
    width: 100%; padding: 0.65rem 0.9rem; border: 1.5px solid var(--border); border-radius: 9px;
    font-size: 0.9rem; background: var(--bg-secondary); color: var(--text-primary);
    box-sizing: border-box; font-family: inherit;
    &:focus { outline: none; border-color: var(--amber); }
  }
  input[type="file"] { width: 100%; font-size: 0.85rem; color: var(--text-secondary); }
  textarea { min-height: 80px; resize: vertical; line-height: 1.45; }
`;
const ThumbPreview = styled.img`
  display: block; margin-top: 0.5rem; width: 96px; height: 96px; object-fit: cover;
  border-radius: 10px; border: 1.5px solid var(--border);
`;
const ProgressTrack = styled.div`height: 8px; border-radius: 999px; background: var(--border); overflow: hidden; margin: 0.4rem 0;`;
const ProgressFill = styled.div`height: 100%; width: ${p => p.$pct}%; background: linear-gradient(135deg, #78350f, #d97706); transition: width 0.2s;`;
const ProgressText = styled.p`font-size: 0.8rem; color: var(--text-secondary); margin: 0 0 1rem;`;
const FormError = styled.p`color: #b91c1c; font-size: 0.85rem; margin: 0 0 1rem;`;
const ModalBtns = styled.div`display: flex; gap: 0.75rem; margin-top: 1.25rem;`;
const SaveBtn = styled.button`
  flex: 1; padding: 0.7rem; background: linear-gradient(135deg, #78350f, #d97706);
  color: white; border: none; border-radius: 10px; font-size: 0.9rem; font-weight: 600; cursor: pointer;
  &:hover { opacity: 0.9; } &:disabled { opacity: 0.6; cursor: not-allowed; }
`;
const CancelBtn = styled.button`
  flex: 1; padding: 0.7rem; background: var(--bg-secondary); border: 1.5px solid var(--border);
  color: var(--text-secondary); border-radius: 10px; font-size: 0.9rem; font-weight: 600; cursor: pointer;
`;

const MAX_MEDIA_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const MAX_THUMB_BYTES = 5 * 1024 * 1024;        // 5 MB

function todayISO() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatSize(bytes) {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 * 1024
    ? `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function parseTags(text) {
  return [...new Set(text.split(',').map(t => t.trim()).filter(Boolean))];
}

const SourceTabs = styled.div`display: flex; gap: 0.4rem; flex-wrap: wrap; margin-bottom: 0.5rem;
  button { flex: 1 1 150px; padding: 0.55rem 0.7rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); font-weight: 600; font-size: 0.84rem; cursor: pointer; }
  button[aria-checked='true'] { border-color: #d97706; background: rgba(217, 119, 6, 0.12); color: var(--brown-dark); }
  button:disabled { opacity: 0.5; cursor: not-allowed; }`;
const RecList = styled.div`max-height: 260px; overflow-y: auto; border: 1.5px solid var(--border); border-radius: 12px;
  label { display: flex; gap: 0.55rem; align-items: flex-start; padding: 0.6rem 0.7rem; border-bottom: 1px solid var(--border); cursor: pointer; font-weight: 400; margin: 0; }
  label:last-child { border-bottom: none; }
  label.on { background: rgba(217, 119, 6, 0.1); }
  input { margin-top: 0.2rem; accent-color: #d97706; }
  span { display: flex; flex-direction: column; gap: 0.15rem; font-size: 0.86rem; min-width: 0; }
  em { font-style: normal; color: #d97706; font-weight: 600; font-size: 0.78rem; }`;

export default function AdminVideos() {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [thumbUrls, setThumbUrls] = useState({});
  const [deletingId, setDeletingId] = useState(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [teacher, setTeacher] = useState(TEACHERS[0]);
  const [details, setDetails] = useState('');
  const [audience, setAudience] = useState(['all']);
  const [editing, setEditing] = useState(null);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [removeThumb, setRemoveThumb] = useState(false);
  const [tagsText, setTagsText] = useState('');
  const [thumbFile, setThumbFile] = useState(null);
  const [thumbPreview, setThumbPreview] = useState('');
  const [mediaFile, setMediaFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [progress, setProgress] = useState(0);
  const [formError, setFormError] = useState('');
  // Where a new video comes from: a Live Studio recording (default) or a file upload.
  const [source, setSource] = useState('recording');
  const [recordings, setRecordings] = useState({ rows: [], loading: true, allowed: true });
  const [recordingId, setRecordingId] = useState('');
  const abortRef = useRef(null);

  // Live Studio recordings waiting to be added (only readable by admins who manage live classes).
  useEffect(() => {
    const q = query(collection(db, 'liveRecordings'), where('status', '==', 'review'));
    return onSnapshot(
      q,
      (snap) => setRecordings({
        rows: snap.docs.map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.startedAt?.toMillis?.() || 0) - (a.startedAt?.toMillis?.() || 0)),
        loading: false, allowed: true,
      }),
      () => setRecordings({ rows: [], loading: false, allowed: false }),
    );
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'));
    return onSnapshot(
      q,
      (snap) => {
        setVideos(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      () => {
        setLoadError(true);
        setLoading(false);
      },
    );
  }, []);

  // Thumbnails live in the private bucket, so they need short-lived signed URLs.
  const thumbIdsKey = videos.filter(v => v.thumbnailKey).map(v => `${v.id}`).join(',');
  const thumbKeysSig = videos.map(v => v.thumbnailKey || '').join('|');
  useEffect(() => {
    if (!thumbIdsKey) return;
    callMedia('thumb-urls', { ids: thumbIdsKey.split(',') })
      .then(data => setThumbUrls(data.urls || {}))
      .catch(() => {});
  }, [thumbIdsKey, thumbKeysSig]);

  useEffect(() => {
    if (!thumbFile) return undefined;
    const url = URL.createObjectURL(thumbFile);
    // Object URL for the file the user just picked — an external resource that
    // has to be created and revoked alongside the file.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThumbPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [thumbFile]);

  function openForm(video = null) {
    setEditing(video);
    setTitle(video?.title || '');
    setDate(video?.date || todayISO());
    setTeacher(video?.instructor || TEACHERS[0]);
    setDetails(video?.description || '');
    setAudience(video ? normalizeAudience(video.visibleTo) : ['all']);
    setTagsText(video?.tags?.join(', ') || '');
    setThumbFile(null);
    setThumbPreview('');
    setRemoveThumb(false);
    setMediaFile(null);
    setRecordingId('');
    setSource(recordings.allowed ? 'recording' : 'upload');
    setUserSearch('');
    setPhase('');
    setProgress(0);
    setFormError('');
    setShowForm(true);
    // Only needed for the "specific users" picker, so load them on demand.
    if (!users.length) {
      getDocs(collection(db, 'users'))
        .then(snap => setUsers(
          snap.docs.map(d => ({ uid: d.id, ...d.data() }))
            .filter(u => u.status === 'approved' || isAdminProfile(u))
            .sort((x, y) => (x.name || '').localeCompare(y.name || '')),
        ))
        .catch(() => setFormError("Couldn't load the user list for \"specific users\"."));
    }
  }

  function toggleRule(rule) {
    setAudience(a => (a.includes(rule) ? a.filter(r => r !== rule) : [...a, rule]));
  }

  function onThumbPicked(e) {
    const file = e.target.files?.[0] || null;
    if (file && !contentTypeFor(file).startsWith('image/')) {
      setFormError('The thumbnail must be an image.');
      e.target.value = '';
      return;
    }
    if (file && file.size > MAX_THUMB_BYTES) {
      setFormError('The thumbnail must be under 5 MB.');
      e.target.value = '';
      return;
    }
    setFormError('');
    setThumbFile(file);
    if (!file) setThumbPreview('');
  }

  function onMediaPicked(e) {
    const file = e.target.files?.[0] || null;
    if (file) {
      const type = contentTypeFor(file);
      if (!type.startsWith('audio/') && !type.startsWith('video/')) {
        setFormError('Please choose an audio or video file.');
        e.target.value = '';
        return;
      }
      if (file.size > MAX_MEDIA_BYTES) {
        setFormError('That file is over the 2 GB limit.');
        e.target.value = '';
        return;
      }
    }
    setFormError('');
    setMediaFile(file);
  }

  async function putFile(kind, file, label, withProgress) {
    const contentType = contentTypeFor(file);
    setPhase(label);
    const { url, key } = await callMedia('upload-url', { kind, fileName: file.name, contentType });
    const upload = uploadToSignedUrl(url, file, contentType, withProgress ? setProgress : undefined);
    abortRef.current = upload.abort;
    await upload.promise;
    return key;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!title.trim()) { setFormError('Please enter a title.'); return; }
    if (!date) { setFormError('Please pick a date.'); return; }
    const fromRecording = !editing && source === 'recording';
    if (fromRecording && !recordingId) { setFormError('Please choose a recording from the Live Studio list.'); return; }
    if (!editing && !fromRecording && !mediaFile) { setFormError('Please choose the file to upload.'); return; }
    if (audience.length === 0) { setFormError('Choose who this should be visible to.'); return; }

    // "Everyone" already covers every other rule, so don't store redundant ones.
    const visibleTo = audience.includes('all') ? ['all'] : audience;
    const fields = {
      title: title.trim(),
      description: details.trim(),
      instructor: teacher,
      date,
      visibleTo,
      tags: parseTags(tagsText),
    };

    setBusy(true);
    setFormError('');
    setProgress(0);
    try {
      if (editing) {
        if (thumbFile) {
          const key = await putFile('thumbnail', thumbFile, 'Uploading thumbnail…', false);
          setPhase('Saving…');
          await callMedia('replace-thumbnail', { id: editing.id, key });
        } else if (removeThumb && editing.thumbnailKey) {
          setPhase('Saving…');
          await callMedia('replace-thumbnail', { id: editing.id, key: null });
        }
        await updateDoc(doc(db, 'videos', editing.id), { ...fields, updatedAt: serverTimestamp() });
        if (thumbFile || removeThumb) setThumbUrls(u => { const n = { ...u }; delete n[editing.id]; return n; });
        setShowForm(false);
        return;
      }

      const thumbnailKey = thumbFile ? await putFile('thumbnail', thumbFile, 'Uploading thumbnail…', false) : null;
      if (fromRecording) {
        // No upload — the recording's file is already in storage. The server links it to a new library video.
        setPhase('Adding the recording…');
        await callLive('recording-publish', { recordingId, ...fields, thumbnailKey });
        setShowForm(false);
        return;
      }
      const mediaKey = await putFile('media', mediaFile, 'Uploading file…', true);

      setPhase('Saving…');
      await addDoc(collection(db, 'videos'), {
        ...fields,
        category: 'Recorded Classes',
        storage: 'b2',
        mediaKey,
        mediaName: mediaFile.name,
        mediaSize: mediaFile.size,
        mediaType: contentTypeFor(mediaFile).startsWith('video/') ? 'video' : 'audio',
        thumbnailKey,
        featured: false,
        pinned: false,
        createdBy: auth.currentUser?.uid || null,
        createdAt: serverTimestamp(),
      });
      setShowForm(false);
    } catch (err) {
      console.error('Save failed:', err);
      setFormError(err.message || 'Something went wrong. Please try again.');
    } finally {
      abortRef.current = null;
      setBusy(false);
      setPhase('');
    }
  }

  function handleCancel() {
    if (busy) abortRef.current?.();
    else setShowForm(false);
  }

  function pickRecording(id) {
    setRecordingId(id);
    const r = recordings.rows.find(x => x.id === id);
    if (!r) return;
    if (!title.trim()) setTitle(r.name || r.sessionTitle || '');
    if (r.instructor && TEACHERS.includes(r.instructor)) setTeacher(r.instructor);
    const ms = r.startedAt?.toMillis?.();
    if (ms) setDate(new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10));
    if (Array.isArray(r.visibleTo) && r.visibleTo.length) setAudience(normalizeAudience(r.visibleTo));
  }

  async function handleDelete(video) {
    const fromLive = video.source === 'live' || video.recordingId;
    const note = fromLive ? 'It goes back to Live Studio → Recordings, so you can add it again.' : video.mediaKey ? 'The uploaded file will be permanently removed.' : '';
    if (!confirm(`Delete "${video.title}"? ${note}`)) return;
    setDeletingId(video.id);
    try {
      if (video.mediaKey || video.thumbnailKey) await callMedia('delete', { id: video.id });
      else await deleteDoc(doc(db, 'videos', video.id));
    } catch (err) {
      console.error('Delete failed:', err);
      alert(err.message || "Couldn't delete this item. Please try again.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Page>
      <TopRow>
        <Title>Videos</Title>
        <AddBtn onClick={() => openForm()}>＋ Add video</AddBtn>
      </TopRow>
      <Sub>{videos.length} recording{videos.length !== 1 ? 's' : ''}</Sub>

      {loadError && <ErrorNote>Couldn't load recordings — please refresh and try again.</ErrorNote>}

      {loading ? (
        <Empty>Loading…</Empty>
      ) : videos.length === 0 ? (
        <Empty>No recordings yet — click "Add video" to add one.</Empty>
      ) : (
        videos.map(v => (
          <Card key={v.id}>
            <Thumb>
              {thumbUrls[v.id] ? <img src={thumbUrls[v.id]} alt="" /> : (v.mediaType === 'video' ? '🎬' : '🎧')}
            </Thumb>
            <CardMain>
              <CardTitle>{v.title}</CardTitle>
              <CardMeta>
                {[formatDate(v.date), v.instructor, audienceLabel(v.visibleTo), formatSize(v.mediaSize)]
                  .filter(Boolean).join(' · ')}
              </CardMeta>
              {v.tags?.length > 0 && <Tags>{v.tags.map(t => <Tag key={t}>{t}</Tag>)}</Tags>}
            </CardMain>
            <CardActions>
              <IconBtn onClick={() => openForm(v)} aria-label={`Edit ${v.title}`} title="Edit">✏️</IconBtn>
              <DeleteBtn onClick={() => handleDelete(v)} disabled={deletingId === v.id} aria-label={`Delete ${v.title}`}>
                {deletingId === v.id ? '…' : '✕'}
              </DeleteBtn>
            </CardActions>
          </Card>
        ))
      )}

      {showForm && (
        <Modal>
          <ModalCard as="form" onSubmit={handleSubmit} role="dialog" aria-modal="true" aria-label={editing ? 'Edit recording' : 'Add video'}>
            <h2>{editing ? 'Edit recording' : 'Add video'}</h2>

            {!editing && (
              <Field>
                <label>Source</label>
                <SourceTabs role="radiogroup" aria-label="Video source">
                  <button type="button" role="radio" aria-checked={source === 'recording'} onClick={() => setSource('recording')} disabled={busy || !recordings.allowed}>🎥 Live Studio recording</button>
                  <button type="button" role="radio" aria-checked={source === 'upload'} onClick={() => setSource('upload')} disabled={busy}>⬆ Upload a file</button>
                </SourceTabs>
                {!recordings.allowed && <small>Live recordings are only available to admins who manage live classes.</small>}
                {source === 'recording' && recordings.allowed && (
                  recordings.loading ? <NoteSmall>Loading recordings…</NoteSmall>
                    : recordings.rows.length === 0 ? <NoteSmall>No recordings waiting. Classes are recorded automatically while they’re live, and show up here once the class ends.</NoteSmall>
                      : (
                        <RecList role="radiogroup" aria-label="Recordings">
                          {recordings.rows.map(r => (
                            <label key={r.id} className={recordingId === r.id ? 'on' : ''}>
                              <input type="radio" name="vid-rec" checked={recordingId === r.id} onChange={() => pickRecording(r.id)} disabled={busy} />
                              <span>
                                <strong>{r.name || r.sessionTitle || 'Live class'}</strong>
                                {r.merged && <em> · Merged · {r.parts?.length} parts</em>}
                                <small>{[r.startedAt?.toDate?.().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), r.instructor, r.durationSec ? `${Math.round(r.durationSec / 60)} min` : null, formatSize(r.sizeBytes)].filter(Boolean).join(' · ')}</small>
                              </span>
                            </label>
                          ))}
                        </RecList>
                      )
                )}
              </Field>
            )}

            <Field>
              <label htmlFor="vid-title">Title</label>
              <input id="vid-title" type="text" value={title} onChange={e => setTitle(e.target.value)} disabled={busy} autoFocus />
            </Field>

            <Field>
              <label htmlFor="vid-date">Date</label>
              <input id="vid-date" type="date" value={date} onChange={e => setDate(e.target.value)} disabled={busy} />
            </Field>

            <Field>
              <label htmlFor="vid-teacher">Teacher</label>
              <select id="vid-teacher" value={teacher} onChange={e => setTeacher(e.target.value)} disabled={busy}>
                {TEACHERS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>

            <Field>
              <label htmlFor="vid-details">Details</label>
              <textarea id="vid-details" value={details} onChange={e => setDetails(e.target.value)} disabled={busy} />
            </Field>

            <Field>
              <label>Visible to</label>
              {AUDIENCE_OPTIONS.map(o => (
                <CheckRow key={o.value}>
                  <input type="checkbox" checked={audience.includes(o.value)} onChange={() => toggleRule(o.value)} disabled={busy} />
                  {o.label}
                </CheckRow>
              ))}
              <small>It only shows up for the groups ticked here — including for admins, who must tick "Admins" to see it in the member app.</small>

              <label htmlFor="vid-user-search" style={{ marginTop: '0.9rem' }}>Specific users</label>
              <input id="vid-user-search" type="text" value={userSearch} onChange={e => setUserSearch(e.target.value)} disabled={busy} placeholder="Search by name or email…" />
              <UserList>
                {(() => {
                  const term = userSearch.trim().toLowerCase();
                  const shown = users.filter(u => !term || `${u.name || ''} ${u.email || ''}`.toLowerCase().includes(term));
                  if (!users.length) return <NoteSmall>Loading users…</NoteSmall>;
                  if (!shown.length) return <NoteSmall>No users match.</NoteSmall>;
                  return shown.map(u => (
                    <CheckRow key={u.uid}>
                      <input type="checkbox" checked={audience.includes(`user:${u.uid}`)} onChange={() => toggleRule(`user:${u.uid}`)} disabled={busy} />
                      {u.name || u.email || u.uid}
                      <small>{isAdminProfile(u) ? 'Admin' : (u.email || '')}</small>
                    </CheckRow>
                  ));
                })()}
              </UserList>
              {audience.some(r => r.startsWith('user:')) && (
                <NoteSmall>{audience.filter(r => r.startsWith('user:')).length} specific user(s) selected.</NoteSmall>
              )}
            </Field>

            <Field>
              <label htmlFor="vid-tags">Tags</label>
              <input id="vid-tags" type="text" value={tagsText} onChange={e => setTagsText(e.target.value)} disabled={busy} placeholder="e.g. cardio, beginner" />
              <small>Separate tags with commas.</small>
            </Field>

            <Field>
              <label htmlFor="vid-thumb">{editing ? 'Thumbnail' : 'Thumbnail (optional)'}</label>
              {editing && !thumbPreview && !removeThumb && thumbUrls[editing.id] && <ThumbPreview src={thumbUrls[editing.id]} alt="Current thumbnail" />}
              <input id="vid-thumb" type="file" accept="image/*" onChange={onThumbPicked} disabled={busy} style={{ marginTop: '0.4rem' }} />
              {thumbPreview && <ThumbPreview src={thumbPreview} alt="Thumbnail preview" />}
              {editing?.thumbnailKey && !thumbFile && (
                <LinkBtn type="button" onClick={() => setRemoveThumb(r => !r)} disabled={busy}>
                  {removeThumb ? 'Keep the current thumbnail' : 'Remove thumbnail'}
                </LinkBtn>
              )}
            </Field>

            {editing ? (
              <Field>
                <label>File</label>
                <small>{editing.mediaName || 'Uploaded file'} · to replace the audio, delete this recording and upload it again.</small>
              </Field>
            ) : source === 'upload' && (
              <Field>
                <label htmlFor="vid-file">Audio or video file</label>
                <input id="vid-file" type="file" accept="audio/*,video/*" onChange={onMediaPicked} disabled={busy} />
                {mediaFile && <small>{mediaFile.name} · {formatSize(mediaFile.size)}</small>}
              </Field>
            )}

            {busy && (
              <>
                <ProgressTrack><ProgressFill $pct={Math.round(progress * 100)} /></ProgressTrack>
                <ProgressText>{phase}{phase.startsWith('Uploading file') ? ` ${Math.round(progress * 100)}%` : ''}</ProgressText>
              </>
            )}
            {formError && <FormError role="alert">{formError}</FormError>}

            <ModalBtns>
              <CancelBtn type="button" onClick={handleCancel}>{busy && source === 'upload' ? 'Cancel upload' : 'Close'}</CancelBtn>
              <SaveBtn type="submit" disabled={busy}>{busy ? (editing ? 'Saving…' : source === 'recording' ? 'Adding…' : 'Uploading…') : (editing ? 'Save changes' : source === 'recording' ? 'Add to library' : 'Upload')}</SaveBtn>
            </ModalBtns>
          </ModalCard>
        </Modal>
      )}
    </Page>
  );
}
