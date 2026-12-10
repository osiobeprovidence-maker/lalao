export function getPlaysoleExpectedAudience(
  envOverride?: { get(name: string): string | undefined },
): string {
  const env = envOverride ?? (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno?.env;
  return env?.get('PLAYSOLE_CLIENT_ID')?.trim() || 'lalao';
}

export function isAudienceValid(aud: unknown, expectedAudience: string): boolean {
  if (!expectedAudience) return false;
  if (typeof aud === 'string') return aud === expectedAudience;
  if (Array.isArray(aud)) return aud.includes(expectedAudience);
  return false;
}
