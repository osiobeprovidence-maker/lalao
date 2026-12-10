import { parseProvisioningClaims } from './currentUser.ts';
import type { VerifiedLalaoPrincipal } from './verifyLalaoJwt.ts';

export type PlaysoleProvisioningRpcResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
};

export type PlaysoleLoginResolutionDeps = {
  ensureUserForIdentity: (params: {
    p_issuer: string;
    p_subject: string;
    p_email: string | null;
    p_email_verified: boolean;
    p_name: string | null;
    p_avatar_url: string | null;
    p_method: string;
  }) => Promise<PlaysoleProvisioningRpcResult>;
  findUserById: (userId: string) => Promise<Record<string, unknown> | null>;
};

export type PlaysoleLoginResolutionResponse = {
  status: number;
  body:
    | { status: 'ready'; userId: string }
    | { status: 'link_required' }
    | { status: 'email_verification_required' }
    | { error: string };
};

export function isUnmappedProvisioningAllowed(
  allowUnmappedProvisioning: boolean | undefined,
  operation: string | null,
  principal: Pick<VerifiedLalaoPrincipal, 'provider' | 'email' | 'emailVerified'>,
): boolean {
  if (allowUnmappedProvisioning !== true) return false;
  if (operation === 'resolvePlaysoleLogin') {
    return principal.provider === 'playsole';
  }
  if (operation === 'createUserRecord') {
    return (
      principal.provider === 'firebase'
      || (principal.provider === 'playsole' && (!principal.email || principal.emailVerified))
    );
  }
  return false;
}

export async function resolvePlaysoleLoginOperation(
  principal: VerifiedLalaoPrincipal,
  currentUser: Record<string, unknown> | null,
  deps: PlaysoleLoginResolutionDeps,
): Promise<PlaysoleLoginResolutionResponse> {
  if (principal.provider !== 'playsole') {
    return { status: 403, body: { error: 'Playsole authentication is required.' } };
  }

  if (currentUser && typeof currentUser._id === 'string' && currentUser._id.trim()) {
    return { status: 200, body: { status: 'ready', userId: currentUser._id } };
  }

  if (principal.email && !principal.emailVerified) {
    return { status: 200, body: { status: 'email_verification_required' } };
  }

  const provisioning = parseProvisioningClaims(principal);
  const { data: userId, error } = await deps.ensureUserForIdentity({
    p_issuer: provisioning.issuer,
    p_subject: provisioning.subject,
    p_email: provisioning.email,
    p_email_verified: provisioning.emailVerified,
    p_name: provisioning.name,
    p_avatar_url: provisioning.avatarUrl,
    p_method: provisioning.method,
  });

  if (error || typeof userId !== 'string' || !userId.trim()) {
    const message = typeof error?.message === 'string' ? error.message : '';
    if (error?.code === '23505' && message.includes('A Lalao account may already use this email')) {
      return { status: 200, body: { status: 'link_required' } };
    }
    if (error?.code === '23505') {
      return {
        status: 409,
        body: { error: 'This sign-in identity has a conflicting account mapping. Contact support.' },
      };
    }
    return {
      status: 500,
      body: { error: 'Could not prepare your Lalao profile. Please try again.' },
    };
  }

  const verifiedUser = await deps.findUserById(userId);
  if (!verifiedUser || typeof verifiedUser._id !== 'string' || !verifiedUser._id.trim()) {
    return {
      status: 409,
      body: { error: 'Your Lalao profile mapping is incomplete. Contact support.' },
    };
  }

  return { status: 200, body: { status: 'ready', userId: verifiedUser._id } };
}
