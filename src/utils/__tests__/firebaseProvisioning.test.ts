import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRODUCTION_FIREBASE_ISSUER,
  provisionVerifiedFirebaseUser,
  type FirebaseProvisioningDeps,
} from '../../../supabase/functions/_shared/firebaseProvisioning';

const STAGING_ISSUER = 'https://securetoken.google.com/uselalaoapp-preview-c2ead';

function createMockDb(initialUsers: Array<Record<string, unknown>> = []) {
  const users = new Map<string, Record<string, unknown>>();
  const tokenIndex = new Map<string, string>();
  const authIdentities = new Map<string, string>(); // `${issuer}|${subject}` -> userId

  for (const u of initialUsers) {
    users.set(String(u._id), u);
    if (typeof u.tokenIdentifier === 'string') {
      tokenIndex.set(u.tokenIdentifier, String(u._id));
    }
  }

  let seq = 1;
  const makeDeps = (
    ensureUserRpc: FirebaseProvisioningDeps['ensureUserRpc'],
  ): FirebaseProvisioningDeps => ({
    ensureUserRpc,
    async findLinkedUserIds(issuer, subject) {
      const uid = authIdentities.get(`${issuer}|${subject}`);
      return uid ? [uid] : [];
    },
    async findLegacyUserIds(tokenIdentifier) {
      const uid = tokenIndex.get(tokenIdentifier);
      return uid ? [uid] : [];
    },
    async findUserIdByVerifiedEmail(normalizedEmail) {
      for (const u of users.values()) {
        if (typeof u.email === 'string' && u.email.toLowerCase() === normalizedEmail) {
          return String(u._id);
        }
      }
      return null;
    },
    async insertUser(row) {
      const ti = String(row.tokenIdentifier || '');
      if (tokenIndex.has(ti)) {
        return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
      }
      users.set(String(row._id), row);
      tokenIndex.set(ti, String(row._id));
      return { error: null };
    },
    async insertAuthIdentity(row) {
      const key = `${row.issuer}|${row.subject}`;
      if (authIdentities.has(key)) {
        return { error: { code: '23505', message: 'duplicate identity' } };
      }
      authIdentities.set(key, String(row.userId));
      return { error: null };
    },
    async findUserById(userId) {
      return users.get(userId) ?? null;
    },
    generateId: () => `gen_id_${seq++}`,
    now: () => 1700000000000,
  });

  return { users, authIdentities, makeDeps };
}

test('1. Production issuer + RPC success uses RPC path only', async () => {
  const db = createMockDb([{ _id: 'prod_u1', email: 'a@lalao.app' }]);
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: PRODUCTION_FIREBASE_ISSUER, subject: 'sub_1', email: 'a@lalao.app', emailVerified: true },
    db.makeDeps(async () => ({ data: 'prod_u1', error: null })),
  );
  assert.equal(res?._id, 'prod_u1');
  assert.equal(db.users.size, 1);
});

test('2. Production issuer + RPC error 22023 NEVER enters staging fallback', async () => {
  const db = createMockDb();
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: PRODUCTION_FIREBASE_ISSUER, subject: 'sub_2', email: 'b@lalao.app', emailVerified: true },
    db.makeDeps(async () => ({ data: null, error: { code: '22023', message: 'Unsupported' } })),
  );
  assert.equal(res, null);
  assert.equal(db.users.size, 0);
});

test('3. Production issuer + other RPC error returns null without fallback', async () => {
  const db = createMockDb();
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: PRODUCTION_FIREBASE_ISSUER, subject: 'sub_3', email: 'c@lalao.app', emailVerified: true },
    db.makeDeps(async () => ({ data: null, error: { code: '50000', message: 'db error' } })),
  );
  assert.equal(res, null);
  assert.equal(db.users.size, 0);
});

test('4. Staging issuer + RPC error 22023 provisions profile cleanly', async () => {
  const db = createMockDb();
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: STAGING_ISSUER, subject: 'stg_4', email: 'new@lalao.app', emailVerified: true, name: 'Ada' },
    db.makeDeps(async () => ({ data: null, error: { code: '22023' } })),
  );
  assert.ok(res?._id);
  assert.equal(db.users.size, 1);
});

test('5. Staging issuer + unrelated RPC error does NOT trigger fallback', async () => {
  const db = createMockDb();
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: STAGING_ISSUER, subject: 'stg_5', email: 'e@lalao.app', emailVerified: true },
    db.makeDeps(async () => ({ data: null, error: { code: '57014', message: 'timeout' } })),
  );
  assert.equal(res, null);
  assert.equal(db.users.size, 0);
});

test('6. Two simultaneous requests for the same Firebase UID create only 1 profile', async () => {
  const db = createMockDb();
  const deps = db.makeDeps(async () => ({ data: null, error: { code: '22023' } }));
  const principal = { provider: 'firebase' as const, issuer: STAGING_ISSUER, subject: 'race_uid', email: 'race@lalao.app', emailVerified: true };

  const [r1, r2] = await Promise.all([
    provisionVerifiedFirebaseUser(principal, deps),
    provisionVerifiedFirebaseUser(principal, deps),
  ]);

  assert.ok(r1?._id);
  assert.equal(r1?._id, r2?._id);
  assert.equal(db.users.size, 1);
});

test('7. Existing verified-email account links without creating duplicate user', async () => {
  const db = createMockDb([{ _id: 'existing_u7', email: 'verified@lalao.app', name: 'Existing User' }]);
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: STAGING_ISSUER, subject: 'stg_7', email: 'verified@lalao.app', emailVerified: true },
    db.makeDeps(async () => ({ data: null, error: { code: '22023' } })),
  );
  assert.equal(res?._id, 'existing_u7');
  assert.equal(db.users.size, 1);
});

test('8. Unverified email NEVER links to existing user account', async () => {
  const db = createMockDb([{ _id: 'victim_u8', email: 'victim@lalao.app', name: 'Victim' }]);
  const res = await provisionVerifiedFirebaseUser(
    { provider: 'firebase', issuer: STAGING_ISSUER, subject: 'attacker_sub', email: 'victim@lalao.app', emailVerified: false },
    db.makeDeps(async () => ({ data: null, error: { code: '22023' } })),
  );
  assert.notEqual(res?._id, 'victim_u8');
  assert.equal(db.users.size, 2);
});

test('9. Repeated provisioning for same staging UID is idempotent (no duplicates)', async () => {
  const db = createMockDb();
  const deps = db.makeDeps(async () => ({ data: null, error: { code: '22023' } }));
  const principal = { provider: 'firebase' as const, issuer: STAGING_ISSUER, subject: 'repeat_uid', email: 'rep@lalao.app', emailVerified: true };

  const first = await provisionVerifiedFirebaseUser(principal, deps);
  const second = await provisionVerifiedFirebaseUser(principal, deps);

  assert.equal(first?._id, second?._id);
  assert.equal(db.users.size, 1);
});
