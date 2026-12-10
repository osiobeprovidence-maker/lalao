import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  consumePlaysolePkceBundle,
  storePlaysolePkceBundle,
} from '../lib/playsoleAuth.ts';

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

test('1. Playsole PKCE bundle is consumed single-use from sessionStorage and cleared from both stores', () => {
  const ss = makeStorage();
  const ls = makeStorage();
  (globalThis as any).sessionStorage = ss;
  (globalThis as any).localStorage = ls;

  const now = 1_796_000_000_000;
  storePlaysolePkceBundle({ verifier: 'v1', state: 's1', nonce: 'n1' }, now);
  const first = consumePlaysolePkceBundle(now + 1000);
  assert.deepEqual(first, { verifier: 'v1', expectedState: 's1', expectedNonce: 'n1' });

  // Second consumption must return nulls (single-use)
  const second = consumePlaysolePkceBundle(now + 2000);
  assert.deepEqual(second, { verifier: null, expectedState: null, expectedNonce: null });
});

test('2. Playsole PKCE bundle recovers via localStorage fallback when PWA clears sessionStorage', () => {
  const ss = makeStorage();
  const ls = makeStorage();
  (globalThis as any).sessionStorage = ss;
  (globalThis as any).localStorage = ls;

  const now = 1_796_000_000_000;
  storePlaysolePkceBundle({ verifier: 'v2', state: 's2', nonce: 'n2' }, now);
  // Simulate iOS/Android PWA cross-origin redirect resetting sessionStorage
  ss.clear();

  const recovered = consumePlaysolePkceBundle(now + 5000);
  assert.deepEqual(recovered, { verifier: 'v2', expectedState: 's2', expectedNonce: 'n2' });
  // Must be deleted after single use
  assert.deepEqual(consumePlaysolePkceBundle(now + 6000), { verifier: null, expectedState: null, expectedNonce: null });
});

test('3. Expired Playsole PKCE fallback (>10 min) is rejected', () => {
  const ss = makeStorage();
  const ls = makeStorage();
  (globalThis as any).sessionStorage = ss;
  (globalThis as any).localStorage = ls;

  const now = 1_796_000_000_000;
  storePlaysolePkceBundle({ verifier: 'v3', state: 's3', nonce: 'n3' }, now);
  ss.clear();

  const expired = consumePlaysolePkceBundle(now + 11 * 60 * 1000);
  assert.deepEqual(expired, { verifier: null, expectedState: null, expectedNonce: null });
});

test('4. LoginPage implements Google signInWithRedirect + getRedirectResult with single-flight guard and popup fallback', () => {
  const src = readFileSync(resolve('src/pages/auth/LoginPage.tsx'), 'utf8');
  assert.ok(src.includes('signInWithRedirect'), 'LoginPage must import and use signInWithRedirect');
  assert.ok(src.includes('getRedirectResult'), 'LoginPage must handle getRedirectResult on mount');
  assert.ok(src.includes('redirectHandledRef'), 'LoginPage must prevent duplicate redirect processing');
  assert.ok(src.includes("code === 'auth/popup-blocked'"), 'LoginPage must fall back to redirect when popup is blocked');
});
