import test from 'node:test';
import assert from 'node:assert/strict';
import { buildValidatedPostRecord } from '../../supabase/functions/_shared/postCreationPolicy.ts';

test('Phase 4F-1: text-only post succeeds without location and does not invent fake location data', () => {
  const res = buildValidatedPostRecord({
    authorId: 'usr_123',
    args: { text: 'Hello Lalao!' },
    now: 1700000000000,
    postId: 'post_abc',
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.record._id, 'post_abc');
    assert.equal(res.record.authorId, 'usr_123');
    assert.equal(res.record.text, 'Hello Lalao!');
    assert.equal(res.record.location, '');
    assert.equal(res.record.nearbyEnabled, false);
    assert.equal(res.record.moderationStatus, 'safe');
  }
});

test('Phase 4F-1: media-only post (Cloudinary image / Mux video / GIF) succeeds with empty text and empty location', () => {
  const res = buildValidatedPostRecord({
    authorId: 'usr_123',
    args: { text: '', location: '', mediaUrl: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg', mediaType: 'image' },
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.record.text, '');
    assert.equal(res.record.location, '');
    assert.equal(res.record.mediaUrl, 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg');
  }
});

test('Phase 4F-1: completely empty post is rejected with HTTP 400 and missing author is rejected with HTTP 401', () => {
  const empty = buildValidatedPostRecord({ authorId: 'usr_123', args: { text: '   ', location: '' } });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.status, 400);

  const noAuth = buildValidatedPostRecord({ authorId: '', args: { text: 'Hi' } });
  assert.equal(noAuth.ok, false);
  if (!noAuth.ok) assert.equal(noAuth.status, 401);
});

test('Phase 4F-1: nearbyEnabled requires valid coordinates and out-of-range coordinates are dropped', () => {
  const invalidCoords = buildValidatedPostRecord({
    authorId: 'usr_123',
    args: { text: 'Test', nearbyEnabled: true, latitude: 999, longitude: 10 },
  });
  assert.equal(invalidCoords.ok, true);
  if (invalidCoords.ok) {
    assert.equal(invalidCoords.record.latitude, null);
    assert.equal(invalidCoords.record.longitude, null);
    assert.equal(invalidCoords.record.nearbyEnabled, false);
  }

  const validCoords = buildValidatedPostRecord({
    authorId: 'usr_123',
    args: { text: 'Lagos', location: 'Lagos', nearbyEnabled: true, latitude: 6.5244, longitude: 3.3792 },
  });
  assert.equal(validCoords.ok, true);
  if (validCoords.ok) {
    assert.equal(validCoords.record.nearbyEnabled, true);
    assert.equal(validCoords.record.location, 'Lagos');
  }
});
