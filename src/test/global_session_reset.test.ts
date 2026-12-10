import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrincipalSessionResetRequired,
  parseSessionResetPolicy,
  SESSION_RESET_ERROR_CODE,
} from '../../supabase/functions/_shared/sessionResetPolicy.ts';
import { resolvePlaysoleLoginOperation } from '../../supabase/functions/_shared/playsoleLoginResolution.ts';

const RESET_CUTOFF = 1_796_100_000;

test('1. Default policy (unset / 0) keeps global reset inactive and allows existing sessions', () => {
  const policy = parseSessionResetPolicy(undefined, undefined);
  assert.equal(policy.resetAfterEpochSeconds, 0);
  assert.equal(policy.sessionGeneration, '1');

  assert.equal(
    isPrincipalSessionResetRequired({ provider: 'firebase', issuedAt: 1_700_000_000, authTime: 1_699_000_000 }, policy),
    false,
  );
  assert.equal(
    isPrincipalSessionResetRequired({ provider: 'playsole', issuedAt: 1_700_000_000 }, policy),
    false,
  );
});

test('2. Old Firebase session (even with freshly refreshed iat) is rejected when authTime < reset cutoff', () => {
  const policy = parseSessionResetPolicy(String(RESET_CUTOFF), '2026-11-30-r1');
  // Simulates a persisted Firebase refresh token minting a new ID token after cutoff,
  // while original auth_time is before cutoff.
  const staleFirebase = {
    provider: 'firebase' as const,
    issuedAt: RESET_CUTOFF + 300,
    authTime: RESET_CUTOFF - 60,
  };
  assert.equal(isPrincipalSessionResetRequired(staleFirebase, policy), true);
  assert.equal(SESSION_RESET_ERROR_CODE, 'SESSION_RESET_REQUIRED');
});

test('3. Old Playsole session is rejected when issuedAt/authTime < reset cutoff', () => {
  const policy = parseSessionResetPolicy(String(RESET_CUTOFF), '2026-11-30-r1');
  const stalePlaysole = {
    provider: 'playsole' as const,
    issuedAt: RESET_CUTOFF - 1,
    authTime: RESET_CUTOFF - 1,
  };
  assert.equal(isPrincipalSessionResetRequired(stalePlaysole, policy), true);
});

test('4. Fresh Firebase login after reset cutoff is accepted and survives refresh', () => {
  const policy = parseSessionResetPolicy(String(RESET_CUTOFF), '2026-11-30-r1');
  const freshFirebase = {
    provider: 'firebase' as const,
    issuedAt: RESET_CUTOFF + 10,
    authTime: RESET_CUTOFF + 10,
  };
  const refreshedFreshFirebase = {
    provider: 'firebase' as const,
    issuedAt: RESET_CUTOFF + 3600,
    authTime: RESET_CUTOFF + 10,
  };
  assert.equal(isPrincipalSessionResetRequired(freshFirebase, policy), false);
  assert.equal(isPrincipalSessionResetRequired(refreshedFreshFirebase, policy), false);
});

test('5. Fresh Playsole login after reset cutoff is accepted and resolves to existing profile without duplicates', async () => {
  const policy = parseSessionResetPolicy(String(RESET_CUTOFF), '2026-11-30-r1');
  const freshPlaysole = {
    provider: 'playsole' as const,
    issuer: 'https://one.playsole.xyz',
    subject: 'ps_existing_user',
    audience: 'lalao',
    issuedAt: RESET_CUTOFF + 20,
    authTime: RESET_CUTOFF + 20,
    expiresAt: RESET_CUTOFF + 3620,
    email: 'existing@example.com',
    emailVerified: true,
    name: 'Existing User',
    picture: null,
    firebaseSignInProvider: null,
  };

  assert.equal(isPrincipalSessionResetRequired(freshPlaysole, policy), false);

  let rpcCalls = 0;
  const resolved = await resolvePlaysoleLoginOperation(
    freshPlaysole,
    { _id: 'usr_existing_42', name: 'Existing User' },
    {
      async ensureUserForIdentity() {
        rpcCalls += 1;
        return { data: 'usr_should_not_create', error: null };
      },
      async findUserById() {
        return null;
      },
    },
  );
  assert.equal(rpcCalls, 0);
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.body, { status: 'ready', userId: 'usr_existing_42' });
});
