import { useEffect, useRef } from 'react';
import styled from 'styled-components';

const Backdrop = styled.div`position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 1.2rem; background: rgba(0, 0, 0, 0.55);`;
const Box = styled.div`
  max-width: 340px; width: 100%; text-align: center; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 18px; padding: 1.5rem 1.3rem; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
  .i { font-size: 2.4rem; } h2 { font-family: Georgia, serif; color: var(--brown-dark); font-size: 1.25rem; margin: 0.4rem 0; } p { color: var(--text-secondary); line-height: 1.5; margin: 0 0 1.1rem; }
  button { font: inherit; font-weight: 700; border: none; border-radius: 999px; padding: 0.65rem 2.2rem; cursor: pointer; background: #d97706; color: #fff; }
`;

/** Shown to someone trying to register once the server has reached its limit for the day. */
export default function DailyLimitPopup({ onClose }) {
  const ok = useRef(null);
  useEffect(() => { ok.current?.focus(); }, []);
  return (
    <Backdrop onClick={onClose}>
      <Box role="alertdialog" aria-modal="true" aria-labelledby="limit-title" aria-describedby="limit-text" onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <div className="i" aria-hidden="true">⏳</div>
        <h2 id="limit-title">We have hit our daily limit</h2>
        <p id="limit-text">Please try again tomorrow.</p>
        <button type="button" ref={ok} onClick={onClose}>OK</button>
      </Box>
    </Backdrop>
  );
}
