import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import PublicLayout from './PublicLayout';
import { db } from '../../lib/firebase';
import { useBillingSettings, usePlans } from '../../lib/billing';
import { useRegistrationSettings } from '../../lib/registration';
import { CLASS_CHOICES, isOpen, optionList, unavailableText } from '../../features/registration/shared';
import { sendVerificationCode, sixDigitCode } from '../../lib/email';
import { isEmail, planSummary } from '../../features/billing/shared';
import { Alert, Field, PrimaryBtn } from '../../components/billingStyles';
import DailyLimitPopup from '../../components/DailyLimitPopup';
import { registrationPaused } from '../../lib/dailyLimit';

// Register → (1) an option → (2) class, name, email → (3) email code → request sent.
// The options (free, studio, online, and any an admin adds) and whether each is open, grayed
// out or hidden come from Élan Admin → Registration. Every option still needs the email code and
// an admin's approval; the person then gets a one-time secure link to set their password (and,
// for paid online options, choose a plan and pay).

const Wrap = styled.div`max-width: 560px; margin: 0 auto; padding: 1.8rem 1.1rem 1rem;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); text-align: center; margin: 0 0 0.3rem; font-size: 1.6rem; }
  .lead { text-align: center; color: var(--text-muted); margin: 0 0 1.4rem; font-size: 0.92rem; line-height: 1.5; }`;
const Steps = styled.ol`display: flex; justify-content: center; gap: 0.4rem; list-style: none; padding: 0; margin: 0 0 1.2rem;
  li { width: 34px; height: 6px; border-radius: 999px; background: var(--border); } li.on { background: #d97706; }`;
const Options = styled.div`display: grid; gap: 0.8rem;`;
const Option = styled.button`
  text-align: left; display: flex; flex-direction: column; gap: 0.35rem; padding: 1.1rem 1.1rem; border-radius: 16px; cursor: pointer; font: inherit; color: inherit;
  background: var(--bg-card); border: 2px solid ${p => (p.$on ? 'var(--amber)' : 'var(--border)')}; box-shadow: 0 2px 12px var(--shadow);
  .top { display: flex; align-items: center; gap: 0.6rem; } .i { font-size: 1.7rem; }
  h2 { font-family: Georgia, serif; font-size: 1.15rem; margin: 0; color: var(--text-primary); }
  .badge { font-size: 0.66rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; background: var(--success-bg); color: var(--success); border-radius: 999px; padding: 0.15rem 0.55rem; }
  .badge.free { background: #dcfce7; color: #15803d; }
  .off { font-size: 0.66rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; background: var(--bg-secondary); color: var(--text-muted); border: 1px solid var(--border); border-radius: 999px; padding: 0.15rem 0.55rem; margin-left: auto; }
  p { margin: 0; color: var(--text-secondary); font-size: 0.88rem; line-height: 1.5; }
  &:disabled { cursor: not-allowed; opacity: 0.5; filter: grayscale(1); box-shadow: none; }
`;
const Card = styled.form`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.2rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  .chosen { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 0.6rem 0.8rem; margin-bottom: 1rem; font-size: 0.88rem; }
  .chosen button { border: none; background: none; color: var(--amber); font-weight: 700; cursor: pointer; }
  .code { letter-spacing: 0.5em; text-align: center; font-size: 1.4rem !important; font-weight: 700; }`;
const Note = styled.p`font-size: 0.82rem; color: var(--text-muted); line-height: 1.5; margin: 0.5rem 0 0; a, button.link { color: var(--amber); font-weight: 600; background: none; border: none; padding: 0; cursor: pointer; font-size: inherit; }`;
const Done = styled.div`text-align: center; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.6rem 1.2rem; box-shadow: 0 2px 10px var(--shadow);
  .i { font-size: 2.6rem; } h2 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0.4rem 0; } p { color: var(--text-secondary); line-height: 1.55; font-size: 0.92rem; margin: 0 0 0.6rem; }`;

const isPast = (ms) => Date.now() > ms;
const inMinutes = (m) => Date.now() + m * 60 * 1000;

export default function Register() {
  const [params] = useSearchParams();
  const { settings } = useBillingSettings();
  const { settings: reg, loading } = useRegistrationSettings();
  const { plans } = usePlans({ kind: 'online' });
  const wanted = params.get('option') || params.get('type');
  const [optionId, setOptionId] = useState(wanted || null);
  const [step, setStep] = useState(wanted ? 2 : 1);
  const [form, setForm] = useState({ name: '', email: '', cls: '' });
  const [code, setCode] = useState({ sent: '', typed: '', expires: 0 });
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [atLimit, setAtLimit] = useState(false);
  const timer = useRef(null);
  const planId = params.get('plan');
  const plan = plans.find(p => p.id === planId);

  // An option that isn't open (or a link to one that's since been closed) goes back to the list.
  const option = isOpen(reg, reg.options[optionId]) ? reg.options[optionId] : null;
  const shown = step === 4 ? 4 : option ? step : 1;
  const access = option?.access;
  const cls = option ? (option.askClass && option.classes.includes(form.cls) ? form.cls : option.defaultClass) : '';

  useEffect(() => () => clearInterval(timer.current), []);
  function startCooldown() {
    setCooldown(60);
    clearInterval(timer.current);
    timer.current = setInterval(() => setCooldown(c => { if (c <= 1) { clearInterval(timer.current); return 0; } return c - 1; }), 1000);
  }

  function choose(o) { setOptionId(o.id); setForm(f => ({ ...f, cls: o.defaultClass })); setStep(2); setError(''); }

  async function sendCode(e) {
    e?.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Please enter your name.');
    if (!isEmail(form.email)) return setError('Please enter a valid email address.');
    setBusy(true);
    if (await registrationPaused()) { setBusy(false); return setAtLimit(true); }
    try {
      const c = sixDigitCode();
      await sendVerificationCode(form.name.trim(), form.email.trim(), c);
      setCode({ sent: c, typed: '', expires: inMinutes(15) });
      setStep(3);
      startCooldown();
    } catch (err) {
      console.error(err);
      setError('We couldn’t send the email. Check the address and try again.');
    }
    setBusy(false);
  }

  async function verify(e) {
    e.preventDefault();
    setError('');
    if (isPast(code.expires)) return setError('That code has expired — send a new one.');
    if (code.typed.trim() !== code.sent) return setError('That code doesn’t match. Check your email and try again.');
    setBusy(true);
    if (await registrationPaused()) { setBusy(false); return setAtLimit(true); }
    try {
      await setDoc(doc(collection(db, 'accessRequests')), {
        name: form.name.trim().slice(0, 80), email: form.email.trim().toLowerCase().slice(0, 200), status: 'pending',
        type: access, class: cls, optionId: option.id, optionName: option.name,
        preferredPlanId: access === 'online' ? (plan?.id || null) : null,
        requestedAt: serverTimestamp(),
      });
      setStep(4);
    } catch (err) {
      console.error(err);
      setError(err?.code === 'permission-denied'
        ? 'This option isn’t available right now. Please go back and pick another.'
        : 'Something went wrong sending your request. Please try again.');
    }
    setBusy(false);
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const options = optionList(reg);

  if (loading) return <PublicLayout><Wrap><h1>Register</h1><p className="lead">Loading…</p></Wrap></PublicLayout>;

  if (!reg.open && shown !== 4) {
    return (
      <PublicLayout>
        <Wrap>
          <h1>{reg.title.trim() || 'Register'}</h1>
          <Done role="status">
            <div className="i">🔒</div>
            <h2>Registration is closed</h2>
            <p>{reg.closedMessage}</p>
            <Link to="/contact" style={{ color: 'var(--amber)', fontWeight: 700 }}>Contact the studio</Link>
            <Note style={{ textAlign: 'center' }}>Already have an account? <Link to="/login">Log in</Link></Note>
          </Done>
        </Wrap>
      </PublicLayout>
    );
  }

  return (
    <PublicLayout>
      {atLimit && <DailyLimitPopup onClose={() => setAtLimit(false)} />}
      <Wrap>
        <h1>{reg.title.trim() || 'Register'}</h1>
        <p className="lead">{shown === 1 ? reg.intro : shown === 4 ? '' : 'Request access to the Élan app.'}</p>
        {shown < 4 && <Steps aria-label={`Step ${shown} of 3`}>{[1, 2, 3].map(n => <li key={n} className={n <= shown ? 'on' : ''} />)}</Steps>}

        {shown === 1 && (
          <Options>
            {options.map(o => {
              const open = isOpen(reg, o);
              return (
                <Option key={o.id} type="button" $on={(optionId === o.id || o.highlight) && open} disabled={!open} aria-disabled={!open} onClick={() => open && choose(o)}>
                  <span className="top">
                    {o.icon && <span className="i" aria-hidden="true">{o.icon}</span>}
                    <h2>{o.name}</h2>
                    {o.badge && <span className={`badge${o.access === 'free' ? ' free' : ''}`}>{o.badge}</span>}
                    {!open && <span className="off">{unavailableText(reg, o)}</span>}
                  </span>
                  {o.description && <p>{o.description}</p>}
                </Option>
              );
            })}
            {!options.some(o => isOpen(reg, o)) && <Alert role="status">There’s nothing open to register for right now. Please check back soon, or <Link to="/contact">contact the studio</Link>.</Alert>}
            <Note style={{ textAlign: 'center' }}>Already have an account? <Link to="/login">Log in</Link></Note>
          </Options>
        )}

        {shown === 2 && (
          <Card onSubmit={sendCode} noValidate>
            <div className="chosen">
              <span>{option.icon ? `${option.icon} ` : ''}{option.name}{plan && access === 'online' ? ` · ${plan.name}` : ''}</span>
              <button type="button" onClick={() => { setStep(1); setError(''); }}>Change</button>
            </div>
            {option.askClass && (
              <Field><label htmlFor="g-class">Your class</label>
                <select id="g-class" value={cls} onChange={set('cls')}>{option.classes.map(v => <option key={v} value={v}>{CLASS_CHOICES[v]}</option>)}</select>
              </Field>
            )}
            {access === 'studio' && reg.showStudioSignupLink && (
              <Note style={{ margin: '-0.4rem 0 1rem' }}>Not signed up for in-person classes yet? <a href={settings.studioSignupUrl} target="_blank" rel="noreferrer">Register with the studio ↗</a> too.</Note>
            )}
            {access === 'online' && plan && <Note style={{ margin: '-0.4rem 0 1rem' }}>{planSummary(plan, settings.currency)} — you’ll confirm your plan and pay once you’re approved.</Note>}
            {access === 'free' && <Note style={{ margin: '-0.4rem 0 1rem' }}>No payment needed — the studio just needs to approve your request.</Note>}
            <Field><label htmlFor="g-name">Full name</label><input id="g-name" autoComplete="name" value={form.name} onChange={set('name')} maxLength={80} /></Field>
            <Field><label htmlFor="g-email">Email</label><input id="g-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} maxLength={200} /></Field>
            <PrimaryBtn type="submit" disabled={busy}>{busy ? 'Sending…' : 'Request access'}</PrimaryBtn>
            <Note>We’ll email you a 6-digit code to confirm it’s really you.</Note>
            {error && <Alert role="alert">{error}</Alert>}
          </Card>
        )}

        {shown === 3 && (
          <Card onSubmit={verify} noValidate>
            <Note style={{ margin: '0 0 1rem', textAlign: 'center' }}>We sent a code to <b>{form.email}</b>. It expires in 15 minutes.</Note>
            <Field><label htmlFor="g-code">Verification code</label>
              <input id="g-code" className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code.typed} onChange={e => setCode({ ...code, typed: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <PrimaryBtn type="submit" disabled={busy || code.typed.length !== 6}>{busy ? 'Sending request…' : 'Verify & send request'}</PrimaryBtn>
            <Note style={{ textAlign: 'center' }}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : <button type="button" className="link" onClick={sendCode} disabled={busy}>Resend code</button>}
              {' · '}<button type="button" className="link" onClick={() => setStep(2)}>Change email</button>
            </Note>
            {error && <Alert role="alert">{error}</Alert>}
          </Card>
        )}

        {shown === 4 && (
          <Done role="status">
            <div className="i">📬</div>
            <h2>Request sent!</h2>
            <p>Thanks, {form.name.trim().split(' ')[0]}. The studio will review your request. Once you’re approved, we’ll email <b>{form.email}</b> a secure link to set your password{access === 'online' ? ', choose your plan and pay' : ''}.</p>
            {reg.doneMessage && <p>{reg.doneMessage}</p>}
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>The link works once and expires after {reg.linkHours} hours, so keep an eye on your inbox (and spam folder).</p>
            <Link to="/" style={{ color: 'var(--amber)', fontWeight: 700 }}>Back to home</Link>
          </Done>
        )}
      </Wrap>
    </PublicLayout>
  );
}
