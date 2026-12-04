import { useState } from 'react';
import styled from 'styled-components';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import PublicLayout from './PublicLayout';
import { db } from '../../lib/firebase';
import { useBillingSettings } from '../../lib/billing';
import { isEmail } from '../../features/billing/shared';
import { Alert, Field, PrimaryBtn } from '../../components/billingStyles';

const Wrap = styled.div`max-width: 520px; margin: 0 auto; padding: 1.8rem 1.1rem 1rem;
  h1 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.2rem; font-size: 1.55rem; }
  .lead { color: var(--text-muted); margin: 0 0 1.2rem; font-size: 0.9rem; }`;
const Card = styled.div`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.1rem; box-shadow: 0 2px 10px var(--shadow); margin-bottom: 1rem;`;
const Ways = styled.ul`list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; a { color: var(--brown-dark); font-weight: 600; text-decoration: none; } li { font-size: 0.92rem; }`;

/** Contact the studio: direct details (set in admin) and a message form admins read in the app. */
export default function Contact() {
  const { settings } = useBillingSettings();
  const [form, setForm] = useState({ name: '', email: '', message: '' });
  const [state, setState] = useState({ busy: false, sent: false, error: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const ig = settings.contactInstagram?.replace(/^@/, '');

  async function send(e) {
    e.preventDefault();
    if (!form.name.trim() || !isEmail(form.email) || !form.message.trim()) { setState({ ...state, error: 'Please add your name, a valid email and a message.' }); return; }
    setState({ busy: true, sent: false, error: '' });
    try {
      await addDoc(collection(db, 'contactMessages'), { name: form.name.trim().slice(0, 80), email: form.email.trim().slice(0, 200), message: form.message.trim().slice(0, 2000), status: 'new', createdAt: serverTimestamp() });
      setState({ busy: false, sent: true, error: '' });
    } catch {
      setState({ busy: false, sent: false, error: 'Couldn’t send your message. Please try again.' });
    }
  }

  return (
    <PublicLayout>
      <Wrap>
        <h1>Contact us</h1>
        <p className="lead">Questions about classes, pricing or the app? We’d love to hear from you.</p>
        {(settings.contactEmail || settings.contactPhone || ig) && (
          <Card>
            <Ways>
              {settings.contactEmail && <li>✉️ <a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a></li>}
              {settings.contactPhone && <li>📞 <a href={`tel:${settings.contactPhone.replace(/[^\d+]/g, '')}`}>{settings.contactPhone}</a></li>}
              {ig && <li>📸 <a href={`https://instagram.com/${ig}`} target="_blank" rel="noreferrer">@{ig}</a></li>}
            </Ways>
          </Card>
        )}
        <Card>
          {state.sent ? (
            <Alert $ok role="status">Thanks, {form.name.split(' ')[0]}! Your message was sent — we’ll reply to {form.email}.</Alert>
          ) : (
            <form onSubmit={send} noValidate>
              <Field><label htmlFor="c-name">Name</label><input id="c-name" autoComplete="name" value={form.name} onChange={set('name')} maxLength={80} /></Field>
              <Field><label htmlFor="c-email">Email</label><input id="c-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} maxLength={200} /></Field>
              <Field><label htmlFor="c-msg">Message</label><textarea id="c-msg" rows={5} value={form.message} onChange={set('message')} maxLength={2000} /></Field>
              <PrimaryBtn type="submit" disabled={state.busy}>{state.busy ? 'Sending…' : 'Send message'}</PrimaryBtn>
              {state.error && <Alert role="alert">{state.error}</Alert>}
            </form>
          )}
        </Card>
      </Wrap>
    </PublicLayout>
  );
}
