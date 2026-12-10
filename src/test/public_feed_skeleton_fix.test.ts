import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('LalaoContext does not lock unauthenticated users on an endless feed loading skeleton', () => {
  const src = readFileSync(resolve('src/context/LalaoContext.tsx'), 'utf8');
  assert.ok(
    src.includes('isFeedLoading: isAuthenticated && feedPostsQuery.data === undefined && feedPostsQuery.error === null'),
    'isFeedLoading must be false when the user is unauthenticated',
  );
});
