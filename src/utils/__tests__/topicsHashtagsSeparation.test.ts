import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterTopicsPosts,
  filterHashtagPosts,
  computeTrendingTopics,
  computeTrendingHashtags,
} from '../feedFilters';

const samplePosts = [
  {
    id: 'got_hashtag_only',
    content: 'Rewatching season 4 tonight #GOT',
    contentTopics: [] as string[],
    likesCount: 25,
    commentsCount: 5,
    repostsCount: 2,
    audience: 'everyone',
    moderationStatus: 'approved',
  },
  {
    id: 'football_topic_only',
    content: 'Super Eagles midfield looked sharp today.',
    contentTopics: ['Football'],
    likesCount: 15,
    commentsCount: 4,
    repostsCount: 1,
    audience: 'everyone',
    moderationStatus: 'approved',
  },
  {
    id: 'music_with_nigeria_hashtag',
    content: 'New Afrobeats album dropping Friday! #Nigeria #LagosTechWeek',
    contentTopics: ['Music'],
    likesCount: 40,
    commentsCount: 10,
    repostsCount: 5,
    audience: 'everyone',
    moderationStatus: 'approved',
  },
];

test('1. Post with #GOT and no topic assignment must NOT appear in GOT topic feed or All Topics', () => {
  const gotTopicFeed = filterTopicsPosts(samplePosts, 'GOT');
  const allTopics = filterTopicsPosts(samplePosts, 'All');

  assert.ok(!gotTopicFeed.some((p) => p.id === 'got_hashtag_only'));
  assert.ok(!allTopics.some((p) => p.id === 'got_hashtag_only'));
});

test('2. Post assigned to Football without hashtags MUST appear in Football topic feed', () => {
  const footballFeed = filterTopicsPosts(samplePosts, 'Football');
  assert.deepEqual(
    footballFeed.map((p) => p.id),
    ['football_topic_only'],
  );
});

test('3. Post assigned to Music with #Nigeria appears in Music, NOT in Nigeria topic feed', () => {
  const musicFeed = filterTopicsPosts(samplePosts, 'Music');
  const nigeriaTopicFeed = filterTopicsPosts(samplePosts, 'Nigeria');

  assert.ok(musicFeed.some((p) => p.id === 'music_with_nigeria_hashtag'));
  assert.ok(!nigeriaTopicFeed.some((p) => p.id === 'music_with_nigeria_hashtag'));
});

test('4. Clicking #Nigeria opens its hashtag-specific feed', () => {
  const nigeriaHashtagFeed = filterHashtagPosts(samplePosts, '#Nigeria');
  assert.deepEqual(
    nigeriaHashtagFeed.map((p) => p.id),
    ['music_with_nigeria_hashtag'],
  );
});

test('5. Adding a new hashtag (#LagosTechWeek) never creates a topic in Trending Topics', () => {
  const trendingTopics = computeTrendingTopics(samplePosts);
  const trendingHashtags = computeTrendingHashtags(samplePosts);

  assert.ok(!trendingTopics.some((t) => t.topic.toLowerCase() === 'lagostechweek'));
  assert.ok(!trendingTopics.some((t) => t.topic.toLowerCase() === 'got'));
  assert.ok(trendingHashtags.some((h) => h.hashtag === 'lagostechweek'));
  assert.ok(trendingHashtags.some((h) => h.hashtag === 'nigeria'));
});
