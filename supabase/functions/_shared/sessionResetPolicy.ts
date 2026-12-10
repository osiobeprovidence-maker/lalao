export type SessionResetPolicy = {
  /**
   * Unix timestamp in seconds. Any verified identity whose authentication time
   * (Firebase `auth_time`, Playsole `auth_time ?? iat`) is strictly older than
   * this cutoff is rejected with HTTP 401 (`SESSION_RESET_REQUIRED`).
   * A value of 0 disables global session reset enforcement.
   */
  resetAfterEpochSeconds: number;
  sessionGeneration: string;
};

export type SessionResetPrincipal = {
  provider: 'firebase' | 'playsole';
  issuedAt: number;
  authTime?: number | null;
};

export const SESSION_RESET_ERROR_CODE = 'SESSION_RESET_REQUIRED' as const;
export const SESSION_RESET_ERROR_MESSAGE = 'Your session has expired. Please sign in again.' as const;

export function parseSessionResetPolicy(
  rawResetAfter: string | undefined | null,
  rawGeneration?: string | undefined | null,
): SessionResetPolicy {
  const trimmed = typeof rawResetAfter === 'string' ? rawResetAfter.trim() : '';
  const parsed = trimmed ? Number(trimmed) : 0;
  const resetAfterEpochSeconds = Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : 0;
  const generation = typeof rawGeneration === 'string' && rawGeneration.trim()
    ? rawGeneration.trim()
    : (resetAfterEpochSeconds > 0 ? String(resetAfterEpochSeconds) : '1');
  return {
    resetAfterEpochSeconds,
    sessionGeneration: generation,
  };
}

export function getRuntimeSessionResetPolicy(): SessionResetPolicy {
  const denoEnv = (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno?.env;
  return parseSessionResetPolicy(
    denoEnv?.get('LALAO_SESSION_RESET_AFTER'),
    denoEnv?.get('LALAO_SESSION_GENERATION'),
  );
}

export function isPrincipalSessionResetRequired(
  principal: SessionResetPrincipal,
  policy: SessionResetPolicy,
): boolean {
  if (!policy || policy.resetAfterEpochSeconds <= 0) return false;
  const authTimestamp =
    typeof principal.authTime === 'number' && Number.isFinite(principal.authTime)
      ? principal.authTime
      : principal.issuedAt;
  if (typeof authTimestamp !== 'number' || !Number.isFinite(authTimestamp)) {
    return true;
  }
  return authTimestamp < policy.resetAfterEpochSeconds;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function computePlaysoleProofBytes(
  subject: string,
  sessionGeneration: string,
  secret: string,
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const message = `playsole-session-proof:v1:${sessionGeneration}:${subject}`;
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

/**
 * Create a server-only HMAC-SHA256 proof binding a Playsole subject to the
 * active global session generation. Never expose the secret to clients.
 */
export async function createPlaysoleSessionProof(
  subject: string,
  sessionGeneration: string,
  secret: string,
): Promise<string> {
  if (!subject || !sessionGeneration || !secret) {
    throw new Error('Missing Playsole session proof parameters.');
  }
  const bytes = await computePlaysoleProofBytes(subject, sessionGeneration, secret);
  return `v1.${bytesToBase64Url(bytes)}`;
}

/**
 * Constant-time verification of a Playsole session proof against the expected
 * subject, active session generation, and server-only secret.
 */
export async function verifyPlaysoleSessionProof(
  proof: unknown,
  subject: string,
  sessionGeneration: string,
  secret: string,
): Promise<boolean> {
  if (typeof proof !== 'string' || !proof.startsWith('v1.') || !subject || !sessionGeneration || !secret) {
    return false;
  }
  const expected = await createPlaysoleSessionProof(subject, sessionGeneration, secret);
  if (proof.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < proof.length; i += 1) {
    diff |= proof.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}
