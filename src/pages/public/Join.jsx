import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { signInWithEmailAndPassword } from 'firebase/auth';
import styled from 'styled-components';
import PublicLayout from './PublicLayout';
import { auth } from '../../lib/firebase';
import { callAccess } from '../../lib/access';
import { createTestToken, useBillingSettings, usePlans } from '../../lib/billing';
import { passwordProblems } from '../../features/billing/shared';
import { CardForm, PasswordChecklist, PlanPicker } from '../../components/billing';
import { Alert, EMPTY_CARD, Field, PrimaryBtn } from '../../components/billingStyles';
import DailyLimitPopup from '../../components/DailyLimitPopup';
import { DAILY_LIMIT_CODE } from '../../lib/dailyLimit';

// /join/<token> — the one-time secure link from the approval email.
// Studio and free members set a password; paid online members also choose a plan and pay.

const Wrap = styled.div`max-width: 520px; margin: 0 auto; padding: 1.6rem 1.1rem 1rem;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.25rem; font-size: 1.55rem; } .lead { color: var(--text-muted); margin: 0 0 1.2rem; font-size: 0.9rem; }`;
const Step = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.1rem; margin-bottom: 1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-size: 1rem; margin: 0 0 0.85rem; color: var(--text-primary); }
  .chip { background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 10px; padding: 0.65rem 0.9rem; text-align: center; font-weight: 600; color: var(--brown-dark); margin-bottom: 1rem; word-break: break-all; }`;
const Center = styled.div`text-align: center; padding: 2rem 1rem; .i { font-size: 2.6rem; } h2 { font-family: Georgia, serif; color: var(--brown-dark); } p { color: var(--text-secondary); line-height: 1.5; } a { color: var(--amber); font-weight: 700; }`;

const CLASS_LABEL = { monwed: 'Mon / Wed class', tuethu: 'Tue / Thu class', both: 'Both classes', online: 'Online only' };
const PROBLEM = {
  used: ['✅', 'This link was already used', 'Your account is set up — just sign in.'],
  expired: ['⏰', 'This link has expired', 'Join links only last a few days. Ask the studio to send you a new one.'],
  limit: ['⏳', 'We have hit our daily limit', 'Please try again tomorrow. Your link still works.'],
  invalid: ['🔒', 'This link isn’t valid', 'Check that you opened the whole link from your email, or ask the studio for a new one.'],
};

export default function Join() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { settings } = useBillingSettings();
  const { plans } = usePlans({ kind: 'online' });
  const [invite, setInvite] = useState(null);           // null = checking
  const [pw, setPw] = useState({ password: '', confirm: '' });
  const [picked, setPicked] = useState('');
  const [card, setCard] = useState(EMPTY_CARD);
  const [skip, setSkip] = useState(false);
  const [cardErrors, setCardErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [atLimit, setAtLimit] = useState(false);

  useEffect(() => {
    let off = false;
    callAccess('check', { token }).then(r => { if (!off) setInvite(r); }).catch((err) => {
      if (off) return;
      if (err.code === DAILY_LIMIT_CODE) { setAtLimit(true); setInvite({ valid: false, reason: 'limit' }); }
      else setInvite({ valid: false, reason: 'invalid' });
    });
    return () => { off = true; };
  }, [token]);

  const online = invite?.type === 'online';
  const preferred = invite?.preferredPlanId;
  const planId = plans.some(p => p.id === picked) ? picked : plans.some(p => p.id === preferred) ? preferred : (plans.find(p => p.highlight) || plans[0])?.id || '';
  const plan = useMemo(() => plans.find(p => p.id === planId), [plans, planId]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (passwordProblems(pw.password).length) return setError('Your password doesn’t meet all the requirements yet.');
    if (pw.password !== pw.confirm) return setError('Passwords don’t match.');
    const payload = { token, password: pw.password };
    if (online) {
      if (!plan) return setError('Please choose a plan.');
      payload.planId = plan.id;
      if (plan.priceCents > 0) {
        if (skip) payload.skipPayment = true;
        else {
          const tok = createTestToken(card);
          setCardErrors(tok.ok ? {} : tok.errors);
          if (!tok.ok) return setError('Please check your card details.');
          payload.paymentToken = tok.token;
        }
      }
    }
    setBusy(true);
    try {
      const r = await callAccess('redeem', payload);
      await signInWithEmailAndPassword(auth, r.email, pw.password);
      navigate('/home', { replace: true });
    } catch (err) {
      if (err.code === DAILY_LIMIT_CODE) setAtLimit(true);
      else setError(err.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  if (!invite) return <PublicLayout><Center role="status"><div className="i">🔐</div><p>Checking your link…</p></Center></PublicLayout>;
  if (!invite.valid) {
    const [i, t, p] = PROBLEM[invite.reason] || PROBLEM.invalid;
    return <PublicLayout>{atLimit && <DailyLimitPopup onClose={() => setAtLimit(false)} />}<Center><div className="i">{i}</div><h2>{t}</h2><p>{p}</p><p><Link to="/login">Sign in</Link> · <Link to="/contact">Contact the studio</Link></p></Center></PublicLayout>;
  }

  return (
    <PublicLayout>
      {atLimit && <DailyLimitPopup onClose={() => setAtLimit(false)} />}
      <Wrap>
        <h1>Welcome, {invite.name.split(' ')[0]}! 🎉</h1>
        <p className="lead">You’re approved for <b>{invite.type === 'free' ? `${invite.optionName || 'Free access'} · ` : ''}{CLASS_LABEL[invite.class] || 'Élan'}</b>. {online ? 'Set your password, choose your sessions and you’re in.' : 'Set your password and you’re in.'}</p>
        <form onSubmit={submit} noValidate>
          <Step>
            <h2>1 · Your password</h2>
            <div className="chip">{invite.email}</div>
            <Field><label htmlFor="j-pass">Password</label><input id="j-pass" type="password" autoComplete="new-password" value={pw.password} onChange={e => setPw({ ...pw, password: e.target.value })} /><PasswordChecklist password={pw.password} /></Field>
            <Field><label htmlFor="j-confirm">Confirm password</label><input id="j-confirm" type="password" autoComplete="new-password" value={pw.confirm} onChange={e => setPw({ ...pw, confirm: e.target.value })} />
              {pw.confirm && pw.confirm === pw.password && <div className="hint" style={{ color: 'var(--success)' }}>✓ Passwords match</div>}
            </Field>
          </Step>
          {online && (
            <>
              <Step>
                <h2>2 · Choose your sessions</h2>
                <PlanPicker plans={plans} value={planId} onChange={setPicked} currency={settings.currency} />
              </Step>
              {plan && plan.priceCents > 0 && (
                <Step>
                  <h2>3 · Payment</h2>
                  {settings.paymentsMode === 'off'
                    ? <Alert>Online payments aren’t open right now. <Link to="/contact">Contact the studio</Link> to finish joining.</Alert>
                    : <CardForm card={card} onChange={setCard} errors={cardErrors} disabled={busy} showSkip={settings.paymentsMode === 'test'} skip={skip} onSkip={setSkip} amountCents={plan.priceCents} currency={settings.currency} />}
                </Step>
              )}
            </>
          )}
          <PrimaryBtn type="submit" disabled={busy || (online && (!plan || settings.paymentsMode === 'off'))}>
            {busy ? 'Setting up your account…' : online && plan?.priceCents > 0 && !skip ? 'Create account & pay' : 'Create account'}
          </PrimaryBtn>
          {error && <Alert role="alert">{error}</Alert>}
        </form>
      </Wrap>
    </PublicLayout>
  );
}
