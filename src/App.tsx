// @ts-nocheck
import React, { useRef, useEffect } from 'react';
import { LalaoProvider, useLalao } from './context/LalaoContext';
import { useBackendQuery } from './hooks/useSupabaseBackend';
const VideoFeedModal = React.lazy(() => import('./components/feed/VideoFeedModal').then((m) => ({ default: m.VideoFeedModal })));
import { Header } from './components/navigation/Header';
import { BottomNav } from './components/navigation/BottomNav';
import { DesktopSidebar } from './components/navigation/DesktopSidebar';
const HomeFeed = React.lazy(() => import('./components/feed/HomeFeed').then((m) => ({ default: m.HomeFeed })));
const DiscoverView = React.lazy(() => import('./components/discover/DiscoverView').then((m) => ({ default: m.DiscoverView })));
const LiveRoomsView = React.lazy(() => import('./components/discover/LiveRoomsView').then((m) => ({ default: m.LiveRoomsView })));
const MessagesView = React.lazy(() => import('./components/messages/MessagesView').then((m) => ({ default: m.MessagesView })));
const NotificationsView = React.lazy(() => import('./components/notifications/NotificationsView').then((m) => ({ default: m.NotificationsView })));
const CreatePageView = React.lazy(() => import('./components/pages/CreatePageView').then((m) => ({ default: m.CreatePageView })));
const ProfileView = React.lazy(() => import('./components/profile/ProfileView').then((m) => ({ default: m.ProfileView })));
const EventsView = React.lazy(() => import('./components/events/EventsView').then((m) => ({ default: m.EventsView })));
const MyPagesView = React.lazy(() => import('./pages/my-pages/MyPagesView').then((m) => ({ default: m.MyPagesView })));
const PlumView = React.lazy(() => import('./components/plum/PlumView').then((m) => ({ default: m.PlumView })));
const RecentSearchesPage = React.lazy(() => import('./components/search/RecentSearchesPage').then((m) => ({ default: m.RecentSearchesPage })));
const SoundDetailModal = React.lazy(() => import('./components/sounds/SoundDetailModal').then((m) => ({ default: m.SoundDetailModal })));
const CreateSoundModal = React.lazy(() => import('./components/sounds/CreateSoundModal').then((m) => ({ default: m.CreateSoundModal })));

// Modals, Sheets, and Full-Page Subviews
import { LocationRadiusModal } from './components/location/LocationRadiusModal';
const PostComposer = React.lazy(() => import('./components/create/PostComposer').then((m) => ({ default: m.PostComposer })));
const RallyComposerModal = React.lazy(() => import('./components/create/RallyComposerModal').then((m) => ({ default: m.RallyComposerModal })));
const CreateCycleModal = React.lazy(() => import('./components/cycles/CreateCycleModal').then((m) => ({ default: m.CreateCycleModal })));
const CreateGroupCycleModal = React.lazy(() => import('./components/cycles/CreateGroupCycleModal').then((m) => ({ default: m.CreateGroupCycleModal })));
const CreateGroupChatModal = React.lazy(() => import('./components/messages/CreateGroupChatModal').then((m) => ({ default: m.CreateGroupChatModal })));
const CycleStoryViewerModal = React.lazy(() => import('./components/cycles/CycleStoryViewerModal').then((m) => ({ default: m.CycleStoryViewerModal })));
const CycleDetailModal = React.lazy(() => import('./components/cycles/CycleDetailModal').then((m) => ({ default: m.CycleDetailModal })));
import { PageDetailModal } from './components/pages/PageDetailModal';
import { GroupProfileView } from './components/groups/GroupProfileView';
import { ManageGroupModal } from './components/groups/ManageGroupModal';
import { EventDistributionProvider } from './services/events/EventDistributionContext';
import { KlyroWalletProvider } from './services/wallet/KlyroWalletContext';
import { UserProfileModal } from './components/profile/UserProfileModal';
import { MangaPublisherProfilePage } from './components/manga/MangaPublisherProfilePage';
import { SettingsPageView } from './components/profile/SettingsPageView';
import { NotificationListener } from './components/notifications/NotificationListener';
import { CommentsModal } from './components/common/CommentsModal';
import { NotificationsModal } from './components/common/NotificationsModal';
import { AuthPromptModal } from './components/common/AuthPromptModal';
import { AuthRequiredGate } from './components/common/AuthRequiredGate';
import { useGlobalPresencePublisher } from './lib/realtimePresence';
import { PermissionPromptModal } from './components/permissions/PermissionPromptModal';
import { DevicePermissionsModal } from './components/permissions/DevicePermissionsModal';
import { CartDrawer } from './components/shop/CartDrawer';
import { ShoppingHistoryScreen } from './components/shop/ShoppingHistoryScreen';
import { OrderDetailModal } from './components/shop/OrderDetailModal';
import { EventDetailModal } from './components/events/EventDetailModal';
import { TournamentRegisterModal } from './components/events/TournamentRegisterModal';
import { TicketPurchaseModal } from './components/tickets/TicketPurchaseModal';
import { DigitalTicketModal } from './components/tickets/DigitalTicketModal';
import { MyTicketsModal } from './components/tickets/MyTicketsModal';
import { WalletModal } from './components/wallet/WalletModal';
import { MySubscriptionsModal } from './components/subscriptions/MySubscriptionsModal';
import { SubscriptionCheckoutModal } from './components/pages/SubscriptionCheckoutModal';
import { RewardsPage } from './components/rewards/RewardsPage';
import { ReferralCapture, ReferralLanding } from './components/rewards/ReferralCapture';
import { CreatorHubView } from './components/creators/CreatorHubModal';
import { VerificationPageView } from './components/creators/VerificationPageView';
import { BetaTesterView } from './components/beta/BetaTesterView';
import { AdvertiserDashboard } from './components/ads/AdvertiserDashboard';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SupabaseCoreApp } from './components/core/SupabaseCoreApp';
import { InstallAppModal } from './components/common/InstallAppModal';
import { Check, Plus } from 'lucide-react';
import { isSupabaseConfigured } from './lib/supabase';

// Router
import { Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useCurrentUserQuery, evaluateAdminRouteAccess } from './hooks/useCurrentUserQuery';


/**
 * AdminRoute — redirects to /app when the user is not a super_admin.
 * Shows a spinner while checking.
 */
const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const { data: rawUser, error: userError } = useCurrentUserQuery();
  const decision = evaluateAdminRouteAccess({ isAuthLoading, isAuthenticated, rawUser, userError });

  // Show loading spinner while verifying auth status
  if (decision === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-theme-inverse">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-4 border-[#5E43F3]/30 border-t-[#5E43F3] animate-spin" />
          <p className="text-xs text-theme-tertiary">Verifying access…</p>
        </div>
      </div>
    );
  }

  if (decision === 'deny') {
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
};

// Auth pages
import { LoginPage } from './pages/auth/LoginPage';
import { SignUpPage } from './pages/auth/SignUpPage';
import { OTPVerifyPage } from './pages/auth/OTPVerifyPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { PlaysoleCallbackPage } from './pages/auth/PlaysoleCallbackPage';

// Onboarding pages
import { WelcomePage } from './pages/onboarding/WelcomePage';
import { PhoneSetupPage } from './pages/onboarding/PhoneSetupPage';
import { CountryRestrictedPage } from './pages/onboarding/CountryRestrictedPage';
import { NameSetupPage } from './pages/onboarding/NameSetupPage';
import { ProfileSetupPage } from './pages/onboarding/ProfileSetupPage';
import { PronounsPage } from './pages/onboarding/PronounsPage';
import { LocationSetupPage } from './pages/onboarding/LocationSetupPage';
import { InterestsPage } from './pages/onboarding/InterestsPage';
import { RecommendationsPage } from './pages/onboarding/RecommendationsPage';
import { CompletePage } from './pages/onboarding/CompletePage';
import { OnboardingGuard } from './pages/onboarding/OnboardingGuard';

// Admin page
const AdminApp = React.lazy(() => import('./pages/admin/AdminApp').then(m => ({ default: m.AdminApp })));

const LalaoAppContent: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    shareToast,
    isCreateCycleOpen,
    setIsCreateCycleOpen,
    isShoppingHistoryOpen,
    setIsShoppingHistoryOpen,
    setIsWalletModalOpen,
    selectedOrderForDetail,
    setSelectedOrderForDetail,
    setIsCreateSheetOpen,
    posts,
    pages,
    currentUser,
    activePageId,
    setActivePageId,
    activeGroupId,
    setActiveGroupId,
    isCreatorHubOpen,
    setIsCreatorHubOpen,
    isCreatorSubscriptionOpen,
    setIsCreatorSubscriptionOpen,
    creatorSubscriptionInitialTier,
    openCreatorSubscription,
    isCreatorPremiumActive,
    triggerShareToast,
    activeSoundId,
    setActiveSoundId,
    isCreateSoundOpen,
    setIsCreateSoundOpen,
    activeChatId,
    setActiveChatId,
  } = useLalao();
  const mainRef = useRef<HTMLElement>(null);
  
  const location = useLocation();
  const navigate = useNavigate();
  const { isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const { data: currentUserRecord, error: currentUserError, retry: retryCurrentUser } = useCurrentUserQuery();
  useGlobalPresencePublisher({
    userId: currentUserRecord?._id || currentUserRecord?.id || null,
    isAuthenticated,
  });

  // Route ONLY genuinely brand-new users with incomplete onboarding into the onboarding flow.
  // Existing/established accounts must NEVER be redirected to onboarding.
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated || !currentUserRecord) return;
    if ((currentUserRecord as any).onboardingCompleted === true) return;
    const step = typeof currentUserRecord.onboardingStep === 'string' ? currentUserRecord.onboardingStep : null;
    if (!step || step === 'complete') return;

    // Treat any account that already has an established profile or was created > 10 mins ago as an existing user
    const createdAtMs = typeof (currentUserRecord as any).createdAt === 'number'
      ? (currentUserRecord as any).createdAt
      : typeof (currentUserRecord as any)._creationTime === 'number'
        ? (currentUserRecord as any)._creationTime
        : 0;
    const isEstablishedAccount =
      (createdAtMs > 0 && Date.now() - createdAtMs > 10 * 60 * 1000) ||
      Boolean((currentUserRecord as any).locationName) ||
      Boolean((currentUserRecord as any).bio) ||
      Number((currentUserRecord as any).postsCount ?? 0) > 0 ||
      Number((currentUserRecord as any).followersCount ?? 0) > 0;
    if (isEstablishedAccount) return;

    const stepRouteMap: Record<string, string> = {
      welcome: '/onboarding/welcome',
      phone: '/onboarding/phone',
      name: '/onboarding/name',
      profile: '/onboarding/profile',
      pronouns: '/onboarding/pronouns',
      location: '/onboarding/location',
      interests: '/onboarding/interests',
      recommendations: '/onboarding/recommendations',
    };
    const target = stepRouteMap[step] || '/onboarding/welcome';
    if (!location.pathname.startsWith('/onboarding/')) {
      navigate(target, { replace: true });
    }
  }, [isAuthLoading, isAuthenticated, currentUserRecord, location.pathname, navigate]);
  const isSignedOut = !isAuthenticated;
  const isCurrentUserLoading = !isSignedOut && currentUserRecord === undefined && !currentUserError;
  const isMangaProfile = location.pathname.startsWith('/manga/');
  const isRewardsRoute = location.pathname === '/rewards';

  // Initialize OneSignal exactly once on app load
  useEffect(() => {
    import('./lib/onesignal').then(({ initOneSignal }) => {
      initOneSignal({
        onNotificationClick: (targetUrl) => {
          try {
            if (!targetUrl) return;
            const parsed = new URL(targetUrl, window.location.origin);
            const chat = parsed.searchParams.get('chat');
            const tab = parsed.searchParams.get('tab');
            if (chat) {
              setActiveTab('messages');
              setActiveChatId(chat);
            } else if (tab) {
              setActiveTab(tab as any);
            } else if (parsed.pathname && parsed.pathname.startsWith('/')) {
              navigate(parsed.pathname + parsed.search);
            }
          } catch (err) {
            console.warn('[App] Error handling OneSignal click navigation:', err);
          }
        },
      });
    }).catch((err) => {
      console.warn('[App] Failed to load OneSignal module:', err);
    });
  }, [setActiveTab, setActiveChatId, navigate]);

  // Handle deep linking from push notification clicks (e.g. /app?tab=notifications or /app?chat=...)
  useEffect(() => {
    if (!location.search) return;
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    const chatParam = params.get('chat');

    let handled = false;
    if (tabParam) {
      const protectedTabParams = ['ads', 'recent-searches', 'wallet', 'orders'];
      if (protectedTabParams.includes(tabParam) && !isAuthenticated) {
        if (!isAuthLoading) {
          const destination = `/app?tab=${encodeURIComponent(tabParam)}`;
          navigate(`/login?redirect=${encodeURIComponent(destination)}`, { replace: true });
        }
        return;
      }

      const validTabs = [
        'home', 'discover', 'create', 'create-post', 'messages', 'notifications',
        'profile', 'following', 'saved', 'create-page', 'my-pages', 'liked',
        'events', 'location', 'pages', 'verification', 'beta-tester', 'creator-hub',
        'sounds', 'plum', 'ads', 'recent-searches',
      ];
      if (tabParam === 'wallet') {
        setIsWalletModalOpen(true);
        handled = true;
      } else if (tabParam === 'orders') {
        setIsShoppingHistoryOpen(true);
        handled = true;
      } else if (validTabs.includes(tabParam)) {
        setActiveTab(tabParam as any);
        handled = true;
      }
    } else if (chatParam) {
      setActiveTab('messages');
      setActiveChatId(chatParam);
      handled = true;
    }

    if (handled) {
      // Remove handled search parameters cleanly from URL without reloading
      const nextParams = new URLSearchParams(location.search);
      nextParams.delete('tab');
      nextParams.delete('chat');
      const cleanSearch = nextParams.toString() ? `?${nextParams.toString()}` : '';
      navigate(`${location.pathname}${cleanSearch}`, { replace: true });
    }
  }, [location.search, isAuthenticated, isAuthLoading, setActiveTab, setActiveChatId, setIsWalletModalOpen, setIsShoppingHistoryOpen, navigate]);

  // Protect direct URLs for authenticated features. Public routes are untouched.
  useEffect(() => {
    if (isAuthLoading) return;

    const protectedPaths: Record<string, () => void> = {
      '/ads': () => setActiveTab('ads'),
      '/app/ads': () => setActiveTab('ads'),
      '/recent-searches': () => setActiveTab('recent-searches'),
      '/app/recent-searches': () => setActiveTab('recent-searches'),
      '/orders': () => setIsShoppingHistoryOpen(true),
      '/app/orders': () => setIsShoppingHistoryOpen(true),
      '/wallet': () => setIsWalletModalOpen(true),
      '/app/wallet': () => setIsWalletModalOpen(true),
    };

    const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
    const openProtectedFeature = protectedPaths[normalizedPath];
    if (!openProtectedFeature) return;

    if (!isAuthenticated) {
      const destination = `${normalizedPath}${location.search}`;
      navigate(`/login?redirect=${encodeURIComponent(destination)}`, { replace: true });
      return;
    }

    openProtectedFeature();
    navigate('/app', { replace: true });
  }, [location.pathname, location.search, isAuthenticated, isAuthLoading, navigate, setActiveTab, setIsShoppingHistoryOpen, setIsWalletModalOpen]);

  // Close protected surfaces and leave protected tabs when a session ends.
  useEffect(() => {
    if (isAuthLoading || isAuthenticated) return;
    setIsWalletModalOpen(false);
    setIsShoppingHistoryOpen(false);
    if (activeTab === 'ads' || activeTab === 'recent-searches') {
      setActiveTab('home');
    }
  }, [isAuthLoading, isAuthenticated, activeTab, setActiveTab, setIsWalletModalOpen, setIsShoppingHistoryOpen]);

  // Protect Creator Hub route: if non-creator-premium user visits, redirect away
  useEffect(() => {
    if (location.pathname === '/app/creator-hub' || location.pathname === '/creator-hub') {
      if (isCreatorPremiumActive) {
        setActiveTab('creator-hub');
      } else {
        triggerShareToast('Creator Hub is exclusive to active Creator Premium subscribers.');
        navigate('/app', { replace: true });
      }
    }
  }, [location.pathname, isCreatorPremiumActive, navigate]);

  useEffect(() => {
    if (location.pathname === '/rooms' || location.pathname === '/live-rooms' || location.pathname === '/app/rooms') {
      setActiveTab('rooms');
    } else if (location.pathname === '/beta-tester' || location.pathname === '/app/beta-tester') {
      setActiveTab('beta-tester');
    } else if (location.pathname.startsWith('/sounds/')) {
      const sId = location.pathname.split('/sounds/')[1];
      if (sId) {
        setActiveSoundId(sId);
      }
    }
  }, [location.pathname, setActiveTab, setActiveSoundId]);

  useEffect(() => {
    if (location.pathname.startsWith('/app/page/')) {
      const pageId = location.pathname.split('/app/page/')[1];
      if (pageId && activePageId !== pageId) {
        setActivePageId(pageId);
      }
    } else if (activePageId) {
      setActivePageId(null);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (location.pathname.startsWith('/app/group/')) {
      const groupId = location.pathname.split('/app/group/')[1]?.split('/')[0];
      if (groupId && activeGroupId !== groupId) {
        setActiveGroupId(groupId);
      }
    } else if (activeGroupId && !location.pathname.startsWith('/app/group/')) {
      setActiveGroupId(null);
    }
  }, [location.pathname]);

  const platformSettings = useBackendQuery<any>(null, 'app-user', 'getBrandingSettings', {}, { unauthenticatedFallback: null });

  useEffect(() => {
    if (platformSettings?.faviconUrl) {
      const link: HTMLLinkElement = document.querySelector("link[rel*='icon']") || document.createElement('link');
      link.type = 'image/png';
      link.rel = 'icon';
      link.href = platformSettings.faviconUrl;
      document.getElementsByTagName('head')[0].appendChild(link);
    }
  }, [platformSettings?.faviconUrl]);

  useEffect(() => {
    if (currentUser) {
      if (currentUser.accessStatus === 'country_restricted' || currentUser.accessStatus === 'waitlisted') {
        navigate('/country-restricted');
      }
    }
  }, [currentUser, navigate]);

  useEffect(() => {
    if (activePageId && !location.pathname.startsWith(`/app/page/${activePageId}`)) {
      navigate(`/app/page/${activePageId}`);
    } else if (!activePageId && location.pathname.startsWith('/app/page/')) {
      navigate('/app');
    }
  }, [activePageId]);

  useEffect(() => {
    if (activeGroupId && !location.pathname.startsWith(`/app/group/${activeGroupId}`)) {
      navigate(`/app/group/${activeGroupId}`);
    } else if (!activeGroupId && location.pathname.startsWith('/app/group/')) {
      navigate('/app');
    }
  }, [activeGroupId]);

  const followingPosts = posts.filter(
    (post) => post.author.isFollowing || post.author.id === currentUser.id || (post.pageRefId && pages.some((page) => page.id === post.pageRefId && page.isFollowing))
  );
  const savedPosts = posts.filter((post) => post.isReposted || post.isLiked);
  const likedPosts = posts.filter((post) => post.isLiked);

  const renderListPage = (title: string, subtitle: string, items: Array<{ id: string; title: string; meta: string; accent?: string }>, emptyText: string) => (
    <div className="mx-auto w-full max-w-[600px] px-4 py-6">
      <div className="mb-5 flex items-center justify-between gap-3 border-b border-theme-divider/80 pb-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#5E43F3]">Lalao</p>
          <h1 className="mt-1 text-2xl font-black tracking-[-0.03em] text-theme-primary">{title}</h1>
        </div>
        <div className="rounded-full bg-[#5E43F3]/10 px-2.5 py-1 text-[10px] font-bold text-[#5E43F3]">
          {items.length}
        </div>
      </div>

      <p className="mb-5 text-sm text-theme-secondary">{subtitle}</p>

      {items.length > 0 ? (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 border-b border-theme-divider/80 pb-3 last:border-b-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-theme-primary">{item.title}</p>
                <p className="mt-1 text-[11px] text-theme-tertiary">{item.meta}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${item.accent ?? 'bg-theme-inverse text-theme-text-inverse'}`}>
                {item.title.split(' ')[0] || 'Lalao'}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3 text-sm text-theme-secondary">
          <p className="leading-relaxed">{emptyText}</p>
        </div>
      )}
    </div>
  );

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  // Authentication and the existing Supabase profile request are separate states.
  if (isAuthLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-theme-surface">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-4 border-theme-divider border-t-[#5E43F3] animate-spin" />
          <p className="text-sm text-theme-secondary">Restoring your sign-in…</p>
        </div>
      </div>
    );
  }

  // A signed-out visitor has no profile request to wait for. Existing route and
  // action guards continue to direct protected actions through authentication.
  if (isCurrentUserLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-theme-surface">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-4 border-theme-divider border-t-[#5E43F3] animate-spin" />
          <p className="text-sm text-theme-secondary">Loading your Lalao profile…</p>
        </div>
      </div>
    );
  }

  if (!isSignedOut && currentUserError) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-theme-surface px-4">
        <section role="alert" className="max-w-md rounded-2xl border border-theme-divider bg-theme-base p-6 text-center">
          <h1 className="text-lg font-semibold text-theme-primary">We couldn’t load your Lalao profile</h1>
          <p className="mt-2 text-sm text-theme-secondary">{currentUserError.message}</p>
          <button
            type="button"
            onClick={retryCurrentUser}
            className="mt-5 rounded-xl bg-[#5E43F3] px-4 py-2 text-sm font-semibold text-white"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (!isSignedOut && currentUserRecord === null) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-theme-surface px-4">
        <section role="alert" className="max-w-md rounded-2xl border border-theme-divider bg-theme-base p-6 text-center">
          <h1 className="text-lg font-semibold text-theme-primary">Lalao profile not found</h1>
          <p className="mt-2 text-sm text-theme-secondary">Your sign-in is valid, but no Lalao profile is linked to this identity.</p>
          <button
            type="button"
            onClick={retryCurrentUser}
            className="mt-5 rounded-xl bg-[#5E43F3] px-4 py-2 text-sm font-semibold text-white"
          >
            Check again
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-theme-base text-theme-primary flex justify-center selection:bg-[#5E43F3]/20 selection:text-[#5E43F3]">
      <div className="w-full max-w-[1480px] min-h-screen lg:grid lg:grid-cols-[220px_minmax(0,1fr)_260px] lg:gap-x-6 xl:grid-cols-[240px_minmax(0,1fr)_260px] bg-theme-base">
        <DesktopSidebar />

        <div className="relative min-w-0 flex h-[100dvh] overflow-hidden flex-col bg-theme-base lg:h-auto lg:min-h-screen lg:overflow-visible">
          {activeTab === 'home' && !isMangaProfile && (
            <div className="shrink-0 z-30 bg-theme-base lg:hidden">
              <Header />
            </div>
          )}

          <main
            ref={mainRef}
            id="app-main-scroll-container"
            className="relative flex-1 min-h-0 overflow-y-auto bg-theme-base pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:min-h-0"
          >
            <div className={`mx-auto min-h-full w-full ${activeTab === 'messages' ? 'max-w-[1160px]' : activeTab === 'discover' ? 'max-w-[880px]' : 'max-w-[600px]'}`}>
              {isMangaProfile ? (
                <div key="manga-publisher-profile" className="animate-in fade-in duration-200 min-h-full w-full bg-[#111111]">
                  <MangaPublisherProfilePage />
                </div>
              ) : activeGroupId ? (
                <div key="tab-group-detail" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                  <GroupProfileView />
                </div>
              ) : isRewardsRoute ? (
                <div key="rewards-page" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                  <Outlet />
                </div>
              ) : !activePageId ? (
                <>
            {activeTab === 'create-post' && (
              <div key="tab-create-post" className="animate-in fade-in duration-200 min-h-full w-full bg-theme-base">
                <PostComposer embedded />
              </div>
            )}
            {activeTab === 'home' && (
              <div key="tab-home" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                <HomeFeed />
              </div>
            )}
            {activeTab === 'discover' && (
              <div key="tab-discover" className="animate-in fade-in duration-200 w-full bg-transparent">
                <DiscoverView />
              </div>
            )}
            {activeTab === 'rooms' && (
              <div key="tab-rooms" className="animate-in fade-in duration-200 w-full bg-transparent pb-24">
                <LiveRoomsView />
              </div>
            )}
            {activeTab === 'recent-searches' && (
              isAuthenticated ? (
                <div key="tab-recent-searches" className="animate-in fade-in duration-200 w-full bg-transparent">
                  <RecentSearchesPage />
                </div>
              ) : (
                <AuthRequiredGate feature="recent-searches" />
              )
            )}
            {activeTab === 'messages' && (
              isAuthenticated ? (
                <div key="tab-messages" className="animate-in fade-in duration-200 flex min-h-[100dvh] w-full flex-col bg-transparent">
                  <MessagesView />
                </div>
              ) : (
                <AuthRequiredGate feature="messages" />
              )
            )}
            {activeTab === 'notifications' && (
              isAuthenticated ? (
                <div key="tab-notifications" className="animate-in fade-in duration-200 w-full bg-transparent">
                  <NotificationsView />
                </div>
              ) : (
                <AuthRequiredGate feature="notifications" />
              )
            )}
            {activeTab === 'events' && (
              <div key="tab-events" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                <EventsView />
              </div>
            )}
            {activeTab === 'profile' && (
              <div key="tab-profile" className="animate-in fade-in duration-200 w-full bg-transparent">
                <ProfileView />
              </div>
            )}
            {activeTab === 'verification' && (
              <div key="tab-verification" className="animate-in fade-in duration-200 w-full bg-transparent">
                <VerificationPageView />
              </div>
            )}
            {activeTab === 'creator-hub' && (
              <div key="tab-creator-hub" className="animate-in fade-in duration-200 w-full bg-transparent">
                <CreatorHubView />
              </div>
            )}
            {activeTab === 'beta-tester' && (
              <div key="tab-beta-tester" className="animate-in fade-in duration-200 w-full bg-transparent">
                <BetaTesterView />
              </div>
            )}
            {activeTab === 'ads' && isAuthenticated && (
              <div key="tab-ads" className="animate-in fade-in duration-200 w-full bg-transparent pb-24">
                <ErrorBoundary fallback={
                  <div className="p-8 text-center max-w-lg mx-auto bg-theme-surface rounded-2xl border border-theme-divider mt-6 space-y-3">
                    <p className="font-semibold text-theme-primary">Advertiser Dashboard</p>
                    <p className="text-sm text-theme-secondary">Preparing advertising analytics and campaign tools...</p>
                  </div>
                }>
                  <AdvertiserDashboard />
                </ErrorBoundary>
              </div>
            )}
            {activeTab === 'following' && (
              <div key="tab-following" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                {/* @ts-ignore */}
                <HomeFeed 
                  hideTabs 
                  forceTab="following" 
                  headerTitle="Following" 
                  headerSubtitle="People, Pages and communities you keep up with in your local Lalao feed." 
                />
              </div>
            )}
            {activeTab === 'location' && (
              <div key="tab-location" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                <LocationRadiusModal />
              </div>
            )}
            {activeTab === 'saved' && (
              <div key="tab-saved" className="animate-in fade-in duration-200">
                {renderListPage(
                  'Saved',
                  'Your saved posts, moments, and things you want to revisit later.',
                  savedPosts.slice(0, 6).map((post) => ({
                    id: post.id,
                    title: post.text || 'Saved post',
                    meta: `${post.location} · ${post.commentsCount} comments`,
                    accent: 'bg-amber-100 text-amber-700',
                  })),
                  'Nothing saved yet. Save posts and pages you want to keep close by.'
                )}
              </div>
            )}
            {activeTab === 'liked' && (
              <div key="tab-liked" className="animate-in fade-in duration-200">
                {renderListPage(
                  'Liked',
                  'Everything you have liked across the Lalao community.',
                  likedPosts.slice(0, 6).map((post) => ({
                    id: post.id,
                    title: post.text || 'Liked post',
                    meta: `${post.location} · ${post.likesCount} likes`,
                    accent: 'bg-rose-100 text-rose-700',
                  })),
                  'You have not liked anything yet. Tap the heart on posts you love.'
                )}
              </div>
            )}
                </>
              ) : (
                <div key="tab-page-detail" className="animate-in fade-in duration-200 min-h-full w-full bg-transparent">
                  <PageDetailModal />
                </div>
              )}
            </div>
          </main>

          <div className="lg:hidden">
            {activeChatId ? null : <BottomNav />}
          </div>
        </div>

        <aside className="hidden lg:flex flex-col bg-theme-base" aria-label="Secondary content rail" />
      </div>

      <SettingsPageView />
      <RallyComposerModal />
      <CreateCycleModal isOpen={isCreateCycleOpen} onClose={() => setIsCreateCycleOpen(false)} />
      <CreateGroupChatModal />
      <ManageGroupModal />
      <CreateGroupCycleModal />
      <CycleDetailModal />
      <UserProfileModal />
      <CommentsModal />
      <NotificationsModal />
      <VideoFeedModal />

      {!['create-post'].includes(activeTab) && <CycleStoryViewerModal />}
      {!['create-post'].includes(activeTab) && <PermissionPromptModal />}
      {!['create-post'].includes(activeTab) && <DevicePermissionsModal />}
      {!['create-post'].includes(activeTab) && <CartDrawer />}
      {!['create-post'].includes(activeTab) && isAuthenticated && (
        <ShoppingHistoryScreen
          isOpen={isShoppingHistoryOpen}
          onClose={() => setIsShoppingHistoryOpen(false)}
          onSelectOrder={(order) => setSelectedOrderForDetail(order)}
        />
      )}
      {!['create-post'].includes(activeTab) && (
        <OrderDetailModal
          order={selectedOrderForDetail}
          onClose={() => setSelectedOrderForDetail(null)}
        />
      )}

      {!['create-post'].includes(activeTab) && <EventDetailModal />}
      {!['create-post'].includes(activeTab) && <TournamentRegisterModal />}
      {!['create-post'].includes(activeTab) && <TicketPurchaseModal />}
      {!['create-post'].includes(activeTab) && <DigitalTicketModal />}
      {!['create-post'].includes(activeTab) && <MyTicketsModal />}
      {!['create-post'].includes(activeTab) && isAuthenticated && <WalletModal />}
      {!['create-post'].includes(activeTab) && <MySubscriptionsModal />}
      {!['create-post'].includes(activeTab) && <SubscriptionCheckoutModal />}
      <AuthPromptModal />
      <NotificationListener />

      {/* Global Sound Modals */}
      <SoundDetailModal
        soundId={activeSoundId}
        onClose={() => setActiveSoundId(null)}
      />
      <CreateSoundModal
        isOpen={isCreateSoundOpen}
        onClose={() => setIsCreateSoundOpen(false)}
      />


      {shareToast && (
        <div
          id="lalao-toast-toast"
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-8 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-[#1B1B23]/95 text-[#1A1A1A] dark:text-white border border-black/[0.08] dark:border-white/[0.12] backdrop-blur-md text-xs sm:text-[13px] font-semibold shadow-[0_10px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          <span className="w-5 h-5 rounded-full bg-[#5E43F3]/15 dark:bg-[#5E43F3]/25 flex items-center justify-center shrink-0">
            <Check className="w-3 h-3 text-[#5E43F3] dark:text-[#A594FF] stroke-[2.8]" />
          </span>
          <span className="truncate">{shareToast}</span>
        </div>
      )}
    </div>
  );
};

const LalaoApp: React.FC = () => (
  <KlyroWalletProvider>
    <EventDistributionProvider>
      <LalaoProvider>
        <React.Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-theme-base">
              <div className="w-8 h-8 rounded-full border-4 border-[#5E43F3]/25 border-t-[#5E43F3] animate-spin" />
            </div>
          }
        >
          <LalaoAppContent />
        </React.Suspense>
      </LalaoProvider>
    </EventDistributionProvider>
  </KlyroWalletProvider>
);

export default function App() {
  return (
    <>
    <Routes>
      <Route path="/" element={<Navigate to="/app" replace />} />

      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/referral/:code" element={<ReferralLanding />} />
      <Route path="/auth/playsole/callback" element={<PlaysoleCallbackPage />} />
      <Route path="/verify" element={<OTPVerifyPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route path="/onboarding/welcome" element={<OnboardingGuard><WelcomePage /></OnboardingGuard>} />
      <Route path="/onboarding/phone" element={<OnboardingGuard><PhoneSetupPage /></OnboardingGuard>} />
      <Route path="/country-restricted" element={<CountryRestrictedPage />} />
      <Route path="/onboarding/name" element={<OnboardingGuard><NameSetupPage /></OnboardingGuard>} />
      <Route path="/onboarding/profile" element={<OnboardingGuard><ProfileSetupPage /></OnboardingGuard>} />
      <Route path="/onboarding/pronouns" element={<OnboardingGuard><PronounsPage /></OnboardingGuard>} />
      <Route path="/onboarding/location" element={<OnboardingGuard><LocationSetupPage /></OnboardingGuard>} />
      <Route path="/onboarding/interests" element={<OnboardingGuard><InterestsPage /></OnboardingGuard>} />
      <Route path="/onboarding/recommendations" element={<OnboardingGuard><RecommendationsPage /></OnboardingGuard>} />
      <Route path="/onboarding/complete" element={<OnboardingGuard><CompletePage /></OnboardingGuard>} />

      <Route path="/creator-hub" element={<LalaoApp />} />
      <Route path="/beta-tester" element={<LalaoApp />} />
      <Route path="/sounds" element={<LalaoApp />} />
      <Route path="/sounds/:soundId" element={<LalaoApp />} />
      <Route path="/manga/:username" element={<LalaoApp />} />
      <Route path="/app" element={<LalaoApp />} />
      <Route path="/app/*" element={<LalaoApp />} />
      <Route path="/rooms" element={<LalaoApp />} />
      <Route path="/live-rooms" element={<LalaoApp />} />
      <Route path="/supabase-core" element={<SupabaseCoreApp />} />
      <Route path="/supabase-core/*" element={<SupabaseCoreApp />} />
      <Route path="/rewards" element={<LalaoApp />}>
        <Route index element={<RewardsPage />} />
      </Route>

      <Route path="/admin/*" element={
        <AdminRoute>
          <EventDistributionProvider>
            <LalaoProvider>
              <React.Suspense fallback={
                <div className="min-h-screen flex items-center justify-center bg-[#0B0F19]">
                  <div className="w-8 h-8 rounded-full border-4 border-white/30 border-t-indigo-500 animate-spin" />
                </div>
              }>
                <AdminApp />
              </React.Suspense>
            </LalaoProvider>
          </EventDistributionProvider>
        </AdminRoute>
      } />

      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
    <InstallAppModal />
    </>
  );
}
