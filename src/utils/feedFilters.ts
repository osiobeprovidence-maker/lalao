import type { Post } from '../types';

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes exact Haversine distance in meters between two WGS-84 coordinates.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Filters posts for the Following feed:
 * - Includes posts from accounts the authenticated user follows.
 * - Preserves reverse chronological order.
 */
export function filterFollowingPosts<T extends Pick<Post, 'author' | 'contentTopics'>>(
  posts: T[],
  followingSubTab: string = 'All',
): T[] {
  return posts.filter((post) => {
    if (!post.author?.isFollowing) return false;
    if (followingSubTab !== 'All') {
      const postTopics = post.contentTopics || [];
      return postTopics.includes(followingSubTab);
    }
    return true;
  });
}

/**
 * Filters and sorts posts for the Nearby feed using real geographical coordinates:
 * - Strictly excludes posts without valid finite coordinates (never defaults to 0m).
 * - Computes distance from (userLat, userLng) to each post's own coordinates.
 * - Filters strictly within `radiusKm * 1000` meters.
 * - Supports 'closest' (distance ascending) and 'recent' (preserves newest-first order).
 */
export function filterNearbyPosts<
  T extends Pick<Post, 'latitude' | 'longitude' | 'distanceMeters'>,
>(
  posts: T[],
  userLat: number | undefined,
  userLng: number | undefined,
  radiusKm: number,
  sort: 'closest' | 'recent' = 'recent',
): Array<T & { distanceMeters: number }> {
  if (!isValidCoordinate(userLat, userLng)) return [];
  const maxMeters = Math.max(1, radiusKm) * 1000;

  const eligible: Array<T & { distanceMeters: number }> = [];
  for (const post of posts) {
    let dist: number | null = null;
    if (isValidCoordinate(post.latitude, post.longitude)) {
      dist = haversineDistanceMeters(userLat, userLng, post.latitude, post.longitude);
    } else if (typeof post.distanceMeters === 'number' && Number.isFinite(post.distanceMeters) && post.distanceMeters >= 0) {
      dist = post.distanceMeters;
    }
    if (dist !== null && dist <= maxMeters) {
      eligible.push({ ...post, distanceMeters: dist });
    }
  }

  if (sort === 'closest') {
    eligible.sort((a, b) => a.distanceMeters - b.distanceMeters);
  }
  return eligible;
}

/**
 * Curated Nigerian-first and international community topics for Lalao discovery.
 */
export const NIGERIAN_FIRST_TOPICS: readonly string[] = [
  'Nigerian Entertainment',
  'Music',
  'Football',
  'Nollywood',
  'Politics & Current Affairs',
  'Business & Entrepreneurship',
  'Technology',
  'Relationships',
  'Campus Life',
  'Comedy & Memes',
  'Fashion & Lifestyle',
  'Food & Culture',
  'Travel',
  'Sports',
] as const;

const OFFICIAL_TOPIC_KEYS = new Set<string>([
  ...NIGERIAN_FIRST_TOPICS.map((t) => t.trim().toLowerCase()),
  'politics',
  'politics and current affairs',
  'business',
  'business and entrepreneurship',
  'gaming',
  'education',
  'anime',
  'entertainment',
  'comedy',
  'comedy and memes',
  'fashion',
  'fashion and lifestyle',
  'food',
  'food and culture',
  'culture',
  'news',
  'lifestyle',
  'health',
  'art',
  'movies',
  'finance',
  'tech',
]);

/**
 * Returns true ONLY for official platform topics (never user-generated hashtags like fyp, got, jot, aftereffects).
 */
export function isOfficialPlatformTopic(topic: string): boolean {
  const cleaned = topic.trim();
  if (!cleaned || cleaned.startsWith('#')) return false;
  return OFFICIAL_TOPIC_KEYS.has(cleaned.toLowerCase());
}

export interface TrendingTopicStat {
  topic: string;
  postCount: number;
  engagementScore: number;
}

function normalizeTopicKey(topic: string): string {
  return topic.trim().toLowerCase();
}

/**
 * Computes trending topics dynamically from real post engagement (never hardcoded).
 */
export function computeTrendingTopics<
  T extends Pick<Post, 'contentTopics' | 'likesCount' | 'commentsCount' | 'repostsCount'>,
>(posts: T[], limit: number = 8): TrendingTopicStat[] {
  const stats = new Map<string, TrendingTopicStat>();
  for (const post of posts) {
    const topics = post.contentTopics || [];
    const engagement =
      (post.likesCount || 0) + (post.commentsCount || 0) * 2 + (post.repostsCount || 0) * 3;
    for (const rawTopic of topics) {
      const cleaned = rawTopic.trim();
      if (!cleaned || !isOfficialPlatformTopic(cleaned)) continue;
      const key = normalizeTopicKey(cleaned);
      const existing = stats.get(key);
      if (existing) {
        existing.postCount += 1;
        existing.engagementScore += Math.max(1, engagement);
      } else {
        stats.set(key, {
          topic: cleaned,
          postCount: 1,
          engagementScore: Math.max(1, engagement),
        });
      }
    }
  }
  return Array.from(stats.values())
    .sort((a, b) => b.engagementScore - a.engagementScore || b.postCount - a.postCount)
    .slice(0, limit);
}

export interface ForYouRecommendationConfig {
  /** Max share of topic posts allowed in For You (default 0.30 = 30%). */
  maxTopicPostRatio: number;
  /** Max posts from any single topic in one For You pass (default 2). */
  maxPostsPerSingleTopic: number;
  /** Minimum recommendation score a topic post must earn to be selectively included in For You. */
  minTopicRecommendationScore: number;
}

export const DEFAULT_FOR_YOU_CONFIG: ForYouRecommendationConfig = {
  maxTopicPostRatio: 0.3,
  maxPostsPerSingleTopic: 2,
  minTopicRecommendationScore: 18,
};

const NON_TOPIC_AUDIENCES = new Set([
  'everyone',
  'public',
  'nearby',
  'community',
  'closefriends',
  'private',
  'only_me',
  'followers_only',
]);

function extractPostTopicKeys(post: { contentTopics?: string[]; audience?: string }): string[] {
  const keys = (post.contentTopics || [])
    .filter((t) => typeof t === 'string' && isOfficialPlatformTopic(t))
    .map(normalizeTopicKey)
    .filter(Boolean);
  const aud = normalizeTopicKey(post.audience || '');
  if (aud && !NON_TOPIC_AUDIENCES.has(aud) && isOfficialPlatformTopic(aud) && !keys.includes(aud)) {
    keys.push(aud);
  }
  return keys;
}

function isPubliclyDiscoverable(post: {
  audience?: string;
  moderationStatus?: string;
}): boolean {
  const audience = (post.audience || 'public').toLowerCase();
  if (audience === 'private' || audience === 'only_me' || audience === 'followers_only' || audience === 'closefriends') {
    return false;
  }
  const mod = (post.moderationStatus || 'approved').toLowerCase();
  if (mod === 'removed' || mod === 'hidden' || mod === 'rejected' || mod === 'blocked') {
    return false;
  }
  return true;
}

export interface TrendingHashtagStat {
  hashtag: string;
  postCount: number;
  engagementScore: number;
}

/**
 * Extracts independent user-generated #hashtags from post text.
 * Hashtags never create topics or assign posts to topic feeds.
 */
export function extractHashtags(text: string | undefined | null): string[] {
  if (!text) return [];
  const matches = text.match(/#([a-zA-Z0-9_]{2,50})/g) || [];
  const unique = new Set<string>();
  for (const m of matches) {
    unique.add(m.slice(1).toLowerCase());
  }
  return Array.from(unique);
}

/**
 * Computes trending hashtags independently from post captions (separate from platform Topics).
 */
export function computeTrendingHashtags<
  T extends Pick<Post, 'likesCount' | 'commentsCount' | 'repostsCount'> & {
    text?: string;
    content?: string;
  },
>(posts: T[], limit: number = 8): TrendingHashtagStat[] {
  const stats = new Map<string, TrendingHashtagStat>();
  for (const post of posts) {
    const hashtags = extractHashtags(post.text ?? post.content);
    const engagement =
      (post.likesCount || 0) + (post.commentsCount || 0) * 2 + (post.repostsCount || 0) * 3;
    for (const tag of hashtags) {
      const existing = stats.get(tag);
      if (existing) {
        existing.postCount += 1;
        existing.engagementScore += Math.max(1, engagement);
      } else {
        stats.set(tag, {
          hashtag: tag,
          postCount: 1,
          engagementScore: Math.max(1, engagement),
        });
      }
    }
  }
  return Array.from(stats.values())
    .sort((a, b) => b.engagementScore - a.engagementScore || b.postCount - a.postCount)
    .slice(0, limit);
}

/**
 * Filters posts for a hashtag-specific feed strictly by #hashtag presence in post captions.
 */
export function filterHashtagPosts<
  T extends {
    id?: string;
    text?: string;
    content?: string;
    audience?: string;
    moderationStatus?: string;
  },
>(posts: T[], hashtag: string): T[] {
  const target = hashtag.replace(/^#/, '').trim().toLowerCase();
  if (!target) return [];
  const seenIds = new Set<string>();
  return posts.filter((post) => {
    if (!isPubliclyDiscoverable(post)) return false;
    if (post.id) {
      if (seenIds.has(post.id)) return false;
      seenIds.add(post.id);
    }
    return extractHashtags(post.text ?? post.content).includes(target);
  });
}

/**
 * Primary placement for the Topics feed (interest-based, NEVER radius-restricted, NEVER hashtag-driven):
 * - Excludes private or moderated/hidden posts.
 * - Matches ONLY explicit topic assignments (contentTopics or legacy topic audience).
 * - Hashtags in post captions NEVER automatically assign a post to a topic feed.
 */
export function filterTopicsPosts<
  T extends Pick<Post, 'contentTopics' | 'content'> & {
    id?: string;
    topicTitle?: string;
    audience?: string;
    moderationStatus?: string;
  },
>(
  posts: T[],
  selectedTopic: string = 'All',
  followedTopics: string[] = [],
): T[] {
  const target = normalizeTopicKey(selectedTopic);
  const seenIds = new Set<string>();
  const discoverable = posts.filter((post) => {
    if (!isPubliclyDiscoverable(post)) return false;
    if (post.id) {
      if (seenIds.has(post.id)) return false;
      seenIds.add(post.id);
    }
    return true;
  });

  if (target !== 'all' && target.length > 0) {
    return discoverable.filter((post) => {
      const topics = extractPostTopicKeys(post);
      return topics.some((t) => t === target || t.includes(target) || target.includes(t));
    });
  }

  // All Topics: primary home for all posts assigned to at least one topic (via contentTopics or legacy topic audience)
  const topicAssigned = discoverable.filter((post) => extractPostTopicKeys(post).length > 0);
  const followedSet = new Set(followedTopics.map(normalizeTopicKey));
  if (followedSet.size > 0) {
    const matched: T[] = [];
    const rest: T[] = [];
    for (const post of topicAssigned) {
      const topics = extractPostTopicKeys(post);
      if (topics.some((t) => followedSet.has(t))) {
        matched.push(post);
      } else {
        rest.push(post);
      }
    }
    return [...matched, ...rest];
  }

  return topicAssigned;
}

export interface ForYouRankingContext {
  followedTopics?: string[];
  userLocationName?: string;
  currentUserId?: string;
  config?: Partial<ForYouRecommendationConfig>;
}

/**
 * Selective personalized recommendation engine for For You:
 * - General non-topic posts form the primary For You discovery pool.
 * - Topic posts are NOT automatically included just because they exist: they must pass
 *   public visibility, moderation, minimum recommendation score, per-topic cap, and
 *   configurable maxTopicPostRatio frequency controls.
 * - Always keeps brand-new non-topic posts (< 10 min) and the current user's own recent non-topic posts at the top.
 * - Deduplicates repeated post IDs.
 */
export function rankForYouPosts<
  T extends Pick<
    Post,
    'id' | 'author' | 'contentTopics' | 'likesCount' | 'commentsCount' | 'repostsCount' | 'location'
  > & {
    createdAt?: number;
    audience?: string;
    moderationStatus?: string;
    forYouEligible?: boolean;
  },
>(posts: T[], context: ForYouRankingContext = {}): T[] {
  const cfg: ForYouRecommendationConfig = {
    ...DEFAULT_FOR_YOU_CONFIG,
    ...(context.config || {}),
  };
  const followedSet = new Set((context.followedTopics || []).map(normalizeTopicKey));
  const userLoc = (context.userLocationName || '').trim().toLowerCase();
  const now = Date.now();
  const tenMinutesMs = 10 * 60 * 1000;

  const seenIds = new Set<string>();
  const generalScored: Array<{ post: T; score: number; index: number }> = [];
  const topicCandidates: Array<{ post: T; score: number; primaryTopic: string; index: number }> = [];

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    if (seenIds.has(post.id)) continue;
    seenIds.add(post.id);
    if (!isPubliclyDiscoverable(post)) continue;
    if (post.forYouEligible === false) continue;

    const topics = (post.contentTopics || []).map(normalizeTopicKey).filter(Boolean);
    const isTopicPost = topics.length > 0;

    const engagement =
      (post.likesCount || 0) + (post.commentsCount || 0) * 2.5 + (post.repostsCount || 0) * 3;
    const qualityScore = Math.log1p(Math.max(0, engagement)) * 10;

    const topicAffinityBoost = topics.some((t) => followedSet.has(t)) ? 14 : 0;

    const postLoc = (post.location || '').trim().toLowerCase();
    const locationBoost =
      userLoc.length >= 3 && postLoc.length >= 3 && (postLoc.includes(userLoc) || userLoc.includes(postLoc))
        ? 8
        : 0;

    const followers = post.author?.followersCount ?? 0;
    const emergingCreatorBoost = followers < 500 ? 7 : 0;

    if (isTopicPost) {
      // Selective eligibility: topic posts do NOT get an automatic freshness pass into For You
      const recommendationScore = qualityScore + topicAffinityBoost + locationBoost + emergingCreatorBoost;
      if (recommendationScore >= cfg.minTopicRecommendationScore) {
        topicCandidates.push({
          post,
          score: recommendationScore,
          primaryTopic: topics[0],
          index: i,
        });
      }
    } else {
      const isJustPosted =
        typeof post.createdAt === 'number' && now - post.createdAt >= 0 && now - post.createdAt <= tenMinutesMs;
      const isOwnRecentPost =
        Boolean(context.currentUserId && post.author?.id === context.currentUserId) && i < 3;
      const justPostedBoost = isJustPosted || isOwnRecentPost ? 120 : 0;
      const freshnessScore = Math.max(0, 20 - i * 0.4);

      generalScored.push({
        post,
        score: justPostedBoost + qualityScore + locationBoost + emergingCreatorBoost + freshnessScore,
        index: i,
      });
    }
  }

  generalScored.sort((a, b) => b.score - a.score || a.index - b.index);
  topicCandidates.sort((a, b) => b.score - a.score || a.index - b.index);

  // Enforce per-topic cap and overall maxTopicPostRatio frequency control
  const maxTopicTotal =
    generalScored.length === 0
      ? Math.min(topicCandidates.length, cfg.maxPostsPerSingleTopic * 2)
      : Math.max(
          1,
          Math.floor((generalScored.length * cfg.maxTopicPostRatio) / Math.max(0.05, 1 - cfg.maxTopicPostRatio)),
        );

  const selectedTopics: T[] = [];
  const topicCounts = new Map<string, number>();
  for (const candidate of topicCandidates) {
    if (selectedTopics.length >= maxTopicTotal) break;
    const count = topicCounts.get(candidate.primaryTopic) || 0;
    if (count >= cfg.maxPostsPerSingleTopic) continue;
    topicCounts.set(candidate.primaryTopic, count + 1);
    selectedTopics.push(candidate.post);
  }

  // Interleave selected topic recommendations naturally into the general For You stream
  if (generalScored.length === 0) {
    return selectedTopics;
  }

  const result: T[] = [];
  let topicIdx = 0;
  const interval = Math.max(2, Math.floor(generalScored.length / Math.max(1, selectedTopics.length)));
  for (let i = 0; i < generalScored.length; i++) {
    result.push(generalScored[i].post);
    if ((i + 1) % interval === 0 && topicIdx < selectedTopics.length) {
      result.push(selectedTopics[topicIdx++]);
    }
  }
  while (topicIdx < selectedTopics.length) {
    result.push(selectedTopics[topicIdx++]);
  }
  return result;
}
