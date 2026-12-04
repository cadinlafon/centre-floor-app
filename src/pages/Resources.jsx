import { useNavigate } from 'react-router-dom';
import styled from 'styled-components';

const Page = styled.div`padding: 1.25rem; max-width: 640px; margin: 0 auto;`;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.25rem;`;
const Sub = styled.p`font-size: 0.85rem; color: var(--text-muted); margin: 0 0 1.25rem;`;
const Item = styled.button`
  display: flex; align-items: center; gap: 0.85rem; width: 100%; text-align: left;
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px;
  padding: 0.9rem 1.1rem; margin-bottom: 0.65rem; cursor: pointer;
  box-shadow: 0 1px 6px var(--shadow); transition: border-color 0.15s;
  &:hover { border-color: var(--amber); }
  span.icon { font-size: 1.4rem; }
  strong { display: block; color: var(--text-primary); font-size: 0.95rem; }
  small { color: var(--text-muted); font-size: 0.8rem; }
`;
const Note = styled.p`font-size: 0.8rem; color: var(--text-muted); text-align: center; margin: 1.25rem 0 0;`;

const LINKS = [
  { icon: '🎬', title: 'Recorded Classes', sub: 'Watch past sessions', path: '/videos' },
  { icon: '🎵', title: 'Playlist', sub: 'Class music', path: '/playlist' },
];

export default function Resources() {
  const navigate = useNavigate();
  return (
    <Page>
      <Title>Resources</Title>
      <Sub>Helpful links and materials.</Sub>
      {LINKS.map(link => (
        <Item key={link.path} onClick={() => navigate(link.path)}>
          <span className="icon">{link.icon}</span>
          <span><strong>{link.title}</strong><small>{link.sub}</small></span>
        </Item>
      ))}
      <Note>More resources will be added here.</Note>
    </Page>
  );
}
