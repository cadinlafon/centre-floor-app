import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { collection, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { auth, db } from '../../lib/firebase';
import { MEMBER_URL } from '../../lib/adminSite';
import { registrationRef, useRegistrationSettings } from '../../lib/registration';
import {
  ACCESS_IDS, ACCESS_TYPES, CLASS_CHOICES, CLASS_IDS, LINK_HOURS, OPTION_STATUS,
  isOpen, newOptionId, normalizeOption, normalizeRegistration, optionList, tidyRegistration, unavailableText,
} from '../../features/registration/shared';

// Élan Admin → Registration: open or close sign-ups, and manage the options on the Register page
// (free, studio, online, or new ones) — open, grayed out or hidden, what each sets up, and its text.
// Every option still needs the email code and an admin's approval in Access Approval.

const Page = styled.div`display: flex; flex-direction: column; gap: 1rem; max-width: 1100px; padding-bottom: 5rem;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0; font-size: 1.5rem; } .sub { color: var(--text-muted); font-size: 0.88rem; margin: 0.2rem 0 0; }
  .sub a { color: var(--amber); font-weight: 600; }`;
const Cols = styled.div`display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 1rem; align-items: start;
  @media (max-width: 980px) { grid-template-columns: 1fr; }`;
const Stack = styled.div`display: flex; flex-direction: column; gap: 1rem; min-width: 0;`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-size: 1rem; margin: 0 0 0.7rem; color: var(--text-primary); display: flex; align-items: center; gap: 0.5rem; } h2 .grow { flex: 1; }
  > p { font-size: 0.85rem; color: var(--text-secondary); line-height: 1.5; margin: 0 0 0.7rem; }`;
const Field = styled.div`margin-bottom: 0.85rem;
  label { display: block; font-weight: 600; font-size: 0.84rem; margin-bottom: 0.3rem; color: var(--text-primary); }
  input[type=text], textarea, select { width: 100%; box-sizing: border-box; padding: 0.55rem 0.7rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-primary); color: var(--text-primary); font: inherit; font-size: 0.9rem; }
  textarea { min-height: 70px; resize: vertical; } small { display: block; color: var(--text-muted); font-size: 0.76rem; margin-top: 0.25rem; }`;
const Row2 = styled.div`display: grid; grid-template-columns: 1fr 1fr; gap: 0 0.8rem; @media (max-width: 560px) { grid-template-columns: 1fr; }`;
const Check = styled.label`display: flex !important; gap: 0.5rem; align-items: flex-start; font-weight: 500 !important; font-size: 0.87rem !important; cursor: pointer; margin-bottom: 0.6rem !important;
  input { accent-color: #d97706; margin-top: 0.2rem; } small { display: block; color: var(--text-muted); font-size: 0.76rem; }`;
const Checks = styled.div`display: flex; flex-wrap: wrap; gap: 0.3rem 1rem; label { display: inline-flex !important; gap: 0.35rem; align-items: center; font-weight: 500 !important; margin: 0 !important; } input { accent-color: #d97706; }`;
const Btn = styled.button`border: none; border-radius: 10px; padding: 0.55rem 1rem; font-weight: 700; font-size: 0.86rem; cursor: pointer; white-space: nowrap;
  background: ${p => (p.$ghost ? 'var(--bg-secondary)' : p.$danger ? '#fee2e2' : 'linear-gradient(135deg, #78350f, #d97706)')};
  color: ${p => (p.$ghost ? 'var(--text-primary)' : p.$danger ? '#dc2626' : 'white')}; border: ${p => (p.$ghost ? '1.5px solid var(--border)' : 'none')};
  &:disabled { opacity: 0.45; cursor: not-allowed; }`;
const Small = styled(Btn)`padding: 0.3rem 0.6rem; font-size: 0.78rem; border-radius: 8px;`;
const Seg = styled.div`display: inline-flex; border: 1.5px solid var(--border); border-radius: 999px; overflow: hidden; flex-shrink: 0;
  button { border: none; background: var(--bg-card); color: var(--text-secondary); font-weight: 600; font-size: 0.78rem; padding: 0.35rem 0.7rem; cursor: pointer; }
  button + button { border-left: 1.5px solid var(--border); }
  button[aria-pressed='true'].open { background: #15803d; color: white; } button[aria-pressed='true'].grayed { background: #6b7280; color: white; } button[aria-pressed='true'].hidden { background: #374151; color: white; }`;
const Opt = styled.div`border: 1.5px solid ${p => (p.$editing ? 'var(--amber)' : 'var(--border)')}; border-radius: 12px; padding: 0.75rem 0.85rem; margin-bottom: 0.6rem; background: var(--bg-primary);
  .head { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; } .i { font-size: 1.4rem; } .name { font-weight: 700; color: var(--text-primary); }
  .meta { font-size: 0.76rem; color: var(--text-muted); width: 100%; margin-top: 0.15rem; } .grow { flex: 1; min-width: 120px; }
  .move { display: inline-flex; gap: 0.2rem; } .edit { margin-top: 0.8rem; padding-top: 0.8rem; border-top: 1px dashed var(--border); }`;
const Tag = styled.span`font-size: 0.64rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; border-radius: 999px; padding: 0.12rem 0.5rem;
  background: ${p => ({ online: '#e8f0fe', free: '#dcfce7' }[p.$type] || 'var(--warning-bg)')}; color: ${p => ({ online: '#2a5ab5', free: '#15803d' }[p.$type] || 'var(--warning)')};`;
const Banner = styled.div`font-size: 0.86rem; border-radius: 12px; padding: 0.7rem 0.9rem; line-height: 1.45;
  background: ${p => (p.$bad ? 'var(--error-bg)' : p.$warn ? 'var(--warning-bg)' : 'var(--success-bg, #ecfdf5)')}; color: ${p => (p.$bad ? 'var(--error)' : p.$warn ? 'var(--warning)' : 'var(--success, #047857)')};`;
const SaveBar = styled.div`position: sticky; bottom: 0.8rem; z-index: 5; display: flex; gap: 0.6rem; align-items: center; justify-content: flex-end; flex-wrap: wrap;
  background: var(--bg-card); border: 1.5px solid var(--amber); border-radius: 14px; padding: 0.6rem 0.8rem; box-shadow: 0 6px 24px var(--shadow);
  span { flex: 1; font-size: 0.86rem; color: var(--text-secondary); min-width: 160px; }`;
// A small copy of the Register page's list, so changes can be checked before saving.
const Preview = styled.div`display: grid; gap: 0.55rem;
  .p { text-align: left; border-radius: 12px; padding: 0.7rem 0.8rem; background: var(--bg-primary); border: 2px solid var(--border); }
  .p.feat { border-color: var(--amber); } .p.off { opacity: 0.5; filter: grayscale(1); }
  .t { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; font-family: Georgia, serif; font-weight: 700; font-size: 0.95rem; color: var(--text-primary); }
  .b { font-family: inherit; font-size: 0.6rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border-radius: 999px; padding: 0.1rem 0.45rem; background: var(--success-bg); color: var(--success); }
  .x { margin-left: auto; font-family: system-ui, sans-serif; font-size: 0.6rem; font-weight: 800; text-transform: uppercase; border-radius: 999px; padding: 0.1rem 0.45rem; background: var(--bg-secondary); color: var(--text-muted); border: 1px solid var(--border); }
  .d { font-size: 0.78rem; color: var(--text-secondary); margin: 0.25rem 0 0; line-height: 1.45; }
  h3 { font-family: Georgia, serif; text-align: center; margin: 0; color: var(--brown-dark); } .lead { text-align: center; font-size: 0.78rem; color: var(--text-muted); margin: 0 0 0.3rem; }`;

// What gets stored for each option (ids are the map keys; builtIn is worked out on read).
const stored = ({ id, builtIn, ...o }) => o;   // eslint-disable-line no-unused-vars
const toStore = (s) => ({ ...s, options: Object.fromEntries(Object.values(s.options).map(o => [o.id, stored(normalizeOption(o.id, o))])) });

export default function AdminRegistration() {
  const { settings, loading, exists } = useRegistrationSettings();
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [counts, setCounts] = useState({});

  // Start editing from what's saved (and again whenever someone else saves, if nothing's changed here).
  const savedJson = JSON.stringify(toStore(settings));
  const dirty = draft !== null && JSON.stringify(toStore(draft)) !== savedJson;
  const cur = draft || settings;

  useEffect(() => {
    getDocs(query(collection(db, 'accessRequests'), where('status', 'in', ['pending', 'approved'])))
      .then(snap => {
        const c = {};
        snap.docs.forEach(d => { const k = d.data().optionId || d.data().type || 'studio'; c[k] = (c[k] || 0) + 1; });
        setCounts(c);
      })
      .catch(() => {});
  }, []);

  const options = useMemo(() => optionList(cur, { all: true }), [cur]);
  const openCount = options.filter(o => isOpen(cur, o)).length;

  const update = (patch) => setDraft({ ...cur, ...patch });
  const setOpt = (id, patch) => update({ options: { ...cur.options, [id]: normalizeOption(id, { ...cur.options[id], ...patch }) } });

  function move(id, dir) {
    const list = options.map(o => o.id);
    const i = list.indexOf(id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ options: Object.fromEntries(list.map((oid, n) => [oid, { ...cur.options[oid], sort: n + 1 }])) });
  }

  function addOption() {
    const id = newOptionId('new option', cur.options);
    const sort = Math.max(0, ...options.map(o => o.sort)) + 1;
    update({ options: { ...cur.options, [id]: normalizeOption(id, { name: 'New option', icon: '✨', access: 'free', classes: ['monwed', 'tuethu', 'both', 'online'], defaultClass: 'online', status: 'grayed', sort, description: '' }) } });
    setEditing(id);
  }

  function removeOption(o) {
    if (!confirm(`Delete “${o.name}”? People who already asked for it are unaffected.`)) return;
    const next = { ...cur.options };
    delete next[o.id];
    update({ options: next });
    if (editing === o.id) setEditing(null);
  }

  async function save() {
    setMsg(null);
    const bad = Object.values(cur.options).find(o => !o.name.trim());
    if (bad) return setMsg({ bad: true, text: 'Every option needs a name.' });
    if (!cur.title.trim()) return setMsg({ bad: true, text: 'Give the Register page a title.' });
    setBusy(true);
    try {
      await setDoc(registrationRef(), { ...toStore(normalizeRegistration(tidyRegistration(toStore(cur)))), updatedAt: serverTimestamp(), updatedBy: auth.currentUser?.uid || null });
      setDraft(null);
      setMsg({ text: 'Saved — the Register page has updated.' });
    } catch (err) {
      setMsg({ bad: true, text: err.message || 'Couldn’t save. Please try again.' });
    }
    setBusy(false);
  }

  if (loading) return <Page><h1>Registration</h1><p className="sub">Loading…</p></Page>;

  return (
    <Page>
      <div>
        <h1>Registration</h1>
        <p className="sub">
          What people can sign up for on the <a href={`${MEMBER_URL}/register`} target="_blank" rel="noreferrer">Register page ↗</a>. Every option still needs an email code and your approval in <Link to="/access">Access Approval</Link>.
        </p>
      </div>

      {!exists && !dirty && <Banner $warn>These are the starting settings and they’re already live on the Register page. Press <b>Save</b> once to lock them in — after that, grayed-out and hidden options are also refused by the server, not just on the page.</Banner>}
      {cur.open && openCount === 0 && <Banner $bad>Registration is on, but no option is open — nobody can sign up. Set at least one option to <b>Open</b>, or turn registration off.</Banner>}
      {msg && <Banner $bad={msg.bad}>{msg.text}</Banner>}

      <Cols>
        <Stack>
          <Card>
            <h2><span className="grow">Options</span><Small type="button" onClick={addOption}>+ Add option</Small></h2>
            <p><b>Open</b> — people can pick it. <b>Grayed out</b> — shown but can’t be picked. <b>Hidden</b> — not shown. Use ↑ ↓ to change the order.</p>
            {options.map((o, idx) => (
              <Opt key={o.id} $editing={editing === o.id}>
                <div className="head">
                  <span className="i" aria-hidden="true">{o.icon || '•'}</span>
                  <span className="grow"><span className="name">{o.name}</span> <Tag $type={o.access}>{ACCESS_TYPES[o.access].label}</Tag></span>
                  <Seg role="group" aria-label={`${o.name} status`}>
                    {Object.entries(OPTION_STATUS).map(([k, v]) => (
                      <button key={k} type="button" className={k} aria-pressed={o.status === k} title={v.hint} onClick={() => setOpt(o.id, { status: k })}>{v.label}</button>
                    ))}
                  </Seg>
                  <span className="move">
                    <Small $ghost type="button" aria-label="Move up" disabled={idx === 0} onClick={() => move(o.id, -1)}>↑</Small>
                    <Small $ghost type="button" aria-label="Move down" disabled={idx === options.length - 1} onClick={() => move(o.id, 1)}>↓</Small>
                  </span>
                  <Small $ghost type="button" onClick={() => setEditing(editing === o.id ? null : o.id)}>{editing === o.id ? 'Done' : 'Edit'}</Small>
                  <span className="meta">
                    {ACCESS_TYPES[o.access].hint}
                    {o.access !== 'online' && ` · Class: ${o.askClass ? `they choose (${o.classes.map(c => CLASS_CHOICES[c].split(' (')[0]).join(', ')})` : CLASS_CHOICES[o.defaultClass]}`}
                    {counts[o.id] ? ` · ${counts[o.id]} open request${counts[o.id] === 1 ? '' : 's'}` : ''}
                  </span>
                </div>
                {editing === o.id && <OptionEditor o={o} onChange={(p) => setOpt(o.id, p)} onDelete={() => removeOption(o)} defaultNote={cur.unavailableNote} />}
              </Opt>
            ))}
            {!options.length && <p>No options yet — add one.</p>}
          </Card>

          <Card>
            <h2>Sign-ups</h2>
            <Check><input type="checkbox" checked={cur.open} onChange={e => update({ open: e.target.checked })} />
              <span>Registration is open<small>Turn off to close sign-ups completely. The Register page then shows the message below.</small></span></Check>
            <Field><label htmlFor="r-closed">Message when registration is closed</label>
              <textarea id="r-closed" value={cur.closedMessage} maxLength={400} onChange={e => update({ closedMessage: e.target.value })} /></Field>
            <Field><label htmlFor="r-link">Join links expire after</label>
              <select id="r-link" value={cur.linkHours} onChange={e => update({ linkHours: Number(e.target.value) })}>
                {[...new Set([...LINK_HOURS, cur.linkHours])].sort((a, b) => a - b).map(h => <option key={h} value={h}>{h % 24 ? `${h} hours` : `${h / 24} day${h === 24 ? '' : 's'} (${h} hours)`}</option>)}
              </select>
              <small>The one-time link emailed when you approve someone. Applies to links sent from now on.</small></Field>
          </Card>

          <Card>
            <h2>Register page text</h2>
            <Row2>
              <Field><label htmlFor="r-title">Page title</label><input id="r-title" type="text" value={cur.title} maxLength={60} onChange={e => update({ title: e.target.value })} /></Field>
              <Field><label htmlFor="r-off">Label on grayed-out options</label><input id="r-off" type="text" value={cur.unavailableNote} maxLength={80} onChange={e => update({ unavailableNote: e.target.value })} /><small>Each option can override this.</small></Field>
            </Row2>
            <Field><label htmlFor="r-intro">Intro line</label><input id="r-intro" type="text" value={cur.intro} maxLength={200} onChange={e => update({ intro: e.target.value })} /></Field>
            <Field><label htmlFor="r-done">Extra message after someone sends a request</label>
              <textarea id="r-done" value={cur.doneMessage} maxLength={400} placeholder="Optional — e.g. what happens next, or when you usually approve requests." onChange={e => update({ doneMessage: e.target.value })} /></Field>
            <Check><input type="checkbox" checked={cur.showStudioSignupLink} onChange={e => update({ showStudioSignupLink: e.target.checked })} />
              <span>Show “Register with the studio ↗” on studio options<small>The link is set in Billing → Settings.</small></span></Check>
          </Card>
        </Stack>

        <Card style={{ position: 'sticky', top: '1rem' }}>
          <h2>Preview</h2>
          {!cur.open ? (
            <Preview><h3>{cur.title}</h3><div className="p"><div className="t">🔒 Registration is closed</div><p className="d">{cur.closedMessage}</p></div></Preview>
          ) : (
            <Preview>
              <h3>{cur.title}</h3><p className="lead">{cur.intro}</p>
              {optionList(cur).map(o => (
                <div key={o.id} className={`p${!isOpen(cur, o) ? ' off' : o.highlight ? ' feat' : ''}`}>
                  <div className="t">{o.icon} {o.name}{o.badge && <span className="b">{o.badge}</span>}{!isOpen(cur, o) && <span className="x">{unavailableText(cur, o)}</span>}</div>
                  {o.description && <p className="d">{o.description}</p>}
                </div>
              ))}
              {!optionList(cur).length && <p className="d">Nothing is shown.</p>}
            </Preview>
          )}
        </Card>
      </Cols>

      {dirty && (
        <SaveBar>
          <span>You have unsaved changes.</span>
          <Btn $ghost type="button" onClick={() => { setDraft(null); setEditing(null); }} disabled={busy}>Discard</Btn>
          <Btn type="button" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
        </SaveBar>
      )}
      {!dirty && !exists && (
        <SaveBar><span>Not saved yet.</span><Btn type="button" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn></SaveBar>
      )}
    </Page>
  );
}

function OptionEditor({ o, onChange, onDelete, defaultNote }) {
  const toggleClass = (c, on) => {
    const classes = on ? [...o.classes, c] : o.classes.filter(x => x !== c);
    if (classes.length) onChange({ classes, ...(on && o.classes.length === 1 ? { askClass: true } : {}) });
  };
  return (
    <div className="edit">
      <Row2>
        <Field><label htmlFor={`o-name-${o.id}`}>Name</label><input id={`o-name-${o.id}`} type="text" value={o.name} maxLength={60} onChange={e => onChange({ name: e.target.value })} /></Field>
        <Row2>
          <Field><label htmlFor={`o-icon-${o.id}`}>Icon</label><input id={`o-icon-${o.id}`} type="text" value={o.icon} maxLength={8} placeholder="🎁" onChange={e => onChange({ icon: e.target.value })} /></Field>
          <Field><label htmlFor={`o-badge-${o.id}`}>Badge</label><input id={`o-badge-${o.id}`} type="text" value={o.badge} maxLength={30} placeholder="Optional" onChange={e => onChange({ badge: e.target.value })} /></Field>
        </Row2>
      </Row2>
      <Field><label htmlFor={`o-desc-${o.id}`}>Description</label><textarea id={`o-desc-${o.id}`} value={o.description} maxLength={400} onChange={e => onChange({ description: e.target.value })} /></Field>
      <Row2>
        <Field><label htmlFor={`o-access-${o.id}`}>What joining sets up</label>
          <select id={`o-access-${o.id}`} value={o.access} onChange={e => onChange({ access: e.target.value, classes: e.target.value === 'online' ? ['online'] : e.target.value === 'studio' ? ['monwed', 'tuethu', 'both'] : o.classes })}>
            {ACCESS_IDS.map(a => <option key={a} value={a}>{ACCESS_TYPES[a].label}</option>)}
          </select>
          <small>{ACCESS_TYPES[o.access].hint}</small></Field>
        <Field><label htmlFor={`o-note-${o.id}`}>Label when grayed out</label><input id={`o-note-${o.id}`} type="text" value={o.unavailableNote} maxLength={80} placeholder={defaultNote} onChange={e => onChange({ unavailableNote: e.target.value })} /><small>Leave empty to use the page-wide label.</small></Field>
      </Row2>
      {o.access !== 'online' && (
        <>
          <Field><label>Classes they can pick</label>
            <Checks>{CLASS_IDS.filter(c => o.access === 'free' || c !== 'online').map(c => (
              <label key={c}><input type="checkbox" checked={o.classes.includes(c)} onChange={e => toggleClass(c, e.target.checked)} />{CLASS_CHOICES[c]}</label>
            ))}</Checks>
            <small>With one class ticked, nobody is asked — they’re put in that class. You can still change it when you approve.</small></Field>
          {o.classes.length > 1 && (
            <Row2>
              <Field><label htmlFor={`o-def-${o.id}`}>Selected at first</label>
                <select id={`o-def-${o.id}`} value={o.defaultClass} onChange={e => onChange({ defaultClass: e.target.value })}>{o.classes.map(c => <option key={c} value={c}>{CLASS_CHOICES[c]}</option>)}</select></Field>
              <Check style={{ alignSelf: 'center' }}><input type="checkbox" checked={o.askClass} onChange={e => onChange({ askClass: e.target.checked })} /><span>Ask which class<small>Off: everyone gets the “selected at first” class.</small></span></Check>
            </Row2>
          )}
        </>
      )}
      <Check><input type="checkbox" checked={o.highlight} onChange={e => onChange({ highlight: e.target.checked })} /><span>Highlight it<small>An amber border on the Register page, to draw attention to it.</small></span></Check>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        {o.builtIn
          ? <small style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>Built-in option — set it to Hidden instead of deleting it.</small>
          : <Small $danger type="button" onClick={onDelete}>Delete option</Small>}
      </div>
    </div>
  );
}
