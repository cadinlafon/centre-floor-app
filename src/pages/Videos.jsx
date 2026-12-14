import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getOverlayRoot } from '../lib/viewport';
import { trackWatching } from '../lib/watchStats';
import PartsPlayer from '../components/PartsPlayer';
import { useNavigate, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { callMedia } from '../lib/media';
import { canViewVideo, isAdminProfile } from '../utils/videoVisibility';
import { formatClock, isPublished, youtubeThumb } from '../features/videos/shared';
import YouTubePlayer from '../components/YouTubePlayer';
import WatchTabs from '../components/WatchTabs';
import { useLiveSession } from '../hooks/useLiveSession';

const Page = styled.div`padding: 1.25rem; max-width: 640px; margin: 0 auto;`;
const HeaderRow = styled.div`display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 1rem;`;
const Title = styled.h1`font-family: var(--font-display, Georgia, serif); font-size: 1.4rem; color: var(--brown-dark); margin: 0;`;
const AddBtn = styled.button`
  background: linear-gradient(135deg, #78350f, #d97706); color: white; border: none;
  border-radius: 9px; padding: 0.5rem 0.85rem; font-size: 0.8rem; font-weight: 600; cursor: pointer;
`;
const SearchInput = styled.input`
  width: 100%; padding: 0.7rem 0.9rem; margin-bottom: 1.25rem; border-radius: 12px;
  border: 1.5px solid var(--border); font-size: 0.9rem; background: var(--bg-card);
  color: var(--text-primary); box-sizing: border-box;
  &:focus { outline: none; border-color: var(--amber); }
`;
const EmptyCard = styled.div`
  background: var(--bg-card); border: 1.5px dashed var(--border);
  border-radius: 16px; padding: 3rem 1.5rem; text-align: center;
`;
const EmptyIcon = styled.div`font-size: 2.5rem; margin-bottom: 0.75rem;`;
const EmptyTitle = styled.h3`font-family: Georgia, serif; color: var(--brown-dark); margin: 0 0 0.35rem;`;
const EmptyBody = styled.p`font-size: 0.875rem; color: var(--text-muted); margin: 0;`;
const Card = styled.div`
  background: var(--bg-card); border-radius: 16px; overflow: hidden; margin-bottom: 1.25rem;
  box-shadow: 0 2px 10px var(--shadow); border: 1.5px solid var(--border);
`;
const Thumb = styled.img`width: 100%; height: 200px; object-fit: cover; display: block; background: var(--bg-secondary);`;
const CardBody = styled.div`padding: 1rem 1.1rem;`;
const CardTitle = styled.h3`font-family: Georgia, serif; font-size: 1.05rem; color: var(--brown-dark); margin: 0 0 0.35rem;`;
const CardDesc = styled.p`font-size: 0.85rem; color: var(--text-secondary); margin: 0 0 0.6rem; line-height: 1.45;`;
const MetaRow = styled.div`display: flex; gap: 1rem; font-size: 0.78rem; color: var(--text-muted); margin-bottom: 0.5rem;`;
const PlayBtn = styled.button`
  display: inline-flex; align-items: center; gap: 0.4rem; margin-top: 0.4rem;
  background: linear-gradient(135deg, #78350f, #d97706); color: white; border: none;
  border-radius: 10px; padding: 0.55rem 1rem; font-size: 0.85rem; font-weight: 600; cursor: pointer;
  &:disabled { opacity: 0.6; cursor: wait; }
`;
const Player = styled.div`
  margin-top: 0.6rem;
  audio, video { width: 100%; border-radius: 10px; display: block; }
`;
const PlayError = styled.p`font-size: 0.8rem; color: #b91c1c; margin: 0.4rem 0 0;`;
const TagRow = styled.div`display: flex; gap: 0.35rem; flex-wrap: wrap; margin-bottom: 0.5rem;`;
const TagChip = styled.span`
  font-size: 0.68rem; font-weight: 600; padding: 0.15rem 0.55rem; border-radius: 20px;
  background: var(--bg-secondary); color: var(--text-muted); border: 1px solid var(--border);
`;
const Lightbox = styled.div`
  position: fixed; inset: 0; z-index: 600; background: rgba(0, 0, 0, 0.88);
  display: flex; align-items: center; justify-content: center; padding: 1rem;
`;
const LightboxInner = styled.div`
  width: min(100%, 1100px); display: flex; flex-direction: column; gap: 0.6rem;
  video { width: 100%; max-height: calc(100vh - 7rem); background: #000; border-radius: 12px; display: block; }
`;
const LightboxBar = styled.div`
  display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; color: white;
  h4 { margin: 0; font-family: Georgia, serif; font-size: 1rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
const BarBtns = styled.div`display: flex; gap: 0.5rem; flex-shrink: 0;`;
const LightboxBtn = styled.button`
  background: rgba(255, 255, 255, 0.16); color: white; border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 9px; padding: 0.45rem 0.8rem; font-size: 0.82rem; font-weight: 600; cursor: pointer;
  &:hover { background: rgba(255, 255, 255, 0.26); }
`;
const Chips = styled.div`display: flex; gap: 0.4rem; overflow-x: auto; margin: -0.5rem 0 1rem; padding-bottom: 0.2rem; scrollbar-width: none;
  button { flex-shrink: 0; border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-secondary); border-radius: 999px; padding: 0.35rem 0.85rem; font-size: 0.78rem; font-weight: 700; cursor: pointer; }
  button[aria-pressed='true'] { background: #78350f; border-color: #78350f; color: white; }`;
const Chapters = styled.details`margin-top: 0.7rem; font-size: 0.84rem;
  summary { cursor: pointer; font-weight: 700; color: var(--text-secondary); }
  button { display: flex; gap: 0.7rem; width: 100%; text-align: left; border: none; background: none; padding: 0.35rem 0.2rem; cursor: pointer; color: var(--text-primary); font: inherit; border-bottom: 1px solid var(--border); }
  button:hover:not(:disabled) { background: var(--bg-secondary); transform: none; box-shadow: none; filter: none; }
  b { color: var(--amber); font-variant-numeric: tabular-nums; min-width: 3.2rem; }`;
const VideoFrame = styled.iframe`width: 100%; height: 320px; border: none; border-radius: 10px; margin-top: 0.5rem;`;

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

// Files in the private bucket have no permanent URL — a signed one is
// requested only when the listener actually presses play.
function StoredMediaPlayer({ video }) {
  const [startAt, setStartAt] = useState(0);
  const isYouTube = video.storage === 'youtube';
  const [url, setUrl] = useState('');
  const [parts, setParts] = useState(null);   // merged recordings: { urls, durations }
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const isVideo = video.mediaType === 'video';

  // Record how much of it this member watches (Admin → Video stats, and their own Stats page).
  useEffect(() => {
    if (isYouTube || !url || parts || (isVideo && !open)) return undefined;   // merged and YouTube videos track inside their player
    return trackWatching(isVideo ? videoRef.current : audioRef.current, video);
  }, [url, parts, open, isVideo, isYouTube, video]);

  // Videos open wide in a lightbox; Escape closes it (browsers use Escape to
  // leave full screen first, so one press never does both).
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => { if (e.key === 'Escape' && !document.fullscreenElement) setOpen(false); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  // Jump to a chapter: opens the player there, or seeks if it's already playing.
  function jump(t) {
    const el = isVideo ? videoRef.current : audioRef.current;
    if (el && (open || !isVideo) && url) { el.currentTime = t; el.play?.()?.catch?.(() => {}); return; }
    setStartAt(t);
    handlePlay();
  }

  async function handlePlay() {
    setError('');
    if (isYouTube) { setUrl(video.youtubeId); setOpen(true); return; }
    if (url) { setOpen(true); return; }
    setLoading(true);
    try {
      const data = await callMedia('play-url', { id: video.id });
      if (Array.isArray(data.urls) && data.urls.length > 1) setParts({ urls: data.urls, durations: data.durations || [] });
      setUrl(data.url);
      setOpen(true);
    } catch (err) {
      setError(err.message || "Couldn't load this recording.");
    } finally {
      setLoading(false);
    }
  }

  function goFullScreen() {
    const el = videoRef.current;
    if (!el) return;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (el.webkitEnterFullscreen) el.webkitEnterFullscreen(); // iPhone Safari only fullscreens the <video> itself
  }

  const seekStart = (e) => { if (startAt) { e.currentTarget.currentTime = startAt; setStartAt(0); } };
  const chapters = video.chapters?.length > 0 && !parts && (
    <Chapters>
      <summary>Chapters ({video.chapters.length})</summary>
      {video.chapters.map((c, i) => <button key={i} type="button" onClick={() => jump(c.t)}><b>{formatClock(c.t)}</b><span>{c.title}</span></button>)}
    </Chapters>
  );

  if (!isVideo) {
    if (!url) {
      return (
        <>
          <PlayBtn onClick={handlePlay} disabled={loading}>{loading ? 'Loading…' : '▶ Play audio'}</PlayBtn>
          {error && <PlayError role="alert">{error}</PlayError>}
          {chapters}
        </>
      );
    }
    return <><Player><audio ref={audioRef} controls autoPlay src={url} onLoadedMetadata={seekStart} /></Player>{chapters}</>;
  }

  return (
    <>
      <PlayBtn onClick={handlePlay} disabled={loading}>{loading ? 'Loading…' : '▶ Play video'}</PlayBtn>
      {error && <PlayError role="alert">{error}</PlayError>}
      {chapters}
      {open && createPortal(
        <Lightbox role="dialog" aria-modal="true" aria-label={video.title} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <LightboxInner>
            <LightboxBar>
              <h4>{video.title}</h4>
              <BarBtns>
                {!isYouTube && <LightboxBtn type="button" onClick={goFullScreen}>⛶ Full screen</LightboxBtn>}
                <LightboxBtn type="button" onClick={() => setOpen(false)}>✕ Close</LightboxBtn>
              </BarBtns>
            </LightboxBar>
            {isYouTube
              ? <YouTubePlayer ref={videoRef} id={video.youtubeId} video={video} startAt={startAt} />
              : parts
                ? <PartsPlayer ref={videoRef} urls={parts.urls} durations={parts.durations} video={video} />
                : <video ref={videoRef} controls autoPlay playsInline controlsList="nodownload" src={url} onLoadedMetadata={seekStart} />}
            {!parts && video.chapters?.length > 0 && (
              <BarBtns style={{ flexWrap: 'wrap' }}>
                {video.chapters.map((c, i) => <LightboxBtn key={i} type="button" onClick={() => jump(c.t)}>{formatClock(c.t)} {c.title}</LightboxBtn>)}
              </BarBtns>
            )}
          </LightboxInner>
        </Lightbox>,
        getOverlayRoot(),
      )}
    </>
  );
}

export default function Videos({ userProfile }) {
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [thumbUrls, setThumbUrls] = useState({});
  const [filter, setFilter] = useState('');
  const [now, setNow] = useState(Date.now);
  const { live } = useLiveSession({ profile: userProfile });
  const isAdmin = isAdminProfile(userProfile);
  // Scheduled videos appear by themselves when their time comes.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  function sortVideos(items) {
    return [...items].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }

  useEffect(() => {
    const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setVideos(sortVideos(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
        setLoading(false);
      },
      () => {
        setError(true);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Drafts and not-yet-published videos are only listed on Élan Admin.
  const visibleVideos = videos.filter(v => canViewVideo(v.visibleTo, userProfile) && isPublished(v, now));
  const filters = [...new Set(visibleVideos.flatMap(v => [v.series, v.level]).filter(Boolean))];

  const term = search.trim().toLowerCase();
  const filteredVideos = visibleVideos.filter((video) => {
    if (filter && video.series !== filter && video.level !== filter) return false;
    if (!term) return true;
    return [video.title, video.instructor, video.description, video.series, video.level, ...(video.tags || [])]
      .filter(Boolean)
      .some(text => String(text).toLowerCase().includes(term));
  });

  // Thumbnails for uploaded items are signed URLs; the server re-checks who
  // may see each one, so a hidden item's thumbnail is never returned.
  const thumbIdsKey = visibleVideos.filter(v => v.thumbnailKey).map(v => v.id).join(',');
  useEffect(() => {
    if (!thumbIdsKey) return;
    callMedia('thumb-urls', { ids: thumbIdsKey.split(',') })
      .then(data => setThumbUrls(data.urls || {}))
      .catch(() => {});
  }, [thumbIdsKey]);

  return (
    <Page>
      <div style={{ marginBottom: '1rem' }}><WatchTabs tab="videos" isLive={Boolean(live)} /></div>
      <HeaderRow>
        <Title>Recorded Classes</Title>
        {isAdmin && <AddBtn onClick={() => navigate('/admin/videos')}>Manage</AddBtn>}
      </HeaderRow>

      <SearchInput
        type="text"
        placeholder="Search by title, teacher, or tag…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {filters.length > 0 && (
        <Chips role="group" aria-label="Filter">
          {['', ...filters].map(f => <button key={f || 'all'} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f || 'All'}</button>)}
        </Chips>
      )}

      {loading ? (
        <EmptyCard><EmptyBody>Loading…</EmptyBody></EmptyCard>
      ) : error ? (
        <EmptyCard>
          <EmptyIcon>⚠️</EmptyIcon>
          <EmptyTitle>Couldn't load videos</EmptyTitle>
          <EmptyBody>Please check your connection and try again.</EmptyBody>
        </EmptyCard>
      ) : filteredVideos.length === 0 ? (
        <EmptyCard>
          <EmptyIcon>🎬</EmptyIcon>
          <EmptyTitle>{search ? 'No videos match your search' : 'No recorded classes yet'}</EmptyTitle>
          <EmptyBody>{search ? 'Try a different search term.' : 'Check back soon for recorded sessions.'}</EmptyBody>
        </EmptyCard>
      ) : (
        filteredVideos.map((video) => {
          const thumb = thumbUrls[video.id] || video.thumbnailUrl || youtubeThumb(video.youtubeId);
          return (
            <Card key={video.id}>
              {thumb && <Thumb src={thumb} alt={video.title} />}
              <CardBody>
                <CardTitle>{video.pinned ? '📌 ' : ''}{video.title}</CardTitle>
                {video.description && <CardDesc>{video.description}</CardDesc>}
                <MetaRow>
                  {video.instructor && <span><strong>Teacher:</strong> {video.instructor}</span>}
                  {video.date && <span>{formatDate(video.date)}</span>}
                  {(video.duration || video.durationSec > 0) && <span><strong>Duration:</strong> {video.duration || formatClock(video.durationSec)}</span>}
                </MetaRow>
                {(video.series || video.level || video.tags?.length > 0) && (
                  <TagRow>{[video.series, video.level, ...(video.tags || [])].filter(Boolean).map((t, i) => <TagChip key={`${t}-${i}`}>{t}</TagChip>)}</TagRow>
                )}
                {(video.mediaKey || (video.storage === 'youtube' && video.youtubeId)) && <StoredMediaPlayer video={video} />}
                {video.vimeoUrl && (
                  <VideoFrame
                    src={video.vimeoUrl}
                    allow="autoplay; fullscreen"
                    allowFullScreen
                    title={video.title}
                  />
                )}
              </CardBody>
            </Card>
          );
        })
      )}
    </Page>
  );
}
