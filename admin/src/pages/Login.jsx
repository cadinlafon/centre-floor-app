import { useState } from 'react';
import styled from 'styled-components';
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@shared/lib/firebase';
import { Btn, ErrorText, Field } from '../ui';
import { recordUnlock } from '../lock/lockLogic';

const Wrap = styled.div`min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; background: var(--bg-primary);`;
const Card = styled.div`
  width: 100%; max-width: 400px; background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px; padding: 2.2rem 1.8rem; box-shadow: 0 4px 24px var(--shadow);
  h1 { font-family: Georgia, serif; text-align: center; color: var(--brown-dark); margin: 0 0 0.2rem; font-size: 1.8rem; }
  .sub { text-align: center; color: var(--text-muted); font-size: 0.85rem; margin: 0 0 1.5rem; }
  .link { background: none; border: none; color: var(--text-muted); text-decoration: underline; cursor: pointer; font-size: 0.8rem; display: block; margin: 0.9rem auto 0; }
  .ok { color: var(--success); font-size: 0.85rem; text-align: center; margin: 0.6rem 0 0; }
`;

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!email || !password) { setError('Enter your email and password.'); return; }
    setBusy(true); setError(''); setNote('');
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      recordUnlock(cred.user.uid); // the password was just typed; don't ask for it again
      const profile = await getDoc(doc(db, 'users', cred.user.uid));
      if (!profile.exists() || !['admin', 'superadmin'].includes(profile.data().role)) {
        await signOut(auth);
        setError('This account doesn’t have admin access.');
      }
    } catch (err) {
      const code = err?.code || '';
      setError(['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(code) ? 'Incorrect email or password.'
        : code === 'auth/too-many-requests' ? 'Too many attempts. Try again later.' : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  async function reset() {
    if (!email.trim()) { setError('Type your email above first, then press “Forgot password”.'); return; }
    try { await sendPasswordResetEmail(auth, email.trim().toLowerCase()); } catch { /* same message either way, so this can't reveal which emails exist */ }
    setError(''); setNote('If that email has an account, a reset link is on its way.');
  }

  return (
    <Wrap>
      <Card as="form" onSubmit={submit}>
        <h1>Élan Admin</h1>
        <p className="sub">App &amp; live classes · admins only</p>
        <Field><label htmlFor="e">Email</label><input id="e" type="text" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field><label htmlFor="p">Password</label><input id="p" type="password" style={{ width: '100%', padding: '0.55rem 0.75rem', border: '1.5px solid var(--border)', borderRadius: 9, background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box', fontSize: '0.9rem' }} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <Btn $v="primary" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Signing in…' : 'Sign in'}</Btn>
        {error && <ErrorText role="alert">{error}</ErrorText>}
        {note && <p className="ok" role="status">{note}</p>}
        <button type="button" className="link" onClick={reset}>Forgot password?</button>
      </Card>
    </Wrap>
  );
}
