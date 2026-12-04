import { useState, useEffect } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callAccess, joinLink } from '../../lib/access';
import { sendJoinLink } from '../../lib/email';
import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { ACCESS_IDS, ACCESS_TYPES, CLASS_CHOICES } from '../../features/registration/shared';

const Page = styled.div``;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.6rem; color: var(--brown-dark); margin: 0 0 0.5rem;`;
const Sub = styled.p`color: var(--text-muted); font-size: 0.875rem; margin: 0 0 1.5rem;`;
const Empty = styled.div`text-align: center; padding: 3rem; color: var(--text-muted); font-size: 0.95rem;`;

const Card = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px;
  padding: 1.1rem 1.25rem; margin-bottom: 0.75rem; box-shadow: 0 1px 6px var(--shadow);
`;
const CardTop = styled.div`display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem;`;
const UserInfo = styled.div`
  h3 { font-size: 1rem; color: var(--text-primary); margin: 0 0 0.15rem; }
  p  { font-size: 0.825rem; color: var(--text-muted); margin: 0; }
`;
const Actions = styled.div`display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.75rem;`;

const Btn = styled.button`
  padding: 0.45rem 1rem; border-radius: 8px; font-size: 0.825rem; font-weight: 600;
  cursor: pointer; border: none; transition: opacity 0.2s;
  &:disabled { opacity: 0.5; cursor: not-allowed; }
`;
const ApproveBtn = styled(Btn)`background: linear-gradient(135deg, #78350f, #d97706); color: white;`;
const DenyBtn    = styled(Btn)`background: #fee2e2; color: #dc2626;`;
const TAG_COLORS = { online: ['#e8f0fe', '#2a5ab5'], free: ['#dcfce7', '#15803d'], studio: ['var(--warning-bg)', 'var(--warning)'] };
const Tag = styled.span`display: inline-block; font-size: 0.66rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; border-radius: 999px; padding: 0.12rem 0.5rem; margin-left: 0.4rem;
  background: ${p => (TAG_COLORS[p.$type] || TAG_COLORS.studio)[0]}; color: ${p => (TAG_COLORS[p.$type] || TAG_COLORS.studio)[1]};`;
const LinkBox = styled.div`display: flex; gap: 0.4rem; margin-top: 0.6rem; input { flex: 1; min-width: 0; padding: 0.5rem 0.6rem; border: 1.5px solid var(--border); border-radius: 8px; font-size: 0.78rem; background: var(--bg-secondary); color: var(--text-primary); }`;
const Note = styled.p`font-size: 0.72rem; color: var(--text-muted); margin: 0.4rem 0 0; font-style: italic;`;

const Modal = styled.div`
  position: fixed; inset: 0; background: rgba(0,0,0,0.4);
  display: flex; align-items: center; justify-content: center; z-index: 200; padding: 1rem;
`;
const ModalCard = styled.div`
  background: var(--bg-card); border-radius: 16px; padding: 1.75rem; width: 100%; max-width: 360px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.15);
  h2 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.5rem; }
  p  { font-size: 0.875rem; color: var(--text-secondary); margin: 0 0 1.25rem; }
`;
const Select = styled.select`
  width: 100%; padding: 0.7rem 0.9rem; border: 1.5px solid var(--border); border-radius: 10px;
  font-size: 0.95rem; background: var(--bg-secondary); color: var(--text-primary); margin-bottom: 1rem;
  &:focus { outline: none; border-color: var(--amber); }
`;
const ModalBtns = styled.div`display: flex; gap: 0.75rem;`;
const ConfirmBtn = styled(Btn)`flex: 1; background: linear-gradient(135deg, #78350f, #d97706); color: white; padding: 0.7rem;`;
const CancelBtn  = styled(Btn)`flex: 1; background: var(--bg-secondary); color: var(--text-secondary); border: 1.5px solid var(--border); padding: 0.7rem;`;

// ─── Component ────────────────────────────────────────────────────────────────
// Requests come from Register (the options in Élan Admin → Registration). Approving asks the
// server for a one-time secure link (tied to their email), which is emailed from here. The person
// then sets a password — and paid online members choose a plan and pay. The admin can change
// what someone is approved for (free / studio / online) and their class here.

const CLASS_LABEL = { monwed: 'Mon / Wed', tuethu: 'Tue / Thu', both: 'Both classes', online: 'Online only' };
const typeOf = (req) => (ACCESS_IDS.includes(req.type) ? req.type : 'studio');
const when = (ts) => (ts?.toDate ? ts.toDate().toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');

export default function AdminAccessApproval() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(null);
  const [selectedClass, setSelectedClass] = useState('monwed');
  const [selectedType, setSelectedType] = useState('studio');
  // Studio members are in a studio class; online members are always "online".
  const approveClass = selectedType === 'online' ? 'online' : selectedType === 'studio' && selectedClass === 'online' ? 'monwed' : selectedClass;
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState({});          // requestId -> { link, emailed }

  async function load() {
    const snap = await getDocs(query(collection(db, 'accessRequests'), where('status', 'in', ['pending', 'approved'])));
    setRows(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.requestedAt?.seconds || 0) - (a.requestedAt?.seconds || 0)));
    setLoading(false);
  }
  // load() is async and reused after approve/deny; its setState calls happen after the await.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, []);

  function openApprove(req) {
    setApproving(req);
    setSelectedType(typeOf(req));
    setSelectedClass(['monwed', 'tuethu', 'both', 'online'].includes(req.class) ? req.class : 'monwed');
  }

  async function handleApprove() {
    setBusy(true);
    try {
      const r = await callAccess('approve', { requestId: approving.id, type: selectedType, class: approveClass });
      const link = joinLink(r.token);
      let emailed = true;
      try { await sendJoinLink(approving.name, approving.email, link); } catch (err) { console.error(err); emailed = false; }
      setSent(s => ({ ...s, [approving.id]: { link, emailed } }));
      setApproving(null);
      await load();
    } catch (err) {
      alert(err.message || 'Failed to approve. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeny(req) {
    if (!confirm(`Deny ${req.name}'s request? Any link already sent stops working.`)) return;
    try { await callAccess('deny', { requestId: req.id }); await load(); } catch (err) { alert(err.message || 'Failed to deny.'); }
  }

  const pending = rows.filter(r => r.status === 'pending');
  const waiting = rows.filter(r => r.status === 'approved');

  const renderCard = (req) => (
    <Card key={req.id}>
      <CardTop>
        <UserInfo>
          <h3>{req.name}<Tag $type={typeOf(req)}>{ACCESS_TYPES[typeOf(req)].label}</Tag></h3>
          {req.optionName && <p>Picked: <b>{req.optionName}</b></p>}
          <p>{req.email}{req.class ? ` · ${CLASS_LABEL[req.class] || req.class}` : ''}{req.requestedAt ? ` · requested ${when(req.requestedAt)}` : ''}</p>
          {req.status === 'approved' && <p>Link sent{req.linkExpiresAt ? ` — expires ${new Date(req.linkExpiresAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}. Waiting for them to finish joining.</p>}
        </UserInfo>
      </CardTop>
      <Actions>
        <ApproveBtn onClick={() => openApprove(req)}>{req.status === 'approved' ? 'Resend link' : 'Approve'}</ApproveBtn>
        <DenyBtn onClick={() => handleDeny(req)}>Deny</DenyBtn>
      </Actions>
      {sent[req.id] && (
        <>
          <Note>{sent[req.id].emailed ? `✓ Emailed to ${req.email}. ` : '⚠️ The email didn’t send — copy this link and send it to them yourself. '}It works once and expires in 72 hours.</Note>
          <LinkBox><input readOnly value={sent[req.id].link} onFocus={e => e.target.select()} aria-label="Join link" /><ApproveBtn type="button" onClick={() => navigator.clipboard?.writeText(sent[req.id].link)}>Copy</ApproveBtn></LinkBox>
        </>
      )}
    </Card>
  );

  return (
    <Page>
      <Title>Access Approval</Title>
      <Sub>{pending.length} request{pending.length !== 1 ? 's' : ''} waiting{waiting.length ? ` · ${waiting.length} approved, not joined yet` : ''} · <Link to="/registration" style={{ color: 'var(--amber)', fontWeight: 600 }}>Registration settings</Link></Sub>

      {loading ? <Empty>Loading…</Empty> : (
        <>
          {pending.length === 0 ? <Empty>🎉 No pending requests!</Empty> : pending.map(renderCard)}
          {waiting.length > 0 && <h2 style={{ fontFamily: 'Georgia, serif', fontSize: '1.05rem', color: 'var(--brown-dark)', margin: '1.5rem 0 0.75rem' }}>Approved — waiting to join</h2>}
          {waiting.map(renderCard)}
        </>
      )}

      {approving && (
        <Modal onClick={e => e.target === e.currentTarget && !busy && setApproving(null)}>
          <ModalCard>
            <h2>{approving.status === 'approved' ? 'Send a new link' : 'Approve'} {approving.name.split(' ')[0]}</h2>
            <p>{approving.name.split(' ')[0]} asked for <b>{approving.optionName || ACCESS_TYPES[typeOf(approving)].label}</b>. They’ll get a secure link to set a password{selectedType === 'online' ? ', choose a plan and pay' : ''}.</p>
            <label htmlFor="ap-type" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.3rem' }}>Approve as</label>
            <Select id="ap-type" value={selectedType} onChange={e => setSelectedType(e.target.value)}>
              {ACCESS_IDS.map(t => <option key={t} value={t}>{ACCESS_TYPES[t].label} — {ACCESS_TYPES[t].hint}</option>)}
            </Select>
            {selectedType !== 'online' && (
              <>
                <label htmlFor="ap-class" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.3rem' }}>Class</label>
                <Select id="ap-class" value={approveClass} onChange={e => setSelectedClass(e.target.value)}>
                  {Object.entries(CLASS_CHOICES).filter(([v]) => selectedType === 'free' || v !== 'online').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </>
            )}
            {approving.status === 'approved' && <p style={{ fontSize: '0.8rem' }}>The previous link stops working.</p>}
            <ModalBtns>
              <CancelBtn onClick={() => setApproving(null)} disabled={busy}>Cancel</CancelBtn>
              <ConfirmBtn onClick={handleApprove} disabled={busy}>{busy ? 'Sending…' : 'Approve & email link'}</ConfirmBtn>
            </ModalBtns>
          </ModalCard>
        </Modal>
      )}
    </Page>
  );
}
