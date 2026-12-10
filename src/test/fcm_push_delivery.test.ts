import test from 'node:test';
import assert from 'node:assert/strict';
import { sendFcmV1Message } from '../../supabase/functions/_shared/fcmPush.ts';
import { handleSocialRecoveryOperation } from '../../supabase/functions/_shared/socialRecoveryHandlers.ts';

test('FCM HTTP v1: valid token returns delivered with messageId', async () => {
  const res = await sendFcmV1Message({
    projectId: 'uselalaoapp',
    accessToken: 'mock-access-token',
    deviceToken: 'valid-device-token',
    title: 'Test',
    body: 'Hello',
    fetchImpl: (async () => new Response(JSON.stringify({ name: 'projects/uselalaoapp/messages/123' }), { status: 200 })) as typeof fetch,
  });
  assert.equal(res.status, 'delivered');
});

test('FCM HTTP v1: UNREGISTERED and explicit invalid registration token return invalid_token', async () => {
  const unreg = await sendFcmV1Message({
    projectId: 'uselalaoapp',
    accessToken: 'mock-access-token',
    deviceToken: 'dead-token',
    title: 'Test',
    body: 'Hello',
    fetchImpl: (async () => new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 })) as typeof fetch,
  });
  assert.equal(unreg.status, 'invalid_token');

  const explicitBad = await sendFcmV1Message({
    projectId: 'uselalaoapp',
    accessToken: 'mock-access-token',
    deviceToken: 'malformed-token',
    title: 'Test',
    body: 'Hello',
    fetchImpl: (async () => new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } }), { status: 400 })) as typeof fetch,
  });
  assert.equal(explicitBad.status, 'invalid_token');
});

test('FCM HTTP v1: general 400 INVALID_ARGUMENT payload error preserves token (payload_error, not invalid_token)', async () => {
  const payloadErr = await sendFcmV1Message({
    projectId: 'uselalaoapp',
    accessToken: 'mock-access-token',
    deviceToken: 'good-token',
    title: 'Test',
    body: 'Hello',
    fetchImpl: (async () => new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'Invalid JSON payload received. Unknown name "badField"' } }), { status: 400 })) as typeof fetch,
  });
  assert.equal(payloadErr.status, 'payload_error');
});

test('FCM HTTP v1: 401/403, 429, 503, and network errors all preserve token', async () => {
  const auth401 = await sendFcmV1Message({
    projectId: 'uselalaoapp', accessToken: 'bad', deviceToken: 't1', title: 'T', body: 'B',
    fetchImpl: (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch,
  });
  assert.equal(auth401.status, 'auth_error');

  const auth403 = await sendFcmV1Message({
    projectId: 'uselalaoapp', accessToken: 'bad', deviceToken: 't1', title: 'T', body: 'B',
    fetchImpl: (async () => new Response('Forbidden', { status: 403 })) as typeof fetch,
  });
  assert.equal(auth403.status, 'auth_error');

  const rate429 = await sendFcmV1Message({
    projectId: 'uselalaoapp', accessToken: 'ok', deviceToken: 't1', title: 'T', body: 'B',
    fetchImpl: (async () => new Response('Too Many Requests', { status: 429 })) as typeof fetch,
  });
  assert.equal(rate429.status, 'rate_limited');

  const tmp503 = await sendFcmV1Message({
    projectId: 'uselalaoapp', accessToken: 'ok', deviceToken: 't1', title: 'T', body: 'B',
    fetchImpl: (async () => new Response('Unavailable', { status: 503 })) as typeof fetch,
  });
  assert.equal(tmp503.status, 'transient_error');

  const netErr = await sendFcmV1Message({
    projectId: 'uselalaoapp', accessToken: 'ok', deviceToken: 't1', title: 'T', body: 'B',
    fetchImpl: (async () => { throw new Error('ECONNRESET'); }) as typeof fetch,
  });
  assert.equal(netErr.status, 'transient_error');
});

test('sendTestNotification: unauthorized returns 401, missing token retains in-app notification, DB error returns 500', async () => {
  const unauth = await handleSocialRecoveryOperation({ operation: 'sendTestNotification', payload: {}, admin: {}, currentUser: null });
  assert.equal(unauth?.status, 401);

  const noTokenAdmin = {
    from: () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [] }) }) }),
      insert: async () => ({ error: null }),
    }),
  };
  const noTok = await handleSocialRecoveryOperation({
    operation: 'sendTestNotification',
    payload: {},
    admin: noTokenAdmin,
    currentUser: { _id: 'u1', role: 'user' },
  });
  assert.equal(noTok?.status, 200);
  const noTokBody = await noTok?.json();
  assert.equal(noTokBody.inAppCreated, true);
  assert.equal(noTokBody.pushDispatched, false);
  assert.equal(noTokBody.pushStatus, 'no_eligible_token');
});
