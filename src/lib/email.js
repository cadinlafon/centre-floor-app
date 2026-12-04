import emailjs from '@emailjs/browser';

// The studio's EmailJS account (same service and templates the app has always used).
const SERVICE_ID = 'service_kmyet4g';
const VERIFY_TEMPLATE_ID = 'template_o0v471g';   // { to_name, to_email, code }
const INVITE_TEMPLATE_ID = 'template_gopxech';   // { to_name, to_email, link }
const PUBLIC_KEY = 'K7Ti5RWt7zcniRrII';

export function sendVerificationCode(name, email, code) {
  return emailjs.send(SERVICE_ID, VERIFY_TEMPLATE_ID, { to_name: name, to_email: email, code }, PUBLIC_KEY);
}

/** The approval email: a one-time link to finish joining (/join/<token>). */
export function sendJoinLink(name, email, link) {
  return emailjs.send(SERVICE_ID, INVITE_TEMPLATE_ID, { to_name: name, to_email: email, link }, PUBLIC_KEY);
}

export function sixDigitCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, '0');
}
