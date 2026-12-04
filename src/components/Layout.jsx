import styled from 'styled-components';
import { signOutAndForgetDevice } from '../lib/push';
import { useNavigate } from 'react-router-dom';
import TopBar from './Topbar';
import BottomNav from './Bottomnav';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';

const Page = styled.div`
  min-height: 100vh;
  background: var(--bg-primary);
`;

const Content = styled.main`
  padding-top: var(--topbar-height);
  padding-bottom: ${p => (p.$keyboardOpen ? '0' : 'var(--bottomnav-height)')};
  min-height: 100vh;
  box-sizing: border-box;
  transition: padding-bottom 0.15s ease;
`;

export default function Layout({ userProfile, isAdmin, children }) {
  // The bottom nav steps aside while typing, so the field and keyboard get the room.
  const { open: isKeyboardVisible } = useKeyboardOpen();
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOutAndForgetDevice();
    navigate('/login');
  }

  return (
    <Page>
      <TopBar userProfile={userProfile} isAdmin={isAdmin} handleSignOut={handleSignOut} />
      
      <Content $keyboardOpen={isKeyboardVisible}>
        {/* Top banners from Admin → Popups render here, under the top bar. */}
        <div id="app-banner-top" />
        {children}
      </Content>

      {!isKeyboardVisible && (
        <BottomNav userProfile={userProfile} isAdmin={isAdmin} />
      )}
    </Page>
  );
}