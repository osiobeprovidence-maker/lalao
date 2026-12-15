import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hasUnwatchedCycleItems } from '../cycleViewedState';

const ROOT = path.resolve(import.meta.dirname, '../../..');

test('1. Create New Group modal is a right-side sliding drawer with Escape & scroll lock', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/messages/CreateGroupChatModal.tsx'), 'utf8');
  assert.ok(src.includes('flex justify-end'), 'Must anchor to right edge');
  assert.ok(src.includes('slide-in-from-right'), 'Must slide in from the right');
  assert.ok(src.includes("e.key === 'Escape'"), 'Must close on Escape');
  assert.ok(src.includes("document.body.style.overflow = 'hidden'"), 'Must lock background scroll');
});

test('2. Message Settings modal is a right-side sliding drawer with Escape & scroll lock', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/messages/MessagesView.tsx'), 'utf8');
  assert.ok(src.includes('aria-label="Message Settings"'), 'Must render Message Settings dialog');
  assert.ok(src.includes('slide-in-from-right'), 'Must slide in from the right');
  assert.ok(src.includes("e.key === 'Escape'"), 'Must close on Escape');
});

test('3. Cycle viewed/unviewed logic handles unwatched, partially watched, fully watched, and new Cycles', () => {
  const viewerId = 'u_viewer';
  const items = [{ id: 'c1' }, { id: 'c2' }];

  // Unwatched -> colourful ring (true)
  assert.equal(hasUnwatchedCycleItems({ items, viewerId, localViewedIds: new Set() }), true);

  // Partially watched -> still colourful ring (true)
  assert.equal(hasUnwatchedCycleItems({ items, viewerId, localViewedIds: new Set(['c1']) }), true);

  // Fully watched -> muted Zeze-style ring (false)
  assert.equal(hasUnwatchedCycleItems({ items, viewerId, localViewedIds: new Set(['c1', 'c2']) }), false);

  // New Cycle posted later -> restores colourful ring (true)
  assert.equal(
    hasUnwatchedCycleItems({
      items: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3_new' }],
      viewerId,
      localViewedIds: new Set(['c1', 'c2']),
    }),
    true,
  );
});
