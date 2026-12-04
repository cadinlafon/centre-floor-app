import styled from 'styled-components';

export const Page = styled.div`padding: 1.25rem; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem;
  h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0; }
  .sub { font-size: 0.85rem; color: var(--text-muted); margin: 0.15rem 0 0; }`;
export const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-family: Georgia, serif; font-size: 1.05rem; color: var(--brown-dark); margin: 0 0 0.7rem; }`;
export const Big = styled.div`display: flex; align-items: baseline; gap: 0.5rem; flex-wrap: wrap;
  .n { font-family: Georgia, serif; font-size: 2.4rem; font-weight: 700; color: var(--brown-dark); line-height: 1; }
  .l { color: var(--text-secondary); font-size: 0.9rem; }`;
export const Muted = styled.p`margin: 0.35rem 0 0; font-size: 0.85rem; color: var(--text-muted); line-height: 1.5; a { color: var(--amber); font-weight: 600; }`;
export const List = styled.div`display: flex; flex-direction: column;`;
export const Line = styled.div`display: flex; justify-content: space-between; gap: 0.75rem; padding: 0.6rem 0; border-top: 1px solid var(--border); font-size: 0.88rem;
  &:first-child { border-top: none; }
  .t { color: var(--text-primary); font-weight: 600; } .s { color: var(--text-muted); font-size: 0.78rem; } .r { text-align: right; white-space: nowrap; }`;
export const Pill = styled.span`display: inline-block; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; border-radius: 999px; padding: 0.15rem 0.55rem;
  background: ${p => ({ good: 'var(--success-bg)', warn: 'var(--warning-bg)', bad: 'var(--error-bg)' }[p.$tone] || 'var(--bg-secondary)')};
  color: ${p => ({ good: 'var(--success)', warn: 'var(--warning)', bad: 'var(--error)' }[p.$tone] || 'var(--text-secondary)')};`;
export const Plans = styled.div`display: grid; gap: 0.6rem;`;
export const PlanRow = styled.div`display: flex; align-items: center; gap: 0.75rem; justify-content: space-between; padding: 0.75rem 0.85rem; border: 1.5px solid ${p => (p.$hl ? 'var(--amber)' : 'var(--border)')}; border-radius: 12px; background: var(--bg-secondary);
  .name { font-weight: 700; color: var(--text-primary); font-size: 0.92rem; } .sum { font-size: 0.82rem; color: var(--brown-dark); font-weight: 600; } .desc { font-size: 0.78rem; color: var(--text-muted); }`;
export const BuyBtn = styled.button`flex-shrink: 0; border: none; border-radius: 10px; padding: 0.55rem 0.9rem; font-weight: 700; font-size: 0.85rem; cursor: pointer; color: white; background: linear-gradient(135deg, #78350f, #d97706); &:disabled { opacity: 0.5; cursor: default; }`;
export const Scrim = styled.div`position: fixed; inset: 0; z-index: 400; background: rgba(0,0,0,0.5); display: flex; align-items: flex-end; justify-content: center; @media (min-width: 640px) { align-items: center; }`;
export const Sheet = styled.div`background: var(--bg-card); width: min(100%, 480px); max-height: 92%; overflow-y: auto; border-radius: 18px 18px 0 0; padding: 1.1rem 1.1rem 1.4rem; @media (min-width: 640px) { border-radius: 18px; }
  h3 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.2rem; } .sum { color: var(--text-muted); font-size: 0.88rem; margin: 0 0 0.9rem; }`;
export const NavLinks = styled.div`display: flex; gap: 0.5rem; a { flex: 1; text-align: center; padding: 0.55rem; border-radius: 10px; border: 1.5px solid var(--border); text-decoration: none; font-weight: 600; font-size: 0.88rem; color: var(--text-secondary); background: var(--bg-card); }
  a[aria-current='page'] { border-color: var(--amber); color: var(--brown-dark); background: var(--warning-bg); }`;

export const fmtDate = (v) => {
  const ms = v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : null;
  return ms ? new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';
};
