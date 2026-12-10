import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SOCIAL_RECOVERY_OPERATIONS,
  handleSocialRecoveryOperation,
} from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';

function makeCallsAdmin(calls: Array<Record<string, unknown>>, users: Array<Record<string, unknown>>) {
  return {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      const builder: any = {
        select() { return builder; },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        order() { return builder; },
        limit(n: number) {
          const source = table === 'calls' ? calls : users;
          const matched = source.filter((r) => filters.every((fn) => fn(r))).slice(0, n);
          return Promise.resolve({ data: matched, error: null });
        },
        maybeSingle() {
          const source = table === 'calls' ? calls : users;
          const matched = source.filter((r) => filters.every((fn) => fn(r)));
          return Promise.resolve({ data: matched[0] ?? null, error: null });
        },
      };
      return builder;
    },
  };
}

test('getActiveCall is registered in SOCIAL_RECOVERY_OPERATIONS', () => {
  assert.ok((SOCIAL_RECOVERY_OPERATIONS as readonly string[]).includes('getActiveCall'));
});

test('getActiveCall returns null (HTTP 200) when user has no active call', async () => {
  const admin = makeCallsAdmin(
    [{ _id: 'call_old', callerId: 'u1', recipientId: 'u2', status: 'completed', startedAt: 100 }],
    [],
  );
  const res = await handleSocialRecoveryOperation({
    operation: 'getActiveCall',
    payload: {},
    admin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.ok(res);
  assert.equal(res.status, 200);
  assert.equal(await res.json(), null);
});

test('getActiveCall returns active call with isCaller and otherUser profile', async () => {
  const admin = makeCallsAdmin(
    [{
      _id: 'call_live_1',
      callerId: 'u2',
      recipientId: 'u1',
      conversationId: 'conv_1',
      type: 'voice',
      status: 'ringing',
      channelName: 'chan_1',
      callerUid: 101,
      recipientUid: 102,
      startedAt: 5000,
    }],
    [{ _id: 'u2', name: 'Ada', username: 'ada', avatarUrl: 'https://cdn.example.com/ada.png' }],
  );
  const res = await handleSocialRecoveryOperation({
    operation: 'getActiveCall',
    payload: {},
    admin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.ok(res);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body._id, 'call_live_1');
  assert.equal(body.isCaller, false);
  assert.equal(body.otherUser.name, 'Ada');
});

test('getActiveCall rejects unauthenticated callers with HTTP 401', async () => {
  const res = await handleSocialRecoveryOperation({
    operation: 'getActiveCall',
    payload: {},
    admin: makeCallsAdmin([], []),
    currentUser: null,
  });
  assert.ok(res);
  assert.equal(res.status, 401);
});
