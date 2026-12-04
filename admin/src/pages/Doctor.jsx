import { useState } from 'react';
import { callLive } from '@shared/lib/live';
import { BROADCAST_PRESETS } from '@shared/features/live/shared/constants.js';
import { logActivity } from '../lib/actions';
import { runLocalChecks, verdict } from '../lib/doctor';
import { downloadFile } from '../lib/reports';
import { useLiveAdmin } from '../context/contexts';
import { Banner, Btn, BtnRow, Card, Empty, ErrorText, Page, PageHead, Pill, Small } from '../ui';

const ICON = { pass: '✅', warn: '⚠️', fail: '❌', info: 'ℹ️' };

function Row({ c }) {
  return (
    <div style={{ display: 'flex', gap: '0.7rem', padding: '0.6rem 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
      <span style={{ fontSize: '1.1rem' }}>{ICON[c.status]}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{c.label}</div>
        {c.detail && <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{c.detail}</div>}
        {c.fix && c.status !== 'pass' && <div style={{ fontSize: '0.8rem', color: 'var(--warning)', marginTop: '0.15rem' }}>👉 {c.fix}</div>}
      </div>
      {c.ms != null && <Small>{c.ms} ms</Small>}
    </div>
  );
}

export default function Doctor() {
  const { profile } = useLiveAdmin();
  const [running, setRunning] = useState(false);
  const [local, setLocal] = useState([]);
  const [server, setServer] = useState([]);
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [ranAt, setRanAt] = useState(null);

  async function run() {
    setRunning(true); setError(''); setLocal([]); setServer([]); setMeta(null);
    try {
      const [res, srv] = await Promise.all([
        runLocalChecks((r) => setLocal(prev => [...prev, r])),
        callLive('admin-doctor').catch((err) => { setError(`The server checks couldn’t run: ${err.message}`); return { checks: [] }; }),
      ]);
      const serverChecks = (srv.checks || []).map(c => ({ ...c, status: c.ok ? 'pass' : 'fail' }));
      setServer(serverChecks);
      setMeta({ uploadMbps: res.uploadMbps, suggestedPreset: res.suggestedPreset });
      setRanAt(new Date());
      const v = verdict([...res.checks, ...serverChecks]);
      logActivity('doctor-run', `Stream Doctor: ${v === 'pass' ? 'all clear' : v === 'warn' ? 'cautions' : 'problems found'} (${[...res.checks, ...serverChecks].filter(c => c.status === 'fail').length} failed)`, { level: v === 'fail' ? 'warn' : 'info', actorName: profile?.name });
    } finally { setRunning(false); }
  }

  const all = [...local, ...server];
  const v = all.length && !running ? verdict(all) : null;
  const preset = BROADCAST_PRESETS.find(p => p.id === meta?.suggestedPreset);

  return (
    <Page>
      <PageHead title="Stream Doctor" sub="Checks this device, your connection and the whole streaming setup — and tells you how to fix what’s wrong.">
        <Btn $v="primary" onClick={run} disabled={running}>{running ? 'Running checks…' : all.length ? '↻ Run again' : '🩺 Run diagnostics'}</Btn>
        {all.length > 0 && !running && <Btn onClick={() => downloadFile(`stream-doctor-${Date.now()}.json`, JSON.stringify({ ranAt, device: navigator.userAgent, checks: all, meta }, null, 2), 'application/json')}>⬇ Report</Btn>}
      </PageHead>
      {error && <ErrorText role="alert">{error}</ErrorText>}

      {v && (
        <Banner $tone={{ pass: 'good', warn: 'warn', fail: 'bad' }[v]}>
          {v === 'pass' && '✅ Everything looks good — you’re ready to broadcast.'}
          {v === 'warn' && '⚠️ Ready, but with cautions. Read the notes below before going live.'}
          {v === 'fail' && '❌ Problems found. Fix the items marked ❌ before going live.'}
          {preset && <div style={{ marginTop: '0.3rem' }}>Suggested video quality for this connection: <strong>{preset.label}</strong> (about {meta.uploadMbps.toFixed(1)} Mbps upload).</div>}
        </Banner>
      )}

      {all.length === 0 && !running && <Card><Empty>Press “Run diagnostics” 10 minutes before class. It briefly opens your camera and microphone, and sends a small test upload to measure your speed.</Empty></Card>}

      {local.length > 0 && <Card title="This device and connection">{local.map(c => <Row key={c.id} c={c} />)}</Card>}
      {server.length > 0 && <Card title="Élan Live services" actions={<Pill $tone={server.every(c => c.status === 'pass') ? 'good' : 'warn'}>{server.filter(c => c.status === 'pass').length}/{server.length} OK</Pill>}>{server.map(c => <Row key={c.id} c={c} />)}</Card>}
      {all.length > 0 && !running && <BtnRow><Small>Last run {ranAt?.toLocaleTimeString()}. Results are noted in the Activity log.</Small></BtnRow>}
    </Page>
  );
}
