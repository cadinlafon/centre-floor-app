import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import { fetchUpcomingClasses } from '../lib/calendarFeed';
import { useLiveSession } from '../hooks/useLiveSession';
import { useNow } from '../hooks/useNow';
import { formatCompact, pickUpcoming } from '../utils/countdown';
import ScheduleTable from '../components/ScheduleTable';
import NoticesCard from '../features/messaging/NoticesCard';

const Page = styled.div`
  min-height: 100%;
  background: var(--bg-primary);
  padding-bottom: 2rem;
`;

const shimmer = keyframes`from { transform: translateX(-100%); } to { transform: translateX(100%); }`;

// Stands in for the banner picture while it downloads, in the picture's own cream colour.
const BannerSkeleton = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;

  span {
    display: block;
    border-radius: 999px;
    background: #efe4d6;
  }

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(100deg, transparent 20%, rgba(255, 255, 255, 0.75) 50%, transparent 80%);
    animation: ${shimmer} 1.4s ease-in-out infinite;
  }

  @media (prefers-reduced-motion: reduce) { &::after { animation: none; display: none; } }
`;

const Banner = styled.div`
  width: 100%;
  height: 400px;
  overflow: hidden;
  position: relative;
  background: #fbf7f2;

  img {
    opacity: ${p => p.$loaded ? 1 : 0};
    transition: opacity 0.35s ease;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    display: square;
  }

  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 40px;
    background: linear-gradient(to bottom, transparent, var(--bg-primary));
  }
`;

const WelcomeOverlay = styled.div`
  position: absolute;
  bottom: 1rem;
  left: 1.25rem;
  z-index: 1;

  h2 {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 1.4rem;
    color: black;
    text-shadow: 0 1px 4px rgba(0,0,0,0.4);
    margin: 0;
  }

  p {
    font-size: 0.85rem;
    color: hsla(0, 83%, 5%, 0.85);
    text-shadow: 0 1px 3px rgba(178, 119, 119, 0.3);
    margin: 0.1rem 0 0;
  }
`;

const LiveBanner = styled.button`
  ${p => p.$scheduled && 'background: linear-gradient(135deg, #78350f 0%, #d97706 100%) !important; box-shadow: 0 6px 18px rgba(120, 53, 15, 0.25) !important;'}
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.85rem;
  text-align: left;
  border: none;
  border-radius: 16px;
  padding: 0.95rem 1.1rem;
  margin-bottom: 1rem;
  cursor: pointer;
  color: white;
  background: linear-gradient(135deg, #991b1b 0%, #dc2626 100%);
  box-shadow: 0 6px 18px rgba(220, 38, 38, 0.28);

  .dot { width: 10px; height: 10px; border-radius: 50%; background: white; flex-shrink: 0; animation: livePulse 1.3s ease-in-out infinite; }
  .t { font-weight: 700; font-size: 0.95rem; }
  .s { font-size: 0.78rem; opacity: 0.9; }
  .go { margin-left: auto; font-weight: 700; font-size: 0.85rem; white-space: nowrap; }

  @keyframes livePulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
`;

const Body = styled.div`
  padding: 0 1.25rem;
`;

const Section = styled.section`
  margin-bottom: 1.75rem;
`;

const SectionLabel = styled.p`
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
  margin: 0 0 0.6rem;
`;

const ScheduleCard = styled.div`
  background: var(--bg-card);
  border: 1.5px solid var(--border);
  border-radius: 16px;
  padding: 1.25rem 1.25rem 1.1rem;
  box-shadow: 0 2px 12px var(--shadow);
  display: flex;
  align-items: flex-start;
  gap: 1rem;
`;

const ClassIcon = styled.div`
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: linear-gradient(135deg, #8ac1cb, #8ac1cb);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.4rem;
  flex-shrink: 0;
`;

const ClassInfo = styled.div`
  flex: 1;
  min-width: 0;

  h3 {
    font-family: Georgia, serif;
    font-size: 1.05rem;
    color: var(--brown-dark);
    margin: 0 0 0.2rem;
  }

  p {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.4;
  }
`;

const StatusBadge = styled.span`
  display: inline-block;
  margin-top: 0.45rem;
  padding: 0.2rem 0.6rem;
  border-radius: 20px;
  font-size: 0.75rem;
  font-weight: 600;
  background: ${p =>
    p.$variant === 'soon' ? '#fef3c7' :
    p.$variant === 'live' ? '#dcfce7' :
    '#f3f4f6'};
  color: ${p =>
    p.$variant === 'soon' ? '#92400e' :
    p.$variant === 'live' ? '#166534' :
    '#6b7280'};
`;

const QuickGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.75rem;
`;

const QuickBtn = styled.button`
  position: relative;
  background: var(--bg-card);
  border: 1.5px solid var(--border);
  border-radius: 14px;
  padding: 0.875rem 0.5rem 0.75rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
  box-shadow: 0 1px 4px var(--shadow);

  &:hover {
    border-color: var(--amber);
    box-shadow: 0 2px 10px var(--shadow);
  }

  span.icon { font-size: 1.4rem; }

  span.badge {
    position: absolute;
    top: 8px;
    right: 12px;
    min-width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #dc2626;
    border: 2px solid var(--bg-card);
    box-sizing: content-box;
  }

  span.label {
    font-size: 0.7rem;
    font-weight: 600;
    color: var(--text-secondary);
    text-align: center;
    line-height: 1.2;
  }
`;

// ─── Calendar Helpers ─────────────────────────────────────────────────────────

const CLASS_DURATION_MS = 60 * 60 * 1000;

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDay(date) {
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function buildScheduleStatus(event) {
  if (!event?.start) return null;

  const start = new Date(event.start.dateTime || event.start.date);
  if (Number.isNaN(start.getTime())) return null;

  const end = new Date(start.getTime() + CLASS_DURATION_MS);
  const now = Date.now();
  const minsUntilStart = Math.round((start - now) / 60000);
  const minsUntilEnd = Math.round((end - now) / 60000);

  if (now < start.getTime()) {
    if (minsUntilStart < 60) {
      return {
        variant: 'soon',
        headline: `${event.summary || 'Class'} starts in ${minsUntilStart} min`,
        sub: `${formatDay(start)} at ${formatTime(start)}`,
        badge: 'Starting Soon',
      };
    }
    const hrs = Math.floor(minsUntilStart / 60);
    const mins = minsUntilStart % 60;
    const timeStr = hrs > 0 ? `${hrs}h${mins > 0 ? ` ${mins}m` : ''}` : `${mins}m`;
    return {
      variant: 'soon',
      headline: `${event.summary || 'Class'} in ${timeStr}`,
      sub: `${formatDay(start)} at ${formatTime(start)}`,
      badge: 'Upcoming',
    };
  } else if (now < end.getTime()) {
    const minsIn = Math.round((now - start.getTime()) / 60000);
    return {
      variant: 'live',
      headline: 'Class in progress',
      sub: `Started ${minsIn} min ago · ${minsUntilEnd} min remaining`,
      badge: '🟢 Live',
    };
  }
  return null;
}


// ─── Component ────────────────────────────────────────────────────────────────

export default function Home({ userProfile }) {
  const [scheduleStatus, setScheduleStatus] = useState(null);
  const [bannerDone, setBannerDone] = useState(false);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [feed, setFeed] = useState({ classes: null, timeZone: null, failed: false }); // schedule table
  const navigate = useNavigate();
  const { live: liveSession, scheduledList } = useLiveSession({ profile: userProfile });
  const nowMs = useNow(1000, scheduledList.length > 0); // only ticks while a class is scheduled
  const upcoming = pickUpcoming(scheduledList, nowMs);

  const firstName = userProfile?.name?.split(' ')[0] || 'there';

  const quickLinks = [
    { icon: '📅', label: 'Schedule', path: '/schedule' },
    { icon: '💬', label: 'Class Chat', path: '/class-chat' },
    { icon: '🔴', label: 'Live', path: '/live' },
    { icon: '🎬', label: 'Videos', path: '/videos' },
  ];

  useEffect(() => {
    async function load() {
      try {
        // One request feeds both the "Next class" card and the schedule table.
        const { upcoming, timeZone, failed } = await fetchUpcomingClasses({ limit: 10 });
        setScheduleStatus(buildScheduleStatus(upcoming[0] || null));
        setFeed({ classes: upcoming, timeZone, failed });
      } catch (err) {
        console.error('Calendar error:', err);
        setScheduleStatus(null);
        setFeed({ classes: [], timeZone: null, failed: true });
      } finally {
        setCalendarLoading(false);
      }
    }
    load();
    const interval = setInterval(load, 60000);
    return () => clearInterval(interval);
  }, []);

  return (
    <Page>
      <Banner $loaded={bannerDone}>
        {!bannerDone && (
          <BannerSkeleton aria-hidden="true">
            <span style={{ width: 120, height: 120 }} />
            <span style={{ width: '62%', maxWidth: 340, height: 44 }} />
            <span style={{ width: '44%', maxWidth: 240, height: 14 }} />
          </BannerSkeleton>
        )}
        <img
          src="/banners/Banner.png" alt="Centre Floor"
          // An already-cached picture can be complete before React hears its load event.
          ref={img => { if (img?.complete && img.naturalWidth) setBannerDone(true); }}
          onLoad={() => setBannerDone(true)}
          onError={() => setBannerDone(true)}
        />
        <WelcomeOverlay>
          <h2>Welcome back, {firstName}!</h2>
          <p> Èlan Fitness Method</p>
        </WelcomeOverlay>
      </Banner>

      <Body>
        {liveSession && (
          <LiveBanner type="button" onClick={() => navigate('/live')}>
            <span className="dot" />
            <span>
              <div className="t">LIVE NOW · {liveSession.title}</div>
              {liveSession.instructor && <div className="s">with {liveSession.instructor}</div>}
            </span>
            <span className="go">Watch →</span>
          </LiveBanner>
        )}

        {!liveSession && upcoming && (
          <LiveBanner type="button" $scheduled onClick={() => navigate('/live')}>
            <span style={{ fontSize: '1.4rem' }}>📅</span>
            <span>
              <div className="t">{upcoming.title}</div>
              <div className="s">
                {nowMs < upcoming.scheduledFor
                  ? `Live class starts in ${formatCompact(upcoming.scheduledFor - nowMs)}`
                  : 'Live class starting now'}
              </div>
            </span>
            <span className="go">{nowMs < upcoming.scheduledFor ? 'Details →' : 'Join →'}</span>
          </LiveBanner>
        )}

        <Section style={{ marginTop: '0.25rem' }}>
          <SectionLabel>Next Class</SectionLabel>
          <ScheduleCard>
            <ClassIcon>🩰</ClassIcon>
            <ClassInfo>
              {calendarLoading ? (
                <p style={{ color: 'var(--text-muted)' }}>Loading schedule…</p>
              ) : scheduleStatus ? (
                <>
                  <h3>{scheduleStatus.headline}</h3>
                  <p>{scheduleStatus.sub}</p>
                  <StatusBadge $variant={scheduleStatus.variant}>
                    {scheduleStatus.badge}
                  </StatusBadge>
                </>
              ) : (
                <>
                  <h3>No upcoming classes</h3>
                  <p>Check the schedule page for details.</p>
                </>
              )}
            </ClassInfo>
          </ScheduleCard>
        </Section>

        <Section>
          <SectionLabel>Quick Access</SectionLabel>
          <QuickGrid>
            {quickLinks.map(link => (
              <QuickBtn key={link.path} onClick={() => navigate(link.path)}>
                <span className="icon">{link.icon}</span>
                {link.unread && <span className="badge" aria-label="Unread" />}
                <span className="label">{link.label}</span>
              </QuickBtn>
            ))}
          </QuickGrid>
        </Section>

        <Section>
          <NoticesCard user={userProfile} isAdmin={['admin', 'superadmin'].includes(userProfile?.role)} />
        </Section>

        <Section>
          <SectionLabel>Class Schedule</SectionLabel>
          <ScheduleTable classes={feed.classes} timeZone={feed.timeZone} failed={feed.failed} />
        </Section>
      </Body>
    </Page>
  );
}