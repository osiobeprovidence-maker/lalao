import {
  createPlaysoleSessionProof,
  parseSessionResetPolicy,
  SESSION_RESET_ERROR_CODE,
  SESSION_RESET_ERROR_MESSAGE,
  verifyPlaysoleSessionProof,
} from './sessionResetPolicy.ts';

export const PLAYSOLE_ISSUER = 'https://one.playsole.xyz';

export const PUBLIC_CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
};

function publicJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: PUBLIC_CORS_HEADERS });
}

export function decodeAndValidatePlaysoleIdToken(
  idToken: unknown,
  expectedClientId: string,
): Record<string, unknown> | null {
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='))) as Record<string, unknown>;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.iss !== PLAYSOLE_ISSUER) return null;
    if (!audiences.includes(expectedClientId)) return null;
    if (typeof claims.sub !== 'string' || !claims.sub) return null;
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;
    return claims;
  } catch {
    return null;
  }
}

export async function handlePublicPlaysoleAuth(
  operation: 'exchangeAuthCode' | 'refreshPlaysoleToken',
  safePayload: Record<string, unknown>,
  envOverride?: { get(name: string): string | undefined },
): Promise<Response> {
  const runtimeEnv = envOverride ?? (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno?.env;
  const clientId = runtimeEnv?.get('PLAYSOLE_CLIENT_ID') || '';
  const clientSecret = runtimeEnv?.get('PLAYSOLE_CLIENT_SECRET') || '';
  if (!clientId || !clientSecret) return publicJson({ error: 'Playsole OAuth is not configured.' }, 503);

  if (operation === 'exchangeAuthCode') {
    const code = typeof safePayload.code === 'string' ? safePayload.code : '';
    const codeVerifier = typeof safePayload.codeVerifier === 'string' ? safePayload.codeVerifier : '';
    const redirectUri = typeof safePayload.redirectUri === 'string' ? safePayload.redirectUri : '';
    if (!code || !codeVerifier || !redirectUri) return publicJson({ error: 'Missing OAuth parameters.' }, 400);
    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      client_id: clientId,
      client_secret: clientSecret,
    });
    let tokenRes: Response;
    try {
      tokenRes = await fetch(`${PLAYSOLE_ISSUER}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString(),
      });
    } catch {
      return publicJson({ error: 'Playsole token exchange temporarily unavailable.' }, 502);
    }
    if (!tokenRes.ok) return publicJson({ error: 'Playsole token exchange failed.' }, 401);
    const tokenData = await tokenRes.json();
    const idClaims = decodeAndValidatePlaysoleIdToken(tokenData.id_token, clientId);
    if (!idClaims) return publicJson({ error: 'Playsole ID token validation failed.' }, 401);

    const sessionPolicy = parseSessionResetPolicy(
      runtimeEnv?.get('LALAO_SESSION_RESET_AFTER'),
      runtimeEnv?.get('LALAO_SESSION_GENERATION'),
    );
    let sessionProof: string | undefined;
    if (sessionPolicy.resetAfterEpochSeconds > 0) {
      const proofSecret = runtimeEnv?.get('LALAO_SESSION_PROOF_SECRET')?.trim() || '';
      if (!proofSecret) {
        return publicJson({ error: 'Session security configuration is unavailable.' }, 503);
      }
      sessionProof = await createPlaysoleSessionProof(
        String(idClaims.sub),
        sessionPolicy.sessionGeneration,
        proofSecret,
      );
    }

    return publicJson({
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
      ...(sessionProof ? { sessionProof } : {}),
    });
  }

  const refreshToken = typeof safePayload.refreshToken === 'string' ? safePayload.refreshToken : '';
  if (!refreshToken) return publicJson({ error: 'Missing refresh token.' }, 400);

  const sessionPolicy = parseSessionResetPolicy(
    runtimeEnv?.get('LALAO_SESSION_RESET_AFTER'),
    runtimeEnv?.get('LALAO_SESSION_GENERATION'),
  );
  const incomingProof = typeof safePayload.sessionProof === 'string' ? safePayload.sessionProof.trim() : '';
  const proofSecret = runtimeEnv?.get('LALAO_SESSION_PROOF_SECRET')?.trim() || '';

  if (sessionPolicy.resetAfterEpochSeconds > 0) {
    if (!proofSecret) {
      return publicJson({ error: 'Session security configuration is unavailable.' }, 503);
    }
    if (!incomingProof) {
      return publicJson(
        {
          error: SESSION_RESET_ERROR_MESSAGE,
          code: SESSION_RESET_ERROR_CODE,
          sessionGeneration: sessionPolicy.sessionGeneration,
        },
        401,
      );
    }
  }

  const bodyParams = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
  let tokenRes: Response;
  try {
    tokenRes = await fetch(`${PLAYSOLE_ISSUER}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
    });
  } catch {
    return publicJson({ error: 'Playsole token refresh temporarily unavailable.' }, 502);
  }
  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    const isDefinitive = errText.toLowerCase().includes('invalid_grant');
    return publicJson(
      { error: isDefinitive ? 'Playsole refresh token expired or was already used (invalid_grant).' : 'Playsole token refresh failed.' },
      tokenRes.status >= 500 ? 502 : 401,
    );
  }
  const tokenData = await tokenRes.json();
  const idClaims = decodeAndValidatePlaysoleIdToken(tokenData.id_token, clientId);
  if (!idClaims) return publicJson({ error: 'Playsole ID token validation failed.' }, 401);

  if (sessionPolicy.resetAfterEpochSeconds > 0) {
    const isProofValid = await verifyPlaysoleSessionProof(
      incomingProof,
      String(idClaims.sub),
      sessionPolicy.sessionGeneration,
      proofSecret,
    );
    if (!isProofValid) {
      return publicJson(
        {
          error: SESSION_RESET_ERROR_MESSAGE,
          code: SESSION_RESET_ERROR_CODE,
          sessionGeneration: sessionPolicy.sessionGeneration,
        },
        401,
      );
    }
  }

  return publicJson({
    access_token: tokenData.access_token,
    id_token: tokenData.id_token,
    refresh_token: typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : undefined,
    expires_in: typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600,
    token_type: typeof tokenData.token_type === 'string' ? tokenData.token_type : undefined,
    scope: typeof tokenData.scope === 'string' ? tokenData.scope : undefined,
  });
}
