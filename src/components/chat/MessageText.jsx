import { Fragment, useMemo } from 'react';
import styled from 'styled-components';
import { tokenize } from '../../features/chat/text';

// Chat text with clickable links and highlighted @mentions, and the preview card for a link.

const A = styled.a`color: inherit; text-decoration: underline; text-underline-offset: 2px; word-break: break-all; font-weight: 600;`;
const Mention = styled.span`font-weight: 700; border-radius: 6px; padding: 0 0.15rem;
  background: ${p => (p.$me ? 'rgba(250, 204, 21, 0.45)' : p.$mine ? 'rgba(255,255,255,0.2)' : 'rgba(217,119,6,0.14)')};
  color: ${p => (p.$mine ? 'inherit' : 'var(--brown-dark)')};`;

/** handles: Set of lowercase handles; myHandle highlights mentions of the viewer. */
export function MessageText({ text, handles, myHandle, mine = false }) {
  const parts = useMemo(() => tokenize(text, handles), [text, handles]);
  return parts.map((p, i) => {
    if (p.type === 'link') {
      return <A key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow" onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>{p.value}</A>;
    }
    if (p.type === 'mention') return <Mention key={i} $me={p.handle === myHandle} $mine={mine}>{p.value}</Mention>;
    return <Fragment key={i}>{p.value}</Fragment>;
  });
}

const Card = styled.a`
  display: flex; flex-direction: column; margin-top: 0.45rem; border-radius: 12px; overflow: hidden; text-decoration: none; max-width: 340px;
  background: ${p => (p.$mine ? 'rgba(255,255,255,0.14)' : 'var(--bg-secondary)')}; border: 1px solid ${p => (p.$mine ? 'rgba(255,255,255,0.25)' : 'var(--border)')};
  color: inherit; -webkit-user-select: none; user-select: none;
  img { width: 100%; aspect-ratio: 1.91 / 1; object-fit: cover; display: block; background: rgba(0,0,0,0.06); }
  .b { padding: 0.5rem 0.65rem 0.55rem; display: flex; flex-direction: column; gap: 0.12rem; }
  .s { font-size: 0.64rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; opacity: 0.75; }
  .t { font-size: 0.84rem; font-weight: 700; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .d { font-size: 0.75rem; line-height: 1.35; opacity: 0.85; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
`;

export function LinkCard({ preview, mine = false }) {
  if (!preview?.url || (!preview.title && !preview.image)) return null;
  return (
    <Card href={preview.url} target="_blank" rel="noopener noreferrer nofollow" $mine={mine} onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      {preview.image && <img src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} />}
      <span className="b">
        {preview.site && <span className="s">{preview.site}</span>}
        {preview.title && <span className="t">{preview.title}</span>}
        {preview.description && <span className="d">{preview.description}</span>}
      </span>
    </Card>
  );
}
