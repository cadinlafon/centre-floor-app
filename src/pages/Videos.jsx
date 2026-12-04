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

const Page = styled.div`padding: 1.25rem; max-width: 640px; margin: 0 auto;`;
const HeaderRow = styled.div`display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 1rem;`;
const Title = styled.h1`font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0;`;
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
    if (!url || parts || (isVideo && !open)) return undefined;   // merged videos track inside PartsPlayer
    return trackWatching(isVideo ? videoRef.current : audioRef.current, video);
  }, [url, parts, open, isVideo, video]);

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

  async function handlePlay() {
    setError('');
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

  if (!isVideo) {
    if (!url) {
      return (
        <>
          <PlayBtn onClick={handlePlay} disabled={loading}>{loading ? 'Loading…' : '▶ Play audio'}</PlayBtn>
          {error && <PlayError role="alert">{error}</PlayError>}
        </>
      );
    }
    return <Player><audio ref={audioRef} controls autoPlay src={url} /></Player>;
  }

  return (
    <>
      <PlayBtn onClick={handlePlay} disabled={loading}>{loading ? 'Loading…' : '▶ Play video'}</PlayBtn>
      {error && <PlayError role="alert">{error}</PlayError>}
      {open && createPortal(
        <Lightbox role="dialog" aria-modal="true" aria-label={video.title} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <LightboxInner>
            <LightboxBar>
              <h4>{video.title}</h4>
              <BarBtns>
                <LightboxBtn type="button" onClick={goFullScreen}>⛶ Full screen</LightboxBtn>
                <LightboxBtn type="button" onClick={() => setOpen(false)}>✕ Close</LightboxBtn>
              </BarBtns>
            </LightboxBar>
            {parts
              ? <PartsPlayer ref={videoRef} urls={parts.urls} durations={parts.durations} video={video} />
              : <video ref={videoRef} controls autoPlay playsInline controlsList="nodownload" src={url} />}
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
  const isAdmin = isAdminProfile(userProfile);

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

  const visibleVideos = videos.filter(v => canViewVideo(v.visibleTo, userProfile));

  const term = search.trim().toLowerCase();
  const filteredVideos = visibleVideos.filter((video) => {
    if (!term) return true;
    return [video.title, video.instructor, video.description, ...(video.tags || [])]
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
          const thumb = thumbUrls[video.id] || video.thumbnailUrl;
          return (
            <Card key={video.id}>
              {thumb && <Thumb src={thumb} alt={video.title} />}
              <CardBody>
                <CardTitle>{video.pinned ? '📌 ' : ''}{video.title}</CardTitle>
                {video.description && <CardDesc>{video.description}</CardDesc>}
                <MetaRow>
                  {video.instructor && <span><strong>Teacher:</strong> {video.instructor}</span>}
                  {video.date && <span>{formatDate(video.date)}</span>}
                  {video.duration && <span><strong>Duration:</strong> {video.duration}</span>}
                </MetaRow>
                {video.tags?.length > 0 && (
                  <TagRow>{video.tags.map(t => <TagChip key={t}>{t}</TagChip>)}</TagRow>
                )}
                {video.mediaKey && <StoredMediaPlayer video={video} />}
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
