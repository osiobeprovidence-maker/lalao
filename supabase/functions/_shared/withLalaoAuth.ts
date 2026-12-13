import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { resolveCurrentUser, type CurrentUserRepository } from './currentUser.ts';
import { isUnmappedProvisioningAllowed } from './playsoleLoginResolution.ts';
import {
  getRuntimeSessionResetPolicy,
  isPrincipalSessionResetRequired,
  SESSION_RESET_ERROR_CODE,
  SESSION_RESET_ERROR_MESSAGE,
} from './sessionResetPolicy.ts';
import { verifyLalaoJwt, type VerifiedLalaoPrincipal } from './verifyLalaoJwt.ts';

type AdminClient = ReturnType<typeof createClient>;
export type LalaoAuthContext = {
  supabaseAdmin: AdminClient;
  principal: VerifiedLalaoPrincipal;
  currentUser: Record<string, unknown> | null;
};
type Handler = (request: Request, context: LalaoAuthContext) => Promise<Response>;

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
};

function responseWithCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function unauthorized(): Response {
  return Response.json({ error: 'Unauthorized.' }, { status: 401, headers: CORS_HEADERS });
}

function bearerFrom(request: Request): string | null {
  const value = request.headers.get('authorization');
  if (!value || value.includes(',') || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(value)) return null;
  return value.slice(7);
}

async function requestedOperation(request: Request): Promise<string | null> {
  if (request.method !== 'POST') return null;
  try {
    const body: unknown = await request.clone().json();
    return body && typeof body === 'object' && !Array.isArray(body)
      && typeof (body as { operation?: unknown }).operation === 'string'
      ? (body as { operation: string }).operation : null;
  } catch { return null; }
}

function createServiceClient(): AdminClient {
  const env = (globalThis as typeof globalThis & { Deno: { env: { get(name: string): string | undefined } } }).Deno.env;
  const url = env.get('SUPABASE_URL');
  const key = env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Supabase server configuration is unavailable.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export function withLalaoAuth(
  handler: Handler,
  options: { allowUnmappedProvisioning?: boolean } = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    const token = bearerFrom(request);
    if (!token) return unauthorized();

    let principal: VerifiedLalaoPrincipal;
    try { principal = await verifyLalaoJwt(token); }
    catch { return unauthorized(); }

    const sessionPolicy = getRuntimeSessionResetPolicy();
    if (isPrincipalSessionResetRequired(principal, sessionPolicy)) {
      return responseWithCors(
        Response.json(
          {
            error: SESSION_RESET_ERROR_MESSAGE,
            code: SESSION_RESET_ERROR_CODE,
            sessionGeneration: sessionPolicy.sessionGeneration,
          },
          { status: 401 },
        ),
      );
    }

    // Privileged database capability is created only after cryptographic verification.
    let admin: AdminClient;
    try { admin = createServiceClient(); }
    catch { return responseWithCors(Response.json({ error: 'Authentication service is unavailable.' }, { status: 503 })); }

    const repository: CurrentUserRepository = {
      async findLinkedUserIds(issuer, subject) {
        const { data, error } = await admin.from('authIdentities').select('userId').eq('issuer', issuer).eq('subject', subject).limit(2);
        if (error) throw error;
        return (data ?? []).map((row) => typeof row.userId === 'string' ? row.userId : '');
      },
      async findLegacyUserIds(tokenIdentifier) {
        const { data, error } = await admin.from('users').select('_id').eq('tokenIdentifier', tokenIdentifier).limit(2);
        if (error) throw error;
        return (data ?? []).map((row) => typeof row._id === 'string' ? row._id : '');
      },
      async findUserById(userId) {
        const { data, error } = await admin.from('users').select('*').eq('_id', userId).maybeSingle();
        if (error) throw error;
        return data;
      },
    };

    try {
      const identity = await resolveCurrentUser(principal, repository);
      if (identity.status !== 200) return responseWithCors(Response.json(identity.body, { status: identity.status }));
      let currentUser = identity.body && '_id' in identity.body && typeof identity.body._id === 'string'
        ? identity.body : null;
      if (!currentUser && principal.provider === 'firebase') {
        const { data: ensuredUserId, error: ensureError } = await admin.rpc('ensure_lalao_user_for_identity', {
          p_issuer: principal.issuer,
          p_subject: principal.subject,
          p_email: principal.email ?? null,
          p_email_verified: Boolean(principal.emailVerified),
          p_name: principal.name ?? null,
          p_avatar_url: principal.picture ?? null,
          p_method: 'firebase',
        });
        if (!ensureError && typeof ensuredUserId === 'string' && ensuredUserId) {
          currentUser = await repository.findUserById(ensuredUserId);
        } else if (ensureError && principal.issuer.startsWith('https://securetoken.google.com/')) {
          // Staging/preview Firebase projects (e.g. uselalaoapp-preview-c2ead) are not in the
          // production-hardcoded RPC issuer check. Link by verified email or provision idempotently.
          const normalizedEmail = typeof principal.email === 'string' ? principal.email.trim().toLowerCase() : '';
          let targetUserId: string | null = null;

          if (normalizedEmail && principal.emailVerified) {
            const { data: emailMatch } = await admin
              .from('users')
              .select('_id')
              .ilike('email', normalizedEmail)
              .limit(1)
              .maybeSingle();
            if (emailMatch && typeof emailMatch._id === 'string') {
              targetUserId = emailMatch._id;
            }
          }

          const now = Date.now();
          if (!targetUserId) {
            const newId = crypto.randomUUID();
            const rawName = (principal.name || normalizedEmail.split('@')[0] || 'Lalao Member').trim();
            const baseUsername = rawName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'lalao';
            const username = `${baseUsername}_${newId.slice(0, 6)}`;
            const { error: insertUserErr } = await admin.from('users').insert({
              _id: newId,
              tokenIdentifier: `${principal.issuer}|${principal.subject}`,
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
            }
          }

          if (targetUserId) {
            await admin.from('authIdentities').insert({
              _id: crypto.randomUUID(),
              userId: targetUserId,
              provider: 'firebase',
              issuer: principal.issuer,
              subject: principal.subject,
              email: normalizedEmail || null,
              emailVerified: Boolean(principal.emailVerified),
              createdAt: now,
              updatedAt: now,
            });
            currentUser = await repository.findUserById(targetUserId);
          }
        }
      }
      if (!currentUser) {
        const operation = await requestedOperation(request);
        const mayProvisionVerifiedIdentity = isUnmappedProvisioningAllowed(
          options.allowUnmappedProvisioning,
          operation,
          principal,
        );
        if (!mayProvisionVerifiedIdentity) {
          return responseWithCors(Response.json({ error: 'Lalao profile not found.' }, { status: 404 }));
        }
      }
      return responseWithCors(await handler(request, { supabaseAdmin: admin, principal, currentUser }));
    } catch {
      return responseWithCors(Response.json({ error: 'Could not authenticate your Lalao account. Please try again.' }, { status: 500 }));
    }
  };
}
