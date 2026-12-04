import { Link } from 'react-router-dom';
import styled, { keyframes } from 'styled-components';
import PublicLayout from './PublicLayout';
import { useBillingSettings, usePlans } from '../../lib/billing';
import { planSummary } from '../../features/billing/shared';
import { Skeleton } from '../../components/ui';

const rise = keyframes`from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; }`;

const Hero = styled.section`
  position: relative; overflow: hidden; color: white; text-align: center;
  background: linear-gradient(160deg, rgba(120, 53, 15, 0.88), rgba(217, 119, 6, 0.82)), url('/banners/Banner.png') center / cover;
  padding: 3.2rem 1.25rem 3rem;
  h1 { font-family: Georgia, serif; font-size: clamp(1.9rem, 6vw, 2.8rem); margin: 0 0 0.6rem; color: white; animation: ${rise} 0.4s ease-out; }
  p { font-size: 1.02rem; line-height: 1.55; max-width: 560px; margin: 0 auto; opacity: 0.95; }
`;
const Cta = styled.div`display: flex; gap: 0.6rem; justify-content: center; flex-wrap: wrap; margin-top: 1.6rem;`;
const CtaBtn = styled(Link)`
  min-width: 128px; padding: 0.8rem 1.3rem; border-radius: 12px; font-weight: 800; font-size: 0.98rem; text-decoration: none; text-align: center;
  background: ${p => (p.$primary ? 'white' : 'rgba(255, 255, 255, 0.16)')}; color: ${p => (p.$primary ? '#78350f' : 'white')};
  border: 1.5px solid ${p => (p.$primary ? 'white' : 'rgba(255, 255, 255, 0.6)')};
`;
const Wrap = styled.div`max-width: 920px; margin: 0 auto; padding: 2rem 1.1rem 0; display: flex; flex-direction: column; gap: 2.2rem;`;
const H2 = styled.h2`font-family: Georgia, serif; font-size: 1.4rem; color: var(--brown-dark); margin: 0 0 0.3rem; text-align: center;`;
const Lead = styled.p`text-align: center; color: var(--text-muted); font-size: 0.92rem; margin: 0 auto 1.1rem; max-width: 560px; line-height: 1.5; a { color: var(--amber); font-weight: 600; }`;
const Grid = styled.div`display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.8rem;`;
const Feature = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 1.1rem; box-shadow: 0 2px 10px var(--shadow);
  .i { font-size: 1.6rem; } h3 { font-size: 1rem; margin: 0.4rem 0 0.25rem; color: var(--text-primary); }
  p { margin: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.5; }
`;
const Way = styled(Feature)`
  display: flex; flex-direction: column; gap: 0.4rem; border-width: 2px; border-color: ${p => (p.$accent ? 'var(--amber)' : 'var(--border)')};
  ul { margin: 0.2rem 0 0.4rem 1.1rem; padding: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.6; }
  .go { margin-top: auto; }
`;
const PriceCard = styled.div`
  background: var(--bg-card); border: 2px solid ${p => (p.$hl ? 'var(--amber)' : 'var(--border)')}; border-radius: 16px; padding: 1.1rem; position: relative;
  display: flex; flex-direction: column; gap: 0.35rem;
  .tag { position: absolute; top: -0.6rem; left: 1rem; background: #d97706; color: white; font-size: 0.62rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; border-radius: 999px; padding: 0.15rem 0.55rem; }
  .k { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--amber); }
  h3 { margin: 0; font-size: 1.05rem; color: var(--text-primary); }
  .sum { font-weight: 700; color: var(--brown-dark); font-size: 0.92rem; }
  p { margin: 0; font-size: 0.84rem; color: var(--text-muted); line-height: 1.45; }
  a, button { margin-top: auto; }
`;
const SmallBtn = styled(Link)`
  display: inline-block; text-align: center; padding: 0.6rem 0.9rem; border-radius: 10px; font-weight: 700; font-size: 0.88rem; text-decoration: none;
  background: linear-gradient(135deg, #78350f, #d97706); color: white;
`;
const OutBtn = styled.a`
  display: inline-block; text-align: center; padding: 0.6rem 0.9rem; border-radius: 10px; font-weight: 700; font-size: 0.88rem; text-decoration: none;
  border: 1.5px solid var(--amber); color: var(--brown-dark); background: var(--bg-card);
`;
const Final = styled.section`
  text-align: center; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 18px; padding: 1.6rem 1rem;
  h2 { margin-bottom: 0.5rem; }
`;

const FEATURES = [
  { i: '🔴', t: 'Live classes', d: 'Join classes live from home — chat, react, ask the instructor questions and vote in polls while you move.' },
  { i: '🎬', t: 'Class library', d: 'Replays of live classes and workout videos to do on your own time.' },
  { i: '📅', t: 'Always-current schedule', d: 'See what’s coming up and add every class to your phone’s calendar in one tap.' },
  { i: '💬', t: 'Community', d: 'Class chat and studio notices keep you connected between sessions.' },
];

export default function Landing() {
  const { settings } = useBillingSettings();
  const { plans, loading } = usePlans();
  const online = plans.filter(p => p.kind === 'online');
  const studio = plans.filter(p => p.kind === 'studio');
  const signup = settings.studioSignupUrl;

  return (
    <PublicLayout>
      <Hero>
        <h1>Élan Fitness Method</h1>
        <p>Classes with Centre Floor Fitness — in the studio or from anywhere. One app for your schedule, live classes, class replays and your class community.</p>
        <Cta>
          <CtaBtn $primary to="/register">Register</CtaBtn>
          <CtaBtn to="/login">Log in</CtaBtn>
          <CtaBtn to="/contact">Contact</CtaBtn>
        </Cta>
      </Hero>

      <Wrap>
        <section>
          <H2>What’s in the app</H2>
          <Lead>Everything you need for class, in your pocket. Install it on your phone’s home screen for the best experience.</Lead>
          <Grid>{FEATURES.map(f => <Feature key={f.t}><div className="i" aria-hidden="true">{f.i}</div><h3>{f.t}</h3><p>{f.d}</p></Feature>)}</Grid>
        </section>

        <section>
          <H2>Two ways to join</H2>
          <Lead>Pick what fits your week.</Lead>
          <Grid>
            <Way>
              <div className="i" aria-hidden="true">🏛️</div>
              <h3>Studio membership</h3>
              <p>Take classes in person at the studio.</p>
              <ul><li>In-person classes</li><li><b>Includes full app access</b></li><li>Sign up with the studio, then request app access</li></ul>
              <OutBtn className="go" href={signup}>Register with the studio ↗</OutBtn>
            </Way>
            <Way $accent>
              <div className="i" aria-hidden="true">📱</div>
              <h3>Online only</h3>
              <p>Stream classes live from anywhere and use the whole app.</p>
              <ul><li>Live classes from home</li><li>Pay by the session — no studio visit needed</li><li>Request access here; pay once you’re approved</li></ul>
              <SmallBtn className="go" to="/register?type=online">Register online</SmallBtn>
            </Way>
          </Grid>
        </section>

        <section id="pricing">
          <H2>Pricing</H2>
          <Lead>Online classes are paid by the session. Each live class you join uses one session.</Lead>
          {loading ? (
            <Grid>{[0, 1, 2].map(i => <Skeleton key={i} $h="150px" $r="16px" />)}</Grid>
          ) : !plans.length ? (
            <Lead>Pricing is coming soon — <Link to="/contact">contact us</Link> for current rates.</Lead>
          ) : (
            <Grid>
              {online.map(p => (
                <PriceCard key={p.id} $hl={p.highlight}>
                  {p.highlight && <span className="tag">Popular</span>}
                  <span className="k">Online</span>
                  <h3>{p.name}</h3>
                  <span className="sum">{planSummary(p, settings.currency)}</span>
                  {p.description && <p>{p.description}</p>}
                  <SmallBtn to={`/register?type=online&plan=${encodeURIComponent(p.id)}`}>Choose</SmallBtn>
                </PriceCard>
              ))}
              {studio.map(p => (
                <PriceCard key={p.id} $hl={p.highlight}>
                  {p.highlight && <span className="tag">Popular</span>}
                  <span className="k">Studio · includes app</span>
                  <h3>{p.name}</h3>
                  <span className="sum">{planSummary(p, settings.currency)}</span>
                  {p.description && <p>{p.description}</p>}
                  <OutBtn href={signup}>Register with the studio ↗</OutBtn>
                </PriceCard>
              ))}
            </Grid>
          )}
        </section>

        <Final>
          <H2>Ready when you are</H2>
          <Cta style={{ marginTop: '0.8rem' }}>
            <SmallBtn to="/register">Register</SmallBtn>
            <OutBtn as={Link} to="/login">Log in</OutBtn>
            <OutBtn as={Link} to="/contact">Contact</OutBtn>
          </Cta>
        </Final>
      </Wrap>
    </PublicLayout>
  );
}
