import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { callBilling, useBillingSettings, useMyBilling, usePlans } from '../../lib/billing';
import { advanceSubscription, formatMoney, planSummary } from '../../features/billing/shared';
import { CardExpiryAlert, PurchaseForm } from '../../components/billing';
import { Alert, GhostBtn } from '../../components/billingStyles';
import { Skeleton } from '../../components/ui';
import BillingTabs from './BillingTabs';
import { Big, BuyBtn, Card, Muted, Page, Pill, PlanRow, Plans, Scrim, Sheet, fmtDate } from './ui';

export default function Subscription({ userProfile }) {
  const { settings } = useBillingSettings();
  const { billing, loading } = useMyBilling(userProfile?.uid);
  const { plans } = usePlans({ kind: 'online' });
  const [choosing, setChoosing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const sub = useMemo(() => advanceSubscription(billing.subscription).subscription, [billing.subscription]);
  const active = sub?.status === 'active' || sub?.status === 'past_due';
  const monthly = plans.filter(p => p.type === 'subscription');
  const testMode = settings.paymentsMode === 'test';

  async function act(action, text) {
    setBusy(true); setMsg(null);
    try { await callBilling(action); setMsg({ ok: true, text }); } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }
  async function start(payment) {
    setBusy(true); setMsg(null);
    try { await callBilling('purchase', { planId: choosing.id, ...payment }); setMsg({ ok: true, text: `You’re on ${choosing.name}.` }); setChoosing(null); }
    catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }

  return (
    <Page>
      <div><h1>Subscription</h1><p className="sub">A monthly plan gives you a set number of sessions every month.</p></div>
      <BillingTabs />
      {msg && <Alert $ok={msg.ok} role="status">{msg.text}</Alert>}
      <CardExpiryAlert card={billing.card} renewing={Boolean(sub && sub.status !== 'ended' && !sub.cancelAtPeriodEnd)} />

      <Card>
        <h2>Your plan</h2>
        {loading ? <Skeleton $w="60%" $h="1.6rem" /> : !active ? (
          <Muted>{sub?.status === 'ended' ? `Your ${sub.name} plan ended on ${fmtDate(sub.endedAt)}.` : 'You don’t have a monthly plan.'} {monthly.length ? 'Pick one below,' : ''} or buy single sessions on <Link to="/billing">Billing</Link>.</Muted>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-primary)' }}>{sub.name}</div>
                <div style={{ color: 'var(--brown-dark)', fontWeight: 600, fontSize: '0.9rem' }}>{formatMoney(sub.priceCents, settings.currency)}/month</div>
              </div>
              {sub.status === 'past_due' ? <Pill $tone="bad">Payment problem</Pill> : sub.cancelAtPeriodEnd ? <Pill $tone="warn">Ends {fmtDate(sub.periodEnd)}</Pill> : <Pill $tone="good">Active</Pill>}
            </div>
            <Big style={{ marginTop: '0.8rem' }}>
              {sub.sessions ? <><span className="n">{Math.max(0, sub.sessions - (sub.used || 0))}</span><span className="l">of {sub.sessions} sessions left this month</span></> : <><span className="n">∞</span><span className="l">unlimited sessions</span></>}
            </Big>
            <Muted>{sub.cancelAtPeriodEnd ? `Canceled — you keep your sessions until ${fmtDate(sub.periodEnd)}, then it won’t renew.` : `Renews ${fmtDate(sub.periodEnd)} for ${formatMoney(sub.priceCents, settings.currency)}${billing.card ? ` on ${billing.card.brand} •••• ${billing.card.last4}` : ''}. Unused monthly sessions don’t roll over.`}</Muted>
            {sub.status === 'past_due' && <Muted>We couldn’t renew your plan. Update your card on <Link to="/billing">Billing</Link>.</Muted>}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.8rem', flexWrap: 'wrap' }}>
              {sub.cancelAtPeriodEnd
                ? <GhostBtn type="button" disabled={busy} onClick={() => act('resume-subscription', 'Your plan will keep renewing.')}>Keep my plan</GhostBtn>
                : <GhostBtn type="button" disabled={busy} onClick={() => { if (window.confirm(`Cancel ${sub.name}? You keep your sessions until ${fmtDate(sub.periodEnd)}.`)) act('cancel-subscription', 'Canceled. Your plan won’t renew.'); }}>Cancel plan</GhostBtn>}
            </div>
          </>
        )}
      </Card>

      <Card>
        <h2>{active ? 'Change plan' : 'Monthly plans'}</h2>
        {!monthly.length ? <Muted>No monthly plans are offered right now.</Muted> : (
          <>
            <Plans>
              {monthly.map(p => {
                const current = active && sub.planId === p.id;
                return (
                  <PlanRow key={p.id} $hl={p.highlight}>
                    <div><div className="name">{p.name}</div><div className="sum">{planSummary(p, settings.currency)}</div>{p.description && <div className="desc">{p.description}</div>}</div>
                    {current ? <Pill $tone="good">Current</Pill> : <BuyBtn type="button" disabled={settings.paymentsMode === 'off'} onClick={() => { setMsg(null); setChoosing(p); }}>{active ? 'Switch' : 'Start'}</BuyBtn>}
                  </PlanRow>
                );
              })}
            </Plans>
            {active && <Muted>Switching starts the new plan today and charges its first month now.</Muted>}
          </>
        )}
      </Card>

      {choosing && (
        <Scrim onClick={() => !busy && setChoosing(null)}>
          <Sheet role="dialog" aria-modal="true" aria-label={`Start ${choosing.name}`} onClick={e => e.stopPropagation()}>
            <h3>{choosing.name}</h3>
            <p className="sum">{planSummary(choosing, settings.currency)} · renews monthly, cancel any time</p>
            <PurchaseForm plan={choosing} cardOnFile={billing.card} testMode={testMode} currency={settings.currency} busy={busy} onSubmit={start} onCancel={() => setChoosing(null)} submitLabel={`Start — ${formatMoney(choosing.priceCents, settings.currency)}/month`} />
            {msg && !msg.ok && <Alert role="alert">{msg.text}</Alert>}
          </Sheet>
        </Scrim>
      )}
    </Page>
  );
}
