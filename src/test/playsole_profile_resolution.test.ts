import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isUnmappedProvisioningAllowed,
  resolvePlaysoleLoginOperation,
} from '../../supabase/functions/_shared/playsoleLoginResolution.ts';
import type { VerifiedLalaoPrincipal } from '../../supabase/functions/_shared/verifyLalaoJwt.ts';

function makePlaysolePrincipal(overrides: Partial<VerifiedLalaoPrincipal> = {}): VerifiedLalaoPrincipal {
  return {
    provider: 'playsole',
    issuer: 'https://one.playsole.xyz',
    subject: 'ps_sub_1001',
    audience: 'lalao',
    issuedAt: 1700000000,
    expiresAt: 1700003600,
    email: 'player@example.com',
    emailVerified: true,
    name: 'Playsole Player',
    picture: 'https://cdn.example.com/avatar.png',
    firebaseSignInProvider: null,
    ...overrides,
  };
}

function makeFirebasePrincipal(overrides: Partial<VerifiedLalaoPrincipal> = {}): VerifiedLalaoPrincipal {
  return {
    provider: 'firebase',
    issuer: 'https://securetoken.google.com/uselalaoapp',
    subject: 'fb_uid_2002',
    audience: 'uselalaoapp',
    issuedAt: 1700000000,
    expiresAt: 1700003600,
    email: 'firebase@example.com',
    emailVerified: true,
    name: 'Firebase User',
    picture: null,
    firebaseSignInProvider: 'google.com',
    ...overrides,
  };
}

test('1. First-time Playsole user is allowed through unmapped gate and provisioned via ensure_lalao_user_for_identity', async () => {
  const principal = makePlaysolePrincipal();
  assert.equal(isUnmappedProvisioningAllowed(true, 'resolvePlaysoleLogin', principal), true);
  assert.equal(isUnmappedProvisioningAllowed(false, 'resolvePlaysoleLogin', principal), false);

  const users = new Map<string, { _id: string; email: string | null }>();
  const identities = new Map<string, string>();
  let rpcCalls = 0;

  const res = await resolvePlaysoleLoginOperation(principal, null, {
    async ensureUserForIdentity(params) {
      rpcCalls += 1;
      assert.equal(params.p_issuer, 'https://one.playsole.xyz');
      assert.equal(params.p_subject, 'ps_sub_1001');
      assert.equal(params.p_method, 'playsole');
      const key = `${params.p_issuer}|${params.p_subject}`;
      const newId = 'usr_playsole_new_1';
      users.set(newId, { _id: newId, email: params.p_email });
      identities.set(key, newId);
      return { data: newId, error: null };
    },
    async findUserById(userId) {
      return users.get(userId) ?? null;
    },
  });

  assert.equal(rpcCalls, 1);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ready', userId: 'usr_playsole_new_1' });
});

test('2. Existing Playsole user login resolves immediately without re-provisioning', async () => {
  const principal = makePlaysolePrincipal();
  let rpcCalls = 0;

  const res = await resolvePlaysoleLoginOperation(
    principal,
    { _id: 'usr_existing_ps_1', name: 'Existing Player' },
    {
      async ensureUserForIdentity() {
        rpcCalls += 1;
        return { data: 'usr_should_not_run', error: null };
      },
      async findUserById() {
        return null;
      },
    },
  );

  assert.equal(rpcCalls, 0);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ready', userId: 'usr_existing_ps_1' });
});

test('3. Repeat Playsole login is idempotent and does not create duplicate profiles', async () => {
  const principal = makePlaysolePrincipal({ subject: 'ps_repeat_42' });
  const users = new Map<string, { _id: string }>();
  const identities = new Map<string, string>();

  const deps = {
    async ensureUserForIdentity(params: { p_issuer: string; p_subject: string }) {
      const key = `${params.p_issuer}|${params.p_subject}`;
      const existing = identities.get(key);
      if (existing) return { data: existing, error: null };
      const created = `usr_${users.size + 1}`;
      users.set(created, { _id: created });
      identities.set(key, created);
      return { data: created, error: null };
    },
    async findUserById(userId: string) {
      return users.get(userId) ?? null;
    },
  };

  const first = await resolvePlaysoleLoginOperation(principal, null, deps);
  const second = await resolvePlaysoleLoginOperation(principal, null, deps);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(first.body, { status: 'ready', userId: 'usr_1' });
  assert.deepEqual(second.body, { status: 'ready', userId: 'usr_1' });
  assert.equal(users.size, 1);
  assert.equal(identities.size, 1);
});

test('4. Existing identity mapping with missing profile fails closed with 409 and creates no duplicate', async () => {
  const principal = makePlaysolePrincipal({ subject: 'ps_orphan_99' });

  const res = await resolvePlaysoleLoginOperation(principal, null, {
    async ensureUserForIdentity() {
      // Simulates authIdentities pointing to a deleted/missing users row
      return { data: 'usr_missing_profile', error: null };
    },
    async findUserById() {
      return null;
    },
  });

  assert.equal(res.status, 409);
  assert.deepEqual(res.body, {
    error: 'Your Lalao profile mapping is incomplete. Contact support.',
  });
});

test('5. Conflicting identity mapping fails closed with 409 and unverified email requires verification', async () => {
  const conflictPrincipal = makePlaysolePrincipal({ subject: 'ps_conflict_7' });
  const conflictRes = await resolvePlaysoleLoginOperation(conflictPrincipal, null, {
    async ensureUserForIdentity() {
      return {
        data: null,
        error: {
          code: '23505',
          message: 'Explicit and legacy account mappings disagree. Contact support for account recovery.',
        },
      };
    },
    async findUserById() {
      return null;
    },
  });

  assert.equal(conflictRes.status, 409);
  assert.deepEqual(conflictRes.body, {
    error: 'This sign-in identity has a conflicting account mapping. Contact support.',
  });

  const unverifiedPrincipal = makePlaysolePrincipal({ emailVerified: false });
  assert.equal(isUnmappedProvisioningAllowed(true, 'resolvePlaysoleLogin', unverifiedPrincipal), true);
  assert.equal(isUnmappedProvisioningAllowed(true, 'createUserRecord', unverifiedPrincipal), false);

  let rpcCalled = false;
  const unverifiedRes = await resolvePlaysoleLoginOperation(unverifiedPrincipal, null, {
    async ensureUserForIdentity() {
      rpcCalled = true;
      return { data: 'usr_should_not_create', error: null };
    },
    async findUserById() {
      return null;
    },
  });

  assert.equal(rpcCalled, false);
  assert.equal(unverifiedRes.status, 200);
  assert.deepEqual(unverifiedRes.body, { status: 'email_verification_required' });
});

test('6. Firebase account preservation: email collision returns link_required and Firebase auth rules remain intact', async () => {
  const firebasePrincipal = makeFirebasePrincipal();
  assert.equal(isUnmappedProvisioningAllowed(true, 'createUserRecord', firebasePrincipal), true);
  assert.equal(isUnmappedProvisioningAllowed(true, 'resolvePlaysoleLogin', firebasePrincipal), false);

  const wrongProviderRes = await resolvePlaysoleLoginOperation(firebasePrincipal, null, {
    async ensureUserForIdentity() {
      return { data: null, error: null };
    },
    async findUserById() {
      return null;
    },
  });
  assert.equal(wrongProviderRes.status, 403);

  const playsoleSameEmail = makePlaysolePrincipal({ email: 'firebase@example.com' });
  const linkReqRes = await resolvePlaysoleLoginOperation(playsoleSameEmail, null, {
    async ensureUserForIdentity() {
      return {
        data: null,
        error: {
          code: '23505',
          message: 'A Lalao account may already use this email. Sign in to that account first, then link this sign-in method from Security & Authentication.',
        },
      };
    },
    async findUserById() {
      return null;
    },
  });

  assert.equal(linkReqRes.status, 200);
  assert.deepEqual(linkReqRes.body, { status: 'link_required' });
});
