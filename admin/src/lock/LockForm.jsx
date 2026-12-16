import { useEffect, useRef, useState } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { auth } from '@shared/lib/firebase';
import { Btn, ErrorText, Field, Small } from '../ui';
import { countPinFail, passkeysSupported, pinFails, unlockMethods, verifyPasskey, verifyPin } from './lockLogic';

const inputStyle = { width: '100%', padding: '0.6rem 0.75rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box', fontSize: '1rem', textAlign: 'center' };
const full = { width: '100%', minHeight: 44, marginTop: '0.5rem' };

/** Face ID, PIN or password — used by the lock screen and by "confirm it's you". */
export default function LockForm({ settings, keys, auto = false, onUnlocked }) {
  const user = auth.currentUser;
  const host = window.location.hostname;
  const [mode, setMode] = useState(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const methods = unlockMethods({
    settings, keys, host, passkeys: passkeysSupported(), pinFails: pinFails(),
    hasPassword: Boolean(user?.providerData?.some(p => p.providerId === 'password')),
  });
  const current = mode && methods[mode] ? mode : methods.pin ? 'pin' : methods.password ? 'password' : null;

  async function faceId(quiet) {
    setError('');
    try {
      await verifyPasskey(keys.passkeys.filter(p => p.host === host).map(p => p.id));
      onUnlocked();
    } catch {
      // The automatic try may be refused until you tap; only complain about a tap that failed.
      if (!quiet) setError('Face ID didn’t work. Try again, or use another way.');
    }
  }

  const tried = useRef(false);
  useEffect(() => {
    if (!auto || !methods.passkey || tried.current) return;
    tried.current = true;
    faceId(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, methods.passkey]);

  async function submit(e) {
    e.preventDefault();
    if (!value) return;
    setBusy(true); setError('');
    try {
      if (current === 'pin') {
        if (!(await verifyPin(value, keys.pin))) {
          countPinFail(); setValue('');
          setError(pinFails() >= 5 ? 'Too many wrong PINs. Use your password.' : 'Incorrect PIN.');
          return;
        }
      } else {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, value));
      }
      onUnlocked();
    } catch (err) {
      setError(['auth/wrong-password', 'auth/invalid-credential'].includes(err?.code) ? 'Incorrect password.'
        : err?.code === 'auth/too-many-requests' ? 'Too many attempts. Try again later.' : 'Couldn’t check that. Are you online?');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {methods.passkey && <Btn $v="primary" type="button" style={{ ...full, marginTop: 0, marginBottom: '0.9rem' }} onClick={() => faceId(false)}>Unlock with Face ID</Btn>}
      {current && (
        <>
          <Field style={{ marginBottom: 0 }}>
            <label htmlFor="lock-secret">{current === 'pin' ? 'PIN' : 'Account password'}</label>
            <input
              id="lock-secret" key={current} type="password" style={inputStyle} value={value}
              inputMode={current === 'pin' ? 'numeric' : undefined} autoComplete={current === 'pin' ? 'off' : 'current-password'}
              onChange={e => setValue(current === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 10) : e.target.value)}
            />
          </Field>
          <Btn $v={methods.passkey ? undefined : 'primary'} type="submit" style={full} disabled={busy || !value}>{busy ? 'Checking…' : 'Unlock'}</Btn>
        </>
      )}
      {current === 'pin' && methods.password && <Btn type="button" style={full} onClick={() => { setMode('password'); setValue(''); setError(''); }}>Use account password</Btn>}
      {current === 'password' && methods.pin && <Btn type="button" style={full} onClick={() => { setMode('pin'); setValue(''); setError(''); }}>Use PIN</Btn>}
      {methods.fallback && <p style={{ margin: '0.7rem 0 0' }}><Small>Password is offered because you haven’t set up another way on this device.</Small></p>}
      {error && <ErrorText role="alert">{error}</ErrorText>}
    </form>
  );
}
