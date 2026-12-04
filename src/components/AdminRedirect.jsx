import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import styled from 'styled-components';
import { adminUrl } from '../lib/adminSite';

const Box = styled.div`min-height: 60vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.6rem; padding: 2rem; text-align: center; color: var(--text-secondary);
  a { color: var(--amber); font-weight: 700; }`;

/** /admin/* in the member app → the same page in Élan Admin. */
export default function AdminRedirect() {
  const { pathname, search } = useLocation();
  const target = `${adminUrl(pathname === '/admin/announcements' ? '/notices' : pathname)}${search}`;
  useEffect(() => { window.location.replace(target); }, [target]);
  return <Box role="status"><p>Opening Élan Admin…</p><a href={target}>Continue</a></Box>;
}
