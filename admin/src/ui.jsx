import styled, { css, keyframes } from 'styled-components';

// The Control Center's small component kit. Everything reads the shared theme
// variables, so light and dark mode work everywhere without extra code.

export const pulse = keyframes`0%, 100% { opacity: 1; } 50% { opacity: 0.35; }`;
export const spin = keyframes`to { transform: rotate(360deg); }`;

export const Page = styled.div`display: flex; flex-direction: column; gap: 1rem; max-width: 1400px; margin: 0 auto;`;

const HeadWrap = styled.div`
  display: flex; align-items: flex-end; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
  h1 { font-family: Georgia, serif; font-size: 1.55rem; color: var(--brown-dark); margin: 0; }
  p { color: var(--text-muted); font-size: 0.875rem; margin: 0.2rem 0 0; }
`;
export function PageHead({ title, sub, children }) {
  return <HeadWrap><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>{children}</div></HeadWrap>;
}

export const Grid = styled.div`
  display: grid; gap: 1rem; min-width: 0;
  grid-template-columns: ${p => p.$cols || 'repeat(auto-fit, minmax(300px, 1fr))'};
  @media (max-width: 900px) { grid-template-columns: 1fr; }
`;

const CardWrap = styled.section`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; box-shadow: 0 1px 6px var(--shadow);
  min-width: 0; overflow: hidden;
  > header { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.8rem 1.1rem 0; }
  > header h2 { font-family: Georgia, serif; font-size: 1rem; color: var(--brown-dark); margin: 0; }
  > .body { padding: ${p => (p.$flush ? '0.5rem 0 0' : '0.8rem 1.1rem 1.1rem')}; }
`;
export function Card({ title, actions, flush, children, style }) {
  return (
    <CardWrap $flush={flush} style={style}>
      {(title || actions) && <header><h2>{title}</h2><div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>{actions}</div></header>}
      <div className="body">{children}</div>
    </CardWrap>
  );
}

export const Stat = styled.div`
  display: flex; justify-content: space-between; gap: 1rem; padding: 0.4rem 0; border-top: 1px solid var(--border); font-size: 0.85rem;
  &:first-child { border-top: none; }
  span:first-child { color: var(--text-muted); }
  span:last-child { color: var(--text-primary); font-weight: 600; text-align: right; word-break: break-word; }
`;

const TileWrap = styled.div`
  background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 12px; padding: 0.7rem 0.85rem; min-width: 0;
  .l { font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); }
  .v { font-family: Georgia, serif; font-size: 1.45rem; font-weight: 700; color: ${p => ({ good: '#16a34a', warn: '#d97706', bad: '#dc2626' }[p.$tone] || 'var(--text-primary)')}; line-height: 1.2; margin-top: 0.1rem; font-variant-numeric: tabular-nums; }
  .s { font-size: 0.72rem; color: var(--text-muted); margin-top: 0.1rem; }
`;
export function Tile({ label, value, sub, tone }) {
  return <TileWrap $tone={tone}><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="s">{sub}</div>}</TileWrap>;
}
export const Tiles = styled.div`display: grid; gap: 0.6rem; grid-template-columns: repeat(auto-fit, minmax(${p => p.$min || '130px'}, 1fr));`;

const TONES = { live: '#dc2626', good: '#16a34a', warn: '#d97706', bad: '#991b1b', off: '#78716c', info: '#2563eb' };
export const Pill = styled.span`
  display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.03em; padding: 0.22rem 0.65rem; border-radius: 999px;
  color: white; background: ${p => TONES[p.$tone] || TONES.off}; white-space: nowrap;
  ${p => p.$dot && css`&::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: white; animation: ${pulse} 1.3s ease-in-out infinite; }`}
`;

export const Btn = styled.button`
  display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; border-radius: 10px; font-weight: 700; cursor: pointer; white-space: nowrap;
  font-size: ${p => (p.$sm ? '0.78rem' : '0.86rem')}; padding: ${p => (p.$sm ? '0.38rem 0.7rem' : '0.6rem 1.05rem')};
  border: 1.5px solid ${p => ({ primary: 'transparent', danger: 'transparent', warn: 'transparent' }[p.$v] || 'var(--border)')};
  background: ${p => ({ primary: 'linear-gradient(135deg, #78350f, #d97706)', danger: '#dc2626', warn: '#d97706' }[p.$v] || 'var(--bg-secondary)')};
  color: ${p => (['primary', 'danger', 'warn'].includes(p.$v) ? 'white' : 'var(--text-primary)')};
  &:disabled { opacity: 0.5; cursor: not-allowed; }
`;
export const BtnRow = styled.div`display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center;`;

export const Field = styled.div`
  margin-bottom: 0.8rem; min-width: 0;
  > label, > .l { display: block; font-size: 0.72rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.3rem; }
  > small { display: block; font-size: 0.72rem; color: var(--text-muted); margin-top: 0.25rem; line-height: 1.4; }
  input[type='text'], input[type='number'], input[type='datetime-local'], input[type='search'], textarea, select {
    width: 100%; padding: 0.55rem 0.75rem; border: 1.5px solid var(--border); border-radius: 9px; font-size: 0.9rem; box-sizing: border-box;
    background: var(--bg-secondary); color: var(--text-primary); font-family: inherit; &:focus { outline: none; border-color: var(--amber); }
  }
  textarea { min-height: 70px; resize: vertical; line-height: 1.4; }
  input[type='range'] { width: 100%; accent-color: var(--amber); }
`;

export const Check = styled.label`display: flex; align-items: center; gap: 0.5rem; font-size: 0.88rem; padding: 0.2rem 0; cursor: pointer; color: var(--text-primary); input { accent-color: var(--amber); width: 1rem; height: 1rem; }`;

export const Banner = styled.div`
  border-radius: 12px; padding: 0.7rem 1rem; font-size: 0.86rem; line-height: 1.45; border: 1.5px solid;
  ${p => ({
    warn: 'background: var(--warning-bg); color: var(--warning); border-color: var(--amber);',
    bad: 'background: var(--error-bg); color: var(--error); border-color: #dc2626;',
    good: 'background: var(--success-bg); color: var(--success); border-color: #16a34a;',
    info: 'background: var(--bg-secondary); color: var(--text-secondary); border-color: var(--border);',
  }[p.$tone || 'info'])}
  code { background: rgba(0,0,0,0.08); border-radius: 5px; padding: 0.05rem 0.35rem; font-size: 0.8rem; }
`;

export const Empty = styled.p`color: var(--text-muted); font-size: 0.86rem; text-align: center; padding: 1.2rem 0.5rem; margin: 0;`;
export const Small = styled.span`font-size: 0.75rem; color: var(--text-muted);`;
export const ErrorText = styled.p`color: var(--error); font-size: 0.85rem; margin: 0.5rem 0 0; line-height: 1.45;`;

const TabsWrap = styled.div`
  display: flex; gap: 0.25rem; border-bottom: 1.5px solid var(--border); overflow-x: auto; padding: 0 0.6rem;
  button { border: none; background: none; padding: 0.65rem 0.8rem; font-size: 0.82rem; font-weight: 700; color: var(--text-muted); cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -1.5px; white-space: nowrap; display: inline-flex; gap: 0.35rem; align-items: center; }
  button[aria-selected='true'] { color: var(--brown-dark); border-bottom-color: var(--amber); }
  .n { background: #dc2626; color: white; border-radius: 999px; font-size: 0.65rem; padding: 0.05rem 0.4rem; }
`;
export function Tabs({ tabs, value, onChange }) {
  return (
    <TabsWrap role="tablist">
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>
          {t.label}{t.count > 0 && <span className="n">{t.count}</span>}
        </button>
      ))}
    </TabsWrap>
  );
}

export const Table = styled.table`
  width: 100%; border-collapse: collapse; font-size: 0.84rem;
  th { text-align: left; font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); padding: 0.4rem 0.5rem; border-bottom: 1.5px solid var(--border); white-space: nowrap; }
  td { padding: 0.5rem; border-bottom: 1px solid var(--border); color: var(--text-primary); vertical-align: top; }
  tr:last-child td { border-bottom: none; }
`;
export const TableScroll = styled.div`overflow-x: auto;`;

const BarTrack = styled.div`height: ${p => p.$h || '8px'}; border-radius: 999px; background: var(--border); overflow: hidden; opacity: 0.9;`;
const BarFill = styled.div`height: 100%; width: ${p => Math.max(0, Math.min(100, p.$pct))}%; background: ${p => p.$color || 'linear-gradient(135deg, #78350f, #d97706)'}; transition: width 0.15s;`;
export function Bar({ pct, color, h }) { return <BarTrack $h={h}><BarFill $pct={pct} $color={color} /></BarTrack>; }

export const ModalBackdrop = styled.div`position: fixed; inset: 0; z-index: 600; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; padding: 1rem; overflow-y: auto;`;
const ModalBox = styled.div`background: var(--bg-card); border-radius: 16px; width: min(100%, ${p => p.$w || '520px'}); max-height: 90vh; overflow-y: auto; padding: 1.4rem; box-shadow: var(--shadow-lg); h2 { font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 1rem; font-size: 1.2rem; }`;
export function Modal({ title, onClose, width, children }) {
  return (
    <ModalBackdrop onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <ModalBox role="dialog" aria-modal="true" aria-label={title} $w={width}>{title && <h2>{title}</h2>}{children}</ModalBox>
    </ModalBackdrop>
  );
}

/** Tiny line chart for a series of numbers. */
export function Spark({ values, color = '#d97706', height = 44, max }) {
  if (!values?.length) return <Small>No data yet</Small>;
  const top = max ?? Math.max(1, ...values);
  const w = 200;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${height - (v / top) * (height - 4) - 2}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${height}`} style={{ width: '100%', height }} preserveAspectRatio="none" role="img" aria-label="trend"><polyline fill="none" stroke={color} strokeWidth="2" points={pts} vectorEffect="non-scaling-stroke" /></svg>;
}

export const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export const fmtClock = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—');
export const toMs = (v) => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : v ?? null);
