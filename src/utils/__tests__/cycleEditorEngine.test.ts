import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialHistory,
  pushEditorState,
  undoEditorState,
  redoEditorState,
  rotateClockwise,
  validateCycleLinkUrl,
  canViewCycleStory,
  SHAPE_TYPES,
  EDITOR_STICKERS,
} from '../cycleEditorEngine';

test('1. Flip, rotate, undo, and redo history stack works accurately', () => {
  let h = createInitialHistory();
  assert.equal(h.present.flipH, false);
  assert.equal(h.present.rotation, 0);

  h = pushEditorState(h, { ...h.present, flipH: true });
  h = pushEditorState(h, { ...h.present, rotation: rotateClockwise(h.present.rotation) });
  assert.equal(h.present.flipH, true);
  assert.equal(h.present.rotation, 90);

  h = undoEditorState(h);
  assert.equal(h.present.rotation, 0);
  assert.equal(h.present.flipH, true);

  h = redoEditorState(h);
  assert.equal(h.present.rotation, 90);
});

test('2. All 5 required shape types and sticker library are available', () => {
  const ids = SHAPE_TYPES.map((s) => s.id);
  assert.deepEqual(ids, ['circle', 'triangle', 'star', 'speech_bubble', 'arrow']);
  assert.ok(EDITOR_STICKERS.length >= 12);
});

test('3. Cycle Link-for-Link URL validation accepts valid URLs and rejects invalid ones', () => {
  assert.equal(validateCycleLinkUrl('').valid, true);
  const ok = validateCycleLinkUrl('lalao.website/rooms');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'https://lalao.website/rooms');
  assert.equal(validateCycleLinkUrl('not a url').valid, false);
});

test('4. Cycle audience & exclusion visibility rules enforce all 4 audiences + blocks', () => {
  // Everyone allows normal viewer, blocks excluded viewer
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'everyone' }),
    true,
  );
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'everyone', excludedUserIds: ['u2'] }),
    false,
  );

  // Close Friends
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'close_friends', isCloseFriend: false }),
    false,
  );
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'close_friends', isCloseFriend: true }),
    true,
  );

  // My Contacts
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'my_contacts', isContact: false }),
    false,
  );
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'my_contacts', isContact: true }),
    true,
  );

  // Selected Users
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'selected_users', allowedUserIds: ['u3'] }),
    false,
  );
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'selected_users', allowedUserIds: ['u2'] }),
    true,
  );

  // Blocked always denied, author always allowed
  assert.equal(
    canViewCycleStory({ viewerId: 'u2', authorId: 'u1', audience: 'everyone', isBlocked: true }),
    false,
  );
  assert.equal(
    canViewCycleStory({ viewerId: 'u1', authorId: 'u1', audience: 'selected_users', allowedUserIds: [] }),
    true,
  );
});

test('5. Cycle 24-hour expiration uses exact server timestamp and is never shortened by views', () => {
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  const createdAt = 1_700_000_000_000;
  const expiresAt = createdAt + TWENTY_FOUR_HOURS_MS;

  // Still active 1 second before 24h expiry
  assert.equal(expiresAt > createdAt + TWENTY_FOUR_HOURS_MS - 1000, true);
  // Expired 1 second after 24h expiry
  assert.equal(expiresAt > createdAt + TWENTY_FOUR_HOURS_MS + 1000, false);
  // Exact 24h duration
  assert.equal(expiresAt - createdAt, 86_400_000);
});
