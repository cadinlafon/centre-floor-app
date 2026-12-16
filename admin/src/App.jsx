import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import styled from 'styled-components';
import { doc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import GlobalStyles from '@shared/GlobalStyles';
import AdminStyles from './AdminStyles';
import ViewportShell from '@shared/components/ViewportShell';
import LoadingScreen from '@shared/components/LoadingScreen';
import PopupProvider from '@shared/features/messaging/PopupProvider';
import { useAuth } from '@shared/hooks/useAuth';
import { auth, db } from '@shared/lib/firebase';
import { IN_MEMBER_APP, MEMBER_SITE_URL } from './config';
import { LiveAdminProvider } from './context/LiveAdminProvider';
import { BroadcastProvider } from './context/BroadcastProvider';
import { useLiveAdmin } from './context/contexts';
import { useDocument } from './hooks/useCollection';
import Layout from './components/Layout';
import Login from './pages/Login';
import AdminLock from './lock/AdminLock';

// Élan Admin — every admin tool in one place:
//   App   /            overview, users, access, analytics, videos, video stats, billing, notices, popups
//   Live  /live/…      studio, classes, viewers, analytics, recordings, infrastructure, doctor, activity, settings
// Any admin can sign in. The Live section also needs live-manager permission (liveSettings/admin).

// App (the member app's admin pages, shared from src/)
const Overview = lazy(() => import('@shared/pages/admin/Overview'));
const Users = lazy(() => import('@shared/pages/admin/Users'));
const StudentProfile = lazy(() => import('@shared/pages/admin/StudentProfile'));
const TeacherChat = lazy(() => import('@shared/pages/TeacherChat'));
const AccessApproval = lazy(() => import('@shared/pages/admin/AccessApproval'));
const Registration = lazy(() => import('@shared/pages/admin/Registration'));
const Absences = lazy(() => import('@shared/pages/admin/Absences'));
const Data = lazy(() => import('@shared/pages/admin/Data'));
const AppAnalytics = lazy(() => import('@shared/pages/admin/Analytics'));
const Videos = lazy(() => import('@shared/pages/admin/Videos'));
const VideoStats = lazy(() => import('@shared/pages/admin/VideoStats'));
const Billing = lazy(() => import('@shared/pages/admin/Billing'));
const Notices = lazy(() => import('@shared/features/messaging/admin/AdminNotices'));
const Popups = lazy(() => import('@shared/features/messaging/admin/AdminPopups'));
const Notifications = lazy(() => import('@shared/pages/admin/Notifications'));
// Live
const Studio = lazy(() => import('./pages/Studio'));
const Classes = lazy(() => import('./pages/Classes'));
const Viewers = lazy(() => import('./pages/Viewers'));
const LiveAnalytics = lazy(() => import('./pages/Analytics'));
const Recordings = lazy(() => import('./pages/Recordings'));
const Infrastructure = lazy(() => import('./pages/Infrastructure'));
const Doctor = lazy(() => import('./pages/Doctor'));
const Activity = lazy(() => import('./pages/Activity'));
const Settings = lazy(() => import('./pages/Settings'));
const Advanced = lazy(() => import('./pages/Advanced'));

const Denied = styled.div`
  min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.75rem; padding: 2rem 1.5rem; text-align: center; background: var(--bg-primary); color: var(--text-secondary);
  h2 { font-family: var(--font-display, Georgia, serif); color: var(--brown-dark); margin: 0; } p { margin: 0; max-width: 380px; line-height: 1.5; }
  a, button { margin-top: 0.5rem; padding: 0.65rem 1.1rem; border-radius: 10px; border: none; background: linear-gradient(135deg, #78350f, #d97706); color: white; font-weight: 600; font-size: 0.9rem; cursor: pointer; text-decoration: none; }
`;
const NoLive = styled.div`
  background: var(--bg-card); border: 1.5px solid var(--border); border-radius: 16px; padding: 2rem 1.5rem; text-align: center; color: var(--text-secondary);
  h2 { font-family: var(--font-display, Georgia, serif); color: var(--brown-dark); margin: 0 0 0.4rem; } p { margin: 0 auto; max-width: 420px; line-height: 1.5; }
`;

function DeniedScreen() {
  return <Denied><h2>Admins only</h2><p>This account doesn’t have access to Élan Admin.</p><a href={IN_MEMBER_APP ? '/home' : MEMBER_SITE_URL}>Go to the member app</a><button type="button" onClick={() => signOut(auth)}>Sign out</button></Denied>;
}

/** Signed in as an admin. Also works out whether they may run live classes. */
function Gate({ children }) {
  const { user, userProfile, loading, isAdmin } = useAuth();
  // liveSettings/admin is readable only by live managers; a refusal means this admin isn't one.
  const access = useDocument(() => doc(db, 'liveSettings', 'admin'), [user?.uid], { enabled: Boolean(user && isAdmin) });
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin) return <DeniedScreen />;
  if (access.loading) return <LoadingScreen />;
  return children(userProfile, access.error?.code !== 'permission-denied');
}

function WithBroadcast({ profile, children }) {
  const { liveSession } = useLiveAdmin();
  return <BroadcastProvider profile={profile} session={liveSession}>{children}</BroadcastProvider>;
}

function LiveOnly({ allowed, children }) {
  if (allowed) return children;
  return <NoLive><h2>No live access</h2><p>You’re an admin, but you haven’t been given permission to manage live classes. Ask a superadmin to add you under Live → Settings → Access.</p></NoLive>;
}

export default function App() {
  const { user, isAdmin, loading } = useAuth();
  return (
    <>
      <GlobalStyles />
      <AdminStyles />
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <ViewportShell>
        <Routes>
          <Route path="/login" element={!loading && user && isAdmin ? <Navigate to="/" replace /> : <Login />} />
          <Route path="/*" element={
            <Gate>
              {(profile, liveAccess) => (
                <AdminLock profile={profile}>
                <LiveAdminProvider profile={profile}>
                  <WithBroadcast profile={profile}>
                    {/* Lets Admin → Popups "Try it" open a popup here; never shows popups on its own. */}
                    <PopupProvider user={profile} isAdmin autoShow={false}>
                      <Layout liveAccess={liveAccess}>
                        <Suspense fallback={<LoadingScreen />}>
                          <Routes>
                            <Route path="/" element={<Overview userProfile={profile} />} />
                            <Route path="/users" element={<Users />} />
                            <Route path="/users/:token" element={<StudentProfile userProfile={profile} />} />
                            <Route path="/access" element={<AccessApproval />} />
                            <Route path="/student-chat" element={<TeacherChat userProfile={profile} base="/student-chat" embedded />} />
                            <Route path="/student-chat/:studentId" element={<TeacherChat userProfile={profile} base="/student-chat" embedded />} />
                            <Route path="/registration" element={<Registration />} />
                            <Route path="/absences" element={<Absences />} />
                            <Route path="/data" element={<Data />} />
                            <Route path="/analytics" element={<AppAnalytics />} />
                            <Route path="/videos" element={<Videos />} />
                            <Route path="/video-stats" element={<VideoStats />} />
                            <Route path="/billing" element={<Billing />} />
                            <Route path="/notices" element={<Notices />} />
                            <Route path="/popups" element={<Popups />} />
                            <Route path="/notifications" element={<Notifications />} />
                            <Route path="/advanced" element={<Advanced />} />

                            <Route path="/live" element={<LiveOnly allowed={liveAccess}><Studio /></LiveOnly>} />
                            <Route path="/live/classes" element={<LiveOnly allowed={liveAccess}><Classes /></LiveOnly>} />
                            <Route path="/live/viewers" element={<LiveOnly allowed={liveAccess}><Viewers /></LiveOnly>} />
                            <Route path="/live/analytics" element={<LiveOnly allowed={liveAccess}><LiveAnalytics /></LiveOnly>} />
                            <Route path="/live/recordings" element={<LiveOnly allowed={liveAccess}><Recordings /></LiveOnly>} />
                            <Route path="/live/infrastructure" element={<LiveOnly allowed={liveAccess}><Infrastructure /></LiveOnly>} />
                            <Route path="/live/doctor" element={<LiveOnly allowed={liveAccess}><Doctor /></LiveOnly>} />
                            <Route path="/live/activity" element={<LiveOnly allowed={liveAccess}><Activity /></LiveOnly>} />
                            <Route path="/live/settings" element={<LiveOnly allowed={liveAccess}><Settings /></LiveOnly>} />

                            {/* Old member-app admin paths (/admin/users …) land on the same page here. */}
                            <Route path="/admin/live" element={<Navigate to="/live" replace />} />
                            <Route path="/admin/*" element={<AdminPathRedirect />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                          </Routes>
                        </Suspense>
                      </Layout>
                    </PopupProvider>
                  </WithBroadcast>
                </LiveAdminProvider>
                </AdminLock>
              )}
            </Gate>
          } />
        </Routes>
      </ViewportShell>
      </BrowserRouter>
    </>
  );
}

function AdminPathRedirect() {
  const { pathname, search } = useLocation();
  const rest = pathname.replace(/^\/admin/, '') || '/';
  return <Navigate to={`${rest}${search}`} replace />;
}
