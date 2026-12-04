import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callBilling, createTestToken, useBillingSettings, useMyBilling, usePlans } from '../../lib/billing';
import { availableSessions, cardExpiryText, cardStatus, formatMoney, planSummary } from '../../features/billing/shared';
import { CardExpiryAlert } from '../../components/billing';
import { CardForm, PurchaseForm } from '../../components/billing';
import { Alert, GhostBtn, PrimaryBtn } from '../../components/billingStyles';
import { Skeleton } from '../../components/ui';
import BillingTabs from './BillingTabs';
import { paysPerSession } from '../../features/registration/shared';
import { Big, BuyBtn, Card, Line, List, Muted, Page, Pill, PlanRow, Plans, Scrim, Sheet, fmtDate } from './ui';

const STATUS = { succeeded: ['Paid', 'good'], skipped: ['Test — skipped', 'warn'], free: ['Free', 'good'], failed: ['Failed', 'bad'] };
const LEDGER = { purchase: 'Added', class: 'Live class', adjust: 'Adjusted by studio', 'subscription-canceled': 'Subscription canceled', 'subscription-resumed': 'Subscription resumed', 'subscription-ended': 'Subscription ended' };

function usePayments(uid) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!uid) return undefined;
    // Filter only (sorted here) so no composite index is needed.
    return onSnapshot(query(collection(db, 'payments'), where('uid', '==', uid)), snap => setRows(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))), () => setRows([]));
  }, [uid]);
  return rows;
}
function useLedger(uid) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!uid) return undefined;
    return onSnapshot(query(collection(db, 'billing', uid, 'ledger'), orderBy('at', 'desc'), limit(25)), snap => setRows(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => setRows([]));
  }, [uid]);
  return rows;
}

export default function Billing({ userProfile }) {
  const uid = userProfile?.uid;
  const { settings } = useBillingSettings();
  const { billing, loading } = useMyBilling(uid);
  const { plans } = usePlans({ kind: 'online' });
  const payments = usePayments(uid);
  const ledger = useLedger(uid);
  const [buying, setBuying] = useState(null);
  const [cardEdit, setCardEdit] = useState(false);
  const [card, setCard] = useState({ number: '', exp: '', cvc: '', name: '', zip: '' });
  const [cardErrors, setCardErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const avail = useMemo(() => availableSessions(billing), [billing]);
  const packs = plans.filter(p => p.type === 'pack');
  const online = paysPerSession(userProfile);
  const testMode = settings.paymentsMode === 'test';

  async function buy(payment) {
    setBusy(true); setMsg(null);
    try {
      await callBilling('purchase', { planId: buying.id, ...payment });
      setMsg({ ok: true, text: `${buying.name} added — enjoy class!` }); setBuying(null);
    } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }
  async function saveCard(e) {
    e.preventDefault();
    const tok = createTestToken(card);
    setCardErrors(tok.ok ? {} : tok.errors);
    if (!tok.ok) return;
    setBusy(true); setMsg(null);
    try { await callBilling('update-card', { token: tok.token }); setCardEdit(false); setCard({ number: '', exp: '', cvc: '', name: '', zip: '' }); setMsg({ ok: true, text: 'Card updated.' }); }
    catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }
  async function removeCard() {
    if (!window.confirm('Remove your saved card? Monthly renewals will need a new card.')) return;
    setBusy(true);
    try { await callBilling('remove-card'); setMsg({ ok: true, text: 'Card removed.' }); } catch (err) { setMsg({ ok: false, text: err.message }); }
    setBusy(false);
  }

  return (
    <Page>
      <div><h1>Billing</h1><p className="sub">Your class sessions, payment card and receipts.</p></div>
      <BillingTabs />
      {msg && <Alert $ok={msg.ok} role="status">{msg.text}</Alert>}
      {!cardEdit && <CardExpiryAlert card={billing.card} onUpdate={() => setCardEdit(true)} />}

      <Card>
        <h2>Class sessions</h2>
        {loading ? <Skeleton $w="40%" $h="2.4rem" /> : (
          <>
            <Big><span className="n">{avail.unlimited ? '∞' : avail.total}</span><span className="l">{avail.unlimited ? 'unlimited sessions this month' : `session${avail.total === 1 ? '' : 's'} available`}</span></Big>
            {!avail.unlimited && (avail.subLeft > 0 || avail.packs > 0) && (
              <Muted>{avail.subLeft > 0 && `${avail.subLeft} left on your monthly plan`}{avail.subLeft > 0 && avail.packs > 0 && ' · '}{avail.packs > 0 && `${avail.packs} from session packs (never expire)`}</Muted>
            )}
            <Muted>{online ? 'Each live class you join uses one session. Rejoining the same class is free.' : userProfile?.membership === 'free' ? 'You have free access — live classes don’t use sessions.' : 'Your studio membership includes app access — live classes don’t use sessions.'}</Muted>
          </>
        )}
      </Card>

      {packs.length > 0 && (
        <Card>
          <h2>Buy sessions</h2>
          <Plans>
            {packs.map(p => (
              <PlanRow key={p.id} $hl={p.highlight}>
                <div><div className="name">{p.name}</div><div className="sum">{planSummary(p, settings.currency)}</div>{p.description && <div className="desc">{p.description}</div>}</div>
                <BuyBtn type="button" onClick={() => { setMsg(null); setBuying(p); }} disabled={settings.paymentsMode === 'off'}>Buy</BuyBtn>
              </PlanRow>
            ))}
          </Plans>
          <Muted>Prefer a monthly plan? See <Link to="/subscription">Subscription</Link>.</Muted>
        </Card>
      )}

      <Card>
        <h2>Payment card</h2>
        {billing.card && !cardEdit ? (
          <>
            <Line><span><span className="t">{billing.card.brand} •••• {billing.card.last4}</span>{billing.card.expMonth ? <div className="s">{cardStatus(billing.card) === 'expired' ? 'Expired' : 'Expires'} {cardExpiryText(billing.card)}</div> : null}</span>
              {cardStatus(billing.card) === 'expired' ? <Pill $tone="bad">Expired</Pill> : cardStatus(billing.card) === 'expiring' ? <Pill $tone="warn">Expires soon</Pill> : null}</Line>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
              <GhostBtn type="button" onClick={() => setCardEdit(true)} disabled={busy}>Update card</GhostBtn>
              <GhostBtn type="button" onClick={removeCard} disabled={busy}>Remove</GhostBtn>
            </div>
          </>
        ) : cardEdit || !billing.card ? (
          cardEdit ? (
            <form onSubmit={saveCard} noValidate>
              <CardForm card={card} onChange={setCard} errors={cardErrors} disabled={busy} />
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                <GhostBtn type="button" onClick={() => setCardEdit(false)} disabled={busy}>Cancel</GhostBtn>
                <PrimaryBtn type="submit" disabled={busy} style={{ flex: 1 }}>{busy ? 'Saving…' : 'Save card'}</PrimaryBtn>
              </div>
            </form>
          ) : (
            <><Muted>No card saved yet.</Muted><GhostBtn type="button" style={{ marginTop: '0.6rem' }} onClick={() => setCardEdit(true)}>Add a card</GhostBtn></>
          )
        ) : null}
      </Card>

      <Card>
        <h2>Receipts</h2>
        {payments === null ? <Skeleton $h="3rem" /> : !payments.length ? <Muted>No payments yet.</Muted> : (
          <List>
            {payments.map(p => {
              const [label, tone] = STATUS[p.status] || [p.status, ''];
              return (
                <Line key={p.id}>
                  <span><span className="t">{p.description}</span><div className="s">{fmtDate(p.createdAt)}{p.card ? ` · ${p.card.brand} •••• ${p.card.last4}` : ''}</div></span>
                  <span className="r"><div className="t">{formatMoney(p.amountCents, p.currency)}</div><Pill $tone={tone}>{label}</Pill></span>
                </Line>
              );
            })}
          </List>
        )}
      </Card>

      <Card>
        <h2>Session activity</h2>
        {ledger === null ? <Skeleton $h="3rem" /> : !ledger.length ? <Muted>Nothing yet.</Muted> : (
          <List>
            {ledger.map(l => (
              <Line key={l.id}>
                <span><span className="t">{LEDGER[l.type] || l.type}</span><div className="s">{l.note}{l.at ? ` · ${fmtDate(l.at)}` : ''}</div></span>
                <span className="r t">{l.delta > 0 ? `+${l.delta}` : l.delta < 0 ? l.delta : l.source === 'unlimited' ? 'Included' : ''}</span>
              </Line>
            ))}
          </List>
        )}
      </Card>

      {buying && (
        <Scrim onClick={() => !busy && setBuying(null)}>
          <Sheet role="dialog" aria-modal="true" aria-label={`Buy ${buying.name}`} onClick={e => e.stopPropagation()}>
            <h3>{buying.name}</h3>
            <p className="sum">{planSummary(buying, settings.currency)}</p>
            <PurchaseForm plan={buying} cardOnFile={billing.card} testMode={testMode} currency={settings.currency} busy={busy} onSubmit={buy} onCancel={() => setBuying(null)} />
            {msg && !msg.ok && <Alert role="alert">{msg.text}</Alert>}
          </Sheet>
        </Scrim>
      )}
    </Page>
  );
}
