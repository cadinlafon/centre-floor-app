import { callLive } from '@shared/lib/live';
import { muteMember, unmuteMember } from '../lib/actions';
import { Btn, BtnRow, Empty, Pill, Small, Table, TableScroll, fmtClock } from '../ui';

const LEVEL_TONE = { good: 'good', fair: 'warn', poor: 'bad', offline: 'bad' };

export function ViewersList({ session, rows, compact }) {
  const muted = session.mutedUids || [];
  if (!rows.length) return <Empty>Nobody has joined yet.</Empty>;
  return (
    <TableScroll style={{ maxHeight: compact ? 340 : undefined, overflowY: 'auto' }}>
      <Table>
        <thead><tr><th>Member</th><th>Status</th>{!compact && <><th>Playback</th><th>Quality</th><th>Buffering</th><th>Errors</th></>}<th /></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td><strong>{r.name}</strong>{r.isAdmin && <Small> (admin)</Small>}<br /><Small>joined {fmtClock(r.joinedAt)}{r.joins > 1 ? ` · ${r.joins} visits` : ''}</Small></td>
              <td>{r.here ? <Pill $tone="good">In class</Pill> : <Pill $tone="off">Left</Pill>}{!r.here && r.lastLeftAt ? <><br /><Small>{fmtClock(r.lastLeftAt)}</Small></> : null}</td>
              {!compact && (
                <>
                  <td>{r.beat ? <Pill $tone={LEVEL_TONE[r.level] || 'off'}>{r.beat.state}</Pill> : <Small>—</Small>}{r.beat?.audioOnly && <Small> · audio only</Small>}{r.beat?.lowData && <Small> · low data</Small>}</td>
                  <td>{r.beat ? `${r.beat.quality || '—'}${r.beat.bitrateKbps ? ` · ${r.beat.bitrateKbps} kbps` : ''}` : '—'}{r.beat?.device && <><br /><Small>{r.beat.device}</Small></>}</td>
                  <td>{r.beat?.bufferCount ?? '—'}</td>
                  <td>{r.beat ? `${r.beat.errorCount || 0}${r.beat.reconnects ? ` · ${r.beat.reconnects} reconnects` : ''}` : '—'}</td>
                </>
              )}
              <td>
                <BtnRow>
                  <Btn $sm onClick={() => (muted.includes(r.id) ? unmuteMember(session.id, r.id) : muteMember(session.id, r.id))}>{muted.includes(r.id) ? '🔊' : '🔇'}</Btn>
                  {r.here && !r.isAdmin && <Btn $sm title="Remove from the class" onClick={() => { if (confirm(`Remove ${r.name} from the class?`)) callLive('kick-viewer', { uid: r.id, name: r.name, sessionId: session.id }).catch(e => alert(e.message)); }}>⛔</Btn>}
                </BtnRow>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}
