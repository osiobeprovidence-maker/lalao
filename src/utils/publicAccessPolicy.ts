export const PUBLIC_TABS = new Set(['home', 'feed', 'topics', 'discover', 'explore']);

export const AUTH_REQUIRED_TABS = new Set([
  'friends',
  'nearby',
  'messages',
  'notifications',
  'profile',
  'creator-hub',
  'lalao-page',
  'wallet',
  'recent-searches',
  'liked',
  'saved',
  'following',
]);

export const AUTH_REQUIRED_ACTIONS = new Set([
  'like',
  'comment',
  'follow',
  'save',
  'message',
  'join_restricted',
  'vote',
  'create_post',
]);

export const PUBLIC_SOCIAL_OPERATIONS = new Set([
  'listFeedPosts',
  'listPlatformTopics',
  'listActiveTopics',
  'listDiscoverableGroups',
  'getCommentsForPost',
  'listVideoPosts',
]);

const INTENDED_DEST_KEY = 'lalao_intended_destination';

export function isTabAuthRequired(tab: string): boolean {
  const normalized = tab.trim().toLowerCase();
  if (PUBLIC_TABS.has(normalized)) return false;
  return AUTH_REQUIRED_TABS.has(normalized);
}

export function isActionAuthRequired(action: string): boolean {
  return AUTH_REQUIRED_ACTIONS.has(action.trim().toLowerCase());
}

export function isPublicSocialOperation(operation: string): boolean {
  return PUBLIC_SOCIAL_OPERATIONS.has(operation);
}

export function isPublicPostVisible(post: {
  visibility?: string | null;
  audience?: string | null;
  isDeleted?: boolean | null;
  isHidden?: boolean | null;
  moderationStatus?: string | null;
}): boolean {
  if (post.isDeleted || post.isHidden) return false;
  const mod = String(post.moderationStatus || '').toLowerCase();
  if (mod === 'removed' || mod === 'hidden' || mod === 'rejected') return false;
  const vis = String(post.visibility || '').toLowerCase();
  if (vis === 'private' || vis === 'friends' || vis === 'close_friends' || vis === 'only_me') {
    return false;
  }
  const aud = String(post.audience || '').toLowerCase();
  if (aud === 'private' || aud === 'friends' || aud === 'close_friends') {
    return false;
  }
  return true;
}

export function saveIntendedDestination(destination: string): void {
  try {
    if (typeof sessionStorage !== 'undefined' && destination) {
      sessionStorage.setItem(INTENDED_DEST_KEY, destination);
    }
  } catch {}
}

export function consumeIntendedDestination(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const val = sessionStorage.getItem(INTENDED_DEST_KEY);
    if (val) sessionStorage.removeItem(INTENDED_DEST_KEY);
    return val;
  } catch {
    return null;
  }
}

export function getAuthGateCopy(tab: string): { title: string; description: string } {
  switch (tab) {
    case 'friends':
      return {
        title: 'Sign in to view Friends',
        description: 'See posts and updates from the people you follow and connect with on Lalao.',
      };
    case 'nearby':
      return {
        title: 'Sign in to explore Nearby',
        description: 'Discover posts, conversations, and communities happening around your location.',
      };
    case 'messages':
      return {
        title: 'Sign in to access Messages',
        description: 'Connect with people, manage connection requests, and chat privately on Lalao.',
      };
    case 'notifications':
      return {
        title: 'Sign in for Notifications',
        description: 'Stay up to date with likes, replies, connection requests, and mentions.',
      };
    case 'wallet':
      return {
        title: 'Sign in to open Wallet',
        description: 'View your Lalao balance, transaction history, and creator earnings securely.',
      };
    case 'profile':
      return {
        title: 'Sign in to view Your Profile',
        description: 'Manage your profile, posts, Cycles, and personal settings on Lalao.',
      };
    case 'creator-hub':
      return {
        title: 'Sign in for Creators Hub',
        description: 'Access creator verification, analytics, and monetization tools.',
      };
    case 'recent-searches':
      return {
        title: 'Sign in to view Recent Searches',
        description: 'Your search history is private to your account.',
      };
    case 'liked':
      return {
        title: 'Sign in to view Liked Posts',
        description: 'Keep track of all posts you have liked across Lalao.',
      };
    case 'saved':
      return {
        title: 'Sign in to view Saved Posts',
        description: 'Access your bookmarked posts and discussions anytime.',
      };
    case 'following':
      return {
        title: 'Sign in to view Following',
        description: 'Manage the creators and people you follow on Lalao.',
      };
    default:
      return {
        title: 'Sign in to continue',
        description: 'Create an account or sign in to access personal features on Lalao.',
      };
  }
}
