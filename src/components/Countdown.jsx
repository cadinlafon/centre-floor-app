import styled from 'styled-components';
import { splitCountdown } from '../utils/countdown';

const Row = styled.div`display: flex; justify-content: center; gap: 0.6rem; flex-wrap: wrap;`;
const Box = styled.div`
  min-width: 64px; text-align: center; padding: 0.6rem 0.5rem 0.45rem; border-radius: 14px;
  background: var(--bg-secondary); border: 1.5px solid var(--border);
  .n { font-family: Georgia, serif; font-size: 1.8rem; font-weight: 700; color: var(--brown-dark); line-height: 1.1; font-variant-numeric: tabular-nums; }
  .l { font-size: 0.65rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); margin-top: 0.1rem; }
`;

/** Big days / hours / minutes / seconds boxes counting down to `to` (ms). `now` comes from useNow. */
export default function Countdown({ to, now }) {
  const { days, hours, minutes, seconds } = splitCountdown(to - now);
  const pad = (n) => String(n).padStart(2, '0');
  const parts = [
    ...(days > 0 ? [[days, 'days']] : []),
    [pad(hours), 'hours'],
    [pad(minutes), 'min'],
    [pad(seconds), 'sec'],
  ];
  return (
    <Row role="timer" aria-label={`Starts in ${days} days ${hours} hours ${minutes} minutes ${seconds} seconds`}>
      {parts.map(([n, label]) => <Box key={label}><div className="n">{n}</div><div className="l">{label}</div></Box>)}
    </Row>
  );
}
