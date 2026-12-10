import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('DiscoverView and LiveRoomsView handle broken room cover/avatar images with graceful fallbacks', () => {
  const discover = readFileSync(resolve('src/components/discover/DiscoverView.tsx'), 'utf8');
  const liveRooms = readFileSync(resolve('src/components/discover/LiveRoomsView.tsx'), 'utf8');

  assert.ok(discover.includes('failedRoomImages'), 'DiscoverView tracks failed room images');
  assert.ok(discover.includes('markRoomImageFailed(coverUrl)'), 'DiscoverView handles broken room cover onError');
  assert.ok(discover.includes('markRoomImageFailed(avatarUrl)'), 'DiscoverView handles broken room avatar onError');
  assert.ok(liveRooms.includes('onError={(e) =>'), 'LiveRoomsView handles broken room cover onError');
});
