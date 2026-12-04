import styled from 'styled-components';

// ── shared form bits ─────────────────────────────────────────────────────────
export const Field = styled.div`
  margin-bottom: 1rem;
  label { display: block; font-size: 0.78rem; font-weight: 700; color: var(--text-secondary); margin-bottom: 0.35rem; text-transform: uppercase; letter-spacing: 0.05em; }
  input, select, textarea { width: 100%; padding: 0.75rem 0.9rem; border: 1.5px solid ${p => (p.$error ? 'var(--error)' : 'var(--border)')}; border-radius: 10px; font-size: 1rem; color: var(--text-primary); background: var(--bg-secondary); font-family: inherit;
    &:focus { outline: none; border-color: var(--amber); }
    &:disabled { opacity: 0.55; } }
  .err { color: var(--error); font-size: 0.78rem; margin-top: 0.25rem; }
  .hint { color: var(--text-muted); font-size: 0.78rem; margin-top: 0.25rem; }
`;
export const Row2 = styled.div`display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; @media (max-width: 380px) { grid-template-columns: 1fr; }`;
export const PrimaryBtn = styled.button`
  width: 100%; padding: 0.9rem; border: none; border-radius: 12px; font-size: 1rem; font-weight: 700; cursor: pointer; color: white;
  background: linear-gradient(135deg, #78350f 0%, #d97706 100%); box-shadow: 0 6px 16px rgba(120, 53, 15, 0.2);
  &:disabled { opacity: 0.6; cursor: not-allowed; box-shadow: none; }
`;
export const GhostBtn = styled.button`
  padding: 0.65rem 1rem; border-radius: 10px; border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-primary);
  font-size: 0.9rem; font-weight: 600; cursor: pointer; font-family: inherit;
  &:disabled { opacity: 0.55; cursor: not-allowed; }
`;
export const Alert = styled.p`
  margin: 0.75rem 0 0; padding: 0.65rem 0.85rem; border-radius: 10px; font-size: 0.88rem; line-height: 1.45;
  background: ${p => (p.$ok ? 'var(--success-bg, #ecfdf5)' : 'var(--error-bg)')}; color: ${p => (p.$ok ? 'var(--success, #047857)' : 'var(--error)')};
`;


export const EMPTY_CARD = { number: '', exp: '', cvc: '', name: '', zip: '' };
