import { useMemo, useState } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { db } from '@shared/lib/firebase';
import { formatDuration } from '@shared/features/live/shared/summary.js';
import { useLiveAdmin } from '../context/contexts';
import { useCollection } from '../hooks/useCollection';
import { downloadFile } from '../lib/reports';
import { Btn, Card, Empty, Field, Page, PageHead, Pill, Small, Table, TableScroll, Tabs, fmtTime, toMs } from '../ui';

const TONE = { info: 'info', warn: 'warn', error: 'bad', debug: 'off' };

export default function Activity() {
  const { historyList, liveSession } = useLiveAdmin();
  const log = useCollection(() => query(collection(db, 'liveActivity'), orderBy('at', 'desc'), limit(400)), []);
  const [tab, setTab] = useState('log');
  const [level, setLevel] = useState('all');
  const [text, setText] = useState('');

  const rows = useMemo(() => log.rows.filter(r => (level === 'all' || r.level === level) && (!text || `${r.message} ${r.type} ${r.actorName}`.toLowerCase().includes(text.toLowerCase()))), [log.rows, level, text]);
  const titles = Object.fromEntries([...(liveSession ? [liveSession] : []), ...historyList].map(s => [s.id, s.title]));

  const exportCsv = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    downloadFile('live-activity.csv', ['When,Level,Type,Message,By,Class', ...rows.map(r => [new Date(toMs(r.at) || 0).toISOString(), r.level, r.type, r.message, r.actorName, titles[r.sessionId] || ''].map(q).join(','))].join('\n'), 'text/csv');
  };

  return (
    <Page>
      <PageHead title="Activity" sub="Everything that happened: admin actions, alerts, errors and past broadcasts.">
        <Btn onClick={exportCsv} disabled={!rows.length}>⬇ Export log (CSV)</Btn>
      </PageHead>
      <Card flush>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'log', label: '📋 Activity log' }, { id: 'history', label: '🎬 Stream history' }]} />
        {tab === 'log' && (
          <div style={{ padding: '0.8rem 1rem' }}>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <Field style={{ margin: 0 }}><select aria-label="Level" value={level} onChange={e => setLevel(e.target.value)}><option value="all">All levels</option><option value="info">Info</option><option value="warn">Warnings</option><option value="error">Errors</option></select></Field>
              <Field style={{ margin: 0, flex: 1, minWidth: 200 }}><input type="search" aria-label="Search" placeholder="Search…" value={text} onChange={e => setText(e.target.value)} /></Field>
            </div>
            {rows.length === 0 ? <Empty>Nothing matches.</Empty> : (
              <TableScroll><Table><thead><tr><th>When</th><th>Level</th><th>What happened</th><th>By</th><th>Class</th></tr></thead><tbody>
                {rows.map(r => <tr key={r.id}><td style={{ whiteSpace: 'nowrap' }}>{fmtTime(toMs(r.at))}</td><td><Pill $tone={TONE[r.level] || 'off'}>{r.level}</Pill></td><td>{r.message}<br /><Small>{r.type}</Small></td><td>{r.system ? 'System' : r.actorName}</td><td>{titles[r.sessionId] || '—'}</td></tr>)}
              </tbody></Table></TableScroll>
            )}
          </div>
        )}
        {tab === 'history' && (
          <div style={{ padding: '0.6rem 1rem 1rem' }}>
            {historyList.length === 0 ? <Empty>No broadcasts yet.</Empty> : (
              <TableScroll><Table><thead><tr><th>Class</th><th>Started</th><th>Length</th><th>Result</th><th>Ended because</th><th>Reconnects</th></tr></thead><tbody>
                {historyList.map(s => <tr key={s.id}><td><strong>{s.title}</strong><br /><Small>{s.instructor}</Small></td><td>{fmtTime(s.startedAt || s.scheduledFor)}</td><td>{s.summary ? formatDuration(s.summary.durationSec) : '—'}</td><td><Pill $tone={s.status === 'cancelled' ? 'warn' : s.missed ? 'off' : 'good'}>{s.status === 'cancelled' ? 'Cancelled' : s.missed ? 'Missed' : 'Completed'}</Pill></td><td>{s.endReason || '—'}</td><td>{s.summary?.reconnects ?? '—'}</td></tr>)}
              </tbody></Table></TableScroll>
            )}
          </div>
        )}
      </Card>
    </Page>
  );
}
