import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ChristmasSnowfall } from './components/ChristmasAtmosphere';
import { FloatingAdOverlay } from './components/CustomAdUnit';
import { PersistentMusicDock } from './components/youtube/PersistentMusicDock';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BrandingProvider } from './context/BrandingContext';
import { MusicPlayerProvider } from './context/MusicPlayerContext';
import { HomePage } from './pages/HomePage';

const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);

const AccountPage = lazy(() =>
  import('./pages/AccountPage').then((m) => ({ default: m.AccountPage }))
);
const AdminBrandingPage = lazy(() =>
  import('./pages/AdminBrandingPage').then((m) => ({ default: m.AdminBrandingPage }))
);
const AdsDashboardPage = lazy(() =>
  import('./pages/AdsDashboardPage').then((m) => ({ default: m.AdsDashboardPage }))
);
const AndroidBrowserAuthPage = lazy(() =>
  import('./pages/AndroidBrowserAuthPage').then((m) => ({ default: m.AndroidBrowserAuthPage }))
);
const CommunityPage = lazy(() =>
  import('./pages/CommunityPage').then((m) => ({ default: m.CommunityPage }))
);
const AdultPage = lazy(() =>
  import('./pages/AdultPage').then((m) => ({ default: m.AdultPage }))
);
const KaraokePage = lazy(() =>
  import('./pages/KaraokePage').then((m) => ({ default: m.KaraokePage }))
);
const MusicPage = lazy(() =>
  import('./pages/MusicPage').then((m) => ({ default: m.MusicPage }))
);
const MessagesPage = lazy(() =>
  import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage }))
);
const OwnerDashboardPage = lazy(() =>
  import('./pages/OwnerDashboardPage').then((m) => ({ default: m.OwnerDashboardPage }))
);
const PlaylistsPage = lazy(() =>
  import('./pages/PlaylistsPage').then((m) => ({ default: m.PlaylistsPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const TitleDetailsPage = lazy(() =>
  import('./pages/TitleDetailsPage').then((m) => ({ default: m.TitleDetailsPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.NotFoundPage }))
);
const PlayerFallbackPage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.PlayerFallbackPage }))
);
const ResetPasswordPage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.ResetPasswordPage }))
);
const WatchPage = lazy(() =>
  import('./pages/WatchPage').then((m) => ({ default: m.WatchPage }))
);
const CollectionsPage = lazy(() =>
  import('./pages/CollectionsPage').then((m) => ({ default: m.CollectionsPage }))
);
const AboutPage = lazy(() =>
  import('./pages/TrustPages').then((m) => ({ default: m.AboutPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./pages/TrustPages').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsOfServicePage = lazy(() =>
  import('./pages/TrustPages').then((m) => ({ default: m.TermsOfServicePage }))
);
const DmcaPage = lazy(() =>
  import('./pages/TrustPages').then((m) => ({ default: m.DmcaPage }))
);

function RouteLoadingFallback() {
  return (
    <div className="min-h-dvh bg-canvas text-primary flex items-center justify-center p-6">
      <div className="rounded-2xl bg-surface border border-subtle px-6 py-4 text-xs font-medium text-secondary">
        Loading…
      </div>
    </div>
  );
}

function LazyAuthModalSlot() {
  const { authModalOpen } = useAuth();
  if (!authModalOpen) return null;
  return (
    <Suspense fallback={null}>
      <AuthModal />
    </Suspense>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrandingProvider>
        <MusicPlayerProvider>
          <BrowserRouter>
            <ChristmasSnowfall />
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/title/:id" element={<TitleDetailsPage />} />
                <Route path="/watch/:id" element={<WatchPage />} />
                <Route path="/anime/:id" element={<WatchPage />} />
                <Route path="/movies/:id" element={<WatchPage />} />
                <Route path="/series/:id" element={<WatchPage />} />
                <Route path="/dramas/:id" element={<WatchPage />} />
                <Route path="/collections" element={<CollectionsPage />} />
                <Route path="/collections/:slug" element={<CollectionsPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/privacy" element={<PrivacyPolicyPage />} />
                <Route path="/terms" element={<TermsOfServicePage />} />
                <Route path="/dmca" element={<DmcaPage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/rebrand" element={<AdminBrandingPage />} />
                <Route path="/admin_branding" element={<AdminBrandingPage />} />
                <Route path="/owner_dashboard" element={<OwnerDashboardPage />} />
                <Route path="/ads_dashboard" element={<AdsDashboardPage />} />
                <Route path="/profile/:id" element={<ProfilePage />} />
                <Route path="/community" element={<CommunityPage />} />
                <Route path="/karaoke" element={<KaraokePage />} />
                <Route path="/music" element={<MusicPage />} />
                <Route path="/adult" element={<AdultPage />} />
                <Route path="/messages" element={<MessagesPage />} />
                <Route path="/my-list" element={<PlaylistsPage />} />
                <Route path="/playlists" element={<PlaylistsPage />} />
                <Route path="/android-auth" element={<AndroidBrowserAuthPage />} />
                <Route path="/reset_pw" element={<ResetPasswordPage />} />
                <Route path="/player_fallback" element={<PlayerFallbackPage />} />
                <Route path="/404" element={<NotFoundPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
            <FloatingAdOverlay />
            <PersistentMusicDock />
            <LazyAuthModalSlot />
          </BrowserRouter>
        </MusicPlayerProvider>
      </BrandingProvider>
    </AuthProvider>
  );
}
