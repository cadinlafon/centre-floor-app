import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { toDate } from '../../utils/dates';
import { COMPLETE_AT, formatWatchTime } from '../../lib/watchStats';

// Who watched the uploaded videos, and how much of each.

const Title = styled.h1`font-family: Georgia, serif; font-size: 1.5rem; color: var(--brown-dark); margin: 0 0 0.2rem;`;
const Sub = styled.p`color: var(--text-muted); font-size: 0.88rem; margin: 0 0 1rem;`;
const Tiles = styled.div`display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.6rem; margin-bottom: 1rem;
  div { background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 12px; padding: 0.7rem 0.85rem; }
  b { display: block; font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); } span { font-size: 0.76rem; color: var(--text-muted); }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 1rem; box-shadow: 0 2px 10px var(--shadow); margin-bottom: 1rem;
  h2 { font-size: 1rem; margin: 0 0 0.7rem; color: var(--text-primary); }
  input { width: 100%; padding: 0.6rem 0.8rem; border: 1.5px solid var(--border); border-radius: 10px; background: var(--bg-secondary); color: var(--text-primary); font: inherit; margin-bottom: 0.7rem; }`;
const Table = styled.div`overflow-x: auto; table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
  th { text-align: left; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); padding: 0.4rem 0.5rem; border-bottom: 1.5px solid var(--border); white-space: nowrap; }
  td { padding: 0.55rem 0.5rem; border-bottom: 1px solid var(--border); color: var(--text-primary); vertical-align: middle; }
  tr.click { cursor: pointer; } tr.click:hover td { background: var(--bg-secondary); }
  .m { color: var(--text-muted); font-size: 0.78rem; }`;
const Bar = styled.div`width: 110px; height: 8px; border-radius: 999px; background: var(--border); overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 0.4rem;
  i { display: block; height: 100%; background: linear-gradient(90deg, #d97706, #78350f); }`;
const Back = styled.button`border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-primary); border-radius: 10px; padding: 0.45rem 0.9rem; font-weight: 600; cursor: pointer; margin-bottom: 0.8rem;`;

const pct = (v) => (v.duration > 0 ? Math.min(100, Math.round((v.maxPosition / v.duration) * 100)) : 0);
const when = (ts) => { const d = toDate(ts); return d ? d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'; };

export default function VideoStats() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let off = false;
    Promise.all([getDocs(collection(db, 'videos')), getDocs(collection(db, 'videoViews')), getDocs(collection(db, 'users'))])
      .then(([v, w, u]) => {
        if (off) return;
        setData({
          videos: v.docs.map(d => ({ id: d.id, ...d.data() })),
          views: w.docs.map(d => ({ id: d.id, ...d.data() })),
          names: Object.fromEntries(u.docs.map(d => [d.id, { name: d.data().name || d.data().email || 'Member', email: d.data().email || '' }])),
        });
      })
      .catch(err => { if (!off) setError(err.message); });
    return () => { off = true; };
  }, []);

  const perVideo = useMemo(() => {
    if (!data) return [];
    const byVideo = {};
    for (const v of data.views) (byVideo[v.videoId] ??= []).push(v);
    return data.videos.map(v => {
      const rows = byVideo[v.id] || [];
      return {
        ...v, rows,
        viewers: rows.length,
        completed: rows.filter(r => r.completed).length,
        seconds: rows.reduce((s, r) => s + (r.watchedSeconds || 0), 0),
        avg: rows.length ? Math.round(rows.reduce((s, r) => s + pct(r), 0) / rows.length) : 0,
      };
    }).sort((a, b) => b.viewers - a.viewers || String(a.title).localeCompare(String(b.title)));
  }, [data]);

  if (error) return <Card>Couldn’t load stats: {error}</Card>;
  if (!data) return <Card>Loading video stats…</Card>;

  const open = perVideo.find(v => v.id === openId);
  if (open) {
    const rows = [...open.rows].sort((a, b) => (toDate(b.lastWatchedAt)?.getTime() ?? 0) - (toDate(a.lastWatchedAt)?.getTime() ?? 0));
    return (
      <div>
        <Back type="button" onClick={() => setOpenId(null)}>‹ All videos</Back>
        <Title>{open.title}</Title>
        <Sub>{open.viewers} viewer{open.viewers === 1 ? '' : 's'} · {open.completed} finished · {formatWatchTime(open.seconds)} watched in total</Sub>
        <Card>
          <h2>Who watched</h2>
          {!rows.length ? <p className="m">Nobody has watched this yet.</p> : (
            <Table><table>
              <thead><tr><th>Member</th><th>How much</th><th>Time watched</th><th>Plays</th><th>Last watched</th></tr></thead>
              <tbody>{rows.map(r => {
                const who = data.names[r.uid] || { name: 'Former member', email: '' };
                return (
                  <tr key={r.id}>
                    <td><b>{who.name}</b><div className="m">{who.email}</div></td>
                    <td><Bar><i style={{ width: `${pct(r)}%` }} /></Bar>{pct(r)}%{r.completed ? ' ✓' : ''}</td>
                    <td>{formatWatchTime(r.watchedSeconds)}</td>
                    <td>{r.plays || 0}</td>
                    <td className="m">{when(r.lastWatchedAt)}</td>
                  </tr>
                );
              })}</tbody>
            </table></Table>
          )}
        </Card>
      </div>
    );
  }

  const totalSeconds = data.views.reduce((s, r) => s + (r.watchedSeconds || 0), 0);
  const q = search.trim().toLowerCase();
  const list = perVideo.filter(v => !q || String(v.title).toLowerCase().includes(q));
  return (
    <div>
      <Title>Video stats</Title>
      <Sub>Who watched each uploaded video, how far they got and how long they spent. “Finished” means they reached {Math.round(COMPLETE_AT * 100)}%.</Sub>
      <Tiles>
        <div><b>{new Set(data.views.map(v => v.uid)).size}</b><span>Members who watched</span></div>
        <div><b>{data.views.length}</b><span>Videos started</span></div>
        <div><b>{data.views.filter(v => v.completed).length}</b><span>Videos finished</span></div>
        <div><b>{formatWatchTime(totalSeconds)}</b><span>Total watch time</span></div>
      </Tiles>
      <Card>
        <h2>Videos</h2>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search videos…" aria-label="Search videos" />
        <Table><table>
          <thead><tr><th>Video</th><th>Viewers</th><th>Finished</th><th>Avg. watched</th><th>Watch time</th></tr></thead>
          <tbody>{list.map(v => (
            <tr key={v.id} className="click" onClick={() => setOpenId(v.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') setOpenId(v.id); }}>
              <td><b>{v.title}</b><div className="m">{[v.instructor, v.date].filter(Boolean).join(' · ')}</div></td>
              <td>{v.viewers}</td>
              <td>{v.completed}</td>
              <td><Bar><i style={{ width: `${v.avg}%` }} /></Bar>{v.avg}%</td>
              <td>{formatWatchTime(v.seconds)}</td>
            </tr>
          ))}</tbody>
        </table></Table>
      </Card>
    </div>
  );
}
