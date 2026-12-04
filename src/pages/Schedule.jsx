import { useEffect, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { CALENDAR_ID, fetchUpcomingClasses } from '../lib/calendarFeed';
import { Skeleton } from '../components/ui';
import { useTheme } from '../hooks/useTheme';

const rise = keyframes`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; }`;

const Page = styled.div`padding: 1.25rem; max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem;`;
const Header = styled.div`h1 { font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.2rem; } p { font-size: 0.85rem; color: var(--text-muted); margin: 0; }`;

const Hero = styled.div`
  position: relative; overflow: hidden; border-radius: 18px; padding: 1.15rem 1.2rem;
  background: linear-gradient(135deg, #78350f 0%, #d97706 100%); color: white;
  box-shadow: 0 6px 20px var(--shadow); animation: ${rise} 0.3s ease-out;
  display: flex; align-items: center; gap: 1rem;

  .icon { font-size: 2.2rem; flex-shrink: 0; }
  .label { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.85; margin: 0 0 0.15rem; }
  .day { font-family: Georgia, serif; font-size: 1.3rem; font-weight: 700; margin: 0; line-height: 1.2; }
  .time { font-size: 0.9rem; opacity: 0.92; margin: 0.15rem 0 0; }
  .when {
    display: inline-block; margin-top: 0.5rem; font-size: 0.72rem; font-weight: 700;
    background: rgba(255, 255, 255, 0.2); border-radius: 999px; padding: 0.15rem 0.65rem;
  }
`;
const HeroSkeleton = styled.div`
  border-radius: 18px; padding: 1.15rem 1.2rem; display: flex; align-items: center; gap: 1rem;
  background: var(--bg-card); border: 1.5px solid var(--border);
  .lines { flex: 1; display: flex; flex-direction: column; gap: 0.55rem; }
`;

const Card = styled.section`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px;
  box-shadow: 0 2px 10px var(--shadow); overflow: hidden; animation: ${rise} 0.3s ease-out;
`;
const CardHead = styled.div`
  padding: 0.85rem 1.1rem 0.6rem; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
  h2 { font-family: Georgia, serif; font-size: 1rem; color: var(--brown-dark); margin: 0; }
  small { font-size: 0.72rem; color: var(--text-muted); }
`;
const CardBody = styled.div`padding: 0 1.1rem 1.1rem;`;

const UpRow = styled.div`
  display: flex; align-items: center; gap: 0.85rem; padding: 0.6rem 1.1rem; border-top: 1px solid var(--border);
  .chip {
    width: 46px; flex-shrink: 0; text-align: center; border-radius: 10px; padding: 0.3rem 0;
    background: var(--bg-secondary); border: 1px solid var(--border);
    .m { font-size: 0.6rem; font-weight: 700; text-transform: uppercase; color: var(--amber); letter-spacing: 0.06em; }
    .d { font-family: Georgia, serif; font-size: 1.15rem; font-weight: 700; color: var(--text-primary); line-height: 1.1; }
  }
  .info { min-width: 0; .t { font-size: 0.9rem; font-weight: 600; color: var(--text-primary); } .s { font-size: 0.78rem; color: var(--text-muted); } }
`;
const UpSkeleton = styled(UpRow)`.info { flex: 1; display: flex; flex-direction: column; gap: 0.4rem; }`;
const Empty = styled.p`padding: 0.4rem 1.1rem 1.1rem; font-size: 0.85rem; color: var(--text-muted); margin: 0;`;

const BtnRow = styled.div`display: flex; flex-wrap: wrap; gap: 0.5rem;`;
const ActionBtn = styled.a`
  display: inline-flex; align-items: center; gap: 0.4rem; border-radius: 10px; padding: 0.55rem 0.9rem;
  font-size: 0.82rem; font-weight: 600; cursor: pointer; text-decoration: none; border: 1.5px solid var(--border);
  background: ${p => (p.$primary ? 'linear-gradient(135deg, #78350f, #d97706)' : 'var(--bg-secondary)')};
  color: ${p => (p.$primary ? 'white' : 'var(--text-primary)')};
  border-color: ${p => (p.$primary ? 'transparent' : 'var(--border)')};
  transition: transform 0.1s, opacity 0.15s; font-family: inherit;
  &:hover { opacity: 0.9; } &:active { transform: scale(0.97); }
`;

const Note = styled.p`font-size: 0.78rem; margin: 0.7rem 0 0; color: ${p => (p.$error ? 'var(--error)' : 'var(--text-muted)')};`;

const EmbedWrap = styled.div`
  position: relative; height: 560px; background: var(--bg-secondary);
  iframe { width: 100%; height: 100%; border: none; display: block; opacity: ${p => (p.$ready ? 1 : 0)}; transition: opacity 0.3s; ${p => (p.$dark ? 'filter: invert(0.92) hue-rotate(180deg);' : '')} }
  .skel { position: absolute; inset: 0; padding: 1rem; display: flex; flex-direction: column; gap: 0.6rem; opacity: ${p => (p.$ready ? 0 : 1)}; pointer-events: none; transition: opacity 0.3s; }
  .grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 0.4rem; flex: 1; }
`;

const TZ_DEFAULT = 'America/Phoenix';
const ENC_ID = encodeURIComponent(CALENDAR_ID);
const GOOGLE_ADD_URL = `https://calendar.google.com/calendar/r?cid=${ENC_ID}`;
const ICS_URL = `https://calendar.google.com/calendar/ical/${ENC_ID}/public/basic.ics`;
const WEBCAL_URL = ICS_URL.replace('https://', 'webcal://');

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

function parts(date, timeZone) {
  const get = (opts) => new Intl.DateTimeFormat('en-US', { timeZone, ...opts }).format(date);
  return {
    weekday: get({ weekday: 'long' }),
    month: get({ month: 'long' }),
    monthShort: get({ month: 'short' }),
    day: Number(get({ day: 'numeric' })),
    time: get({ hour: 'numeric', minute: '2-digit' }),
  };
}

function relative(date) {
  const mins = Math.round((date.getTime() - Date.now()) / 60000);
  if (mins <= 0) return 'Happening now';
  if (mins < 60) return `In ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `In ${hrs} hr${hrs === 1 ? '' : 's'}`;
  const days = Math.round(mins / 1440);
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

export default function Schedule() {
  const { isDark } = useTheme();
  const [classes, setClasses] = useState(null); // null = loading
  const [timeZone, setTimeZone] = useState(TZ_DEFAULT);
  const [feedFailed, setFeedFailed] = useState(false);
  const [embedReady, setEmbedReady] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchUpcomingClasses().then(({ upcoming, timeZone: tz, failed }) => {
      if (cancelled) return;
      setClasses(upcoming);
      setFeedFailed(failed);
      if (tz) setTimeZone(tz);
    });
    return () => { cancelled = true; };
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(ICS_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this calendar link:', ICS_URL);
    }
  }

  const next = classes?.[0];
  const nextStart = next ? new Date(next.start.dateTime) : null;
  const nextParts = nextStart ? parts(nextStart, timeZone) : null;
  const later = (classes || []).slice(1, 5);

  const embedSrc = `https://calendar.google.com/calendar/embed?src=${ENC_ID}&ctz=${encodeURIComponent(timeZone)}&showTitle=0&showNav=1&showDate=1&showPrint=0&showTabs=0&showCalendars=0&showTz=0&bgcolor=%23fdf6ec&color=%23d97706`;

  return (
    <Page>
      <Header>
        <h1>Calendar</h1>
        <p>Class times are shown in studio time ({timeZone.split('/').pop().replace('_', ' ')}).</p>
      </Header>

      {classes === null ? (
        <HeroSkeleton aria-hidden="true">
          <Skeleton $w="44px" $h="44px" $r="12px" />
          <div className="lines">
            <Skeleton $w="30%" $h="0.65rem" />
            <Skeleton $w="75%" $h="1.3rem" />
            <Skeleton $w="40%" $h="0.8rem" />
          </div>
        </HeroSkeleton>
      ) : next ? (
        <Hero>
          <span className="icon">🩰</span>
          <div>
            <p className="label">Next class</p>
            <p className="day">{nextParts.weekday}, {nextParts.month} {ordinal(nextParts.day)}</p>
            <p className="time">{next.summary} · {nextParts.time}</p>
            <span className="when">{relative(nextStart)}</span>
          </div>
        </Hero>
      ) : (
        <Hero as="div">
          <span className="icon">🩰</span>
          <div>
            <p className="label">Next class</p>
            <p className="day">{feedFailed ? "Can't load the schedule" : 'Nothing scheduled yet'}</p>
            <p className="time">{feedFailed ? 'Check your connection and try again.' : 'New classes will show up here.'}</p>
          </div>
        </Hero>
      )}

      <Card>
        <CardHead><h2>Coming up</h2></CardHead>
        {classes === null ? (
          [0, 1, 2].map(i => (
            <UpSkeleton key={i} aria-hidden="true">
              <Skeleton $w="46px" $h="48px" $r="10px" />
              <div className="info"><Skeleton $w="60%" $h="0.9rem" /><Skeleton $w="35%" $h="0.7rem" /></div>
            </UpSkeleton>
          ))
        ) : later.length === 0 ? (
          <Empty>No other classes on the calendar yet.</Empty>
        ) : (
          later.map(c => {
            const p = parts(new Date(c.start.dateTime), timeZone);
            return (
              <UpRow key={c.id}>
                <div className="chip"><div className="m">{p.monthShort}</div><div className="d">{p.day}</div></div>
                <div className="info"><div className="t">{c.summary}</div><div className="s">{p.weekday} · {p.time}</div></div>
              </UpRow>
            );
          })
        )}
      </Card>

      <Card>
        <CardHead><h2>Add to your calendar</h2></CardHead>
        <CardBody>
          <BtnRow>
            <ActionBtn $primary href={GOOGLE_ADD_URL} target="_blank" rel="noreferrer">📅 Google Calendar</ActionBtn>
            <ActionBtn href={WEBCAL_URL}>🍎 Apple / Outlook</ActionBtn>
            <ActionBtn as="button" type="button" onClick={copyLink}>{copied ? '✓ Copied' : '🔗 Copy link'}</ActionBtn>
          </BtnRow>
          <Note>Subscribe once and every class stays up to date on your phone automatically.</Note>
        </CardBody>
      </Card>

      <Card>
        <CardHead><h2>Full calendar</h2><small>Tap an event for details</small></CardHead>
        <EmbedWrap $ready={embedReady} $dark={isDark}>
          <iframe src={embedSrc} title="Élan Schedule" loading="lazy" onLoad={() => setEmbedReady(true)} />
          <div className="skel" aria-hidden="true">
            <Skeleton $w="40%" $h="1.2rem" />
            <div className="grid">{Array.from({ length: 35 }, (_, i) => <Skeleton key={i} $h="100%" $r="6px" />)}</div>
          </div>
        </EmbedWrap>
      </Card>
    </Page>
  );
}
