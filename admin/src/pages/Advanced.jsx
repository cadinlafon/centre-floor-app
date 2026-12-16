import { useState } from 'react';
import { Banner, Btn, BtnRow, Card, Check, ErrorText, Field, Grid, Page, PageHead, Small, Stat } from '../ui';
import { useAdminLock } from '../lock/context';
import { MAX_MINUTES, MIN_MINUTES, clampMinutes, isValidPin, passkeysSupported } from '../lock/lockLogic';

const METHODS = [['passkey', 'Face ID / Touch ID'], ['password', 'Account password'], ['pin', 'PIN']];

export default function Advanced() {
  const lock = useAdminLock();
  const { settings, keys, host, isSuper } = lock;
  const [draft, setDraft] = useState(null);
  const [pin, setPin] = useState({ open: false, a: '', b: '' });
  const [note, setNote] = useState({ tone: '', text: '' });
  const [busy, setBusy] = useState(false);
  const view = draft || settings;
  const passkeys = keys?.passkeys || [];
  const here = passkeys.filter(p => p.host === host);
  const change = (patch) => { setDraft({ ...view, ...patch }); setNote({ tone: '', text: '' }); };

  // Every change shows either what happened or why it didn't.
  async function run(task, done) {
    setBusy(true); setNote({ tone: '', text: '' });
    try { if ((await task()) !== false) setNote({ tone: 'good', text: done }); }
    catch (err) {
      setNote({ tone: 'bad', text: err?.name === 'InvalidStateError' ? 'Face ID is already set up on this device.'
        : err?.name === 'NotAllowedError' ? 'Face ID setup was cancelled.' : err?.message || 'That didn’t work.' });
    } finally { setBusy(false); }
  }
  const confirmed = (task) => async () => ((await lock.confirmIdentity()) ? task() : false);

  const save = () => run(confirmed(async () => { await lock.saveSettings(view); setDraft(null); }), 'Saved.');
  const savePin = () => {
    if (!isValidPin(pin.a)) return setNote({ tone: 'bad', text: 'A PIN is 4 to 10 digits.' });
    if (pin.a !== pin.b) return setNote({ tone: 'bad', text: 'The two PINs don’t match.' });
    return run(confirmed(async () => { await lock.setPin(pin.a); setPin({ open: false, a: '', b: '' }); }), 'PIN saved.');
  };
  const pinInput = (key, label) => (
    <Field><label htmlFor={`pin-${key}`}>{label}</label>
      <input id={`pin-${key}`} type="password" inputMode="numeric" autoComplete="off" value={pin[key]} onChange={e => setPin({ ...pin, [key]: e.target.value.replace(/\D/g, '').slice(0, 10) })} style={{ width: '100%', padding: '0.55rem 0.75rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box', fontSize: '1rem' }} />
    </Field>
  );

  return (
    <Page>
      <PageHead title="Advanced" sub="The lock on Élan Admin: how you get in, and when it locks again.">
        {settings.enabled && <Btn type="button" onClick={lock.lockNow}>🔒 Lock now</Btn>}
      </PageHead>
      {note.text && <Banner $tone={note.tone} role="status">{note.text}</Banner>}

      <Grid>
        <Card title="Your Face ID and PIN">
          {!passkeysSupported() ? <Small>This browser can’t use Face ID or Touch ID.</Small> : (
            <>
              {passkeys.map(p => (
                <Stat key={p.id}>
                  <span>{p.label || 'Device'}{p.host === host ? '' : ` · on ${p.host}`}</span>
                  <Btn $sm type="button" disabled={busy} onClick={() => run(confirmed(() => lock.removePasskey(p.id)), 'Removed.')}>Remove</Btn>
                </Stat>
              ))}
              <p style={{ margin: '0.6rem 0' }}><Small>{here.length ? 'Face ID is set up here.' : 'Set up Face ID (or Touch ID) on each device you use for Admin.'}</Small></p>
              <Btn $v={here.length ? undefined : 'primary'} type="button" disabled={busy || !settings.passkey} onClick={() => run(lock.addPasskey, 'Face ID is ready.')}>
                {here.length ? 'Set up again' : 'Set up Face ID on this device'}
              </Btn>
              {!settings.passkey && <p><Small>Face ID is turned off for admins.</Small></p>}
            </>
          )}
          <div style={{ borderTop: '1px solid var(--border)', margin: '1rem 0 0.8rem' }} />
          {pin.open ? (
            <>
              {pinInput('a', 'New PIN (4–10 digits)')}
              {pinInput('b', 'Same PIN again')}
              <BtnRow>
                <Btn $v="primary" type="button" disabled={busy} onClick={savePin}>Save PIN</Btn>
                <Btn type="button" onClick={() => setPin({ open: false, a: '', b: '' })}>Cancel</Btn>
              </BtnRow>
            </>
          ) : (
            <BtnRow>
              <Btn type="button" disabled={!settings.pin} onClick={() => setPin({ open: true, a: '', b: '' })}>{keys?.pin ? 'Change PIN' : 'Set a PIN'}</Btn>
              {keys?.pin && <Btn type="button" disabled={busy} onClick={() => run(confirmed(lock.removePin), 'PIN removed.')}>Remove PIN</Btn>}
              {!settings.pin && <Small>PIN is turned off for admins.</Small>}
            </BtnRow>
          )}
        </Card>

        <Card title="Admin security (all admins)">
          {!isSuper && <Banner style={{ marginBottom: '0.8rem' }}>Only a superadmin can change these.</Banner>}
          <Check><input type="checkbox" disabled={!isSuper} checked={view.enabled} onChange={e => change({ enabled: e.target.checked })} /> Lock Élan Admin</Check>
          <Field as="fieldset" disabled={!isSuper || !view.enabled} style={{ border: 0, padding: 0, margin: '0.8rem 0' }}>
            <div className="l">Ways to unlock</div>
            {METHODS.map(([key, label]) => (
              <Check key={key}>
                <input type="checkbox" checked={view[key]} onChange={e => change({ [key]: e.target.checked })} disabled={view[key] && METHODS.filter(([k]) => view[k]).length === 1} /> {label}
              </Check>
            ))}
            <small>Someone with no other way set up on their device can still use their password, so nobody gets locked out.</small>
          </Field>
          <Check><input type="checkbox" disabled={!isSuper || !view.enabled} checked={view.timeoutEnabled} onChange={e => change({ timeoutEnabled: e.target.checked })} /> Lock again after inactivity</Check>
          <Field style={{ marginTop: '0.6rem' }}>
            <label htmlFor="minutes">Minutes without activity</label>
            <input
              id="minutes" type="number" min={MIN_MINUTES} max={MAX_MINUTES} disabled={!isSuper || !view.enabled || !view.timeoutEnabled}
              value={view.timeoutMinutes} onChange={e => change({ timeoutMinutes: e.target.value })} onBlur={e => change({ timeoutMinutes: clampMinutes(e.target.value) })}
            />
            <small>Uploading, deleting data and broadcasting don’t count as inactivity.</small>
          </Field>
          {isSuper && <Btn $v="primary" type="button" disabled={!draft || busy} onClick={save}>Save</Btn>}
          {note.tone === 'bad' && <ErrorText>{note.text}</ErrorText>}
        </Card>
      </Grid>
    </Page>
  );
}
