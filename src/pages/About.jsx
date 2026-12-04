import styled from 'styled-components';

const Page = styled.div`padding: 1.25rem; max-width: 640px; margin: 0 auto;`;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 1rem;`;
const Card = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px;
  padding: 1.1rem 1.25rem; box-shadow: 0 1px 6px var(--shadow);
  p { font-size: 0.9rem; color: var(--text-secondary); line-height: 1.55; margin: 0 0 0.75rem; }
  p:last-child { margin-bottom: 0; }
`;

export default function About() {
  return (
    <Page>
      <Title>About Élan</Title>
      <Card>
        <p>
          Élan Fitness Method is the home for your class community — your schedule,
          class chats, notices, live classes, and recorded classes in one place.
        </p>
        <p>
          Have an idea or run into a problem? Use <strong>Report Page</strong> from the
          profile menu at the top of the screen.
        </p>
      </Card>
    </Page>
  );
}
