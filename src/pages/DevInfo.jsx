import styled from 'styled-components';

const Page = styled.div`padding: 1.25rem; max-width: 640px; margin: 0 auto;`;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.25rem;`;
const Sub = styled.p`font-size: 0.85rem; color: var(--text-muted); margin: 0 0 1.25rem;`;
const Card = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px;
  padding: 0.9rem 1.1rem; margin-bottom: 0.65rem; box-shadow: 0 1px 6px var(--shadow);
`;
const Name = styled.h3`font-size: 0.95rem; color: var(--text-primary); margin: 0 0 0.2rem;`;
const Desc = styled.p`font-size: 0.82rem; color: var(--text-secondary); margin: 0; line-height: 1.45;`;

const STACK = [
  { name: 'Firebase Authentication', desc: 'Email/password sign-in, password resets, and the ID tokens the media server uses to verify who is calling it.' },
  { name: 'Cloud Firestore', desc: 'The main database: users, access requests, invites, chat messages, notices, videos, billing, and settings, with security rules enforcing who can read or write each collection.' },
  { name: 'Firebase Storage', desc: 'Profile photos, access-controlled by storage rules.' },
  { name: 'Firebase Hosting', desc: 'Serves the app itself at centerfloorfitness.web.app.' },
  { name: 'Backblaze B2', desc: 'Private storage for recorded classes, thumbnails, and files shared in Class Chat. Nothing is public — every file is opened through a short-lived signed link.' },
  { name: 'Netlify Functions', desc: 'Two small server endpoints: one that reads the class calendar, one that checks permissions and hands out the signed Backblaze links.' },
  { name: 'Firebase Admin SDK', desc: 'Lets the media function read Firestore and verify sign-in tokens with full server-side privileges.' },
  { name: 'EmailJS', desc: 'Sends the verification-code and invite emails from the browser.' },
  { name: 'Google Calendar', desc: 'Public class calendar feed used for the calendar page and the next-class banner.' },
];

export default function DevInfo() {
  return (
    <Page>
      <Title>Dev Info</Title>
      <Sub>The services behind the app and what each one does.</Sub>
      {STACK.map(item => (
        <Card key={item.name}>
          <Name>{item.name}</Name>
          <Desc>{item.desc}</Desc>
        </Card>
      ))}
    </Page>
  );
}
