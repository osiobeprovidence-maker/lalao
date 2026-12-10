import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('Phase 4E-FIX1: supabase.ts attaches explicit Authorization Bearer header when accessToken is provided', () => {
  const src = fs.readFileSync('src/lib/supabase.ts', 'utf8');
  assert.ok(src.includes('options?: { accessToken?: string | null }'), 'invokeSupabaseFunction must accept optional accessToken');
  assert.ok(src.includes('Authorization: `Bearer ${trimmedToken}`'), 'Must attach Authorization Bearer header directly');
  assert.ok(src.includes("invokeSupabaseFunction<string>('app-user', { operation: 'createUserRecord' }, options)"), 'ensureCurrentUserRecord must forward accessToken');
});

test('Phase 4E-FIX1: LoginPage and SignUpPage pass fresh Firebase ID token directly to provisioning (email/password + Google)', () => {
  for (const file of ['src/pages/auth/LoginPage.tsx', 'src/pages/auth/SignUpPage.tsx']) {
    const src = fs.readFileSync(file, 'utf8');
    const tokenCaptures = src.match(/const freshIdToken = await (readyUser|credential\.user)\.getIdToken\(true\)/g) ?? [];
    assert.equal(tokenCaptures.length, 2, `${file} must capture freshIdToken for both email/password and Google flows`);
    const tokenForwards = src.match(/\{ accessToken: freshIdToken \}/g) ?? [];
    assert.equal(tokenForwards.length, 2, `${file} must pass { accessToken: freshIdToken } in both flows`);
    assert.equal(src.includes('while (attempts < 15)'), false, `${file} must use small bounded retry count (max 3), not 15`);
  }
});
