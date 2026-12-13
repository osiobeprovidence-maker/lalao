import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterTopicsPosts,
  filterFollowingPosts,
  filterNearbyPosts,
  rankForYouPosts,
} from '../feedFilters';

const makeAuthor = (id: string, isFollowing = false, followersCount = 1000) => ({
  id,
  name: `User ${id}`,
  username: `user_${id}`,
  avatar: '',
  isFollowing,
  followersCount,
});

const basePosts = [
  // 1. Fresh low-engagement Politics post (outside Lagos radius: Kano coords)
  {
    id: 'politics_new',
    author: makeAuthor('u_politics', false, 1200),
    content: 'Thoughts on Nigerian electoral reforms for 2027?',
    contentTopics: ['Politics & Current Affairs'],
    likesCount: 0,
    commentsCount: 0,
    repostsCount: 0,
    location: 'Kano',
    latitude: 12.0022,
    longitude: 8.592,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'approved',
  },
  // 2. High-engagement Politics post (should qualify selectively for For You)
  {
    id: 'politics_hot',
    author: makeAuthor('u_analyst', false, 200),
    content: 'Deep breakdown of the new fiscal policy across Nigerian states.',
    contentTopics: ['Politics & Current Affairs'],
    likesCount: 45,
    commentsCount: 12,
    repostsCount: 8,
    location: 'Abuja',
    latitude: 9.0765,
    longitude: 7.3986,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'approved',
  },
  // 3. Private Politics post (must NEVER leak)
  {
    id: 'politics_private',
    author: makeAuthor('u_priv', false, 100),
    content: 'Private political draft',
    contentTopics: ['Politics & Current Affairs'],
    likesCount: 99,
    commentsCount: 30,
    repostsCount: 10,
    location: 'Lagos',
    latitude: 6.5244,
    longitude: 3.3792,
    distanceMeters: 0,
    audience: 'private',
    moderationStatus: 'approved',
  },
  // 4. Moderated/hidden post (must NEVER leak)
  {
    id: 'moderated_post',
    author: makeAuthor('u_spam', false, 50),
    content: 'Spam content',
    contentTopics: ['Technology'],
    likesCount: 500,
    commentsCount: 100,
    repostsCount: 50,
    location: 'Lagos',
    latitude: 6.5244,
    longitude: 3.3792,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'hidden',
  },
  // 5. General non-topic posts in Lagos (for Nearby + For You + Friends)
  {
    id: 'general_lagos_friend',
    author: makeAuthor('u_friend', true, 300),
    content: 'Traffic on Third Mainland Bridge is smooth this morning!',
    contentTopics: [],
    likesCount: 12,
    commentsCount: 3,
    repostsCount: 1,
    location: 'Lagos',
    latitude: 6.5244,
    longitude: 3.3792,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'approved',
  },
  {
    id: 'general_stranger_1',
    author: makeAuthor('u_s1', false, 800),
    content: 'Just discovered an amazing suya spot in Surulere.',
    contentTopics: [],
    likesCount: 8,
    commentsCount: 2,
    repostsCount: 0,
    location: 'Lagos',
    latitude: 6.5059,
    longitude: 3.3509,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'approved',
  },
  {
    id: 'general_stranger_2',
    author: makeAuthor('u_s2', false, 150),
    content: 'Building my first startup in Yaba.',
    contentTopics: [],
    likesCount: 5,
    commentsCount: 1,
    repostsCount: 0,
    location: 'Lagos',
    latitude: 6.5095,
    longitude: 3.3711,
    distanceMeters: 0,
    audience: 'public',
    moderationStatus: 'approved',
  },
];

test('1-2 & 6: Politics post appears in Topics -> All Topics and Topics -> Politics regardless of Nearby radius', () => {
  const allTopics = filterTopicsPosts(basePosts, 'All');
  const politicsOnly = filterTopicsPosts(basePosts, 'Politics');

  assert.ok(allTopics.some((p) => p.id === 'politics_new'));
  assert.ok(allTopics.some((p) => p.id === 'politics_hot'));
  assert.ok(politicsOnly.some((p) => p.id === 'politics_new'));
  assert.ok(politicsOnly.some((p) => p.id === 'politics_hot'));
  // Non-topic posts do not pollute Topics -> All Topics
  assert.ok(!allTopics.some((p) => p.id === 'general_lagos_friend'));
});

test('3-4: Low-signal Politics post is NOT auto-inserted into For You, while high-signal Politics post IS selectively recommended', () => {
  const forYou = rankForYouPosts(basePosts, { userLocationName: 'Lagos' });
  assert.ok(!forYou.some((p) => p.id === 'politics_new'), 'Low-signal topic post must stay in Topics');
  assert.ok(forYou.some((p) => p.id === 'politics_hot'), 'High-signal topic post should be selectively recommended');
});

test('5: Duplicate post IDs are never returned in Topics or For You', () => {
  const withDupes = [...basePosts, basePosts[0], basePosts[1], basePosts[4]];
  const forYou = rankForYouPosts(withDupes);
  const topics = filterTopicsPosts(withDupes, 'All');

  assert.equal(new Set(forYou.map((p) => p.id)).size, forYou.length);
  assert.equal(new Set(topics.map((p) => p.id)).size, topics.length);
});

test('7-8: Nearby enforces radius independently and Friends shows only followed accounts', () => {
  // User in Lagos with 25 km radius: Kano politics_new must NOT appear in Nearby
  const nearby = filterNearbyPosts(basePosts, 6.5244, 3.3792, 25, 'closest');
  assert.ok(!nearby.some((p) => p.id === 'politics_new'));
  assert.ok(nearby.some((p) => p.id === 'general_lagos_friend'));

  const friends = filterFollowingPosts(basePosts);
  assert.deepEqual(
    friends.map((p) => p.id),
    ['general_lagos_friend'],
  );
});

test('9: Private and moderated/hidden posts never leak into Topics or For You', () => {
  const allTopics = filterTopicsPosts(basePosts, 'All');
  const forYou = rankForYouPosts(basePosts);

  for (const list of [allTopics, forYou]) {
    assert.ok(!list.some((p) => p.id === 'politics_private'));
    assert.ok(!list.some((p) => p.id === 'moderated_post'));
  }
});

test('10: Anime post (via contentTopics or legacy audience=anime) appears in All Topics and Anime feed', () => {
  const animeByContentTopic = {
    id: 'anime_ct',
    author: makeAuthor('u_anime1', false, 120),
    content: 'Best anime arc of all time?',
    contentTopics: ['Anime'],
    likesCount: 2,
    commentsCount: 1,
    repostsCount: 0,
    location: 'Abuja',
    audience: 'everyone',
    moderationStatus: 'approved',
  };
  const animeByLegacyAudience = {
    id: 'anime_aud',
    author: makeAuthor('u_anime2', false, 80),
    content: 'Just finished Attack on Titan!',
    contentTopics: [],
    likesCount: 1,
    commentsCount: 0,
    repostsCount: 0,
    location: 'Lagos',
    audience: 'anime',
    moderationStatus: 'approved',
  };
  const sample = [...basePosts, animeByContentTopic, animeByLegacyAudience];
  const allTopics = filterTopicsPosts(sample, 'All');
  const animeOnly = filterTopicsPosts(sample, 'Anime');

  assert.ok(allTopics.some((p) => p.id === 'anime_ct'));
  assert.ok(allTopics.some((p) => p.id === 'anime_aud'));
  assert.ok(animeOnly.some((p) => p.id === 'anime_ct'));
  assert.ok(animeOnly.some((p) => p.id === 'anime_aud'));
});
