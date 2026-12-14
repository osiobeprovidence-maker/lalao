import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTabAuthRequired,
  isActionAuthRequired,
  isPublicSocialOperation,
  isPublicPostVisible,
  getAuthGateCopy,
} from '../publicAccessPolicy';

test('1. Public routes (Feed, Topics, Explore) do NOT require authentication', () => {
  assert.equal(isTabAuthRequired('home'), false);
  assert.equal(isTabAuthRequired('feed'), false);
  assert.equal(isTabAuthRequired('topics'), false);
  assert.equal(isTabAuthRequired('discover'), false);
  assert.equal(isTabAuthRequired('explore'), false);
});

test('2. All 12 personal/private routes strictly require authentication', () => {
  const protectedTabs = [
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
  ];
  for (const tab of protectedTabs) {
    assert.equal(isTabAuthRequired(tab), true, `Expected ${tab} to require auth`);
    const copy = getAuthGateCopy(tab);
    assert.ok(copy.title.length > 0 && copy.description.length > 0);
  }
});

test('3. Interactive account actions require authentication', () => {
  for (const action of ['like', 'comment', 'follow', 'save', 'message', 'join_restricted', 'vote']) {
    assert.equal(isActionAuthRequired(action), true);
  }
});

test('4. Public social operations allow only safe public reads and never private operations', () => {
  assert.equal(isPublicSocialOperation('listFeedPosts'), true);
  assert.equal(isPublicSocialOperation('listPlatformTopics'), true);
  assert.equal(isPublicSocialOperation('listDiscoverableGroups'), true);
  assert.equal(isPublicSocialOperation('sendMessage'), false);
  assert.equal(isPublicSocialOperation('listConversations'), false);
  assert.equal(isPublicSocialOperation('toggleLikePost'), false);
  assert.equal(isPublicSocialOperation('listNotifications'), false);
});

test('5. Public post filter never leaks private, friends-only, deleted, or moderated posts', () => {
  assert.equal(isPublicPostVisible({ visibility: 'public', isDeleted: false }), true);
  assert.equal(isPublicPostVisible({ visibility: 'private' }), false);
  assert.equal(isPublicPostVisible({ visibility: 'friends' }), false);
  assert.equal(isPublicPostVisible({ audience: 'close_friends' }), false);
  assert.equal(isPublicPostVisible({ isDeleted: true }), false);
  assert.equal(isPublicPostVisible({ isHidden: true }), false);
  assert.equal(isPublicPostVisible({ moderationStatus: 'removed' }), false);
});
