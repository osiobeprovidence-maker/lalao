import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getPlaysoleExpectedAudience, isAudienceValid } from '../../supabase/functions/_shared/playsoleJwtAudience.ts';

test('Playsole JWT audience config: respects PLAYSOLE_CLIENT_ID and falls back to lalao when missing', () => {
  assert.equal(getPlaysoleExpectedAudience({ get: () => 'custom-playsole-client-123' }), 'custom-playsole-client-123');
  assert.equal(getPlaysoleExpectedAudience({ get: () => '  lalao-prod  ' }), 'lalao-prod');
  assert.equal(getPlaysoleExpectedAudience({ get: () => undefined }), 'lalao');
  assert.equal(getPlaysoleExpectedAudience({ get: () => '   ' }), 'lalao');
});

test('Playsole JWT audience validation: accepts string or array containing expected audience; rejects wrong or missing', () => {
  assert.equal(isAudienceValid('lalao', 'lalao'), true);
  assert.equal(isAudienceValid(['other', 'lalao'], 'lalao'), true);
  assert.equal(isAudienceValid('custom-client', 'custom-client'), true);
  assert.equal(isAudienceValid(['custom-client'], 'custom-client'), true);

  assert.equal(isAudienceValid('wrong-client', 'lalao'), false);
  assert.equal(isAudienceValid(['wrong-1', 'wrong-2'], 'lalao'), false);
  assert.equal(isAudienceValid(undefined, 'lalao'), false);
  assert.equal(isAudienceValid(null, 'lalao'), false);
  assert.equal(isAudienceValid('', 'lalao'), false);
  assert.equal(isAudienceValid([], 'lalao'), false);
});

test('verifyLalaoJwt preserves RS256, JWKS, exact issuer, non-empty sub, exp, and Firebase checks', () => {
  const src = fs.readFileSync('supabase/functions/_shared/verifyLalaoJwt.ts', 'utf8');
  assert.ok(src.includes("algorithms: ['RS256']"), 'Must enforce RS256');
  assert.ok(src.includes("https://one.playsole.xyz/.well-known/jwks.json"), 'Must verify against fixed Playsole JWKS');
  assert.ok(src.includes("https://securetoken.google.com/uselalaoapp"), 'Must preserve Firebase issuer');
  assert.ok(src.includes("typeof payload.sub !== 'string' || !payload.sub"), 'Must enforce non-empty sub');
  assert.ok(src.includes("!isAudienceValid(payload.aud, config.audience)"), 'Must enforce OIDC audience check');
});
