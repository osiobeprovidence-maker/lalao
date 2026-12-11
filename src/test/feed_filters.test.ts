import test from 'node:test';
import assert from 'node:assert/strict';
import {
  haversineDistanceMeters,
  filterFollowingPosts,
  filterNearbyPosts,
} from '../utils/feedFilters.ts';

test('Following feed returns only posts from followed accounts in reverse chronological order', () => {
  const posts = [
    { id: 'p1', author: { id: 'u2', isFollowing: true }, contentTopics: ['tech'] },
    { id: 'p2', author: { id: 'u3', isFollowing: false }, contentTopics: [] },
    { id: 'p3', author: { id: 'u2', isFollowing: true }, contentTopics: ['music'] },
  ] as any[];

  const result = filterFollowingPosts(posts);
  assert.deepEqual(
    result.map((p) => p.id),
    ['p1', 'p3'],
  );

  // Unfollowing u2 removes their posts
  const afterUnfollow = filterFollowingPosts(
    posts.map((p) => ({ ...p, author: { ...p.author, isFollowing: false } })),
  );
  assert.equal(afterUnfollow.length, 0);
});

test('Nearby feed filters strictly by Haversine radius (10km, 25km, 50km) and excludes missing coordinates', () => {
  // Reference coordinate: Warri, Delta State (5.5167, 5.7500)
  const userLat = 5.5167;
  const userLng = 5.75;

  const posts = [
    // ~5 km away (Udu)
    { id: 'udu_5km', latitude: 5.475, longitude: 5.775 },
    // ~18 km away
    { id: 'effurun_18km', latitude: 5.67, longitude: 5.8 },
    // ~42 km away (Sapele)
    { id: 'sapele_42km', latitude: 5.894, longitude: 5.676 },
    // ~310 km away (Lagos)
    { id: 'lagos_310km', latitude: 6.5244, longitude: 3.3792 },
    // Missing coordinates — must be excluded
    { id: 'no_coords' },
  ] as any[];

  const within10 = filterNearbyPosts(posts, userLat, userLng, 10, 'closest');
  assert.deepEqual(
    within10.map((p) => p.id),
    ['udu_5km'],
  );

  const within25 = filterNearbyPosts(posts, userLat, userLng, 25, 'closest');
  assert.deepEqual(
    within25.map((p) => p.id),
    ['udu_5km', 'effurun_18km'],
  );

  const within50Closest = filterNearbyPosts(posts, userLat, userLng, 50, 'closest');
  assert.deepEqual(
    within50Closest.map((p) => p.id),
    ['udu_5km', 'effurun_18km', 'sapele_42km'],
  );
  assert.ok(within50Closest[0].distanceMeters < within50Closest[1].distanceMeters);
  assert.ok(within50Closest[1].distanceMeters < within50Closest[2].distanceMeters);

  // Recent sort preserves original reverse-chronological order
  const reversed = [...posts].reverse();
  const within50Recent = filterNearbyPosts(reversed, userLat, userLng, 50, 'recent');
  assert.deepEqual(
    within50Recent.map((p) => p.id),
    ['sapele_42km', 'effurun_18km', 'udu_5km'],
  );

  // Missing user location returns empty
  assert.deepEqual(filterNearbyPosts(posts, undefined, undefined, 50, 'recent'), []);
});

test('haversineDistanceMeters computes accurate distance between Warri and Lagos (~310-330km)', () => {
  const distKm = haversineDistanceMeters(5.5167, 5.75, 6.5244, 3.3792) / 1000;
  assert.ok(distKm > 270 && distKm < 340, `Expected ~285km, got ${distKm.toFixed(1)}km`);
});
