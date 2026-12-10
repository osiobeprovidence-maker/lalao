import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePublicPlaysoleAuth } from '../../supabase/functions/_shared/playsoleOAuth.ts';

function makeJwt(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${header}.${payload}.synthetic-signature`;
}

const mockEnv = {
  get(name: string): string | undefined {
    if (name === 'PLAYSOLE_CLIENT_ID') return 'lalao';
    if (name === 'PLAYSOLE_CLIENT_SECRET') return 'test-secret';
    return undefined;
  },
};

const futureExp = Math.floor(Date.now() / 1000) + 3600;

test('1 & 2. Unauthenticated authorization-code exchange succeeds and returns valid Playsole profile', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        access_token: 'ps_access_1',
        id_token: makeJwt({
          iss: 'https://one.playsole.xyz',
          aud: 'lalao',
          sub: 'ps-user-123',
          exp: futureExp,
          email: 'user@example.com',
          email_verified: true,
          name: 'Playsole User',
        }),
        refresh_token: 'ps_refresh_1',
        expires_in: 3600,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth(
      'exchangeAuthCode',
      { code: 'auth-code-1', codeVerifier: 'pkce-verifier-1', redirectUri: 'https://lalao.website/auth/playsole/callback' },
      mockEnv,
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.tokens.access_token, 'ps_access_1');
    assert.equal(data.userProfile.sub, 'ps-user-123');
    assert.equal(data.userProfile.email, 'user@example.com');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('3. Missing or invalid PKCE verifier is rejected', async () => {
  const res = await handlePublicPlaysoleAuth(
    'exchangeAuthCode',
    { code: 'auth-code-1', codeVerifier: '', redirectUri: 'https://lalao.website/auth/playsole/callback' },
    mockEnv,
  );
  assert.equal(res.status, 400);
});

test('4. Invalid issuer or audience in Playsole ID token is rejected', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        access_token: 'ps_access_bad',
        id_token: makeJwt({
          iss: 'https://evil.example.com',
          aud: 'wrong-client',
          sub: 'ps-user-123',
          exp: futureExp,
        }),
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth(
      'exchangeAuthCode',
      { code: 'auth-code-1', codeVerifier: 'pkce-verifier-1', redirectUri: 'https://lalao.website/auth/playsole/callback' },
      mockEnv,
    );
    assert.equal(res.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('5. Invalid authorization code returns 401', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth(
      'exchangeAuthCode',
      { code: 'bad-code', codeVerifier: 'pkce-verifier-1', redirectUri: 'https://lalao.website/auth/playsole/callback' },
      mockEnv,
    );
    assert.equal(res.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('6. Successful token refresh returns new tokens', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        access_token: 'ps_access_2',
        id_token: makeJwt({
          iss: 'https://one.playsole.xyz',
          aud: 'lalao',
          sub: 'ps-user-123',
          exp: futureExp,
        }),
        refresh_token: 'ps_refresh_2',
        expires_in: 3600,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth('refreshPlaysoleToken', { refreshToken: 'ps_refresh_1' }, mockEnv);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.access_token, 'ps_access_2');
    assert.equal(data.refresh_token, 'ps_refresh_2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('7. Expired or revoked refresh token returns definitive invalid_grant error', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth('refreshPlaysoleToken', { refreshToken: 'revoked-token' }, mockEnv);
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.match(String(data.error).toLowerCase(), /invalid_grant/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('8. Temporary Playsole network failure returns 502 (transient, not invalid_grant)', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('ECONNRESET');
  }) as typeof fetch;

  try {
    const res = await handlePublicPlaysoleAuth('refreshPlaysoleToken', { refreshToken: 'ps_refresh_1' }, mockEnv);
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.doesNotMatch(String(data.error).toLowerCase(), /invalid_grant/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
