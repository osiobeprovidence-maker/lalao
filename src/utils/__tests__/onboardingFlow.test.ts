import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');

test('1. App.tsx automatically routes new users with incomplete onboardingStep to /onboarding/*', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  assert.ok(src.includes("if (!step || step === 'complete') return;"), 'Completed/legacy users must not be redirected');
  assert.ok(src.includes("welcome: '/onboarding/welcome'"), 'Must map welcome step');
  assert.ok(src.includes("recommendations: '/onboarding/recommendations'"), 'Must map recommendations step');
  assert.ok(src.includes("navigate(target, { replace: true })"), 'Must redirect incomplete new users to onboarding');
});

test('2. OnboardingGuard requires authentication and redirects completed users to /app', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/pages/onboarding/OnboardingGuard.tsx'), 'utf8');
  assert.ok(src.includes('if (!isAuthenticated) {'), 'Must require authentication for onboarding routes');
  assert.ok(src.includes("currentUser?.onboardingStep === 'complete'"), 'Must redirect completed users to /app');
});
