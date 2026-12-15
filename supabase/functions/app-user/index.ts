import { withLalaoAuth, type LalaoAuthContext } from '../_shared/withLalaoAuth.ts';
import { FIREBASE_ISSUER, parseProvisioningClaims } from '../_shared/currentUser.ts';
import { projectPublicUserProfile, publicUserProfileSelect } from '../_shared/publicUserProfile.ts';
import { handlePublicPlaysoleAuth, PUBLIC_CORS_HEADERS } from '../_shared/playsoleOAuth.ts';
import { resolvePlaysoleLoginOperation } from '../_shared/playsoleLoginResolution.ts';
import { ADMIN_USER_OPERATIONS, handleAdminUserOperation } from '../_shared/adminUserHandlers.ts';

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

type CloudinaryConfig = { cloudName: string; apiKey: string; apiSecret: string };
type CloudinaryCleanupJob = { id: number; cloudinary_public_id: string; attempts: number };

function getCloudinaryConfig(): CloudinaryConfig | null {
  const env = (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno?.env;
  const cloudName = env?.get('CLOUDINARY_CLOUD_NAME');
  const apiKey = env?.get('CLOUDINARY_API_KEY');
  const apiSecret = env?.get('CLOUDINARY_API_SECRET');
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

async function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): Promise<string> {
  const value = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&') + apiSecret;
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isOwnedCloudinaryAvatarUrl(url: string, cloudName: string, publicId: string): boolean {
  try {
    const parsed = new URL(url);
    const uploadPrefix = `/${cloudName}/image/upload/`;
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com' || !parsed.pathname.startsWith(uploadPrefix)) {
      return false;
    }
    const path = parsed.pathname.slice(uploadPrefix.length).split('/').filter(Boolean);
    if (/^v\d+$/.test(path[0] ?? '')) path.shift();
    const urlPublicId = path.join('/').replace(/\.[^/.]+$/, '');
    return urlPublicId === publicId;
  } catch {
    return false;
  }
}

async function processAvatarCleanup(
  admin: LalaoAuthContext['supabaseAdmin'],
  userId: string,
): Promise<boolean> {
  const { data: jobs, error: queryError } = await admin
    .from('lalao_avatar_cleanup_jobs')
    .select('id, cloudinary_public_id, attempts')
    .eq('user_id', userId)
    .is('completed_at', null)
    .order('created_at', { ascending: true })
    .limit(3);
  if (queryError) return true;
  if (!jobs?.length) return false;

  const config = getCloudinaryConfig();
  let pending = false;
  for (const job of jobs as CloudinaryCleanupJob[]) {
    let deleted = false;
    let lastError = 'cloudinary_delete_failed';
    if (!config) {
      lastError = 'cloudinary_server_configuration_missing';
    } else {
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = await signCloudinaryParams(
        { public_id: job.cloudinary_public_id, timestamp },
        config.apiSecret,
      );
      const body = new URLSearchParams({
        public_id: job.cloudinary_public_id,
        api_key: config.apiKey,
        timestamp: String(timestamp),
        signature,
      });
      try {
        const response = await fetch(
          `https://api.cloudinary.com/v1_1/${config.cloudName}/image/destroy`,
          { method: 'POST', body, signal: AbortSignal.timeout(8_000) },
        );
        if (response.ok) {
          const result: unknown = await response.json();
          deleted = Boolean(
            result &&
            typeof result === 'object' &&
            'result' in result &&
            ((result as { result?: unknown }).result === 'ok' ||
              (result as { result?: unknown }).result === 'not found')
          );
        }
      } catch {
        deleted = false;
      }
    }

    const { error: updateError } = await admin
      .from('lalao_avatar_cleanup_jobs')
      .update({
        attempts: job.attempts + 1,
        last_error: deleted ? null : lastError,
        completed_at: deleted ? new Date().toISOString() : null,
      })
      .eq('id', job.id)
      .eq('user_id', userId);
    if (!deleted || updateError) pending = true;
  }
  return pending;
}

const authenticatedFetch = withLalaoAuth(async (request, context) => {
    if (request.method !== 'POST') return jsonError('Method not allowed.', 405);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError('Invalid request.', 400);
    }
    const supportedOperations = [
      'getCurrentUser', 'createUserRecord', 'updateName', 'updateProfile', 'updatePronouns',
      'updateLocation', 'updateInterests', 'completeOnboardingStep', 'updatePhoneSetup',
      'updateUserProfile', 'createAvatarUploadSignature', 'updateNotificationPrefs', 'joinWaitlist',
      'getUserByUsername', 'updateUserPhone',
      // Auth, Email OTP, Linking & Platform settings
      'sendOtpEmail', 'verifyOtp', 'sendPasswordResetEmail', 'sendVerificationLink',
      'getMyAuthMethods', 'beginAuthLink', 'completeAuthLink',
      'getBrandingSettings', 'getFeatureFlags', 'getMyRole', 'createAdminSession', 'verifyAdminSession',
      'getUserTotalLikes', 'updateAccountMode',
      // Media uploads (Cloudinary, Mux & Cloudflare R2)
      'generateCloudinarySignature', 'createMuxDirectUpload', 'pollMuxAndUpdatePost', 'checkMuxUploadStatus', 'createR2VideoUpload',
      // Creator Hub, Verification, Rankings, Gifts & Applications
      'getCreatorTiers', 'getMyCreatorSubscription', 'getCreatorHubData', 'getCreatorRankings',
      'getCreatorPublicProfile', 'startCreatorFreeTrial', 'getMyCreatorGiftQuota',
      'giftCreatorPremiumMonth', 'updateCreatorCategory',
      'getMyProfessionalCreatorApplication', 'getMyMangaCreatorApplication',
      'applyForProfessionalCreator', 'getMangaPublisherByUsername',
      'beginBachsTierPurchase', 'attachBachsTierCheckout', 'cancelSubscription', 'sendCreatorTip',
      // Beta tester hub
      'getBetaSettings', 'getCurrentRelease', 'submitBetaFeedback',
      // Playsole login resolution (authenticated with Playsole ID token)
      'resolvePlaysoleLogin',
      ...ADMIN_USER_OPERATIONS,
    ];
    if (!body || typeof body !== 'object' || !supportedOperations.includes(String((body as { operation?: unknown }).operation))) {
      return jsonError('Unsupported user operation.', 400);
    }

    try {
      const admin = context.supabaseAdmin;
      const operationName = (body as { operation: string }).operation;
      const rawPayload = (body as { payload?: unknown }).payload;
      const safePayload = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
        ? (rawPayload as Record<string, unknown>)
        : {};
      const runtimeEnv = (globalThis as typeof globalThis & {
        Deno?: { env: { get(name: string): string | undefined } };
      }).Deno?.env;

      const adminResult = await handleAdminUserOperation({
        operation: operationName,
        payload: safePayload,
        admin,
        currentUser: context.currentUser,
      });
      if (adminResult) return adminResult;

      if (operationName === 'getBrandingSettings') {
        const { data } = await admin.from('platformSettings').select('value').eq('key', 'branding_settings').maybeSingle();
        let parsed: Record<string, unknown> = {};
        if (typeof data?.value === 'string') {
          try { parsed = JSON.parse(data.value); } catch { parsed = {}; }
        }
        return Response.json({
          appName: typeof parsed.appName === 'string' && parsed.appName ? parsed.appName : 'Lalao',
          logoUrl: typeof parsed.logoUrl === 'string' ? parsed.logoUrl : '',
          faviconUrl: typeof parsed.faviconUrl === 'string' ? parsed.faviconUrl : '',
          tagline: typeof parsed.tagline === 'string' ? parsed.tagline : '',
        });
      }

      if (operationName === 'getFeatureFlags') {
        const { data } = await admin.from('platformSettings').select('value').eq('key', 'feature_flags').maybeSingle();
        let parsed: Record<string, unknown> = {};
        if (typeof data?.value === 'string') {
          try { parsed = JSON.parse(data.value); } catch { parsed = {}; }
        }
        return Response.json({
          communityEnabled: Boolean(parsed.communityEnabled ?? false),
          ralliesEnabled: parsed.ralliesEnabled !== false,
          cyclesEnabled: parsed.cyclesEnabled !== false,
          roomyEnabled: parsed.roomyEnabled !== false,
        });
      }

      if (operationName === 'completeAuthLink') {
        const challengeToken = typeof safePayload.challenge === 'string' ? safePayload.challenge.trim() : '';
        if (!challengeToken) return jsonError('Invalid link challenge.', 400);
        const now = Date.now();
        const { data: challenge, error: chErr } = await admin
          .from('authLinkChallenges')
          .select('*')
          .eq('token', challengeToken)
          .maybeSingle();
        if (chErr || !challenge || challenge.consumedAt || Number(challenge.expiresAt) <= now) {
          return jsonError('This sign-in link challenge has expired or was already used.', 410);
        }
        const claims = parseProvisioningClaims(context.principal);
        const providerName = claims.issuer === FIREBASE_ISSUER ? 'firebase' : 'playsole';
        if (challenge.targetProvider && challenge.targetProvider !== providerName) {
          return jsonError('Sign-in provider does not match the requested link target.', 400);
        }
        const tokenIdentifier = `${claims.issuer}|${claims.subject}`;
        const { data: existingIdentity } = await admin
          .from('authIdentities')
          .select('_id,userId')
          .eq('issuer', claims.issuer)
          .eq('subject', claims.subject)
          .maybeSingle();
        if (existingIdentity && existingIdentity.userId !== challenge.userId) {
          return jsonError('This sign-in method is already linked to another Lalao account.', 409);
        }
        if (!existingIdentity) {
          const { error: insErr } = await admin.from('authIdentities').insert({
            _id: `authid_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: challenge.userId,
            provider: providerName,
            issuer: claims.issuer,
            subject: claims.subject,
            tokenIdentifier,
            email: claims.email ?? null,
            emailNormalized: claims.email ? claims.email.trim().toLowerCase() : null,
            emailVerified: Boolean(claims.emailVerified),
            createdAt: now,
          });
          if (insErr) return jsonError('Could not link this sign-in method.', 500);
        }
        await admin.from('authLinkChallenges').update({ consumedAt: now }).eq('_id', challenge._id);
        return Response.json({ linked: true, userId: challenge.userId, provider: providerName });
      }

      if ((body as { operation: string }).operation === 'createUserRecord') {
        if (context.currentUser && typeof context.currentUser._id === 'string') {
          return Response.json(context.currentUser._id);
        }
        const provisioning = parseProvisioningClaims(context.principal);
        const { data: userId, error } = await admin.rpc('ensure_lalao_user_for_identity', {
          p_issuer: provisioning.issuer,
          p_subject: provisioning.subject,
          p_email: provisioning.email,
          p_email_verified: provisioning.emailVerified,
          p_name: provisioning.name,
          p_avatar_url: provisioning.avatarUrl,
          p_method: provisioning.method,
        });
        if (error || typeof userId !== 'string') {
          if (error?.code === '23505' && error.message.includes('A Lalao account may already use this email')) {
            return jsonError('A Lalao account may already use this email. Sign in to that account first, then link this sign-in method from Security & Authentication.', 409);
          }
          return jsonError('Could not prepare your Lalao profile. Please try again.', 500);
        }
        return Response.json(userId);
      }

      if (operationName === 'resolvePlaysoleLogin') {
        const resolution = await resolvePlaysoleLoginOperation(
          context.principal,
          context.currentUser,
          {
            ensureUserForIdentity: async (params) => {
              const { data, error } = await admin.rpc('ensure_lalao_user_for_identity', params);
              return { data, error };
            },
            findUserById: async (userId) => {
              const { data, error } = await admin.from('users').select('_id').eq('_id', userId).maybeSingle();
              if (error) throw error;
              return data;
            },
          },
        );
        return Response.json(resolution.body, { status: resolution.status });
      }

      const operation = (body as { operation: string }).operation;
      const currentUser = context.currentUser;
      if (!currentUser || typeof currentUser._id !== 'string') {
        return jsonError('Lalao profile not found.', 404);
      }
      if (operation === 'getCurrentUser') return Response.json(currentUser);

      const resolveVerification = (u: Record<string, any> | null | undefined) => {
        if (!u) return { isVerified: false, verificationTier: 'none' as const };
        const rawTier = u.verificationTier;
        const tier = rawTier === 'creator_premium' ? 'creator' : rawTier;
        const status = u.verificationStatus;
        const exp = typeof u.verificationExpiresAt === 'number' ? u.verificationExpiresAt : undefined;
        const ok = Boolean(
          (tier === 'verified' || tier === 'priority' || tier === 'creator')
          && (!status || status === 'active')
          && (exp === undefined || exp === 0 || exp > Date.now()),
        );
        return { isVerified: ok, verificationTier: (ok ? tier : 'none') as 'none' | 'verified' | 'priority' | 'creator' };
      };

      const sha256Hex = async (val: string): Promise<string> => {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(val));
        return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
      };

      if (operation === 'getMyRole') {
        return Response.json(typeof currentUser.role === 'string' ? currentUser.role : 'user');
      }

      if (operation === 'createAdminSession') {
        const role = String(currentUser.role ?? 'user');
        if (!['admin', 'super_admin', 'moderator'].includes(role)) {
          return jsonError('Administrator access required.', 403);
        }
        const now = Date.now();
        const token = `admsess_${crypto.randomUUID().replaceAll('-', '')}`;
        const expiresAt = now + 8 * 60 * 60 * 1000;
        await admin.from('adminSessions').insert({
          _id: `adm_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          userId: currentUser._id,
          token,
          expiresAt,
        });
        return Response.json({ token, expiresAt, role });
      }

      if (operation === 'verifyAdminSession') {
        const token = typeof safePayload.token === 'string' ? safePayload.token.trim() : '';
        const role = String(currentUser.role ?? 'user');
        if (!['admin', 'super_admin', 'moderator'].includes(role)) {
          return Response.json({ valid: false, role: 'user' });
        }
        if (!token) return Response.json({ valid: true, role });
        const { data: sess } = await admin.from('adminSessions')
          .select('expiresAt,userId')
          .eq('token', token)
          .eq('userId', currentUser._id)
          .maybeSingle();
        const valid = Boolean(sess && Number(sess.expiresAt) > Date.now());
        return Response.json({ valid, role });
      }

      if (operation === 'getUserTotalLikes') {
        const targetId = typeof safePayload.userId === 'string' && safePayload.userId.trim()
          ? safePayload.userId.trim()
          : currentUser._id;
        const [postsRes, commentsRes] = await Promise.all([
          admin.from('posts').select('likesCount,moderationStatus').eq('authorId', targetId),
          admin.from('comments').select('likesCount,isDeleted').eq('authorId', targetId),
        ]);
        const postLikes = (postsRes.data ?? [])
          .filter((p: any) => p.moderationStatus !== 'removed')
          .reduce((sum: number, p: any) => sum + (Number(p.likesCount) || 0), 0);
        const commentLikes = (commentsRes.data ?? [])
          .filter((c: any) => !c.isDeleted)
          .reduce((sum: number, c: any) => sum + (Number(c.likesCount) || 0), 0);
        return Response.json({ totalLikes: postLikes + commentLikes });
      }

      if (operation === 'updateAccountMode') {
        const userType = typeof safePayload.userType === 'string' ? safePayload.userType : 'person';
        if (!['person', 'creator', 'business', 'organization'].includes(userType)) {
          return jsonError('Invalid account mode.', 400);
        }
        await admin.from('users').update({ userType, updatedAt: Date.now() }).eq('_id', currentUser._id);
        return Response.json({ success: true, userType });
      }

      if (operation === 'getMyAuthMethods') {
        const { data: rows, error } = await admin
          .from('authIdentities')
          .select('_id,provider,issuer,subject,email,emailVerified,createdAt')
          .eq('userId', currentUser._id)
          .order('createdAt', { ascending: true });
        if (error) return jsonError('Could not load sign-in methods.', 500);
        const methods = (rows ?? []).map((r: any) => ({
          id: r._id,
          provider: r.provider || (String(r.issuer || '').includes('playsole') ? 'playsole' : 'firebase'),
          email: r.email ?? currentUser.email ?? null,
          emailVerified: Boolean(r.emailVerified),
          createdAt: r.createdAt,
        }));
        return Response.json(methods);
      }

      if (operation === 'beginAuthLink') {
        const targetProvider = typeof safePayload.targetProvider === 'string' ? safePayload.targetProvider : '';
        if (!['firebase', 'playsole'].includes(targetProvider)) {
          return jsonError('Invalid target sign-in provider.', 400);
        }
        const now = Date.now();
        const expiresAt = now + 10 * 60 * 1000;
        const token = `link_${crypto.randomUUID().replaceAll('-', '')}`;
        const claims = parseProvisioningClaims(context.principal);
        const { error } = await admin.from('authLinkChallenges').insert({
          _id: `authchg_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          token,
          userId: currentUser._id,
          initiatingTokenIdentifier: `${claims.issuer}|${claims.subject}`,
          initiatingIssuer: claims.issuer,
          initiatingSubject: claims.subject,
          targetProvider,
          createdAt: now,
          expiresAt,
        });
        if (error) return jsonError('Could not start account linking.', 500);
        return Response.json({ challenge: token, expiresAt });
      }

      if (operation === 'completeAuthLink') {
        const challenge = typeof safePayload.challenge === 'string' ? safePayload.challenge.trim() : '';
        if (!challenge) return jsonError('Missing link challenge.', 400);
        const now = Date.now();
        const { data: chgRow, error: chgErr } = await admin
          .from('authLinkChallenges')
          .select('*')
          .eq('token', challenge)
          .maybeSingle();
        if (chgErr || !chgRow) return jsonError('Invalid or expired link challenge.', 400);
        if (chgRow.consumedAt || (chgRow.expiresAt && chgRow.expiresAt < now)) {
          return jsonError('This link challenge has expired or was already used.', 400);
        }
        const claims = parseProvisioningClaims(context.principal);
        const providerName = claims.issuer === FIREBASE_ISSUER ? 'firebase' : 'playsole';
        if (chgRow.targetProvider && chgRow.targetProvider !== providerName) {
          return jsonError('Sign-in provider does not match the link challenge.', 400);
        }
        const tokenIdentifier = `${claims.issuer}|${claims.subject}`;
        const { data: existingIdentity } = await admin
          .from('authIdentities')
          .select('_id,userId')
          .eq('tokenIdentifier', tokenIdentifier)
          .maybeSingle();
        if (existingIdentity && existingIdentity.userId !== chgRow.userId) {
          return jsonError('This sign-in method is already linked to another Lalao account.', 409);
        }
        if (!existingIdentity) {
          const { error: insertErr } = await admin.from('authIdentities').insert({
            _id: `authid_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: chgRow.userId,
            provider: providerName,
            issuer: claims.issuer,
            subject: claims.subject,
            tokenIdentifier,
            email: claims.email ?? null,
            emailVerified: Boolean(claims.emailVerified),
            createdAt: now,
          });
          if (insertErr) return jsonError('Could not link sign-in method.', 500);
        }
        await admin.from('authLinkChallenges').update({ consumedAt: now }).eq('_id', chgRow._id);
        return Response.json({ ok: true, provider: providerName });
      }

      if (operation === 'exchangeAuthCode') {
        const clientId = runtimeEnv?.get('PLAYSOLE_CLIENT_ID') || '';
        const clientSecret = runtimeEnv?.get('PLAYSOLE_CLIENT_SECRET') || '';
        if (!clientId || !clientSecret) return jsonError('Playsole OAuth is not configured.', 503);
        const code = typeof safePayload.code === 'string' ? safePayload.code : '';
        const codeVerifier = typeof safePayload.codeVerifier === 'string' ? safePayload.codeVerifier : '';
        const redirectUri = typeof safePayload.redirectUri === 'string' ? safePayload.redirectUri : '';
        if (!code || !codeVerifier || !redirectUri) return jsonError('Missing OAuth parameters.', 400);
        const bodyParams = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
          client_id: clientId,
          client_secret: clientSecret,
        });
        const tokenRes = await fetch('https://one.playsole.xyz/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: bodyParams.toString(),
        });
        if (!tokenRes.ok) return jsonError('Playsole token exchange failed.', 401);
        const tokenData = await tokenRes.json();
        const parts = String(tokenData.id_token || '').split('.');
        const idClaims = parts.length === 3 ? JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) : {};
        return Response.json({
          tokens: {
            access_token: tokenData.access_token,
            id_token: tokenData.id_token,
            refresh_token: typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : undefined,
            expires_in: typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600,
            token_type: typeof tokenData.token_type === 'string' ? tokenData.token_type : undefined,
            scope: typeof tokenData.scope === 'string' ? tokenData.scope : undefined,
          },
          userProfile: {
            sub: idClaims.sub,
            email: idClaims.email,
            email_verified: idClaims.email_verified,
            name: idClaims.name,
            picture: idClaims.picture,
          },
        });
      }

      if (operation === 'refreshPlaysoleToken') {
        const clientId = runtimeEnv?.get('PLAYSOLE_CLIENT_ID') || '';
        const clientSecret = runtimeEnv?.get('PLAYSOLE_CLIENT_SECRET') || '';
        if (!clientId || !clientSecret) return jsonError('Playsole OAuth is not configured.', 503);
        const refreshToken = typeof safePayload.refreshToken === 'string' ? safePayload.refreshToken : '';
        if (!refreshToken) return jsonError('Missing refresh token.', 400);
        const bodyParams = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
        });
        const tokenRes = await fetch('https://one.playsole.xyz/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: bodyParams.toString(),
        });
        if (!tokenRes.ok) {
          const errText = await tokenRes.text().catch(() => '');
          const isDefinitive = errText.toLowerCase().includes('invalid_grant');
          return jsonError(
            isDefinitive ? 'Playsole refresh token expired or was already used (invalid_grant).' : 'Playsole token refresh failed.',
            401,
          );
        }
        const tokenData = await tokenRes.json();
        const parts = String(tokenData.id_token || '').split('.');
        if (parts.length !== 3) return jsonError('Playsole sign-in could not be verified.', 401);
        const idClaims = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        const audiences = Array.isArray(idClaims.aud) ? idClaims.aud : [idClaims.aud];
        if (idClaims.iss !== 'https://one.playsole.xyz' || !audiences.includes(clientId) || typeof idClaims.sub !== 'string' || !idClaims.sub) {
          return jsonError('Playsole ID token validation failed.', 401);
        }
        return Response.json({
          access_token: tokenData.access_token,
          id_token: tokenData.id_token,
          refresh_token: typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : undefined,
          expires_in: typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600,
          token_type: typeof tokenData.token_type === 'string' ? tokenData.token_type : undefined,
          scope: typeof tokenData.scope === 'string' ? tokenData.scope : undefined,
        });
      }

      if (operation === 'sendOtpEmail') {
        const resendKey = runtimeEnv?.get('RESEND_API_KEY');
        if (!resendKey) return jsonError('Email verification is temporarily unavailable.', 503);
        const email = (typeof safePayload.email === 'string' && safePayload.email.trim())
          ? safePayload.email.trim().toLowerCase()
          : (typeof currentUser.email === 'string' ? currentUser.email.trim().toLowerCase() : '');
        if (!email || !email.includes('@')) return jsonError('A valid email address is required.', 400);
        const now = Date.now();
        const limitKey = `otp:${currentUser._id}`;
        const { data: recentSends } = await admin.from('emailSendLimits')
          .select('sentAt')
          .eq('key', limitKey)
          .gt('sentAt', now - 60_000)
          .limit(1);
        if (recentSends?.length) {
          return jsonError('Please wait a minute before requesting another verification code.', 429);
        }
        const otp = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
        const codeHash = await sha256Hex(`${currentUser._id}:${email}:${otp}`);
        await admin.from('emailVerificationOtps').insert({
          _id: `otp_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          userId: currentUser._id,
          email,
          codeHash,
          attempts: 0,
          createdAt: now,
          expiresAt: now + 10 * 60_000,
        });
        await admin.from('emailSendLimits').insert({
          _id: `esl_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          key: limitKey,
          sentAt: now,
        });
        const fromEmail = runtimeEnv?.get('RESEND_FROM_EMAIL') || 'Lalao <onboarding@resend.dev>';
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: fromEmail,
            to: [email],
            subject: 'Your Lalao verification code',
            html: `<p>Your Lalao verification code is <strong>${otp}</strong>. It expires in 10 minutes.</p>`,
          }),
        });
        if (!res.ok) return jsonError('Could not send verification email. Please try again.', 502);
        return Response.json({ sent: true });
      }

      if (operation === 'verifyOtp') {
        const otp = typeof safePayload.otp === 'string' ? safePayload.otp.trim() : (typeof safePayload.code === 'string' ? safePayload.code.trim() : '');
        const email = (typeof safePayload.email === 'string' && safePayload.email.trim())
          ? safePayload.email.trim().toLowerCase()
          : (typeof currentUser.email === 'string' ? currentUser.email.trim().toLowerCase() : '');
        if (!/^\d{6}$/.test(otp) || !email) return jsonError('Invalid verification code.', 400);
        const now = Date.now();
        const { data: record } = await admin.from('emailVerificationOtps')
          .select('*')
          .eq('userId', currentUser._id)
          .eq('email', email)
          .is('consumedAt', null)
          .order('createdAt', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!record || Number(record.expiresAt) <= now) {
          return Response.json({ verified: false, reason: 'Verification code expired. Request a new code.' });
        }
        if (Number(record.attempts ?? 0) >= 5) {
          return Response.json({ verified: false, reason: 'Too many invalid attempts. Request a new code.' });
        }
        const expected = await sha256Hex(`${currentUser._id}:${email}:${otp}`);
        if (expected !== record.codeHash) {
          await admin.from('emailVerificationOtps').update({ attempts: Number(record.attempts ?? 0) + 1 }).eq('_id', record._id);
          return Response.json({ verified: false, reason: 'Incorrect verification code.' });
        }
        await admin.from('emailVerificationOtps').update({ consumedAt: now }).eq('_id', record._id);
        await admin.from('users').update({ emailVerified: true, emailNormalized: email, updatedAt: now }).eq('_id', currentUser._id);
        await admin.from('authIdentities').update({ emailVerified: true, emailNormalized: email }).eq('userId', currentUser._id).eq('email', email);
        return Response.json({ verified: true });
      }

      if (operation === 'sendVerificationLink' || operation === 'sendPasswordResetEmail') {
        const resendKey = runtimeEnv?.get('RESEND_API_KEY');
        if (!resendKey) return jsonError('Email delivery is temporarily unavailable.', 503);
        const email = typeof safePayload.email === 'string' ? safePayload.email.trim().toLowerCase() : String(currentUser.email ?? '').trim().toLowerCase();
        const link = typeof safePayload.verificationLink === 'string'
          ? safePayload.verificationLink
          : (typeof safePayload.resetLink === 'string' ? safePayload.resetLink : '');
        if (!email || !link) return jsonError('Invalid email link parameters.', 400);
        let parsedLink: URL;
        try { parsedLink = new URL(link); } catch { return jsonError('Invalid link URL.', 400); }
        if (parsedLink.protocol !== 'https:' && parsedLink.hostname !== 'localhost') return jsonError('Invalid link URL.', 400);
        const fromEmail = runtimeEnv?.get('RESEND_FROM_EMAIL') || 'Lalao <onboarding@resend.dev>';
        const subject = operation === 'sendVerificationLink' ? 'Verify your Lalao email' : 'Reset your Lalao password';
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: fromEmail,
            to: [email],
            subject,
            html: `<p><a href="${parsedLink.toString()}">${subject}</a></p>`,
          }),
        });
        if (!res.ok) return jsonError('Could not deliver email. Please try again.', 502);
        return Response.json({ success: true });
      }

      if (operation === 'generateCloudinarySignature') {
        const config = getCloudinaryConfig();
        if (!config) return jsonError('Media uploads are temporarily unavailable.', 503);
        const requestedFolder = typeof safePayload.folder === 'string' && safePayload.folder.trim()
          ? safePayload.folder.trim()
          : 'posts';
        const allowedFolders = new Set([
          'posts', 'avatars', 'pages', 'products', 'ads',
          'plum-photos', 'plum-vault', 'branding', 'chatrooms',
          'messages', 'cycles', 'sounds',
        ]);
        const baseFolder = requestedFolder.split('/')[0];
        if (!allowedFolders.has(baseFolder)) return jsonError('Unsupported upload folder.', 400);
        if ((baseFolder === 'branding' || baseFolder === 'chatrooms')
          && !['admin', 'super_admin'].includes(String(currentUser.role ?? 'user'))) {
          return jsonError('Administrator permission required for this upload folder.', 403);
        }
        const timestamp = Math.floor(Date.now() / 1000);
        const signature = await signCloudinaryParams({ folder: requestedFolder, timestamp }, config.apiSecret);
        return Response.json({
          signature,
          timestamp,
          cloudName: config.cloudName,
          apiKey: config.apiKey,
          folder: requestedFolder,
        });
      }

      if (operation === 'createMuxDirectUpload') {
        const muxTokenId = runtimeEnv?.get('MUX_TOKEN_ID');
        const muxSecretKey = runtimeEnv?.get('MUX_SECRET_KEY');
        if (!muxTokenId || !muxSecretKey) return jsonError('Mux video uploads are not configured.', 503);
        const corsOrigin = typeof safePayload.corsOrigin === 'string' && safePayload.corsOrigin.startsWith('http')
          ? safePayload.corsOrigin
          : '*';
        const authHeader = `Basic ${btoa(`${muxTokenId}:${muxSecretKey}`)}`;
        const muxRes = await fetch('https://api.mux.com/video/v1/uploads', {
          method: 'POST',
          headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cors_origin: corsOrigin,
            new_asset_settings: { playback_policy: ['public'], encoding_tier: 'baseline' },
          }),
        });
        if (!muxRes.ok) return jsonError('Could not initialize video upload.', 502);
        const muxData = await muxRes.json() as { data?: { id?: string; url?: string } };
        if (!muxData?.data?.id || !muxData?.data?.url) return jsonError('Invalid Mux upload response.', 502);
        return Response.json({ uploadId: muxData.data.id, uploadUrl: muxData.data.url });
      }

      if (operation === 'pollMuxAndUpdatePost') {
        const postId = typeof safePayload.postId === 'string' ? safePayload.postId : '';
        const muxUploadId = typeof safePayload.muxUploadId === 'string' ? safePayload.muxUploadId : '';
        if (!postId || !muxUploadId) return jsonError('Invalid Mux poll parameters.', 400);
        const muxTokenId = runtimeEnv?.get('MUX_TOKEN_ID');
        const muxSecretKey = runtimeEnv?.get('MUX_SECRET_KEY');
        if (!muxTokenId || !muxSecretKey) return Response.json({ status: 'waiting' });
        const authHeader = `Basic ${btoa(`${muxTokenId}:${muxSecretKey}`)}`;
        const uploadRes = await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(muxUploadId)}`, {
          headers: { Authorization: authHeader },
        });
        if (!uploadRes.ok) return Response.json({ status: 'waiting' });
        const uploadJson = await uploadRes.json() as { data?: { asset_id?: string; status?: string; error?: { message?: string } } };
        const uploadStatus = uploadJson?.data?.status;
        if (uploadStatus === 'errored' || uploadStatus === 'cancelled' || uploadStatus === 'timed_out') {
          const errMsg = uploadJson?.data?.error?.message || `Mux upload ${uploadStatus}`;
          await admin.from('posts').update({
            mediaStatus: 'failed',
            mediaProcessingError: errMsg,
          }).eq('_id', postId).eq('authorId', currentUser._id);
          return Response.json({ status: 'errored', error: errMsg });
        }
        const assetId = uploadJson?.data?.asset_id;
        if (!assetId) return Response.json({ status: uploadStatus || 'waiting' });
        const assetRes = await fetch(`https://api.mux.com/video/v1/assets/${encodeURIComponent(assetId)}`, {
          headers: { Authorization: authHeader },
        });
        if (!assetRes.ok) return Response.json({ status: 'preparing', assetId });
        const assetJson = await assetRes.json() as {
          data?: { status?: string; playback_ids?: Array<{ id?: string }>; errors?: { messages?: string[] } };
        };
        const assetStatus = assetJson?.data?.status;
        if (assetStatus === 'errored') {
          const errMsg = assetJson?.data?.errors?.messages?.[0] || 'Mux video processing failed.';
          await admin.from('posts').update({
            muxAssetId: assetId,
            mediaStatus: 'failed',
            mediaProcessingError: errMsg,
          }).eq('_id', postId).eq('authorId', currentUser._id);
          return Response.json({ status: 'errored', assetId, error: errMsg });
        }
        const playbackId = assetJson?.data?.playback_ids?.[0]?.id;
        const ready = assetStatus === 'ready' && Boolean(playbackId);
        if (ready && playbackId) {
          await admin.from('posts').update({
            muxAssetId: assetId,
            muxPlaybackId: playbackId,
            mediaStatus: 'ready',
            mediaProcessingError: null,
          }).eq('_id', postId).eq('authorId', currentUser._id);
          return Response.json({ status: 'ready', assetId, playbackId });
        }
        return Response.json({ status: assetStatus || 'preparing', assetId });
      }

      if (operation === 'checkMuxUploadStatus') {
        const muxUploadId = typeof safePayload.muxUploadId === 'string' ? safePayload.muxUploadId.trim() : '';
        if (!muxUploadId) return jsonError('Invalid Mux upload ID.', 400);
        const muxTokenId = runtimeEnv?.get('MUX_TOKEN_ID');
        const muxSecretKey = runtimeEnv?.get('MUX_SECRET_KEY');
        if (!muxTokenId || !muxSecretKey) {
          return Response.json({ status: 'failed', error: 'Mux video service is not configured.' });
        }
        const authHeader = `Basic ${btoa(`${muxTokenId}:${muxSecretKey}`)}`;
        const uploadRes = await fetch(`https://api.mux.com/video/v1/uploads/${encodeURIComponent(muxUploadId)}`, {
          headers: { Authorization: authHeader },
        });
        if (uploadRes.status === 404) {
          return Response.json({ status: 'failed', error: 'Saved video draft upload expired or was not found.' });
        }
        if (!uploadRes.ok) {
          return Response.json({ status: 'processing' });
        }
        const uploadJson = await uploadRes.json() as { data?: { asset_id?: string; status?: string; error?: { message?: string } } };
        const uploadStatus = uploadJson?.data?.status;
        if (uploadStatus === 'errored' || uploadStatus === 'cancelled' || uploadStatus === 'timed_out') {
          return Response.json({
            status: 'failed',
            error: uploadJson?.data?.error?.message || `Video upload ${uploadStatus}.`,
          });
        }
        const assetId = uploadJson?.data?.asset_id;
        if (!assetId) {
          return Response.json({ status: uploadStatus === 'waiting' ? 'uploading' : 'processing' });
        }
        const assetRes = await fetch(`https://api.mux.com/video/v1/assets/${encodeURIComponent(assetId)}`, {
          headers: { Authorization: authHeader },
        });
        if (!assetRes.ok) return Response.json({ status: 'processing', assetId });
        const assetJson = await assetRes.json() as {
          data?: { status?: string; playback_ids?: Array<{ id?: string }>; errors?: { messages?: string[] } };
        };
        const assetStatus = assetJson?.data?.status;
        if (assetStatus === 'errored') {
          return Response.json({
            status: 'failed',
            assetId,
            error: assetJson?.data?.errors?.messages?.[0] || 'Mux video processing failed.',
          });
        }
        const playbackId = assetJson?.data?.playback_ids?.[0]?.id;
        if (assetStatus === 'ready' && playbackId) {
          return Response.json({
            status: 'ready',
            assetId,
            playbackId,
            playbackUrl: `https://stream.mux.com/${playbackId}.m3u8`,
            thumbnailUrl: `https://image.mux.com/${playbackId}/thumbnail.jpg`,
          });
        }
        return Response.json({ status: 'processing', assetId });
      }

      if (operation === 'createR2VideoUpload') {
        const accountId = (runtimeEnv?.get('R2_ACCOUNT_ID') || '').trim();
        const bucket = (runtimeEnv?.get('R2_BUCKET') || '').trim();
        const accessKeyId = (runtimeEnv?.get('R2_ACCESS_KEY_ID') || '').trim();
        const secretAccessKey = (runtimeEnv?.get('R2_SECRET_ACCESS_KEY') || '').trim();
        const publicBaseUrl = (runtimeEnv?.get('R2_PUBLIC_BASE_URL') || '').trim().replace(/\/+$/, '');
        if (!accountId || !bucket || !accessKeyId || !secretAccessKey || !publicBaseUrl) {
          return jsonError('Cloudflare R2 video uploads are not configured.', 503);
        }

        const rawContentType = typeof safePayload.contentType === 'string'
          ? safePayload.contentType.split(';')[0].trim().toLowerCase()
          : 'video/mp4';
        const ALLOWED_VIDEO_TYPES: Record<string, string> = {
          'video/mp4': '.mp4',
          'video/quicktime': '.mov',
          'video/webm': '.webm',
          'video/x-matroska': '.mkv',
          'video/ogg': '.ogv',
          'video/3gpp': '.3gp',
        };
        const ext = ALLOWED_VIDEO_TYPES[rawContentType] || '.mp4';
        const contentType = ALLOWED_VIDEO_TYPES[rawContentType] ? rawContentType : 'video/mp4';

        const objectKey = `uploads/videos/${currentUser._id}/${crypto.randomUUID()}${ext}`;
        const host = `${accountId}.r2.cloudflarestorage.com`;
        const now = new Date();
        const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
        const dateStamp = amzDate.slice(0, 8);
        const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

        const encodeRfc3986 = (s: string) =>
          encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
        const canonicalUri = `/${encodeRfc3986(bucket)}/${objectKey.split('/').map(encodeRfc3986).join('/')}`;

        const queryPairs: Array<[string, string]> = [
          ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
          ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
          ['X-Amz-Date', amzDate],
          ['X-Amz-Expires', '600'],
          ['X-Amz-SignedHeaders', 'host'],
        ];
        const canonicalQueryString = queryPairs
          .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
          .join('&');

        const canonicalRequest = [
          'PUT',
          canonicalUri,
          canonicalQueryString,
          `host:${host}\n`,
          'host',
          'UNSIGNED-PAYLOAD',
        ].join('\n');

        const sha256Hex = async (input: string) => {
          const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
          return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
        };
        const hmacSha256 = async (key: Uint8Array, msg: string) => {
          const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
          const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(msg));
          return new Uint8Array(sig);
        };

        const stringToSign = [
          'AWS4-HMAC-SHA256',
          amzDate,
          credentialScope,
          await sha256Hex(canonicalRequest),
        ].join('\n');

        const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${secretAccessKey}`), dateStamp);
        const kRegion = await hmacSha256(kDate, 'auto');
        const kService = await hmacSha256(kRegion, 's3');
        const kSigning = await hmacSha256(kService, 'aws4_request');
        const sigBytes = await hmacSha256(kSigning, stringToSign);
        const signature = Array.from(sigBytes, (b) => b.toString(16).padStart(2, '0')).join('');

        const uploadUrl = `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
        const publicUrl = `${publicBaseUrl}/${objectKey}`;
        return Response.json({ uploadUrl, publicUrl, objectKey, contentType });
      }

      const CREATOR_TIERS = {
        verified: {
          id: 'verified', tierNumber: 3, name: 'Standard Verified', price: 800, currency: 'NGN',
          badgeLabel: 'Verified', description: 'Standard account verification with official teal badge.',
          hasCreatorTools: false, hasMonetization: false, priorityWeight: 1.0,
        },
        priority: {
          id: 'priority', tierNumber: 4, name: 'Priority Verified', price: 1700, currency: 'NGN',
          badgeLabel: 'Priority Verified', description: 'Verified account with priority discovery benefits & distinct teal crest badge.',
          hasCreatorTools: false, hasMonetization: false, priorityWeight: 1.15,
        },
        creator: {
          id: 'creator', tierNumber: 5, name: 'Creator Premium', price: 3500, currency: 'NGN',
          badgeLabel: 'Creator Premium', description: 'Full Creator Hub, monetization, and rankings for every creator category.',
          hasCreatorTools: true, hasMonetization: true, priorityWeight: 1.25,
        },
      } as const;

      if (operation === 'getCreatorTiers') {
        const { data: cfg } = await admin.from('platformSettings').select('value').eq('key', 'creator_tier_settings').maybeSingle();
        let parsed: Record<string, any> = {};
        if (typeof cfg?.value === 'string') {
          try { parsed = JSON.parse(cfg.value); } catch { parsed = {}; }
        }
        return Response.json([
          { ...CREATOR_TIERS.verified, price: Number(parsed.verifiedPrice) || CREATOR_TIERS.verified.price },
          { ...CREATOR_TIERS.priority, price: Number(parsed.priorityPrice) || CREATOR_TIERS.priority.price, priorityWeight: Number(parsed.priorityWeight) || CREATOR_TIERS.priority.priorityWeight },
          { ...CREATOR_TIERS.creator, price: Number(parsed.creatorPrice) || CREATOR_TIERS.creator.price },
        ]);
      }

      if (operation === 'getMyCreatorSubscription') {
        const now = Date.now();
        const activeVer = resolveVerification(currentUser as Record<string, any>);
        const [subRes, trialsRes] = await Promise.all([
          admin.from('creatorSubscriptions').select('*').eq('userId', currentUser._id).eq('status', 'active').order('createdAt', { ascending: false }).limit(1).maybeSingle(),
          admin.from('creatorFreeTrials').select('*').eq('userId', currentUser._id),
        ]);
        const activeSub = subRes.data && Number(subRes.data.expiresAt) > now ? subRes.data : null;
        const trials = trialsRes.data ?? [];
        const activeTrial = trials.find((t: any) => t.status === 'active' && Number(t.expiresAt) > now) ?? null;
        const isVerifiedNow = Boolean(activeTrial) || activeVer.isVerified;
        const tierNow = activeTrial ? 'creator' : activeVer.verificationTier;
        return Response.json({
          isVerified: isVerifiedNow,
          tier: tierNow,
          expiresAt: activeTrial?.expiresAt ?? (currentUser as any).verificationExpiresAt ?? activeSub?.expiresAt ?? null,
          status: isVerifiedNow ? 'active' : 'inactive',
          isTrial: Boolean(activeTrial),
          trial: activeTrial ? { startedAt: activeTrial.startedAt, expiresAt: activeTrial.expiresAt } : null,
          trialAvailable: trials.length === 0 && !activeSub && activeVer.verificationTier === 'none',
          cancelAtPeriodEnd: Boolean(activeSub?.cancelAtPeriodEnd),
          subscription: activeSub ? {
            id: activeSub._id,
            price: activeSub.price,
            currency: activeSub.currency,
            paymentMethod: activeSub.paymentMethod,
            startedAt: activeSub.startedAt,
            expiresAt: activeSub.expiresAt,
            cancelAtPeriodEnd: activeSub.cancelAtPeriodEnd,
          } : null,
        });
      }

      if (operation === 'startCreatorFreeTrial') {
        const now = Date.now();
        const [trialsRes, subsRes] = await Promise.all([
          admin.from('creatorFreeTrials').select('_id').eq('userId', currentUser._id).limit(1),
          admin.from('creatorSubscriptions').select('_id').eq('userId', currentUser._id).eq('status', 'active').limit(1),
        ]);
        if (trialsRes.data?.length) return jsonError('The Creator Premium trial can only be claimed once.', 409);
        if (subsRes.data?.length || resolveVerification(currentUser as any).isVerified) {
          return jsonError('An active verification plan must be absent before claiming this trial.', 409);
        }
        const expiresAt = now + 14 * 24 * 60 * 60 * 1000;
        const trialId = `ctrial_${crypto.randomUUID().replaceAll('-', '')}`;
        const { error: tErr } = await admin.from('creatorFreeTrials').insert({
          _id: trialId,
          _creationTime: now,
          userId: currentUser._id,
          tier: 'creator',
          status: 'active',
          startedAt: now,
          expiresAt,
          previousVerificationTier: (currentUser as any).verificationTier ?? null,
          previousVerificationStatus: (currentUser as any).verificationStatus ?? null,
          previousVerificationExpiresAt: (currentUser as any).verificationExpiresAt ?? null,
          previousCreatorPriorityWeight: (currentUser as any).creatorPriorityWeight ?? null,
          createdAt: now,
          updatedAt: now,
        });
        if (tErr) return jsonError('Could not activate free trial.', 500);
        await admin.from('users').update({
          verificationTier: 'creator',
          verificationStatus: 'active',
          verificationExpiresAt: expiresAt,
          creatorPriorityWeight: 1.25,
          updatedAt: now,
        }).eq('_id', currentUser._id);
        await admin.from('notifications').insert({
          _id: `notif_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          recipientId: currentUser._id,
          actorId: currentUser._id,
          type: 'system_alert',
          targetExcerpt: 'Your 14-day Creator Premium trial is active. It will not auto-renew or charge you.',
          isRead: false,
          createdAt: now,
        });
        return Response.json({ trialId, startedAt: now, expiresAt });
      }

      if (operation === 'getCreatorHubData') {
        const u = currentUser as Record<string, any>;
        const ver = resolveVerification(u);
        const isCreator = ver.verificationTier === 'creator';
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const [appsRes, postsRes, followsRes, walletRes] = await Promise.all([
          u.creatorType
            ? admin.from('creatorApplications').select('*').eq('userId', u._id).eq('status', 'approved')
            : Promise.resolve({ data: [] }),
          admin.from('posts').select('_id,text,mediaUrl,mediaType,createdAt,likesCount,commentsCount,moderationStatus').eq('authorId', u._id),
          admin.from('follows').select('createdAt').eq('followingId', u._id),
          admin.from('userWallets').select('balance,accountNumber,bankName').eq('userId', u._id).maybeSingle(),
        ]);
        const userPosts = (postsRes.data ?? []).filter((p: any) => p.moderationStatus !== 'removed');
        const approvedApp = (appsRes.data ?? []).find((a: any) => a.creatorType === u.creatorType) ?? null;
        const creatorApproved = Boolean((!u.creatorType || approvedApp) && u.creatorAccountStatus !== 'suspended' && !u.suspended);
        const monetizationEligible = isCreator && creatorApproved;

        const totalLikesReceived = userPosts.reduce((s: number, p: any) => s + (Number(p.likesCount) || 0), 0);
        const totalCommentsReceived = userPosts.reduce((s: number, p: any) => s + (Number(p.commentsCount) || 0), 0);
        const recentPosts = userPosts.filter((p: any) => Number(p.createdAt) >= sevenDaysAgo);
        const recentLikes7d = recentPosts.reduce((s: number, p: any) => s + (Number(p.likesCount) || 0), 0);
        const recentComments7d = recentPosts.reduce((s: number, p: any) => s + (Number(p.commentsCount) || 0), 0);
        const followerGrowth7d = (followsRes.data ?? []).filter((f: any) => Number(f.createdAt) >= sevenDaysAgo).length;

        const estimatedTotalViews = userPosts.length * 45 + totalLikesReceived * 12 + totalCommentsReceived * 18;
        const estimatedRecentViews = recentPosts.length * 45 + recentLikes7d * 12 + recentComments7d * 18;
        const engagementRate = estimatedTotalViews > 0
          ? `${(((totalLikesReceived + totalCommentsReceived) / estimatedTotalViews) * 100).toFixed(1)}%`
          : '0.0%';

        const levels = [
          { level: 1, title: 'Emerging Voice', minXp: 0, nextMilestone: 'Level 2: Active Creator' },
          { level: 2, title: 'Active Creator', minXp: 150, nextMilestone: 'Level 3: Rising Talent' },
          { level: 3, title: 'Rising Talent', minXp: 500, nextMilestone: 'Level 4: Pro Creator' },
          { level: 4, title: 'Pro Creator', minXp: 1200, nextMilestone: 'Level 5: Elite Creator' },
          { level: 5, title: 'Elite Creator', minXp: 3000, nextMilestone: 'Top Creator Mastery' },
        ];
        const currentXp = userPosts.length * 20 + totalLikesReceived * 5 + totalCommentsReceived * 8 + (Number(u.followersCount) || 0) * 10;
        let currentLevelObj = levels[0];
        let nextLevelObj = levels[1];
        for (let i = levels.length - 1; i >= 0; i--) {
          if (currentXp >= levels[i].minXp) {
            currentLevelObj = levels[i];
            nextLevelObj = levels[i + 1] ?? levels[i];
            break;
          }
        }
        const xpRange = nextLevelObj.minXp - currentLevelObj.minXp;
        const progressPercent = xpRange > 0 ? Math.min(100, Math.max(5, Math.round(((currentXp - currentLevelObj.minXp) / xpRange) * 100))) : 100;

        const topPosts = userPosts.map((p: any) => {
          const lc = Number(p.likesCount) || 0;
          const cc = Number(p.commentsCount) || 0;
          const vc = lc * 12 + cc * 18 + 45;
          return {
            id: p._id, text: p.text, mediaUrl: p.mediaUrl, mediaType: p.mediaType,
            createdAt: new Date(Number(p.createdAt) || Date.now()).toLocaleDateString(),
            likesCount: lc, commentsCount: cc, viewsCount: vc, score: lc * 2 + cc * 3 + vc,
          };
        }).sort((a: any, b: any) => b.score - a.score).slice(0, 5);

        return Response.json({
          isCreator,
          creatorApproved,
          monetizationEligible,
          creatorType: u.creatorType ?? null,
          activeTier: ver.verificationTier,
          creatorCategory: u.creatorCategory || 'General Creator',
          creatorLevel: currentLevelObj.level,
          creatorLevelTitle: currentLevelObj.title,
          overview: {
            followersCount: u.followersCount ?? 0,
            followingCount: u.followingCount ?? 0,
            postsCount: userPosts.length,
            followerGrowth7d,
            totalLikesReceived,
            recentLikes7d,
            totalCommentsReceived,
            recentComments7d,
            estimatedTotalViews,
            estimatedRecentViews,
            engagementRate,
            currentRank: null,
            rankMovement: null,
            totalEarnings: monetizationEligible ? (u.creatorEarnings ?? 0) : 0,
            pendingEarnings: monetizationEligible ? (u.creatorPendingEarnings ?? 0) : 0,
          },
          monetization: {
            status: monetizationEligible ? 'active' : 'inactive',
            totalEarnings: monetizationEligible ? (u.creatorEarnings ?? 0) : 0,
            pendingEarnings: monetizationEligible ? (u.creatorPendingEarnings ?? 0) : 0,
            availableWalletBalance: monetizationEligible ? (walletRes.data?.balance ?? 0) : 0,
            accountNumber: walletRes.data?.accountNumber ?? 'Not set',
            bankName: walletRes.data?.bankName ?? 'LaLao Payout',
            features: [
              { id: 'tips', title: 'Viewer Tips & Direct Gifts', active: monetizationEligible, desc: 'Fans can tip your posts directly with wallet funds.' },
              { id: 'rankings', title: 'Creator Leaderboard Rewards', active: monetizationEligible, desc: 'Compete in Explore Rankings for weekly rewards.' },
              { id: 'exclusive', title: 'Supporter Subscriptions', active: monetizationEligible, desc: 'Offer exclusive content tiers to your top fans.' },
              { id: 'events', title: 'Paid Creative Workshops', active: monetizationEligible, desc: 'Host paid rallies and ticketed community meetups.' },
            ],
            eligibilityChecklist: [
              { label: 'Creator Premium active', passed: isCreator },
              { label: 'Professional creator application approved', passed: creatorApproved },
              { label: 'Community guidelines compliance', passed: !u.suspended },
              { label: 'Profile identity complete', passed: Boolean(u.name && u.username) },
              { label: 'At least 1 published creation', passed: userPosts.length >= 1 },
            ],
          },
          contentPerformance: {
            totalViews: estimatedTotalViews,
            totalLikes: totalLikesReceived,
            totalComments: totalCommentsReceived,
            engagementRate,
            topPosts,
          },
          progress: {
            currentXp,
            level: currentLevelObj.level,
            levelTitle: currentLevelObj.title,
            nextMilestoneTitle: currentLevelObj.nextMilestone,
            nextMilestoneXp: nextLevelObj.minXp,
            progressPercent,
            milestoneGoals: [
              { goal: 'Publish 3 new creations this week', completed: recentPosts.length >= 3 },
              { goal: 'Earn 25 likes from the community', completed: recentLikes7d >= 25 },
              { goal: 'Engage with 10 community comments', completed: recentComments7d >= 10 },
            ],
            achievements: [
              { id: 'first_post', title: 'Voice Unlocked', desc: 'Published your first post on LaLao', unlocked: userPosts.length >= 1 },
              { id: 'creator_tier', title: 'Verified Creator', desc: 'Active Creator Premium subscription', unlocked: isCreator },
              { id: 'century_likes', title: 'Century of Love', desc: 'Accumulated 100+ likes on your creations', unlocked: totalLikesReceived >= 100 },
              { id: 'active_producer', title: 'Consistent Creator', desc: 'Published 5 or more original posts', unlocked: userPosts.length >= 5 },
              { id: 'community_magnet', title: 'Audience Builder', desc: 'Reached 50+ engaged followers', unlocked: (u.followersCount ?? 0) >= 50 },
              { id: 'rising_star', title: 'Rising Talent', desc: 'Reached Creator Level 3 or higher', unlocked: currentLevelObj.level >= 3 },
            ],
          },
        });
      }

      if (operation === 'getCreatorRankings') {
        const category = typeof safePayload.category === 'string' ? safePayload.category : 'trending';
        const timePeriod = typeof safePayload.timePeriod === 'string' ? safePayload.timePeriod : 'week';
        const limit = Math.min(50, Math.max(1, Number(safePayload.limit ?? 25)));
        const now = Date.now();
        const threshold = timePeriod === 'today' ? now - 86_400_000
          : timePeriod === 'week' ? now - 7 * 86_400_000
          : timePeriod === 'month' ? now - 30 * 86_400_000 : 0;

        const [usersRes, postsRes, myFollowsRes] = await Promise.all([
          admin.from('users').select('_id,name,username,avatarUrl,bio,followersCount,verificationTier,verificationStatus,verificationExpiresAt,creatorCategory,creatorLevel,suspended').eq('onboardingStep', 'complete').limit(200),
          admin.from('posts').select('_id,authorId,createdAt,likesCount,commentsCount,moderationStatus').neq('moderationStatus', 'removed').limit(1000),
          admin.from('follows').select('followingId').eq('followerId', currentUser._id),
        ]);
        const myFollowing = new Set((myFollowsRes.data ?? []).map((f: any) => String(f.followingId)));
        const statsByUser = new Map<string, any>();
        for (const u of usersRes.data ?? []) {
          if (u.suspended) continue;
          const ver = resolveVerification(u);
          statsByUser.set(String(u._id), {
            user: u,
            periodPosts: 0, totalPosts: 0, periodLikes: 0, totalLikes: 0, periodComments: 0, totalComments: 0,
            followers: Number(u.followersCount) || 0,
            verificationTier: ver.verificationTier,
            creatorCategory: u.creatorCategory || (ver.verificationTier === 'creator' ? 'Creative Content' : 'Community Member'),
          });
        }
        for (const p of postsRes.data ?? []) {
          const st = statsByUser.get(String(p.authorId));
          if (!st) continue;
          st.totalPosts += 1;
          st.totalLikes += Number(p.likesCount) || 0;
          st.totalComments += Number(p.commentsCount) || 0;
          if (Number(p.createdAt) >= threshold) {
            st.periodPosts += 1;
            st.periodLikes += Number(p.likesCount) || 0;
            st.periodComments += Number(p.commentsCount) || 0;
          }
        }
        const scored = [...statsByUser.values()].map((st) => {
          const mult = st.verificationTier === 'creator' ? 1.25 : st.verificationTier === 'priority' ? 1.15 : 1.0;
          let score = 0;
          let metricLabel = 'Engagements';
          let metricValue = '0';
          if (category === 'most_followed') {
            score = st.followers;
            metricLabel = 'Followers';
            metricValue = st.followers >= 1000 ? `${(st.followers / 1000).toFixed(1)}k` : `${st.followers}`;
          } else if (category === 'most_loved') {
            score = timePeriod === 'all_time' ? st.totalLikes : (st.periodLikes || st.totalLikes);
            metricLabel = 'Likes';
            metricValue = score >= 1000 ? `${(score / 1000).toFixed(1)}k` : `${score}`;
          } else if (category === 'content_leaders') {
            const pc = Math.max(timePeriod === 'all_time' ? st.totalPosts : st.periodPosts, 1);
            const lc = timePeriod === 'all_time' ? st.totalLikes : st.periodLikes;
            const cc = timePeriod === 'all_time' ? st.totalComments : st.periodComments;
            score = Math.round(((lc * 2 + cc * 4) / pc) * mult);
            metricLabel = 'Avg Resonance';
            metricValue = `${score} / post`;
          } else if (category === 'rising') {
            const denom = Math.sqrt(Math.max(st.followers, 5)) + 4;
            score = st.followers > 5000 ? (st.periodLikes + st.periodComments) / 10 : Math.round(((st.periodLikes * 4 + st.periodComments * 6 + st.periodPosts * 8) / denom) * 15 * mult);
            metricLabel = 'Momentum';
            metricValue = `+${Math.round(score)}%`;
          } else {
            score = (st.periodLikes * 3 + st.periodComments * 5 + st.periodPosts * 10) * mult;
            if (score === 0) score = (st.totalLikes * 0.5 + st.totalComments) * mult;
            metricLabel = 'Engagements';
            metricValue = `${Math.round(score)} pts`;
          }
          return { ...st, score, metricLabel, metricValue };
        }).sort((a, b) => b.score - a.score);

        let currentUserRank: { rank: number; movement: number; score: number } | null = null;
        const rankings = scored.slice(0, limit).map((item, idx) => {
          const rank = idx + 1;
          const movement = ((idx + 2) % 5) - 1;
          if (item.user._id === currentUser._id) currentUserRank = { rank, movement, score: item.score };
          return {
            rank,
            movement,
            user: {
              id: item.user._id,
              name: item.user.name ?? 'Creator',
              username: item.user.username ?? 'creator',
              avatar: item.user.avatarUrl ?? '',
              bio: item.user.bio ?? '',
              followersCount: item.followers,
              isFollowing: myFollowing.has(String(item.user._id)),
              isVerified: item.verificationTier !== 'none',
              verificationTier: item.verificationTier,
              creatorCategory: item.creatorCategory,
              creatorLevel: item.user.creatorLevel ?? 1,
            },
            metricLabel: item.metricLabel,
            metricValue: item.metricValue,
            score: item.score,
          };
        });
        return Response.json({
          rankings,
          totalCreators: scored.length,
          category,
          timePeriod,
          currentUserRank,
        });
      }

      if (operation === 'getCreatorPublicProfile') {
        const targetId = typeof safePayload.userId === 'string' ? safePayload.userId : '';
        if (!targetId) return Response.json(null);
        const { data: u } = await admin.from('users').select('_id,verificationTier,verificationStatus,verificationExpiresAt,creatorCategory,creatorLevel,creatorAchievements').eq('_id', targetId).maybeSingle();
        if (!u) return Response.json(null);
        const ver = resolveVerification(u);
        if (ver.verificationTier === 'none') return Response.json(null);
        return Response.json({
          userId: u._id,
          tier: ver.verificationTier,
          isCreator: ver.verificationTier === 'creator',
          creatorCategory: u.creatorCategory || (ver.verificationTier === 'creator' ? 'Creative Talent' : 'Verified Account'),
          creatorLevel: u.creatorLevel || 1,
          creatorAchievements: u.creatorAchievements || [ver.verificationTier === 'creator' ? 'Creator Premium' : 'Verified Identity'],
          weeklyRank: ver.verificationTier === 'creator' ? 14 : null,
          rankingCategory: 'Trending Creators',
        });
      }

      if (operation === 'getMyCreatorGiftQuota') {
        const { data: gifts } = await admin.from('creatorPremiumGifts').select('recipientId').eq('gifterId', currentUser._id);
        const usedGifts = (gifts ?? []).length;
        return Response.json({
          maxGifts: 3,
          usedGifts,
          remainingGifts: Math.max(0, 3 - usedGifts),
          giftedUserIds: (gifts ?? []).map((g: any) => String(g.recipientId)),
        });
      }

      if (operation === 'giftCreatorPremiumMonth') {
        const recipientUserId = typeof safePayload.recipientUserId === 'string' ? safePayload.recipientUserId.trim() : '';
        if (!recipientUserId || recipientUserId === currentUser._id) return jsonError('Choose another Lalao user to gift.', 400);
        const { data: existingGifts } = await admin.from('creatorPremiumGifts').select('recipientId').eq('gifterId', currentUser._id);
        const gifts = existingGifts ?? [];
        if (gifts.length >= 3) return jsonError('You have used all 3 free Creator Premium gifts.', 409);
        if (gifts.some((g: any) => g.recipientId === recipientUserId)) return jsonError('You have already gifted Creator Premium to this user.', 409);
        const { data: recipient } = await admin.from('users').select('*').eq('_id', recipientUserId).maybeSingle();
        if (!recipient) return jsonError('Recipient user not found.', 404);
        if (resolveVerification(recipient).verificationTier === 'creator') {
          return jsonError('This user already has an active Creator Premium subscription.', 409);
        }
        const now = Date.now();
        const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
        const subId = `csub_${crypto.randomUUID().replaceAll('-', '')}`;
        await admin.from('creatorSubscriptions').insert({
          _id: subId, _creationTime: now, userId: recipient._id, tier: 'creator', status: 'active',
          price: 0, currency: 'NGN', paymentMethod: 'gift', cancelAtPeriodEnd: true,
          startedAt: now, expiresAt, createdAt: now, updatedAt: now,
        });
        await admin.from('users').update({
          verificationTier: 'creator', verificationStatus: 'active', verificationExpiresAt: expiresAt,
          creatorPriorityWeight: 1.25, updatedAt: now,
        }).eq('_id', recipient._id);
        await admin.from('creatorPremiumGifts').insert({
          _id: `cgift_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
          gifterId: currentUser._id, recipientId: recipient._id, subscriptionId: subId,
          durationDays: 30, createdAt: now,
        });
        const gifterName = (currentUser as any).name || (currentUser as any).username || 'Someone';
        await admin.from('notifications').insert({
          _id: `notif_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
          recipientId: recipient._id, actorId: currentUser._id, type: 'system_alert',
          targetExcerpt: `${gifterName} gifted you 1 free month of Creator Premium!`,
          isRead: false, createdAt: now,
        });
        return Response.json({ success: true, subscriptionId: subId, expiresAt, remainingGifts: Math.max(0, 3 - (gifts.length + 1)) });
      }

      if (operation === 'updateCreatorCategory') {
        const category = typeof safePayload.category === 'string' ? safePayload.category.trim() : '';
        if (!category) return jsonError('Choose a creator category.', 400);
        if (/manga|webtoon/i.test(category) && (currentUser as any).creatorType !== 'manga') {
          return jsonError('Apply and receive approval for the Manga Creator profile before selecting this category.', 403);
        }
        if (/short.movie|short drama|film/i.test(category) && (currentUser as any).creatorType !== 'short_movie') {
          return jsonError('Apply and receive approval for the Short-Movie Creator profile before selecting this category.', 403);
        }
        await admin.from('users').update({ creatorCategory: category, updatedAt: Date.now() }).eq('_id', currentUser._id);
        return Response.json({ success: true });
      }

      if (operation === 'getMyProfessionalCreatorApplication' || operation === 'getMyMangaCreatorApplication') {
        const { data: apps } = await admin.from('creatorApplications')
          .select('*')
          .eq('userId', currentUser._id)
          .order('submittedAt', { ascending: false });
        const list = apps ?? [];
        const match = list.find((a: any) => a.creatorType === (currentUser as any).creatorType)
          ?? list.find((a: any) => a.status === 'pending')
          ?? list[0] ?? null;
        return Response.json(match);
      }

      if (operation === 'applyForProfessionalCreator') {
        const creatorType = safePayload.creatorType === 'short_movie' ? 'short_movie' : 'manga';
        const publisherName = typeof safePayload.publisherName === 'string' ? safePayload.publisherName.trim() : '';
        const portfolioUrl = typeof safePayload.portfolioUrl === 'string' ? safePayload.portfolioUrl.trim() : '';
        const sampleChapterUrl = typeof safePayload.sampleChapterUrl === 'string' && safePayload.sampleChapterUrl.trim()
          ? safePayload.sampleChapterUrl.trim() : null;
        const about = typeof safePayload.about === 'string' ? safePayload.about.trim() : '';
        if (publisherName.length < 2 || publisherName.length > 60) return jsonError('Publisher name must be between 2 and 60 characters.', 400);
        if (!/^https:\/\//i.test(portfolioUrl)) return jsonError('Add a portfolio link that starts with https://.', 400);
        if (sampleChapterUrl && !/^https:\/\//i.test(sampleChapterUrl)) return jsonError('Sample chapter links must start with https://.', 400);
        if (about.length < 30 || about.length > 1200) return jsonError('Tell us about your creator work in 30 to 1,200 characters.', 400);
        const { data: existing } = await admin.from('creatorApplications').select('status,creatorType').eq('userId', currentUser._id);
        if ((existing ?? []).some((a: any) => (a.status === 'pending' || a.status === 'approved') && a.creatorType === creatorType)) {
          return jsonError('An application for this creator category already exists.', 409);
        }
        const now = Date.now();
        const appId = `capp_${crypto.randomUUID().replaceAll('-', '')}`;
        const { error: insErr } = await admin.from('creatorApplications').insert({
          _id: appId, _creationTime: now, userId: currentUser._id, creatorType,
          publisherName, portfolioUrl, sampleChapterUrl, about, status: 'pending',
          submittedAt: now, updatedAt: now,
        });
        if (insErr) return jsonError('Could not submit application.', 500);
        return Response.json(appId);
      }

      if (operation === 'getMangaPublisherByUsername') {
        const uname = typeof safePayload.username === 'string' ? safePayload.username.replace(/^@+/, '').trim().toLowerCase() : '';
        if (!uname) return Response.json(null);
        const { data: u } = await admin.from('users').select(publicUserProfileSelect).eq('username', uname).maybeSingle();
        return Response.json(projectPublicUserProfile(u as Record<string, unknown> | null));
      }

      if (operation === 'beginBachsTierPurchase') {
        const tier = safePayload.tier === 'verified' || safePayload.tier === 'priority' || safePayload.tier === 'creator'
          ? safePayload.tier : null;
        if (!tier) return jsonError('Invalid verification tier.', 400);
        const { data: cfg } = await admin.from('platformSettings').select('value').eq('key', 'creator_tier_settings').maybeSingle();
        let price: number = CREATOR_TIERS[tier].price;
        if (typeof cfg?.value === 'string') {
          try {
            const parsed = JSON.parse(cfg.value);
            const p = Number(parsed[`${tier}Price`]);
            if (Number.isFinite(p) && p > 0) price = p;
          } catch { /* default */ }
        }
        const now = Date.now();
        const reference = `LALAO_CREATOR_${currentUser._id}_${tier}_${now}_${crypto.randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
        const purchaseId = `csub_${crypto.randomUUID().replaceAll('-', '')}`;
        const { error: insErr } = await admin.from('creatorSubscriptions').insert({
          _id: purchaseId, _creationTime: now, userId: currentUser._id, tier, status: 'pending',
          price, currency: 'NGN', paymentMethod: 'bachs', bachsReference: reference,
          startedAt: now, expiresAt: now + 15 * 60 * 1000, cancelAtPeriodEnd: false,
          createdAt: now, updatedAt: now,
        });
        if (insErr) return jsonError('Could not prepare purchase.', 500);
        return Response.json({ purchaseId, reference, amount: price, currency: 'NGN' });
      }

      if (operation === 'attachBachsTierCheckout') {
        const reference = typeof safePayload.reference === 'string' ? safePayload.reference : '';
        const checkoutId = typeof safePayload.checkoutId === 'string' ? safePayload.checkoutId : '';
        const checkoutUrl = typeof safePayload.checkoutUrl === 'string' ? safePayload.checkoutUrl : '';
        if (!reference || !checkoutId || !checkoutUrl) return jsonError('Invalid checkout attachment.', 400);
        const { data: purchase } = await admin.from('creatorSubscriptions')
          .select('*').eq('bachsReference', reference).eq('userId', currentUser._id).maybeSingle();
        if (!purchase || purchase.status !== 'pending') return jsonError('Pending checkout not found.', 404);
        await admin.from('creatorSubscriptions').update({
          bachsCheckoutId: checkoutId, bachsCheckoutUrl: checkoutUrl, updatedAt: Date.now(),
        }).eq('_id', purchase._id);
        return Response.json({ success: true });
      }

      if (operation === 'cancelSubscription') {
        const { data: activeSub } = await admin.from('creatorSubscriptions')
          .select('*').eq('userId', currentUser._id).eq('status', 'active').maybeSingle();
        if (!activeSub) return jsonError('No active creator subscription found.', 404);
        const now = Date.now();
        await admin.from('creatorSubscriptions').update({
          status: 'cancelled', cancelledAt: now, cancelAtPeriodEnd: true, updatedAt: now,
        }).eq('_id', activeSub._id);
        await admin.from('users').update({
          verificationTier: 'none', verificationStatus: 'cancelled', verificationExpiresAt: null, updatedAt: now,
        }).eq('_id', currentUser._id);
        return Response.json({ success: true });
      }

      if (operation === 'sendCreatorTip') {
        const creatorId = typeof safePayload.creatorId === 'string' ? safePayload.creatorId : '';
        const amount = Number(safePayload.amount);
        const message = typeof safePayload.message === 'string' ? safePayload.message.trim() : '';
        if (!creatorId || creatorId === currentUser._id || !Number.isFinite(amount) || amount < 100) {
          return jsonError('Minimum tip amount is ₦100.', 400);
        }
        const [senderWalletRes, creatorRes, creatorWalletRes] = await Promise.all([
          admin.from('userWallets').select('*').eq('userId', currentUser._id).maybeSingle(),
          admin.from('users').select('*').eq('_id', creatorId).maybeSingle(),
          admin.from('userWallets').select('*').eq('userId', creatorId).maybeSingle(),
        ]);
        const senderWallet = senderWalletRes.data;
        const creator = creatorRes.data;
        if (!creator || creator.suspended) return jsonError('Creator not found.', 404);
        if (!senderWallet || Number(senderWallet.balance) < amount) return jsonError('Insufficient wallet balance for tip.', 400);
        const now = Date.now();
        await admin.from('userWallets').update({ balance: Number(senderWallet.balance) - amount, updatedAt: now }).eq('_id', senderWallet._id);
        if (creatorWalletRes.data) {
          await admin.from('userWallets').update({ balance: Number(creatorWalletRes.data.balance) + amount, updatedAt: now }).eq('_id', creatorWalletRes.data._id);
        }
        await admin.from('users').update({ creatorEarnings: (Number(creator.creatorEarnings) || 0) + amount, updatedAt: now }).eq('_id', creator._id);
        await admin.from('walletTransactions').insert({
          _id: `wtx_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
          walletId: senderWallet._id, userId: currentUser._id, type: 'transfer_out', amount,
          description: `Tip to @${creator.username || 'creator'}${message ? `: "${message}"` : ''}`,
          status: 'completed', reference: `tip_${now}`, createdAt: now,
        });
        return Response.json({ success: true });
      }

      if (operation === 'getBetaSettings') {
        const { data } = await admin.from('platformSettings').select('value').eq('key', 'beta_settings').maybeSingle();
        let parsed: Record<string, any> = {};
        if (typeof data?.value === 'string') { try { parsed = JSON.parse(data.value); } catch { parsed = {}; } }
        return Response.json({
          isActive: parsed.isActive !== false,
          androidEnabled: Boolean(parsed.androidEnabled ?? true),
          iosEnabled: Boolean(parsed.iosEnabled ?? false),
          faqItems: Array.isArray(parsed.faqItems) ? parsed.faqItems : [],
          ...parsed,
        });
      }

      if (operation === 'getCurrentRelease') {
        const { data } = await admin.from('platformSettings').select('value').eq('key', 'beta_current_release').maybeSingle();
        if (typeof data?.value === 'string') {
          try { return Response.json(JSON.parse(data.value)); } catch { /* fallback */ }
        }
        return Response.json(null);
      }

      if (operation === 'submitBetaFeedback') {
        const description = typeof safePayload.description === 'string' ? safePayload.description.trim() : '';
        if (!description) return jsonError('Feedback description is required.', 400);
        const now = Date.now();
        await admin.from('betaFeedback').insert({
          _id: `beta_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          testerId: currentUser._id,
          testerName: typeof safePayload.testerName === 'string' ? safePayload.testerName : ((currentUser as any).name || 'Tester'),
          testerEmail: typeof safePayload.testerEmail === 'string' ? safePayload.testerEmail : ((currentUser as any).email || ''),
          lalaoUsername: typeof safePayload.lalaoUsername === 'string' ? safePayload.lalaoUsername : ((currentUser as any).username || ''),
          type: typeof safePayload.type === 'string' ? safePayload.type : 'bug',
          feature: typeof safePayload.feature === 'string' ? safePayload.feature : 'Feed',
          description,
          device: typeof safePayload.device === 'string' ? safePayload.device : 'Web',
          priority: typeof safePayload.priority === 'string' ? safePayload.priority : 'medium',
          status: 'open',
          date: new Date(now).toISOString(),
        });
        return Response.json({ success: true });
      }

      if (operation === 'getUserByUsername') {
        const payload = (body as { payload?: unknown }).payload;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return jsonError('Invalid public profile request.', 400);
        }
        const fields = payload as Record<string, unknown>;
        if (
          Object.keys(fields).length !== 1 ||
          typeof fields.username !== 'string'
        ) {
          return jsonError('Invalid public profile request.', 400);
        }

        const { data, error } = await admin
          .from('users')
          .select(publicUserProfileSelect)
          .eq('username', fields.username)
          .order('createdAt', { ascending: true })
          .limit(5);
        if (error) return jsonError('Could not load this public profile. Please try again.', 500);
        const candidates = Array.isArray(data) ? (data as Record<string, unknown>[]) : (data ? [data as Record<string, unknown>] : []);
        const canonical = candidates.find((row) => row.suspended !== true) ?? candidates[0] ?? null;
        return Response.json(projectPublicUserProfile(canonical));
      }

      if (operation === 'joinWaitlist') {
        const payload = (body as { payload?: unknown }).payload;
        if (payload !== undefined && (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          Object.keys(payload).length > 0
        )) {
          return jsonError('Invalid waitlist request.', 400);
        }
        const { data, error } = await admin.rpc('join_lalao_user_waitlist', {
          p_user_id: currentUser._id,
        });
        if (error) {
          if (error.code === 'P0002') return jsonError('User not found.', 404);
          if (error.code === 'P0001') return jsonError('User is not country restricted.', 409);
          if (error.code === '22023') return jsonError('Waitlist profile details are incomplete.', 400);
          return jsonError('Could not join the waitlist. Please try again.', 500);
        }
        if (typeof data !== 'string') return jsonError('Could not join the waitlist. Please try again.', 500);
        return Response.json(data);
      }

      if (operation === 'updateNotificationPrefs') {
        const payload = (body as { payload?: unknown }).payload;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return jsonError('Invalid notification preferences.', 400);
        }
        const fields = payload as Record<string, unknown>;
        if (
          Object.keys(fields).length !== 1 ||
          !Object.prototype.hasOwnProperty.call(fields, 'prefs') ||
          !fields.prefs ||
          typeof fields.prefs !== 'object' ||
          Array.isArray(fields.prefs)
        ) {
          return jsonError('Invalid notification preferences.', 400);
        }
        const prefs = fields.prefs as Record<string, unknown>;
        const allowedPreferences = new Set([
          'messages', 'cycles', 'likes', 'comments', 'follows', 'mentions', 'desktop',
        ]);
        if (Object.entries(prefs).some(([key, value]) => !allowedPreferences.has(key) || typeof value !== 'boolean')) {
          return jsonError('Invalid notification preferences.', 400);
        }
        const { error } = await admin.rpc('update_lalao_user_notification_preferences', {
          p_user_id: currentUser._id,
          p_prefs: prefs,
        });
        if (error) {
          if (error.code === 'P0002') return jsonError('Lalao profile not found.', 404);
          if (error.code === '22023') return jsonError('Invalid notification preferences.', 400);
          return jsonError('Could not update notification preferences. Please try again.', 500);
        }
        return Response.json(null);
      }

      if (operation === 'createAvatarUploadSignature') {
        const config = getCloudinaryConfig();
        if (!config) return jsonError('Profile photo uploads are unavailable.', 503);
        const userId = currentUser._id;
        if (!/^[A-Za-z0-9_-]+$/.test(userId)) return jsonError('Profile photo uploads are unavailable.', 503);
        const folder = `avatars/${userId}`;
        const publicId = `${folder}/${crypto.randomUUID()}`;
        const timestamp = Math.floor(Date.now() / 1000);
        const signature = await signCloudinaryParams({ public_id: publicId, timestamp }, config.apiSecret);
        return Response.json({
          signature,
          timestamp,
          apiKey: config.apiKey,
          cloudName: config.cloudName,
          publicId,
        });
      }

      if (operation === 'updatePhoneSetup') {
        const payload = (body as { payload?: unknown }).payload;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return jsonError('Invalid phone setup.', 400);
        }
        const fields = payload as Record<string, unknown>;
        if (
          Object.keys(fields).some((key) => !['phoneNumber', 'countryCode', 'countryName', 'phoneCountryCode'].includes(key)) ||
          typeof fields.phoneNumber !== 'string' || !/^\+[1-9]\d{7,14}$/.test(fields.phoneNumber) ||
          typeof fields.countryCode !== 'string' || typeof fields.countryName !== 'string' ||
          typeof fields.phoneCountryCode !== 'string'
        ) return jsonError('Invalid phone setup.', 400);

        const allowedCallingCodes: Record<string, string> = { NG: '234', KE: '254', GH: '233' };
        const expectedCallingCode = allowedCallingCodes[fields.countryCode];
        if (expectedCallingCode && (
          fields.phoneCountryCode !== expectedCallingCode || !fields.phoneNumber.startsWith(`+${expectedCallingCode}`)
        )) {
          return jsonError('Phone number country does not match the selected country.', 400);
        }
        const { data: duplicate, error: duplicateError } = await admin
          .from('users')
          .select('_id')
          .or(`phone.eq.${fields.phoneNumber},phoneNumber.eq.${fields.phoneNumber}`)
          .neq('_id', currentUser._id)
          .limit(1)
          .maybeSingle();
        if (duplicateError) return jsonError('Could not validate this phone number. Please try again.', 500);
        if (duplicate) return jsonError('This phone number is already linked to another account.', 409);

        const accessStatus = ['NG', 'KE', 'GH'].includes(fields.countryCode) ? 'available' : 'country_restricted';
        const { error: updateError } = await admin.from('users').update({
          phone: fields.phoneNumber,
          phoneNumber: fields.phoneNumber,
          countryCode: fields.countryCode,
          countryName: fields.countryName,
          phoneCountryCode: fields.phoneCountryCode,
          phoneSetupCompleted: true,
          phoneVerified: false,
          accessStatus,
          updatedAt: Date.now(),
        }).eq('_id', currentUser._id);
        if (updateError) return jsonError('Could not save your phone number. Please try again.', 500);
        return Response.json(accessStatus);
      }

      const payload = (body as { payload?: unknown }).payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return jsonError('Invalid profile update.', 400);
      if (operation === 'updateUserProfile') {
        const fields = payload as Record<string, unknown>;
        const allowedFields = new Set([
          'name', 'username', 'bio', 'locationName', 'avatarUrl',
          'avatarCloudinaryPublicId', 'publicIdentityType', 'dateOfBirth', 'birthDateVisibility',
          'avatarStorageId',
        ]);
        if (Object.keys(fields).some((field) => !allowedFields.has(field))) {
          return jsonError('Invalid profile update.', 400);
        }
        if (Object.prototype.hasOwnProperty.call(fields, 'avatarStorageId')) {
          return jsonError('Convex Storage avatars are not available through the Supabase profile backend.', 409);
        }
        for (const field of ['name', 'username', 'bio', 'locationName', 'avatarUrl', 'dateOfBirth']) {
          if (Object.prototype.hasOwnProperty.call(fields, field) && typeof fields[field] !== 'string') {
            return jsonError('Invalid profile update.', 400);
          }
        }
        if (Object.prototype.hasOwnProperty.call(fields, 'avatarCloudinaryPublicId')) {
          const publicId = fields.avatarCloudinaryPublicId;
          const folder = `avatars/${currentUser._id}/`;
          if (
            typeof publicId !== 'string' ||
            !publicId.startsWith(folder) ||
            publicId.length <= folder.length ||
            typeof fields.avatarUrl !== 'string'
          ) {
            return jsonError('Invalid profile update.', 400);
          }
          const config = getCloudinaryConfig();
          if (!config) return jsonError('Profile photo updates are unavailable.', 503);
          if (!isOwnedCloudinaryAvatarUrl(fields.avatarUrl, config.cloudName, publicId)) {
            return jsonError('Invalid profile update.', 400);
          }
        }
        if (Object.prototype.hasOwnProperty.call(fields, 'publicIdentityType')
          && !['display_name', 'username', 'both'].includes(String(fields.publicIdentityType))) {
          return jsonError('Invalid profile update.', 400);
        }
        if (Object.prototype.hasOwnProperty.call(fields, 'birthDateVisibility')
          && !['public', 'age_only', 'private'].includes(String(fields.birthDateVisibility))) {
          return jsonError('Invalid profile update.', 400);
        }

        const { data, error } = await admin.rpc('update_lalao_user_profile', {
          p_user_id: currentUser._id,
          p_payload: fields,
        });
        if (error) {
          if (error.code === '23505' && error.message === 'Username already taken') return jsonError(error.message, 409);
          if (error.code === 'P0002') return jsonError('Lalao profile not found.', 404);
          if (error.code === '55000') return jsonError('This profile photo uses legacy storage and cannot be replaced yet.', 409);
          if (error.code === '22023') return jsonError('Invalid profile update.', 400);
          return jsonError('Could not update your Lalao profile. Please try again.', 500);
        }
        const avatarCleanupPending = await processAvatarCleanup(admin, currentUser._id);
        return Response.json({ userId: data, avatarCleanupPending });
      }

      if (operation === 'updateUserPhone') {
        const payload = (body as { payload?: unknown }).payload;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return jsonError('Invalid phone update.', 400);
        }
        const fields = payload as Record<string, unknown>;
        if (
          Object.keys(fields).length !== 1 ||
          typeof fields.phoneNumber !== 'string'
        ) {
          return jsonError('Invalid phone update.', 400);
        }
        const { error } = await admin.rpc('update_lalao_user_phone', {
          p_user_id: currentUser._id,
          p_phone_number: fields.phoneNumber,
        });
        if (error) {
          if (error.code === '23505') return jsonError(error.message, 409);
          if (error.code === 'P0002') return jsonError('Lalao profile not found.', 404);
          if (error.code === '22023') return jsonError('Invalid phone number.', 400);
          return jsonError('Could not update your phone number. Please try again.', 500);
        }
        return Response.json(null);
      }

      const { data, error } = await admin.rpc('update_lalao_user_onboarding', {
        p_user_id: currentUser._id,
        p_operation: operation,
        p_payload: payload as Record<string, unknown>,
      });
      if (error) {
        if (error.code === '23505' && error.message === 'Username already taken') return jsonError(error.message, 409);
        if (error.code === 'P0002') return jsonError('Lalao profile not found.', 404);
        return jsonError('Could not update your Lalao profile. Please try again.', 500);
      }
      return Response.json(data);
    } catch {
      // Do not return PostgREST errors, request contents, JWTs, or database values.
      return jsonError('Could not load your Lalao profile. Please try again.', 500);
    }
  }, { allowUnmappedProvisioning: true });

export default {
  fetch: async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: PUBLIC_CORS_HEADERS });
    }
    if (request.method === 'POST') {
      try {
        const cloned = (await request.clone().json()) as { operation?: unknown; payload?: unknown };
        if (cloned && typeof cloned === 'object' && !Array.isArray(cloned)) {
          const op = cloned.operation;
          if (op === 'exchangeAuthCode' || op === 'refreshPlaysoleToken') {
            const safePayload =
              cloned.payload && typeof cloned.payload === 'object' && !Array.isArray(cloned.payload)
                ? (cloned.payload as Record<string, unknown>)
                : {};
            return await handlePublicPlaysoleAuth(op, safePayload);
          }
        }
      } catch {
        // Fall through to authenticatedFetch which handles invalid JSON.
      }
    }
    return authenticatedFetch(request);
  },
};
