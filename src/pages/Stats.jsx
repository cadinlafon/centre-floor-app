import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import styled from 'styled-components';
import { collection, collectionGroup, getCountFromServer, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toDate } from '../utils/dates';
import { formatWatchTime } from '../lib/watchStats';
import { useMyBilling } from '../lib/billing';
import { availableSessions } from '../features/billing/shared';
import { paysPerSession } from '../features/registration/shared';
import { Skeleton } from '../components/ui';

// "My stats" — opened from the profile sidebar.

const Page = styled.div`padding: 1.25rem; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem;
  h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0; } .sub { font-size: 0.85rem; color: var(--text-muted); margin: 0.15rem 0 0; }`;
const Tiles = styled.div`display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.6rem;`;
const Tile = styled.div`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 14px; padding: 0.85rem 0.9rem; box-shadow: 0 1px 4px var(--shadow);
  .i { font-size: 1.3rem; } b { display: block; font-family: Georgia, serif; font-size: 1.6rem; color: var(--brown-dark); line-height: 1.15; margin-top: 0.2rem; } span { font-size: 0.78rem; color: var(--text-muted); }`;
const Card = styled.section`background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1rem 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  h2 { font-family: Georgia, serif; font-size: 1.05rem; color: var(--brown-dark); margin: 0 0 0.6rem; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding: 0.55rem 0; border-top: 1px solid var(--border); font-size: 0.88rem; }
  .row:first-of-type { border-top: none; } .t { font-weight: 600; color: var(--text-primary); } .m { font-size: 0.76rem; color: var(--text-muted); }
  a { color: var(--amber); font-weight: 600; text-decoration: none; }`;
const Bar = styled.div`width: 90px; height: 7px; border-radius: 999px; background: var(--border); overflow: hidden; flex-shrink: 0; i { display: block; height: 100%; background: linear-gradient(90deg, #d97706, #78350f); }`;

export default function Stats({ userProfile }) {
  const uid = userProfile?.uid;
  const [s, setS] = useState(null);
  const { billing } = useMyBilling(paysPerSession(userProfile) ? uid : null);

  useEffect(() => {
    if (!uid) return undefined;
    let off = false;
    const safe = (p, fallback) => p.catch(() => fallback);
    Promise.all([
      safe(getDocs(query(collection(db, 'videoViews'), where('uid', '==', uid))).then(x => x.docs.map(d => d.data())), []),
      safe(getDocs(query(collectionGroup(db, 'attendees'), where('uid', '==', uid))).then(x => x.docs.map(d => d.data())), null),
      safe(getCountFromServer(query(collection(db, 'messages'), where('senderId', '==', uid))).then(x => x.data().count), null),
    ]).then(([views, live, messages]) => { if (!off) setS({ views, live, messages }); });
    return () => { off = true; };
  }, [uid]);

  const since = toDate(userProfile?.createdAt || userProfile?.passwordSetAt);
  const online = paysPerSession(userProfile);
  const sessions = online ? availableSessions(billing) : null;

  return (
    <Page>
      <div><h1>My stats</h1><p className="sub">Your activity in Élan{since ? ` · member since ${since.toLocaleDateString([], { month: 'long', year: 'numeric' })}` : ''}.</p></div>
      {!s ? <Tiles>{[0, 1, 2, 3].map(i => <Skeleton key={i} $h="88px" $r="14px" />)}</Tiles> : (
        <Tiles>
          <Tile><div className="i">🎬</div><b>{s.views.length}</b><span>Videos watched</span></Tile>
          <Tile><div className="i">✅</div><b>{s.views.filter(v => v.completed).length}</b><span>Videos finished</span></Tile>
          <Tile><div className="i">⏱</div><b>{formatWatchTime(s.views.reduce((t, v) => t + (v.watchedSeconds || 0), 0))}</b><span>Time watching videos</span></Tile>
          {s.live && <Tile><div className="i">🔴</div><b>{s.live.length}</b><span>Live classes joined</span></Tile>}
          {s.live && <Tile><div className="i">💪</div><b>{formatWatchTime(s.live.reduce((t, a) => t + (a.watchMs || 0), 0) / 1000)}</b><span>Time in live classes</span></Tile>}
          {s.messages != null && <Tile><div className="i">💬</div><b>{s.messages}</b><span>Chat messages sent</span></Tile>}
          {sessions && <Tile><div className="i">🎟️</div><b>{sessions.unlimited ? '∞' : sessions.total}</b><span>Class sessions left</span></Tile>}
        </Tiles>
      )}

      <Card>
        <h2>Recently watched</h2>
        {!s ? <Skeleton $h="3rem" /> : !s.views.length ? <p className="m">Nothing yet — <Link to="/videos">browse the class library</Link>.</p> : (
          [...s.views].sort((a, b) => (toDate(b.lastWatchedAt)?.getTime() ?? 0) - (toDate(a.lastWatchedAt)?.getTime() ?? 0)).slice(0, 12).map(v => {
            const p = v.duration > 0 ? Math.min(100, Math.round((v.maxPosition / v.duration) * 100)) : 0;
            return (
              <div className="row" key={v.videoId}>
                <div style={{ minWidth: 0 }}>
                  <Link to={`/videos?q=${encodeURIComponent(v.videoTitle || '')}`} className="t">{v.videoTitle || 'Video'}</Link>
                  <div className="m">{formatWatchTime(v.watchedSeconds)} watched{toDate(v.lastWatchedAt) ? ` · ${toDate(v.lastWatchedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}><Bar><i style={{ width: `${p}%` }} /></Bar>{v.completed ? '✓' : `${p}%`}</div>
              </div>
            );
          })
        )}
      </Card>
    </Page>
  );
}
