import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleSocialRecoveryOperation } from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';

function createMockAdmin(initialCalls: Record<string, any> = {}) {
  const calls: Record<string, any> = { ...initialCalls };
  return {
    calls,
    from(table: string) {
      if (table === 'calls') {
        return {
          select() {
            return {
              in() {
                return {
                  or() {
                    return {
                      limit: async () => ({
                        data: Object.values(calls).filter((c) => ['calling', 'ringing', 'connected'].includes(c.status)),
                      }),
                    };
                  },
                };
              },
              eq(_col: string, val: string) {
                return {
                  maybeSingle: async () => ({ data: calls[val] ?? null }),
                };
              },
            };
          },
          insert: async (row: any) => {
            calls[row._id] = row;
            return { error: null };
          },
          update(patch: any) {
            return {
              eq: async (_col: string, val: string) => {
                if (calls[val]) calls[val] = { ...calls[val], ...patch };
                return { error: null };
              },
            };
          },
        };
      }
      return {};
    },
  };
}

test('CallContext.tsx has zero convex/react runtime imports', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'src/context/CallContext.tsx'), 'utf8');
  assert.ok(!src.includes("from 'convex/react'"));
  assert.ok(!src.includes('from "convex/react"'));
  assert.ok(src.includes("from '../hooks/useSupabaseBackend'"));
});

test('initiateCall, acceptCall, endCall, and unauthorized 403 enforcement work cleanly', async () => {
  const admin = createMockAdmin();

  // Self-call rejected
  const selfRes = await handleSocialRecoveryOperation({
    operation: 'initiateCall',
    payload: { recipientId: 'usr_a', type: 'voice' },
    admin,
    currentUser: { _id: 'usr_a' },
  });
  assert.equal(selfRes?.status, 400);

  // Valid call initiation
  const initRes = await handleSocialRecoveryOperation({
    operation: 'initiateCall',
    payload: { recipientId: 'usr_b', type: 'video' },
    admin,
    currentUser: { _id: 'usr_a' },
  });
  assert.equal(initRes?.status, 200);
  const initBody = await initRes!.json();
  assert.equal(initBody.success, true);
  assert.ok(typeof initBody.callId === 'string');

  // Unauthorized 3rd user cannot accept, end, or mint RTC token
  for (const op of ['acceptCall', 'declineCall', 'cancelCall', 'endCall', 'generateRtcToken']) {
    const res = await handleSocialRecoveryOperation({
      operation: op,
      payload: { callId: initBody.callId },
      admin,
      currentUser: { _id: 'usr_intruder' },
    });
    assert.equal(res?.status, 403, `${op} must return 403 for unauthorized user`);
  }

  // Caller cannot accept their own outgoing call
  const callerAccept = await handleSocialRecoveryOperation({
    operation: 'acceptCall',
    payload: { callId: initBody.callId },
    admin,
    currentUser: { _id: 'usr_a' },
  });
  assert.equal(callerAccept?.status, 403);

  // Recipient accepts call
  const acceptRes = await handleSocialRecoveryOperation({
    operation: 'acceptCall',
    payload: { callId: initBody.callId },
    admin,
    currentUser: { _id: 'usr_b' },
  });
  assert.equal(acceptRes?.status, 200);
  assert.equal(admin.calls[initBody.callId].status, 'connected');

  // Either participant can end call
  const endRes = await handleSocialRecoveryOperation({
    operation: 'endCall',
    payload: { callId: initBody.callId },
    admin,
    currentUser: { _id: 'usr_a' },
  });
  assert.equal(endRes?.status, 200);
  assert.equal(admin.calls[initBody.callId].status, 'completed');
});

test('checkCallTimeout marks stale ringing calls as missed', async () => {
  const admin = createMockAdmin({
    call_stale: {
      _id: 'call_stale',
      callerId: 'usr_a',
      recipientId: 'usr_b',
      status: 'ringing',
      startedAt: Date.now() - 60_000,
    },
  });
  const res = await handleSocialRecoveryOperation({
    operation: 'checkCallTimeout',
    payload: { callId: 'call_stale' },
    admin,
    currentUser: { _id: 'usr_a' },
  });
  assert.equal(res?.status, 200);
  const body = await res!.json();
  assert.equal(body.timedOut, true);
  assert.equal(admin.calls.call_stale.status, 'missed');
});
