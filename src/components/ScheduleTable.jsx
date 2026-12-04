import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { Skeleton } from './ui';

const Wrap = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; overflow: hidden; box-shadow: 0 1px 4px var(--shadow);
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  caption { text-align: left; padding: 0; }
  th { text-align: left; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; color: var(--text-muted);
    padding: 0.6rem 0.75rem; background: var(--bg-secondary); border-bottom: 1.5px solid var(--border); }
  td { padding: 0.6rem 0.75rem; border-bottom: 1px solid var(--border); color: var(--text-primary); vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  tr.today td { background: var(--warning-bg); }
  td.day { font-weight: 700; color: var(--brown-dark); white-space: nowrap; }
  td.time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tag { margin-left: 0.35rem; font-size: 0.6rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; background: #d97706; color: white; border-radius: 999px; padding: 0.08rem 0.4rem; }
  .foot { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.55rem 0.75rem; font-size: 0.78rem; color: var(--text-muted); border-top: 1px solid var(--border); }
  .foot a { color: var(--amber); font-weight: 600; text-decoration: none; }
  .empty { padding: 0.9rem 0.75rem; font-size: 0.88rem; color: var(--text-muted); }
  @media (max-width: 380px) { th, td { padding: 0.55rem 0.5rem; } table { font-size: 0.82rem; } }
`;

function dayKey(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Upcoming classes from the studio calendar as a table: Day · Date · Time · Class. */
export default function ScheduleTable({ classes, timeZone, failed }) {
  const tz = timeZone || undefined;
  const fmt = (d, opts) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }).format(d);
  const today = dayKey(new Date(), tz);

  return (
    <Wrap>
      {classes === null ? (
        <div style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }} aria-hidden="true">
          {[0, 1, 2, 3].map(i => <Skeleton key={i} $h="1.1rem" />)}
        </div>
      ) : !classes.length ? (
        <p className="empty">{failed ? 'Can’t load the schedule right now.' : 'No classes on the calendar yet.'}</p>
      ) : (
        <table>
          <caption className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Upcoming classes</caption>
          <thead><tr><th scope="col">Day</th><th scope="col">Date</th><th scope="col">Time</th><th scope="col">Class</th></tr></thead>
          <tbody>
            {classes.map(c => {
              const start = new Date(c.start.dateTime);
              const isToday = dayKey(start, tz) === today;
              return (
                <tr key={`${c.id}-${c.start.dateTime}`} className={isToday ? 'today' : ''}>
                  <td className="day">{fmt(start, { weekday: 'short' })}{isToday && <span className="tag">Today</span>}</td>
                  <td>{fmt(start, { month: 'short', day: 'numeric' })}</td>
                  <td className="time">{fmt(start, { hour: 'numeric', minute: '2-digit' })}</td>
                  <td>{c.summary || 'Class'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="foot"><span>{timeZone ? `Studio time (${timeZone.split('/').pop().replace('_', ' ')})` : ''}</span><Link to="/schedule">Full calendar →</Link></div>
    </Wrap>
  );
}
