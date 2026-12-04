import styled, { keyframes } from 'styled-components';
import { ANNOUNCEMENT_KINDS } from './shared/constants.js';
import { formatDuration } from './shared/summary.js';
import { formatCompact } from '../../utils/countdown';

const scroll = keyframes`from { transform: translateX(100%); } to { transform: translateX(-100%); }`;

const Banner = styled.div`
  border-radius: 12px; padding: 0.55rem 0.9rem; color: white; background: ${p => p.$color}; overflow: hidden; display: flex; align-items: center; gap: 0.6rem; font-size: 0.88rem;
  .label { font-weight: 800; font-size: 0.68rem; letter-spacing: 0.07em; text-transform: uppercase; background: rgba(255,255,255,0.22); border-radius: 999px; padding: 0.15rem 0.55rem; white-space: nowrap; flex-shrink: 0; }
  .track { overflow: hidden; flex: 1; min-width: 0; white-space: nowrap; }
  .text { display: inline-block; padding-left: 100%; animation: ${scroll} ${p => p.$speed}s linear infinite; }
  .static { white-space: normal; }
  @media (prefers-reduced-motion: reduce) { .text { animation: none; padding-left: 0; white-space: normal; } }
`;

/** The instructor's announcement (or a maintenance notice) — scrolls when it's long, sits still when it's short. */
export function AnnouncementBanner({ announcement, maintenance }) {
  const items = [];
  if (announcement?.text) items.push({ key: 'a', kind: ANNOUNCEMENT_KINDS[announcement.kind] || ANNOUNCEMENT_KINDS.info, text: announcement.text, urgent: announcement.kind === 'emergency' });
  if (maintenance) items.push({ key: 'm', kind: ANNOUNCEMENT_KINDS.maintenance, text: maintenance });
  if (!items.length) return null;
  return items.map(i => (
    <Banner key={i.key} $color={i.kind.color} $speed={Math.max(12, i.text.length * 0.28)} role={i.urgent ? 'alert' : 'status'}>
      <span className="label">{i.kind.label}</span>
      <span className="track">{i.text.length > 70 ? <span className="text">{i.text}</span> : <span className="static">{i.text}</span>}</span>
    </Banner>
  ));
}

const Pin = styled.div`background: var(--bg-card); border: 1.5px solid var(--amber); border-radius: 12px; padding: 0.55rem 0.9rem; font-size: 0.88rem; color: var(--text-primary); .by { color: var(--text-muted); font-size: 0.72rem; margin-left: 0.4rem; }`;
export function PinnedMessage({ pinned }) {
  if (!pinned?.text) return null;
  return <Pin>📌 {pinned.text}<span className="by">— {pinned.by || 'Instructor'}</span></Pin>;
}

const Row = styled.div`display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center;`;
const Seg = styled.span`background: var(--bg-secondary); border: 1.5px solid var(--border); border-radius: 999px; padding: 0.3rem 0.8rem; font-size: 0.85rem; font-weight: 700; color: var(--brown-dark);`;
const Timer = styled.span`background: linear-gradient(135deg, #78350f, #d97706); color: white; border-radius: 999px; padding: 0.3rem 0.9rem; font-size: 0.95rem; font-weight: 800; font-variant-numeric: tabular-nums;`;

/** "Now: Strength" and the instructor's countdown timer. */
export function SegmentTimer({ doc, now }) {
  const timer = doc?.timer;
  const left = timer ? Math.max(0, (timer.startedAt?.toMillis?.() ?? 0) + timer.durationSec * 1000 - now) : 0;
  if (!doc?.segment?.label && !(timer && left > 0)) return null;
  return (
    <Row aria-live="polite">
      {doc.segment?.label && <Seg>🏋️ Now: {doc.segment.label}</Seg>}
      {timer && left > 0 && <Timer aria-label={`${timer.label} timer`}>⏱ {timer.label} {formatDuration(left / 1000)}</Timer>}
    </Row>
  );
}

const Card = styled.section`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1rem 1.15rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-family: Georgia, serif; font-size: 1.2rem; color: var(--brown-dark); margin: 0; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.35rem 0.9rem; color: var(--text-muted); font-size: 0.8rem; margin-top: 0.3rem; }
  .desc { color: var(--text-secondary); font-size: 0.9rem; line-height: 1.5; margin: 0.6rem 0 0; white-space: pre-wrap; }
  .link { background: none; border: none; padding: 0; color: var(--amber); font-weight: 700; cursor: pointer; font-size: inherit; text-decoration: underline; }
  .cat { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 999px; padding: 0.1rem 0.6rem; font-size: 0.72rem; font-weight: 700; color: var(--text-secondary); }
`;

export function ClassInfo({ info, doc, now, viewers, onInstructor, actions }) {
  const started = doc?.startedAt || info?.startedAt;
  const elapsed = started ? formatDuration(Math.max(0, now - started) / 1000) : null;
  const endsIn = doc?.endsAt ? doc.endsAt - now : null;
  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <h2>{info?.title || doc?.title}</h2>
          <div className="meta">
            {(info?.instructor || doc?.instructor) && <span>with <button type="button" className="link" onClick={onInstructor}>{info?.instructor || doc?.instructor}</button></span>}
            {(info?.category || doc?.category) && <span className="cat">{info?.category || doc?.category}</span>}
            {started && <span>🕐 Started {new Date(started).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}
            {elapsed && <span>⏱ {elapsed} in</span>}
            {endsIn != null && endsIn > 0 && <span>Ends in {formatCompact(endsIn)}</span>}
            {viewers > 0 && <span>👁 {viewers} watching</span>}
          </div>
        </div>
        {actions}
      </div>
      {(info?.description || doc?.description) && <p className="desc">{info?.description || doc?.description}</p>}
    </Card>
  );
}

const Soon = styled.div`background: var(--warning-bg); color: var(--warning); border: 1.5px solid var(--amber); border-radius: 12px; padding: 0.6rem 0.9rem; font-size: 0.88rem; font-weight: 600;`;
export function EndingSoon({ doc, now }) {
  if (!doc?.endsAt) return null;
  const left = doc.endsAt - now;
  if (left <= 0 || left > 5 * 60_000) return null;
  return <Soon role="status">⏰ This class ends in {formatCompact(left)} — finish strong!</Soon>;
}
