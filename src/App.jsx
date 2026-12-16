import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import GlobalStyles from './GlobalStyles';
import { useAuth } from './hooks/useAuth';
// Pages - Auth
import Login from './pages/Login';
import SetPassword from './pages/SetPassword';
import PendingApproval from './pages/PendingApproval';
// Pages - App
import Home from './pages/Home';
import Schedule from './pages/Schedule';
import ClassChat from './pages/ClassChat';
import TeacherChat from './pages/TeacherChat';
import Account from './pages/Account';
import Playlist from './pages/Playlist';
import Videos from './pages/Videos';
import DevInfo from './pages/DevInfo';
import About from './pages/About';
import Resources from './pages/Resources';
import LivePage from './features/live/LivePage';
import LiveProvider from './features/live/LiveProvider';
import MiniPlayer from './features/live/MiniPlayer';
import ViewportShell from './components/ViewportShell';
import PopupProvider from './features/messaging/PopupProvider';
import InstallPrompt from './components/InstallPrompt';
import AppChooser from './components/AppChooser';
// Pages - Admin

// Components
import LoadingScreen from './components/LoadingScreen';
import NotificationsProvider from './components/NotificationsProvider';
import Layout from './components/Layout';
import AdminRedirect from './components/AdminRedirect';
import ReportAndSuggest from './pages/ReportAndSuggest';

// Loaded on demand (keeps the main bundle small enough for the offline cache):
// signed-out pages and billing. (Admin pages live in Élan Admin — see admin/.)
const Landing = lazy(() => import('./pages/public/Landing'));
const Register = lazy(() => import('./pages/public/Register'));
const Join = lazy(() => import('./pages/public/Join'));
const Contact = lazy(() => import('./pages/public/Contact'));
const Billing = lazy(() => import('./pages/billing/Billing'));
const Subscription = lazy(() => import('./pages/billing/Subscription'));
const Stats = lazy(() => import('./pages/Stats'));
const Notifications = lazy(() => import('./pages/Notifications'));

// ─── Route Guards ─────────────────────────────────────────────────────────────

function PublicRoute({ user, children }) {
  if (user) return <Navigate to="/home" replace />;
  return children;
}

function PrivateRoute({ user, userProfile, loading, children }) {
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  const isAdmin = ['admin', 'superadmin'].includes(userProfile?.role);
  // No profile, or not approved yet: the data rules won't serve member content anyway,
  // so send them to the waiting page instead of an empty app.
  if (!isAdmin && userProfile?.status !== 'approved') return <Navigate to="/pending" replace />;
  return <Layout userProfile={userProfile} isAdmin={isAdmin}>{children}</Layout>;
}

// ─── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const { user, userProfile, loading } = useAuth();

  const privateProps = { user, userProfile, loading };

  return (
    <>
      <GlobalStyles />
      {/* Only members get the notification listeners (rules refuse them to everyone else). */}
      <NotificationsProvider uid={userProfile && (userProfile.status === 'approved' || ['admin', 'superadmin'].includes(userProfile.role)) ? userProfile.uid : null}>
      <LiveProvider userProfile={userProfile}>
      <BrowserRouter>
      <ViewportShell>
      {/* Popups, banners and corner alerts made in Admin → Popups (members only see approved-member content). */}
      <PopupProvider user={userProfile} isAdmin={['admin', 'superadmin'].includes(userProfile?.role)}>
        {loading ? <LoadingScreen /> : (
        <Suspense fallback={<LoadingScreen />}>
        <Routes>
          {/* ── Auth ── */}
          <Route path="/login" element={<PublicRoute user={user}><Login /></PublicRoute>} />
          {/* Request Access is now part of Register. */}
          <Route path="/request-access" element={<Navigate to="/register" replace />} />
          {/* ── Signed-out landing & registration ── */}
          <Route path="/register"        element={<PublicRoute user={user}><Register /></PublicRoute>} />
          <Route path="/register/online" element={<Navigate to="/register?type=online" replace />} />
          {/* The one-time secure link from the approval email. Not PublicRoute: it signs them in itself. */}
          <Route path="/join/:token"     element={<Join />} />
          <Route path="/contact"         element={<PublicRoute user={user}><Contact /></PublicRoute>} />
          {/*
            NOT wrapped in PublicRoute on purpose: createUserWithEmailAndPassword signs
            the user in immediately, which would otherwise cause PublicRoute to redirect
            to /home mid-flow, before the "add a profile photo" step gets to show.
            SetPassword handles its own token-validity states internally.
          */}
          <Route path="/set-password/:token" element={<SetPassword />} />
          <Route path="/pending" element={user ? <PendingApproval userProfile={userProfile} /> : <Navigate to="/login" replace />} />

          {/* ── App ── */}
          <Route path="/home"         element={<PrivateRoute {...privateProps}><Home userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/schedule"     element={<PrivateRoute {...privateProps}><Schedule userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/class-chat"   element={<PrivateRoute {...privateProps}><ClassChat userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/teacher-chat" element={<PrivateRoute {...privateProps}><TeacherChat userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/teacher-chat/:studentId" element={<PrivateRoute {...privateProps}><TeacherChat userProfile={userProfile} /></PrivateRoute>} />
          {/* Announcements became Notices (a card on Home). Old links land there. */}
          <Route path="/announcement" element={<Navigate to="/home" replace />} />
          <Route path="/account"      element={<PrivateRoute {...privateProps}><Account userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/report"      element={<PrivateRoute {...privateProps}><ReportAndSuggest userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/playlist"    element={<PrivateRoute {...privateProps}><Playlist /></PrivateRoute>} />
          <Route path="/videos"      element={<PrivateRoute {...privateProps}><Videos userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/dev-info"    element={<PrivateRoute {...privateProps}><DevInfo /></PrivateRoute>} />
          <Route path="/about"       element={<PrivateRoute {...privateProps}><About /></PrivateRoute>} />
          <Route path="/live"       element={<PrivateRoute {...privateProps}><LivePage userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/resources"   element={<PrivateRoute {...privateProps}><Resources /></PrivateRoute>} />
          <Route path="/billing"      element={<PrivateRoute {...privateProps}><Billing userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/stats"        element={<PrivateRoute {...privateProps}><Stats userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/notifications" element={<PrivateRoute {...privateProps}><Notifications userProfile={userProfile} /></PrivateRoute>} />
          <Route path="/subscription" element={<PrivateRoute {...privateProps}><Subscription userProfile={userProfile} /></PrivateRoute>} />

          {/* ── Admin: everything lives in Élan Admin (/studio) ── */}
          <Route path="/admin/*"          element={<AdminRedirect />} />
          <Route path="/admin"            element={<AdminRedirect />} />

          {/* ── Fallback ── */}
          <Route path="/" element={user ? <Navigate to="/home" replace /> : <Landing />} />
          <Route path="*" element={<Navigate to={user ? '/home' : '/'} replace />} />
        </Routes>
        </Suspense>
        )}
        <MiniPlayer />
        <AppChooser isAdmin={['admin', 'superadmin'].includes(userProfile?.role)} />
        <InstallPrompt enabledFor={userProfile?.status === 'approved' ? userProfile.uid : null} />
      </PopupProvider>
      </ViewportShell>
      </BrowserRouter>
      </LiveProvider>
      </NotificationsProvider>
    </>
  );
}