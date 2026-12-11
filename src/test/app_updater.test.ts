import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldTriggerUpdateReload } from '../lib/appUpdater.ts';

test('shouldTriggerUpdateReload triggers once when deployed version differs from current version', () => {
  assert.equal(shouldTriggerUpdateReload('v1-abc', 'v2-def', null), true);
});

test('shouldTriggerUpdateReload does not reload when versions match', () => {
  assert.equal(shouldTriggerUpdateReload('v2-def', 'v2-def', null), false);
});

test('shouldTriggerUpdateReload prevents reload loops via version guard', () => {
  assert.equal(shouldTriggerUpdateReload('v1-abc', 'v2-def', 'v2-def'), false);
  // A newer v3 release is allowed to reload once
  assert.equal(shouldTriggerUpdateReload('v1-abc', 'v3-ghi', 'v2-def'), true);
});

test('shouldTriggerUpdateReload ignores dev builds and missing deployed versions', () => {
  assert.equal(shouldTriggerUpdateReload('dev', 'v2-def', null), false);
  assert.equal(shouldTriggerUpdateReload('v1-abc', null, null), false);
  assert.equal(shouldTriggerUpdateReload('v1-abc', '', null), false);
});
