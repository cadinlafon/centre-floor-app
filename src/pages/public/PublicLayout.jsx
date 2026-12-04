import { Link } from 'react-router-dom';
import styled from 'styled-components';

const Shell = styled.div`min-height: 100vh; background: var(--bg-primary); display: flex; flex-direction: column;`;
const Bar = styled.header`
  position: sticky; top: 0; z-index: 50; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
  padding: 0.75rem 1.1rem; background: var(--topbar-bg); box-shadow: 0 2px 8px var(--shadow);
  .brand { font-family: Georgia, 'Times New Roman', serif; font-size: 1.2rem; font-weight: 700; color: white; text-decoration: none; }
  nav { display: flex; gap: 0.4rem; }
  nav a { color: white; text-decoration: none; font-size: 0.88rem; font-weight: 600; padding: 0.4rem 0.75rem; border-radius: 999px; }
  nav a.solid { background: rgba(255, 255, 255, 0.22); }
`;
const Main = styled.main`flex: 1; width: 100%;`;
const Foot = styled.footer`
  padding: 1.5rem 1rem 2rem; text-align: center; font-size: 0.8rem; color: var(--text-muted);
  a { color: var(--text-secondary); margin: 0 0.5rem; }
`;

/** Frame for the signed-out pages (landing, register, contact). */
export default function PublicLayout({ children }) {
  return (
    <Shell>
      <Bar>
        <Link className="brand" to="/">Élan Fitness Method</Link>
        <nav aria-label="Account">
          <Link to="/login">Log in</Link>
          <Link className="solid" to="/register">Register</Link>
        </nav>
      </Bar>
      <div id="app-banner-top" />
      <Main>{children}</Main>
      <Foot>
        <Link to="/">Home</Link>·<Link to="/register">Register</Link>·<Link to="/login">Log in</Link>·<Link to="/contact">Contact</Link>
        <div style={{ marginTop: '0.5rem' }}>© {new Date().getFullYear()} Centre Floor Fitness</div>
      </Foot>
    </Shell>
  );
}
