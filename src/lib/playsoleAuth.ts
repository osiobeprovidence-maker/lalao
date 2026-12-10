/**
 * Playsole One OAuth 2.0 / OIDC Authentication Client
 * Conforms to RFC 7636 (PKCE), RFC 7009 (Token Revocation), and OIDC 1.0.
 * Specification: https://one.playsole.xyz/developers
 *
 * Configuration (fail-closed):
 *   - `VITE_PLAYSOLE_ISSUER` + `VITE_PLAYSOLE_CLIENT_ID` must both be set for
 *     Playsole to be enabled in this environment.
 *   - Missing configuration -> PLAYSOLE_ENABLED = false (button hidden,
 *     no network calls against any issuer).
 *   - There is intentionally NO implicit production fallback.
 */

import { invokeSupabaseFunction, isSupabaseDataBackendEnabled } from './supabase';

const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const playsoleIssuer = viteEnv?.VITE_PLAYSOLE_ISSUER;
const playsoleClientId = viteEnv?.VITE_PLAYSOLE_CLIENT_ID;

export const PLAYSOLE_ENABLED = Boolean(playsoleIssuer && playsoleClientId);

export const PLAYSOLE_CONFIG = {
  issuer: playsoleIssuer ?? '',
  authorizeEndpoint: playsoleIssuer ? `${playsoleIssuer}/authorize` : '',
  tokenEndpoint: playsoleIssuer ? `${playsoleIssuer}/token` : '',
  userinfoEndpoint: playsoleIssuer ? `${playsoleIssuer}/userinfo` : '',
  revokeEndpoint: playsoleIssuer ? `${playsoleIssuer}/revoke` : '',
  clientId: playsoleClientId ?? '',
  scopes: 'openid profile email',
  storageKey: 'lalao_playsole_session',
  linkChallengeKey: 'lalao_playsole_link_challenge',
  pkceVerifierKey: 'playsole_pkce_verifier',
  authStateKey: 'playsole_auth_state',
  oidcNonceKey: 'playsole_oidc_nonce',
};

export interface PlaysoleTokenResponse {
  access_token: string;
  id_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type?: string;
  scope?: string;
}

export interface PlaysoleUserProfile {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  tenant_id?: string;
  mfa_enabled?: boolean;
  updated_at?: number;
}

export interface PlaysoleSession {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  user: PlaysoleUserProfile;
  loginStatus?: 'ready' | 'link_required' | 'email_verification_required';
  sessionProof?: string;
}

/** Apply and validate a refresh response without changing the selected OIDC subject. */
export function applyPlaysoleRefreshResponse(
  current: PlaysoleSession,
  tokenData: PlaysoleTokenResponse,
  now = Date.now(),
): PlaysoleSession {
  if (!tokenData || typeof tokenData.access_token !== 'string' || typeof tokenData.id_token !== 'string') {
    throw new Error('Playsole token refresh returned an incomplete response.');
  }
  const claims = decodeJwtPayload<any>(tokenData.id_token);
  const expectedIssuer = PLAYSOLE_CONFIG.issuer || 'https://one.playsole.xyz';
  const expectedClientId = PLAYSOLE_CONFIG.clientId || 'lalao';
  const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
  if (
    !claims ||
    claims.iss !== expectedIssuer ||
    !audiences.includes(expectedClientId) ||
    claims.sub !== current.user.sub ||
    typeof claims.exp !== 'number' ||
    claims.exp <= Math.floor(now / 1000)
  ) {
    throw new Error('Refreshed Playsole identity token did not match the active account. Sign in with Playsole again.');
  }

  const advertisedSeconds = Number(tokenData.expires_in);
  const advertisedExpiresAt = Number.isFinite(advertisedSeconds) && advertisedSeconds > 0
    ? now + advertisedSeconds * 1000
    : claims.exp * 1000;
  return {
    ...current,
    accessToken: tokenData.access_token,
    idToken: tokenData.id_token,
    refreshToken: tokenData.refresh_token || current.refreshToken,
    expiresAt: Math.min(claims.exp * 1000, advertisedExpiresAt),
  };
}

/** Refresh only when the session is near expiry; exposed for focused policy tests. */
export async function refreshPlaysoleSession(
  current: PlaysoleSession,
  refresh: (refreshToken: string) => Promise<PlaysoleTokenResponse>,
  now = Date.now(),
): Promise<PlaysoleSession> {
  if (current.expiresAt - now >= 5 * 60 * 1000) return current;
  if (!current.refreshToken) {
    if (current.expiresAt > now) return current;
    throw new Error('Your Playsole session expired. Sign in with Playsole again.');
  }
  const response = await refresh(current.refreshToken);
  return applyPlaysoleRefreshResponse(current, response, now);
}

/**
 * Base64URL encoder without padding
 */
function base64UrlEncode(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Generate a cryptographically random PKCE code verifier (RFC 7636)
 */
function generateCodeVerifier(): string {
  const randomBytes = new Uint8Array(32);
  window.crypto.getRandomValues(randomBytes);
  return base64UrlEncode(randomBytes);
}

/**
 * Generate a SHA-256 PKCE code challenge from a verifier
 */
async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const hash = await window.crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(hash);
}

/**
 * Generate a random CSRF state string
 */
function generateState(): string {
  const randomBytes = new Uint8Array(16);
  window.crypto.getRandomValues(randomBytes);
  return base64UrlEncode(randomBytes);
}

/**
 * Decode payload from JWT (id_token) safely without external deps
 */
export function decodeJwtPayload<T = any>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.warn('Failed to parse JWT payload', e);
    return null;
  }
}


/**
 * Get current Redirect URI based on window location
 */
export function getPlaysoleRedirectUri(): string {
  return `${window.location.origin}/auth/playsole/callback`;
}

const PLAYSOLE_PKCE_FALLBACK_KEY = 'lalao_playsole_pkce_bundle';
const PLAYSOLE_PKCE_TTL_MS = 10 * 60 * 1000;

export function storePlaysolePkceBundle(
  bundle: { verifier: string; state: string; nonce: string },
  now = Date.now(),
): void {
  sessionStorage.setItem(PLAYSOLE_CONFIG.pkceVerifierKey, bundle.verifier);
  sessionStorage.setItem(PLAYSOLE_CONFIG.authStateKey, bundle.state);
  sessionStorage.setItem(PLAYSOLE_CONFIG.oidcNonceKey, bundle.nonce);
  try {
    localStorage.setItem(
      PLAYSOLE_PKCE_FALLBACK_KEY,
      JSON.stringify({ ...bundle, createdAt: now }),
    );
  } catch {
    // Ignore localStorage quota/privacy errors; sessionStorage remains primary.
  }
}

export function consumePlaysolePkceBundle(now = Date.now()): {
  verifier: string | null;
  expectedState: string | null;
  expectedNonce: string | null;
} {
  let verifier = sessionStorage.getItem(PLAYSOLE_CONFIG.pkceVerifierKey);
  let expectedState = sessionStorage.getItem(PLAYSOLE_CONFIG.authStateKey);
  let expectedNonce = sessionStorage.getItem(PLAYSOLE_CONFIG.oidcNonceKey);

  sessionStorage.removeItem(PLAYSOLE_CONFIG.pkceVerifierKey);
  sessionStorage.removeItem(PLAYSOLE_CONFIG.authStateKey);
  sessionStorage.removeItem(PLAYSOLE_CONFIG.oidcNonceKey);

  let rawFallback: string | null = null;
  try {
    rawFallback = localStorage.getItem(PLAYSOLE_PKCE_FALLBACK_KEY);
    localStorage.removeItem(PLAYSOLE_PKCE_FALLBACK_KEY);
  } catch {
    rawFallback = null;
  }

  if ((!verifier || !expectedState || !expectedNonce) && rawFallback) {
    try {
      const parsed = JSON.parse(rawFallback) as {
        verifier?: string;
        state?: string;
        nonce?: string;
        createdAt?: number;
      };
      const isFresh = typeof parsed.createdAt === 'number' && now - parsed.createdAt <= PLAYSOLE_PKCE_TTL_MS;
      if (isFresh) {
        verifier = verifier || parsed.verifier || null;
        expectedState = expectedState || parsed.state || null;
        expectedNonce = expectedNonce || parsed.nonce || null;
      }
    } catch {
      // Ignore malformed fallback bundle.
    }
  }

  return { verifier, expectedState, expectedNonce };
}

/**
 * Initiate Playsole One Login
 * Redirects the user to Playsole's authorization screen with PKCE.
 */
export async function initiatePlaysoleLogin(options?: { prompt?: 'select_account' | 'consent' | 'login'; loginHint?: string; linkChallenge?: string }): Promise<void> {
  if (!PLAYSOLE_ENABLED) throw new Error('Playsole sign-in is not configured in this environment.');
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  const state = generateState();
  const nonce = generateState();
  const redirectUri = getPlaysoleRedirectUri();

  // Persist PKCE verifier, state, and nonce in sessionStorage with a short-lived
  // localStorage fallback so installed mobile PWAs survive cross-origin redirects.
  storePlaysolePkceBundle({ verifier, state, nonce });
  if (options?.linkChallenge) {
    sessionStorage.setItem(PLAYSOLE_CONFIG.linkChallengeKey, options.linkChallenge);
  } else {
    sessionStorage.removeItem(PLAYSOLE_CONFIG.linkChallengeKey);
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: PLAYSOLE_CONFIG.clientId,
    redirect_uri: redirectUri,
    scope: PLAYSOLE_CONFIG.scopes,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    nonce,
  });

  if (options?.prompt) {
    params.set('prompt', options.prompt);
  }
  if (options?.loginHint) {
    params.set('login_hint', options.loginHint);
  }

  const authUrl = `${PLAYSOLE_CONFIG.authorizeEndpoint}?${params.toString()}`;
  window.location.href = authUrl;
}

/**
 * Direct token exchange via fetch using PKCE
 */
async function directTokenExchange(code: string, verifier: string, redirectUri: string): Promise<PlaysoleTokenResponse> {
  const tokenRes = await fetch(PLAYSOLE_CONFIG.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: PLAYSOLE_CONFIG.clientId,
      code_verifier: verifier,
    }),
  });

  if (!tokenRes.ok) {
    let errorDesc = 'Failed to exchange authorization code.';
    try {
      const errJson = await tokenRes.json();
      errorDesc = errJson.error_description || errJson.error || errorDesc;
    } catch {
      // ignore
    }
    throw new Error(errorDesc);
  }

  return await tokenRes.json();
}

export async function handlePlaysoleCallback(
  code: string,
  state: string,
  exchangeFn?: (args: { code: string; codeVerifier: string; redirectUri: string; nonce: string; intent: 'login' | 'link' }) => Promise<{ tokens: PlaysoleTokenResponse; userProfile?: PlaysoleUserProfile; loginStatus?: 'ready' | 'link_required' | 'email_verification_required' }>,
  options?: { persist?: boolean; intent?: 'login' | 'link' },
): Promise<PlaysoleSession> {
  if (!PLAYSOLE_ENABLED) {
    throw new Error('Playsole sign-in is not configured in this environment.');
  }
  const { expectedState, expectedNonce, verifier } = consumePlaysolePkceBundle();

  if (!verifier) {
    throw new Error('PKCE verification error: Code verifier missing from session.');
  }

  if (!expectedState || !state || expectedState !== state) {
    throw new Error('Security verification failed: OAuth state mismatch.');
  }
  if (!expectedNonce) throw new Error('Security verification failed: OIDC nonce is missing.');

  const redirectUri = getPlaysoleRedirectUri();

  let tokenData: PlaysoleTokenResponse;
  let userProfile: PlaysoleUserProfile = { sub: '' };
  let loginStatus: PlaysoleSession['loginStatus'];

  if (exchangeFn) {
    let lastError: any = null;
    let serverResult: any = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        serverResult = await exchangeFn({ code, codeVerifier: verifier, redirectUri, nonce: expectedNonce, intent: options?.intent || 'login' });
        break;
      } catch (serverErr: any) {
        lastError = serverErr;
        const msg = String(serverErr?.message || serverErr);
        if (msg.includes('Connection lost') && attempt === 1) {
          // Wait 500ms and retry once if the connection was briefly interrupted
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        break;
      }
    }

    if (!serverResult) {
      throw new Error(lastError?.message || 'Server failed to exchange Playsole authorization code.');
    }

    tokenData = serverResult.tokens;
    loginStatus = serverResult.loginStatus;
    if (serverResult.userProfile) {
      userProfile = serverResult.userProfile;
    }
    if (typeof serverResult.sessionProof === 'string' && serverResult.sessionProof.trim()) {
      (tokenData as PlaysoleTokenResponse & { _sessionProof?: string })._sessionProof = serverResult.sessionProof.trim();
    }
  } else {
    tokenData = await directTokenExchange(code, verifier, redirectUri);
  }

  const idClaims = decodeJwtPayload<any>(tokenData.id_token);
  const audiences = Array.isArray(idClaims?.aud) ? idClaims.aud : [idClaims?.aud];
  if (
    !idClaims ||
    idClaims.iss !== PLAYSOLE_CONFIG.issuer ||
    !audiences.includes(PLAYSOLE_CONFIG.clientId) ||
    (typeof idClaims.nonce === 'string' && idClaims.nonce !== expectedNonce) ||
    !idClaims.sub ||
    typeof idClaims.exp !== 'number' ||
    idClaims.exp <= Math.floor(Date.now() / 1000) ||
    (userProfile.sub && userProfile.sub !== idClaims.sub)
  ) {
    throw new Error('Security verification failed: Playsole identity token did not match this sign-in request.');
  }

  // Trust the signed token's expiry over the advertised access token lifetime.
  const idTokenExpiresAt = idClaims.exp * 1000;
  const advertisedExpiresAt = Date.now() + (tokenData.expires_in || 3600) * 1000;

  // Fetch or decode user profile if not already provided by backend
  if (!userProfile.sub) {
    try {
      const userinfoRes = await fetch(PLAYSOLE_CONFIG.userinfoEndpoint, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
      });
      if (userinfoRes.ok) {
        userProfile = await userinfoRes.json();
      } else {
        userProfile = {
          sub: idClaims.sub,
          email: idClaims.email,
          email_verified: idClaims.email_verified,
          name: idClaims.name,
          picture: idClaims.picture,
          tenant_id: idClaims.tenant_id,
        };
      }
    } catch {
      userProfile = {
        sub: idClaims.sub,
        email: idClaims.email,
        email_verified: idClaims.email_verified,
        name: idClaims.name,
        picture: idClaims.picture,
        tenant_id: idClaims.tenant_id,
      };
    }
  }

  const session: PlaysoleSession = {
    accessToken: tokenData.access_token,
    idToken: tokenData.id_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: Math.min(idTokenExpiresAt, advertisedExpiresAt),
    user: userProfile,
    loginStatus,
    ...((tokenData as PlaysoleTokenResponse & { _sessionProof?: string })._sessionProof
      ? { sessionProof: (tokenData as PlaysoleTokenResponse & { _sessionProof?: string })._sessionProof }
      : {}),
  };

  if (options?.persist !== false) savePlaysoleSession(session);
  return session;
}

/**
 * Persist Playsole session to localStorage and emit change event
 */
export function savePlaysoleSession(session: PlaysoleSession): void {
  const { loginStatus: _loginStatus, ...persistedSession } = session;
  sessionStorage.setItem(PLAYSOLE_CONFIG.storageKey, JSON.stringify(persistedSession));
  // Remove sessions persisted by older versions after migrating them to the
  // tab-scoped store. This avoids retaining refresh tokens across browser restarts.
  localStorage.removeItem(PLAYSOLE_CONFIG.storageKey);
  window.dispatchEvent(new Event('playsole_auth_changed'));
}

/**
 * Retrieve saved Playsole session from localStorage
 */
export function getPlaysoleSession(): PlaysoleSession | null {
  if (!PLAYSOLE_ENABLED) return null;
  try {
    const stored = sessionStorage.getItem(PLAYSOLE_CONFIG.storageKey)
      || localStorage.getItem(PLAYSOLE_CONFIG.storageKey);
    if (!stored) return null;
    const session = JSON.parse(stored) as PlaysoleSession;
    if (!sessionStorage.getItem(PLAYSOLE_CONFIG.storageKey)) {
      sessionStorage.setItem(PLAYSOLE_CONFIG.storageKey, stored);
      localStorage.removeItem(PLAYSOLE_CONFIG.storageKey);
    }
    return session;
  } catch {
    return null;
  }
}

/**
 * Refresh Playsole Access/ID Token if near expiration.
 *
 * Playsole One is a confidential OIDC client: the refresh grant requires the
 * client secret, so it must be performed by the Convex refresh action rather
 * than directly from the browser.
 */
let playsoleRefreshInFlight: Promise<string | null> | null = null;

/**
 * Only these provider responses mean the stored refresh token is genuinely
 * dead. Everything else (network hiccups, Convex restarts, deployment
 * interruptions) is transient and must not sign the user out.
 */
function isDefinitiveRefreshFailure(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('expired or was already used') ||
    lower.includes('invalid_grant') ||
    lower.includes('not configured')
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function refreshPlaysoleTokenIfNeeded(): Promise<string | null> {
  const session = getPlaysoleSession();
  if (!session) return null;

  // Refresh proactively while the session still has plenty of life left. The
  // refresh grant rotates the refresh token, so waiting until the last minute
  // leaves no room to retry if the provider is briefly unavailable.
  if (session.expiresAt - Date.now() >= 5 * 60 * 1000) {
    return session.idToken;
  }

  if (playsoleRefreshInFlight) return playsoleRefreshInFlight;

  playsoleRefreshInFlight = (async (): Promise<string | null> => {
    const current = getPlaysoleSession();
    if (!current) return null;

    try {
      if (!isSupabaseDataBackendEnabled()) {
        throw new Error('Playsole token refresh is unavailable. Sign in with Playsole again.');
      }

      const refreshedSession = await refreshPlaysoleSession(current, async (refreshToken) => {
        let tokenData: PlaysoleTokenResponse | null = null;
        let lastError: Error | null = null;
        const backoffMs = [0, 500, 1500];
        for (const delay of backoffMs) {
          if (delay) await sleep(delay);
          try {
            tokenData = await invokeSupabaseFunction<PlaysoleTokenResponse>('app-user', {
              operation: 'refreshPlaysoleToken',
              payload: {
                refreshToken,
                ...(current.sessionProof ? { sessionProof: current.sessionProof } : {}),
              },
            });
            lastError = null;
            break;
          } catch (err) {
            lastError = err instanceof Error ? err : new Error(String(err));
            const code = (err as { code?: string } | null)?.code;
            if (code === 'SESSION_RESET_REQUIRED' || isDefinitiveRefreshFailure(lastError.message)) break;
          }
        }
        if (!tokenData) throw lastError ?? new Error('Playsole token refresh failed.');
        return tokenData;
      });

      if (refreshedSession !== current) savePlaysoleSession(refreshedSession);
      return refreshedSession.idToken;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string } | null)?.code;
      console.warn('Playsole token refresh failed:', message);
      if (code === 'SESSION_RESET_REQUIRED') {
        clearPlaysoleSession();
        return null;
      }
      // Keep using the current token if it has not expired yet.
      if (current.expiresAt > Date.now()) return current.idToken;
      // A transient failure (network, Convex restart, deployment hiccup) must
      // not destroy a still-valid refresh token: leave the session in place so
      // the next attempt can recover instead of forcing a fresh sign-in.
      if (!isDefinitiveRefreshFailure(message)) return null;
      clearPlaysoleSession();
      return null;
    } finally {
      playsoleRefreshInFlight = null;
    }
  })();

  return playsoleRefreshInFlight;
}

/** Clear the tab-scoped Playsole session and notify listeners. */
export function clearPlaysoleSession(): void {
  const hadSession = Boolean(
    sessionStorage.getItem(PLAYSOLE_CONFIG.storageKey)
    || localStorage.getItem(PLAYSOLE_CONFIG.storageKey)
  );
  sessionStorage.removeItem(PLAYSOLE_CONFIG.storageKey);
  localStorage.removeItem(PLAYSOLE_CONFIG.storageKey);
  if (hadSession) window.dispatchEvent(new Event('playsole_auth_changed'));
}


/**
 * Revoke Playsole tokens (RFC 7009) and clear local session
 */
export async function logoutPlaysole(): Promise<void> {
  if (!PLAYSOLE_ENABLED) {
    clearPlaysoleSession();
    return;
  }
  const session = getPlaysoleSession();
  if (session?.refreshToken) {
    try {
      await fetch(PLAYSOLE_CONFIG.revokeEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: PLAYSOLE_CONFIG.clientId,
          token: session.refreshToken,
          token_type_hint: 'refresh_token',
        }),
      });
    } catch (e) {
      console.warn('Playsole revocation failed:', e);
    }
  }

  clearPlaysoleSession();
}
