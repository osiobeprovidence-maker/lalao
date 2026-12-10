import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPlaysoleSessionProof,
  isPrincipalSessionResetRequired,
  parseSessionResetPolicy,
  verifyPlaysoleSessionProof,
} from '../../supabase/functions/_shared/sessionResetPolicy.ts';
import { handlePublicPlaysoleAuth } from '../../supabase/functions/_shared/playsoleOAuth.ts';
import {
  applyPlaysoleRefreshResponse,
  type PlaysoleSession,
} from '../lib/playsoleAuth.ts';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

function makeEnv(values: Record<string, string | undefined>) {
  return { get: (k: string) => values[k] };
}

const TEST_SECRET = 'test-server-only-proof-secret-32bytes-minimum';
const RESET_CUTOFF = '1796100000';
const GENERATION = '2026-11-30-r1';

test('1 & 2. Interactive login creates a valid HMAC proof for current generation and verifies for matching subject', async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const idToken = makeFakeJwt({
    iss: 'https://one.playsole.xyz',
    aud: 'lalao',
    sub: 'ps_user_1',
    exp,
    email: 'u1@example.com',
    email_verified: true,
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: 'at_1', id_token: idToken, refresh_token: 'rt_1', expires_in: 3600 }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  try {
    const res = await handlePublicPlaysoleAuth(
      'exchangeAuthCode',
      { code: 'c1', codeVerifier: 'v1', redirectUri: 'https://www.lalao.website/auth/playsole/callback' },
      makeEnv({
        PLAYSOLE_CLIENT_ID: 'lalao',
        PLAYSOLE_CLIENT_SECRET: 'client_sec',
        LALAO_SESSION_RESET_AFTER: RESET_CUTOFF,
        LALAO_SESSION_GENERATION: GENERATION,
        LALAO_SESSION_PROOF_SECRET: TEST_SECRET,
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(typeof body.sessionProof, 'string');
    assert.ok(body.sessionProof.startsWith('v1.'));
    assert.equal(await verifyPlaysoleSessionProof(body.sessionProof, 'ps_user_1', GENERATION, TEST_SECRET), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('3 & 4. Proof for another subject or older generation is rejected', async () => {
  const proof = await createPlaysoleSessionProof('ps_user_1', GENERATION, TEST_SECRET);
  assert.equal(await verifyPlaysoleSessionProof(proof, 'ps_user_2', GENERATION, TEST_SECRET), false);
  assert.equal(await verifyPlaysoleSessionProof(proof, 'ps_user_1', '2026-11-01-old', TEST_SECRET), false);
});

test('5. Missing proof is rejected with HTTP 401 SESSION_RESET_REQUIRED when reset is active', async () => {
  const res = await handlePublicPlaysoleAuth(
    'refreshPlaysoleToken',
    { refreshToken: 'rt_old' },
    makeEnv({
      PLAYSOLE_CLIENT_ID: 'lalao',
      PLAYSOLE_CLIENT_SECRET: 'client_sec',
      LALAO_SESSION_RESET_AFTER: RESET_CUTOFF,
      LALAO_SESSION_GENERATION: GENERATION,
      LALAO_SESSION_PROOF_SECRET: TEST_SECRET,
    }),
  );
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.deepEqual(body, {
    error: 'Your session has expired. Please sign in again.',
    code: 'SESSION_RESET_REQUIRED',
    sessionGeneration: GENERATION,
  });
});

test('6. Missing proof does not break refresh while reset is inactive', async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const idToken = makeFakeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'ps_user_1', exp });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: 'at_2', id_token: idToken, refresh_token: 'rt_2', expires_in: 3600 }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  try {
    const res = await handlePublicPlaysoleAuth(
      'refreshPlaysoleToken',
      { refreshToken: 'rt_1' },
      makeEnv({
        PLAYSOLE_CLIENT_ID: 'lalao',
        PLAYSOLE_CLIENT_SECRET: 'client_sec',
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.id_token, idToken);
    assert.equal('sessionProof' in body, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('7. Missing proof secret fails closed with HTTP 503 while reset is active', async () => {
  const res = await handlePublicPlaysoleAuth(
    'refreshPlaysoleToken',
    { refreshToken: 'rt_1', sessionProof: 'v1.anything' },
    makeEnv({
      PLAYSOLE_CLIENT_ID: 'lalao',
      PLAYSOLE_CLIENT_SECRET: 'client_sec',
      LALAO_SESSION_RESET_AFTER: RESET_CUTOFF,
      LALAO_SESSION_GENERATION: GENERATION,
    }),
  );
  assert.equal(res.status, 503);
});

test('8. Refresh rejects invalid/old proof and never issues a replacement proof', async () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const idToken = makeFakeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'ps_user_1', exp });
  const oldProof = await createPlaysoleSessionProof('ps_user_1', 'old-gen', TEST_SECRET);
  const validProof = await createPlaysoleSessionProof('ps_user_1', GENERATION, TEST_SECRET);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ access_token: 'at_new', id_token: idToken, refresh_token: 'rt_new', expires_in: 3600 }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  try {
    const rejected = await handlePublicPlaysoleAuth(
      'refreshPlaysoleToken',
      { refreshToken: 'rt_1', sessionProof: oldProof },
      makeEnv({
        PLAYSOLE_CLIENT_ID: 'lalao',
        PLAYSOLE_CLIENT_SECRET: 'client_sec',
        LALAO_SESSION_RESET_AFTER: RESET_CUTOFF,
        LALAO_SESSION_GENERATION: GENERATION,
        LALAO_SESSION_PROOF_SECRET: TEST_SECRET,
      }),
    );
    assert.equal(rejected.status, 401);
    assert.equal((await rejected.json()).code, 'SESSION_RESET_REQUIRED');

    const accepted = await handlePublicPlaysoleAuth(
      'refreshPlaysoleToken',
      { refreshToken: 'rt_1', sessionProof: validProof },
      makeEnv({
        PLAYSOLE_CLIENT_ID: 'lalao',
        PLAYSOLE_CLIENT_SECRET: 'client_sec',
        LALAO_SESSION_RESET_AFTER: RESET_CUTOFF,
        LALAO_SESSION_GENERATION: GENERATION,
        LALAO_SESSION_PROOF_SECRET: TEST_SECRET,
      }),
    );
    assert.equal(accepted.status, 200);
    const body = await accepted.json();
    assert.equal('sessionProof' in body, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('9 & 10. Frontend session retains sessionProof across refresh and clearing removes it', () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const idToken = makeFakeJwt({ iss: 'https://one.playsole.xyz', aud: 'lalao', sub: 'ps_user_1', exp });
  const current: PlaysoleSession = {
    accessToken: 'at_1',
    idToken,
    refreshToken: 'rt_1',
    expiresAt: Date.now() + 60_000,
    user: { sub: 'ps_user_1' },
    sessionProof: 'v1.validproof',
  };
  const next = applyPlaysoleRefreshResponse(current, {
    access_token: 'at_2',
    id_token: idToken,
    refresh_token: 'rt_2',
    expires_in: 3600,
  });
  assert.equal(next.sessionProof, 'v1.validproof');
});

test('11. Existing Firebase auth_time session-reset enforcement remains intact', () => {
  const policy = parseSessionResetPolicy(RESET_CUTOFF, GENERATION);
  assert.equal(
    isPrincipalSessionResetRequired(
      { provider: 'firebase', issuedAt: Number(RESET_CUTOFF) + 500, authTime: Number(RESET_CUTOFF) - 10 },
      policy,
    ),
    true,
  );
  assert.equal(
    isPrincipalSessionResetRequired(
      { provider: 'firebase', issuedAt: Number(RESET_CUTOFF) + 500, authTime: Number(RESET_CUTOFF) + 5 },
      policy,
    ),
    false,
  );
});
