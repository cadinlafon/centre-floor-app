import { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { callData } from '../../lib/dataAdmin';
import { CONFIRM_ALL, CONFIRM_ONE, DATA_GROUPS, DATA_SETS, EVERYTHING, EVERYTHING_KEEPS, dataSet } from '../../features/admin/dataSets';

// Élan Admin → Data: permanently delete data — one kind at a time, or everything.
// The server does the deleting (it's the only thing that can remove sign-ins and stored files),
// re-checks that you're a superadmin and the typed confirmation, and logs every run.

const Page = styled.div`display: flex; flex-direction: column; gap: 1rem; max-width: 980px;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0; font-size: 1.5rem; } .sub { color: var(--text-muted); font-size: 0.88rem; margin: 0.2rem 0 0; line-height: 1.5; }`;
const Banner = styled.div`font-size: 0.86rem; border-radius: 12px; padding: 0.7rem 0.9rem; line-height: 1.45;
  background: ${p => (p.$bad ? 'var(--error-bg)' : 'var(--warning-bg)')}; color: ${p => (p.$bad ? 'var(--error)' : 'var(--warning)')};`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid ${p => (p.$danger ? '#fca5a5' : 'var(--border)')}; border-radius: 14px; box-shadow: 0 2px 10px var(--shadow); overflow: hidden;
  > h2 { font-size: 1rem; margin: 0; padding: 0.85rem 1.1rem; color: var(--text-primary); border-bottom: 1px solid var(--border); }`;
const Everything = styled.div`padding: 1rem 1.1rem; display: grid; grid-template-columns: 1fr auto; gap: 0.8rem 1rem; align-items: start;
  @media (max-width: 640px) { grid-template-columns: 1fr; }
  h3 { margin: 0 0 0.25rem; color: #b91c1c; font-size: 1.05rem; } p { margin: 0 0 0.5rem; font-size: 0.86rem; color: var(--text-secondary); }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0.8rem; @media (max-width: 640px) { grid-template-columns: 1fr; } }`;
const Row = styled.div`display: grid; grid-template-columns: 1fr auto; gap: 0.4rem 1rem; padding: 0.85rem 1.1rem; border-bottom: 1px solid var(--border); &:last-child { border-bottom: none; }
  .t { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; b { color: var(--text-primary); font-size: 0.93rem; } }
  .n { font-size: 0.7rem; font-weight: 700; color: var(--text-muted); background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 999px; padding: 0.08rem 0.5rem; }
  @media (max-width: 560px) { grid-template-columns: 1fr; }`;
const List = styled.ul`margin: 0.3rem 0 0; padding-left: 1.1rem; font-size: 0.8rem; color: var(--text-secondary); line-height: 1.45;
  &.keeps { color: var(--text-muted); } li::marker { color: ${p => (p.$keeps ? 'var(--text-muted)' : '#dc2626')}; }
  .h { list-style: none; margin-left: -1.1rem; font-weight: 700; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }`;
const Warn = styled.p`margin: 0.35rem 0 0; font-size: 0.78rem; color: var(--warning); font-weight: 600;`;
const DelBtn = styled.button`align-self: center; border: 1.5px solid #fca5a5; background: ${p => (p.$solid ? '#dc2626' : '#fff1f2')}; color: ${p => (p.$solid ? 'white' : '#b91c1c')};
  border-radius: 10px; padding: 0.5rem 0.9rem; font-weight: 700; font-size: 0.84rem; cursor: pointer; white-space: nowrap;
  &:disabled { opacity: 0.45; cursor: not-allowed; }`;
const Scrim = styled.div`position: fixed; inset: 0; z-index: 800; background: rgba(20,10,0,0.5); display: flex; align-items: center; justify-content: center; padding: 1rem;`;
const Dialog = styled.div`background: var(--bg-card); border-radius: 16px; width: min(480px, 100%); max-height: 88vh; overflow: auto; padding: 1.3rem; box-shadow: 0 12px 40px rgba(0,0,0,0.3);
  h2 { margin: 0 0 0.4rem; font-family: Georgia, serif; color: #b91c1c; font-size: 1.25rem; } p { font-size: 0.86rem; color: var(--text-secondary); line-height: 1.5; margin: 0.4rem 0; }
  label { display: block; font-size: 0.82rem; font-weight: 600; margin: 0.9rem 0 0.35rem; color: var(--text-primary); }
  input { width: 100%; box-sizing: border-box; padding: 0.6rem 0.75rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-family: ui-monospace, monospace; letter-spacing: 0.04em; }
  input:focus { outline: none; border-color: #dc2626; }
  .btns { display: flex; gap: 0.6rem; margin-top: 1rem; } .btns > * { flex: 1; }`;
const Ghost = styled.button`border: 1.5px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); border-radius: 10px; padding: 0.6rem; font-weight: 600; cursor: pointer; &:disabled { opacity: 0.5; }`;
const Progress = styled.div`margin-top: 0.9rem; padding: 0.75rem 0.9rem; border-radius: 12px; font-size: 0.86rem; line-height: 1.5;
  background: ${p => (p.$bad ? 'var(--error-bg)' : p.$done ? 'var(--success-bg, #ecfdf5)' : 'var(--bg-secondary)')}; color: ${p => (p.$bad ? 'var(--error)' : p.$done ? 'var(--success, #047857)' : 'var(--text-primary)')};`;
const History = styled.div`font-size: 0.82rem;
  div { display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 1.1rem; border-bottom: 1px solid var(--border); flex-wrap: wrap; } div:last-child { border-bottom: none; }
  span { color: var(--text-muted); } .bad { color: var(--warning); font-weight: 600; }`;

const labelOf = (id) => (id === 'everything' ? 'Delete everything' : dataSet(id)?.label || id);
const fmtNum = (n) => new Intl.NumberFormat('en-US').format(n);
const when = (ms) => (ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const newRunId = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, '');

function Bullets({ items, keeps }) {
  if (!items?.length) return null;
  return <List $keeps={keeps} className={keeps ? 'keeps' : ''}><li className="h">{keeps ? 'Keeps' : 'Includes'}</li>{items.map(x => <li key={x}>{x}</li>)}</List>;
}

export default function AdminData() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(null);       // data set id or 'everything'

  const load = useCallback(() => callData('summary').then(setInfo).catch(err => setError(err.message || 'Couldn’t load.')), []);
  useEffect(() => { load(); }, [load]);

  const canDelete = Boolean(info?.canDelete);
  const count = (id) => info?.counts?.[id];

  return (
    <Page>
      <div>
        <h1>Data</h1>
        <p className="sub">Permanently delete data from Élan — one kind at a time, or everything. <b>This can’t be undone.</b> Files are removed from storage too. Settings and admin accounts are never deleted here.</p>
      </div>
      {error && <Banner $bad>{error}</Banner>}
      {info && !canDelete && <Banner>You can see what’s stored, but only a <b>superadmin</b> can delete data.</Banner>}

      <Card $danger>
        <h2>⚠️ Delete everything</h2>
        <Everything>
          <div>
            <h3>Start over with an empty app</h3>
            <p>Runs every delete below, in one go.</p>
            <div className="cols">
              <Bullets items={EVERYTHING.map(id => dataSet(id).label.replace(/^Delete (all )?|^Remove all /, '').replace(/^./, c => c.toUpperCase()))} />
              <div><Bullets items={EVERYTHING_KEEPS} keeps /></div>
            </div>
          </div>
          <DelBtn $solid type="button" disabled={!canDelete} onClick={() => setConfirming('everything')}>Delete everything…</DelBtn>
        </Everything>
      </Card>

      {DATA_GROUPS.map(g => (
        <Card key={g.id}>
          <h2>{g.label}</h2>
          {DATA_SETS.filter(d => d.group === g.id).map(d => (
            <Row key={d.id}>
              <div>
                <div className="t"><b>{d.label}</b>{typeof count(d.id) === 'number' && <span className="n">{fmtNum(count(d.id))} {d.id === 'members' ? (count(d.id) === 1 ? 'user' : 'users') : 'stored'}</span>}</div>
                <Bullets items={d.includes} />
                <Bullets items={d.keeps} keeps />
                {d.warning && <Warn>⚠️ {d.warning}</Warn>}
              </div>
              <DelBtn type="button" disabled={!canDelete} onClick={() => setConfirming(d.id)}>Delete…</DelBtn>
            </Row>
          ))}
        </Card>
      ))}

      {info?.history?.length > 0 && (
        <Card>
          <h2>Recent deletions</h2>
          <History>
            {info.history.map(h => (
              <div key={h.id}>
                <b>{labelOf(h.dataset)}</b>
                <span>
                  {fmtNum(h.docs)} records{h.users ? ` · ${fmtNum(h.users)} accounts` : ''}{h.files ? ` · ${fmtNum(h.files)} files` : ''}
                  {h.failedFiles ? <span className="bad"> · {h.failedFiles} files couldn’t be removed</span> : ''}
                  {!h.done && <span className="bad"> · stopped part-way</span>} · {h.byName || 'An admin'} · {when(h.startedAt)}
                </span>
              </div>
            ))}
          </History>
        </Card>
      )}

      {confirming && <ConfirmDelete id={confirming} count={confirming === 'everything' ? null : count(confirming)} onClose={(changed) => { setConfirming(null); if (changed) load(); }} />}
    </Page>
  );
}

function ConfirmDelete({ id, count, onClose }) {
  const all = id === 'everything';
  const d = all ? null : dataSet(id);
  const phrase = all ? CONFIRM_ALL : CONFIRM_ONE;
  const [typed, setTyped] = useState('');
  const [state, setState] = useState(null);                 // { running, docs, files, users, failedFiles, kept, done, error }
  const running = state?.running;

  async function run() {
    const runId = newRunId();
    const total = { docs: 0, files: 0, users: 0, failedFiles: 0, kept: 0 };
    setState({ running: true, ...total });
    try {
      for (let i = 0; i < 200; i++) {
        const r = await callData('delete', { dataset: id, confirm: typed, runId });
        for (const k of ['docs', 'files', 'users']) total[k] += r[k] || 0;
        total.failedFiles = r.failedFiles || 0; total.kept = r.kept || 0;
        setState({ running: r.more, ...total, done: !r.more });
        if (!r.more) return;
      }
      setState({ ...total, error: 'This is taking a while — press Delete again to carry on where it stopped.' });
    } catch (err) {
      setState({ ...total, error: `${err.message || 'Something went wrong.'} Whatever was already deleted is gone; press Delete again to carry on.` });
    }
  }

  return (
    <Scrim onClick={e => e.target === e.currentTarget && !running && onClose(Boolean(state))}>
      <Dialog role="dialog" aria-modal="true" aria-label={all ? 'Delete everything' : d.label}>
        <h2>{all ? 'Delete everything?' : `${d.label}?`}</h2>
        <p>{all ? 'Every kind of data on this page will be permanently deleted.' : <>This permanently deletes{typeof count === 'number' ? <> <b>{fmtNum(count)}</b> {id === 'members' ? 'accounts and their data' : 'items'}</> : ' it'}. It can’t be undone.</>}</p>
        {all ? <Bullets items={EVERYTHING_KEEPS} keeps /> : <><Bullets items={d.includes} /><Bullets items={d.keeps} keeps />{d.warning && <Warn>⚠️ {d.warning}</Warn>}</>}
        {!state?.done && (
          <>
            <label htmlFor="del-confirm">Type <b style={{ fontFamily: 'ui-monospace, monospace', color: '#b91c1c' }}>{phrase}</b> to confirm</label>
            <input id="del-confirm" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={running} autoFocus />
          </>
        )}
        {state && (
          <Progress $done={state.done} $bad={Boolean(state.error)} role="status">
            {state.running ? 'Deleting… ' : state.done ? '✓ Done. ' : ''}
            {fmtNum(state.docs)} records{state.users ? `, ${fmtNum(state.users)} accounts` : ''}{state.files ? `, ${fmtNum(state.files)} files` : ''} deleted{state.running ? ' so far — keep this open.' : '.'}
            {state.done && state.kept > 0 && <><br />{fmtNum(state.kept)} kept{state.failedFiles ? ` because ${state.failedFiles} stored file${state.failedFiles === 1 ? '' : 's'} couldn’t be removed (try again later)` : ' (live right now, or still recording)'}.</>}
            {state.error && <><br />{state.error}</>}
          </Progress>
        )}
        <div className="btns">
          <Ghost type="button" onClick={() => onClose(Boolean(state))} disabled={running}>{state?.done ? 'Close' : 'Cancel'}</Ghost>
          {!state?.done && <DelBtn $solid type="button" onClick={run} disabled={running || typed !== phrase}>{running ? 'Deleting…' : 'Delete permanently'}</DelBtn>}
        </div>
      </Dialog>
    </Scrim>
  );
}
