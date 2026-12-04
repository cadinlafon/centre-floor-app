import { useState } from 'react';
import styled from 'styled-components';
import { Link } from 'react-router-dom';
import { PASSWORD_RULES, cardExpiryText, cardStatus, formatMoney, planSummary } from '../features/billing/shared';
import { Field, GhostBtn, PrimaryBtn, Row2 } from './billingStyles';
import { createTestToken } from '../lib/billing';

// ── password ─────────────────────────────────────────────────────────────────
const Checklist = styled.ul`
  list-style: none; margin: 0.4rem 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0.15rem 0.6rem;
  li { font-size: 0.78rem; color: var(--text-muted); } li.ok { color: var(--success, #047857); }
  @media (max-width: 380px) { grid-template-columns: 1fr; }
`;
export function PasswordChecklist({ password }) {
  return (
    <Checklist aria-label="Password requirements">
      {PASSWORD_RULES.map(r => {
        const ok = r.test(password || '');
        return <li key={r.id} className={ok ? 'ok' : ''}>{ok ? '✓' : '○'} {r.label}</li>;
      })}
    </Checklist>
  );
}

// ── plans ────────────────────────────────────────────────────────────────────
const PlanGrid = styled.div`display: grid; gap: 0.6rem;`;
const PlanOption = styled.label`
  position: relative; display: flex; gap: 0.75rem; align-items: flex-start; padding: 0.85rem 0.95rem; border-radius: 12px; cursor: pointer;
  border: 2px solid ${p => (p.$on ? 'var(--amber)' : 'var(--border)')}; background: ${p => (p.$on ? 'var(--warning-bg)' : 'var(--bg-secondary)')};
  input { margin-top: 0.2rem; accent-color: #d97706; width: auto; }
  .name { font-weight: 700; color: var(--text-primary); font-size: 0.95rem; }
  .sum { font-size: 0.85rem; color: var(--brown-dark); font-weight: 600; margin-top: 0.1rem; }
  .desc { font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem; line-height: 1.4; }
  .tag { position: absolute; top: -0.55rem; right: 0.8rem; background: #d97706; color: white; font-size: 0.62rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; border-radius: 999px; padding: 0.15rem 0.5rem; }
`;
export function PlanPicker({ plans, value, onChange, currency, name = 'plan' }) {
  if (!plans.length) return <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No online plans are available yet. Please check back soon or contact the studio.</p>;
  return (
    <PlanGrid role="radiogroup" aria-label="Choose a plan">
      {plans.map(p => (
        <PlanOption key={p.id} $on={value === p.id}>
          {p.highlight && <span className="tag">Popular</span>}
          <input type="radio" name={name} value={p.id} checked={value === p.id} onChange={() => onChange(p.id)} />
          <span>
            <div className="name">{p.name}</div>
            <div className="sum">{planSummary(p, currency)}</div>
            {p.description && <div className="desc">{p.description}</div>}
          </span>
        </PlanOption>
      ))}
    </PlanGrid>
  );
}

// ── card (test processor) ────────────────────────────────────────────────────
const CardBox = styled.div`
  border: 1.5px solid var(--border); border-radius: 14px; padding: 0.95rem 0.95rem 0.2rem; background: var(--bg-card);
  .head { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
  .title { font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 0.45rem; }
  .test { font-size: 0.62rem; font-weight: 800; letter-spacing: 0.06em; background: #2563eb; color: white; border-radius: 999px; padding: 0.15rem 0.5rem; }
  .skip { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); cursor: pointer;
    border: 1.5px dashed var(--border); border-radius: 999px; padding: 0.3rem 0.7rem; input { accent-color: #d97706; } }
  .tip { font-size: 0.76rem; color: var(--text-muted); margin: -0.4rem 0 0.8rem; line-height: 1.45; }
`;

const groups = (digits) => digits.replace(/(\d{4})(?=\d)/g, '$1 ');
const formatNumber = (v) => groups(String(v).replace(/\D/g, '').slice(0, 19));
const formatExp = (v) => {
  const d = String(v).replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};


/**
 * Card entry for the TEST processor. `showSkip` puts the "skip payment" checkbox next
 * to it — only shown while the studio has payments in test mode.
 */
export function CardForm({ card, onChange, errors = {}, disabled, showSkip, skip, onSkip, amountCents, currency }) {
  const set = (k, v) => onChange({ ...card, [k]: v });
  const off = disabled || skip;
  return (
    <CardBox>
      <div className="head">
        <span className="title">💳 Payment{amountCents != null && <span style={{ color: 'var(--brown-dark)' }}>· {formatMoney(amountCents, currency)}</span>}<span className="test">TEST MODE</span></span>
        {showSkip && (
          <label className="skip">
            <input type="checkbox" checked={Boolean(skip)} onChange={e => onSkip(e.target.checked)} disabled={disabled} />
            Skip payment (testing)
          </label>
        )}
      </div>
      <p className="tip">Payments aren’t live yet — no card is charged. Try <b>4242 4242 4242 4242</b> with any future date and CVC; <b>4000 0000 0000 0002</b> is declined.</p>
      <Field $error={errors.number}>
        <label htmlFor="cc-number">Card number</label>
        <input id="cc-number" inputMode="numeric" autoComplete="cc-number" placeholder="1234 1234 1234 1234" value={card.number} disabled={off} onChange={e => set('number', formatNumber(e.target.value))} />
        {errors.number && !skip && <div className="err">{errors.number}</div>}
      </Field>
      <Row2>
        <Field $error={errors.exp}>
          <label htmlFor="cc-exp">Expiry</label>
          <input id="cc-exp" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY" value={card.exp} disabled={off} onChange={e => set('exp', formatExp(e.target.value))} />
          {errors.exp && !skip && <div className="err">{errors.exp}</div>}
        </Field>
        <Field $error={errors.cvc}>
          <label htmlFor="cc-cvc">CVC</label>
          <input id="cc-cvc" inputMode="numeric" autoComplete="cc-csc" placeholder="123" maxLength={4} value={card.cvc} disabled={off} onChange={e => set('cvc', e.target.value.replace(/\D/g, ''))} />
          {errors.cvc && !skip && <div className="err">{errors.cvc}</div>}
        </Field>
      </Row2>
      <Row2>
        <Field $error={errors.name}>
          <label htmlFor="cc-name">Name on card</label>
          <input id="cc-name" autoComplete="cc-name" value={card.name} disabled={off} onChange={e => set('name', e.target.value)} />
          {errors.name && !skip && <div className="err">{errors.name}</div>}
        </Field>
        <Field $error={errors.zip}>
          <label htmlFor="cc-zip">ZIP / postal code</label>
          <input id="cc-zip" autoComplete="postal-code" value={card.zip} disabled={off} onChange={e => set('zip', e.target.value.slice(0, 10))} />
          {errors.zip && !skip && <div className="err">{errors.zip}</div>}
        </Field>
      </Row2>
    </CardBox>
  );
}

// ── buying a plan (member pages) ─────────────────────────────────────────────
const PayChoice = styled.div`
  display: grid; gap: 0.5rem; margin-bottom: 0.8rem;
  label { display: flex; gap: 0.55rem; align-items: center; padding: 0.65rem 0.8rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-secondary); font-size: 0.9rem; cursor: pointer; }
  input { accent-color: #d97706; }
`;

/**
 * Pay for `plan` with the card on file or a new card (test processor). Calls onSubmit with
 * the payment part of the request: { useCardOnFile } | { token } | { skipPayment }.
 */
export function PurchaseForm({ plan, cardOnFile, testMode, currency, busy, onSubmit, onCancel, submitLabel }) {
  const savedExpired = cardStatus(cardOnFile) === 'expired';
  const [mode, setMode] = useState(cardOnFile && !savedExpired ? 'saved' : 'new');
  const [card, setCard] = useState({ number: '', exp: '', cvc: '', name: '', zip: '' });
  const [skip, setSkip] = useState(false);
  const [errors, setErrors] = useState({});
  const free = plan.priceCents === 0;

  function submit(e) {
    e.preventDefault();
    if (free) return onSubmit({});
    if (skip) return onSubmit({ skipPayment: true });
    if (mode === 'saved') return onSubmit({ useCardOnFile: true });
    const tok = createTestToken(card);
    setErrors(tok.ok ? {} : tok.errors);
    if (tok.ok) onSubmit({ token: tok.token });
  }

  return (
    <form onSubmit={submit} noValidate>
      {!free && cardOnFile && (
        <PayChoice role="radiogroup" aria-label="Pay with">
          <label style={savedExpired ? { opacity: 0.6 } : undefined}><input type="radio" checked={mode === 'saved'} onChange={() => setMode('saved')} disabled={skip || savedExpired} /> {cardOnFile.brand} •••• {cardOnFile.last4}{savedExpired && <b style={{ color: 'var(--error)' }}> · expired {cardExpiryText(cardOnFile)}</b>}</label>
          <label><input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} disabled={skip} /> Use a different card</label>
        </PayChoice>
      )}
      {!free && (mode === 'new' || !cardOnFile) && (
        <CardForm card={card} onChange={setCard} errors={errors} disabled={busy} showSkip={testMode} skip={skip} onSkip={setSkip} amountCents={plan.priceCents} currency={currency} />
      )}
      {!free && mode === 'saved' && cardOnFile && testMode && (
        <label style={{ display: 'inline-flex', gap: '0.4rem', fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>
          <input type="checkbox" checked={skip} onChange={e => setSkip(e.target.checked)} style={{ accentColor: '#d97706' }} /> Skip payment (testing)
        </label>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
        {onCancel && <GhostBtn type="button" onClick={onCancel} disabled={busy}>Cancel</GhostBtn>}
        <PrimaryBtn type="submit" disabled={busy} style={{ flex: 1 }}>{busy ? 'Processing…' : submitLabel || (free ? 'Confirm' : `Pay ${formatMoney(plan.priceCents, currency)}`)}</PrimaryBtn>
      </div>
    </form>
  );
}

// ── expired / expiring card alert ────────────────────────────────────────────
const ExpiryBox = styled.div`
  display: flex; gap: 0.7rem; align-items: flex-start; margin: 0.75rem 0 0; padding: 0.8rem 0.95rem; border-radius: 12px; font-size: 0.88rem; line-height: 1.45;
  background: ${p => (p.$bad ? 'var(--error-bg)' : 'var(--warning-bg, #fffbeb)')}; color: ${p => (p.$bad ? 'var(--error)' : 'var(--warning, #92400e)')};
  border: 1.5px solid ${p => (p.$bad ? 'var(--error)' : 'var(--warning, #d97706)')};
  .i { font-size: 1.25rem; line-height: 1; } b { display: block; margin-bottom: 0.15rem; }
  button, a { margin-top: 0.45rem; display: inline-block; border: none; border-radius: 8px; padding: 0.4rem 0.8rem; font-weight: 700; font-size: 0.82rem; cursor: pointer; text-decoration: none;
    background: ${p => (p.$bad ? 'var(--error)' : '#d97706')}; color: white; }
`;

/** Warns when the saved card has expired (or expires within 30 days). Renders nothing otherwise. */
export function CardExpiryAlert({ card, renewing = false, onUpdate }) {
  const status = cardStatus(card);
  if (status !== 'expired' && status !== 'expiring') return null;
  const bad = status === 'expired';
  return (
    <ExpiryBox $bad={bad} role="alert">
      <span className="i" aria-hidden="true">{bad ? '⛔' : '⚠️'}</span>
      <div>
        <b>{bad ? 'Your card on file has expired' : 'Your card on file expires soon'}</b>
        {card.brand} •••• {card.last4} {bad ? 'expired' : 'expires'} {cardExpiryText(card)}.{' '}
        {bad ? (renewing ? 'Your monthly plan can’t renew until you add a new card.' : 'Add a new card to keep paying for sessions.') : 'Update it now so nothing is interrupted.'}
        <div>{onUpdate ? <button type="button" onClick={onUpdate}>Update card</button> : <Link to="/billing">Update card</Link>}</div>
      </div>
    </ExpiryBox>
  );
}
