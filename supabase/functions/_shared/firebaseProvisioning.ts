import type { VerifiedLalaoPrincipal } from './verifyLalaoJwt.ts';

export const PRODUCTION_FIREBASE_ISSUER = 'https://securetoken.google.com/uselalaoapp';

export interface FirebaseProvisioningDeps {
  ensureUserRpc: (params: {
    p_issuer: string;
    p_subject: string;
    p_email: string | null;
    p_email_verified: boolean;
    p_name: string | null;
    p_avatar_url: string | null;
    p_method: string;
  }) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  findLinkedUserIds: (issuer: string, subject: string) => Promise<string[]>;
  findLegacyUserIds: (tokenIdentifier: string) => Promise<string[]>;
  findUserIdByVerifiedEmail: (normalizedEmail: string) => Promise<string | null>;
  insertUser: (row: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
  insertAuthIdentity: (row: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>;
  findUserById: (userId: string) => Promise<Record<string, unknown> | null>;
  generateId?: () => string;
  now?: () => number;
}

/**
 * Hardened, idempotent Firebase profile provisioning:
 * - Production (`uselalaoapp`) ALWAYS uses `ensure_lalao_user_for_identity` and NEVER enters the staging fallback.
 * - Staging fallback runs ONLY when `ensureError.code === '22023'` AND `principal.issuer !== PRODUCTION_FIREBASE_ISSUER`.
 * - Links existing accounts ONLY when `principal.emailVerified === true`.
 * - Handles concurrent first-login races (`23505` unique conflict) by re-reading the winning identity/user row.
 */
export async function provisionVerifiedFirebaseUser(
  principal: Pick<VerifiedLalaoPrincipal, 'provider' | 'issuer' | 'subject' | 'email' | 'emailVerified' | 'name' | 'picture'>,
  deps: FirebaseProvisioningDeps,
): Promise<Record<string, unknown> | null> {
  if (principal.provider !== 'firebase') return null;

  const { data: ensuredUserId, error: ensureError } = await deps.ensureUserRpc({
    p_issuer: principal.issuer,
    p_subject: principal.subject,
    p_email: principal.email ?? null,
    p_email_verified: Boolean(principal.emailVerified),
    p_name: principal.name ?? null,
    p_avatar_url: principal.picture ?? null,
    p_method: 'firebase',
  });

  if (!ensureError && typeof ensuredUserId === 'string' && ensuredUserId) {
    return deps.findUserById(ensuredUserId);
  }

  // FIX 1: Strict production issuer protection — production NEVER enters staging fallback,
  // and non-22023 RPC errors never silently trigger fallback.
  const isAllowedStagingFallback =
    ensureError?.code === '22023'
    && principal.issuer !== PRODUCTION_FIREBASE_ISSUER
    && principal.issuer.startsWith('https://securetoken.google.com/');

  if (!isAllowedStagingFallback) {
    return null;
  }

  const tokenIdentifier = `${principal.issuer}|${principal.subject}`;
  const normalizedEmail = typeof principal.email === 'string' ? principal.email.trim().toLowerCase() : '';
  const generateId = deps.generateId ?? (() => crypto.randomUUID());
  const now = (deps.now ?? Date.now)();

  // FIX 2: Recheck existing mappings first to prevent duplicate creation under concurrency
  const existingLinked = await deps.findLinkedUserIds(principal.issuer, principal.subject);
  if (existingLinked.length > 0 && existingLinked[0]) {
    return deps.findUserById(existingLinked[0]);
  }
  const existingLegacy = await deps.findLegacyUserIds(tokenIdentifier);
  if (existingLegacy.length > 0 && existingLegacy[0]) {
    return deps.findUserById(existingLegacy[0]);
  }

  let targetUserId: string | null = null;
  if (normalizedEmail && principal.emailVerified === true) {
    targetUserId = await deps.findUserIdByVerifiedEmail(normalizedEmail);
  }

  if (!targetUserId) {
    const newId = generateId();
    const rawName = (principal.name || normalizedEmail.split('@')[0] || 'Lalao Member').trim();
    const baseUsername = rawName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'lalao';
    const username = `${baseUsername}_${newId.slice(0, 6)}`;

    const { error: insertUserErr } = await deps.insertUser({
      _id: newId,
      tokenIdentifier,
      name: rawName,
      username,
      email: normalizedEmail || null,
      avatarUrl: principal.picture ?? null,
      userType: 'person',
      followersCount: 0,
      followingCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    if (!insertUserErr) {
      targetUserId = newId;
    } else if (insertUserErr.code === '23505') {
      // Concurrent first-login winner already created the user row — retrieve it atomically
      const racedLinked = await deps.findLinkedUserIds(principal.issuer, principal.subject);
      if (racedLinked.length > 0 && racedLinked[0]) {
        return deps.findUserById(racedLinked[0]);
      }
      const racedLegacy = await deps.findLegacyUserIds(tokenIdentifier);
      if (racedLegacy.length > 0 && racedLegacy[0]) {
        targetUserId = racedLegacy[0];
      }
    }
  }

  if (!targetUserId) return null;

  const { error: linkErr } = await deps.insertAuthIdentity({
    _id: generateId(),
    userId: targetUserId,
    provider: 'firebase',
    issuer: principal.issuer,
    subject: principal.subject,
    email: normalizedEmail || null,
    emailVerified: Boolean(principal.emailVerified),
    createdAt: now,
    updatedAt: now,
  });

  if (linkErr && linkErr.code === '23505') {
    const racedLinked = await deps.findLinkedUserIds(principal.issuer, principal.subject);
    if (racedLinked.length > 0 && racedLinked[0]) {
      return deps.findUserById(racedLinked[0]);
    }
  }

  return deps.findUserById(targetUserId);
}
