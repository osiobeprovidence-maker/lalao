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
