export type FcmServiceAccount = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export type FcmDeliveryOutcome =
  | { status: 'delivered'; messageId?: string }
  | { status: 'invalid_token'; reason: string }
  | { status: 'payload_error'; reason: string }
  | { status: 'auth_error'; reason: string }
  | { status: 'rate_limited'; reason: string }
  | { status: 'transient_error'; reason: string };

export function getFcmServiceAccount(
  envOverride?: { get(name: string): string | undefined },
): FcmServiceAccount | null {
  const env = envOverride ?? (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno?.env;
  if (!env) return null;

  const rawJson = env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (
        typeof parsed.project_id === 'string' &&
        typeof parsed.client_email === 'string' &&
        typeof parsed.private_key === 'string'
      ) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }

  const projectId = env.get('FIREBASE_PROJECT_ID') || '';
  const clientEmail = env.get('FIREBASE_CLIENT_EMAIL') || '';
  const privateKey = (env.get('FIREBASE_PRIVATE_KEY') || '').replace(/\\n/g, '\n');
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function mintFcmAccessToken(
  sa: FcmServiceAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; accessToken: string } | { ok: false; status: 'auth_error' | 'transient_error'; reason: string }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${claimSet}`;

  let signatureB64: string;
  try {
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(sa.privateKey),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
    signatureB64 = base64UrlEncode(new Uint8Array(sig));
  } catch {
    return { ok: false, status: 'auth_error', reason: 'Invalid Firebase service-account private key.' };
  }

  let res: Response;
  try {
    res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${signingInput}.${signatureB64}`,
      }).toString(),
    });
  } catch {
    return { ok: false, status: 'transient_error', reason: 'Google OAuth token endpoint unreachable.' };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status >= 500 ? 'transient_error' : 'auth_error',
      reason: `OAuth token exchange failed (${res.status}).`,
    };
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    return { ok: false, status: 'auth_error', reason: 'OAuth token response missing access_token.' };
  }
  return { ok: true, accessToken: data.access_token };
}

export async function sendFcmV1Message(params: {
  projectId: string;
  accessToken: string;
  deviceToken: string;
  title: string;
  body: string;
  url?: string;
  fetchImpl?: typeof fetch;
}): Promise<FcmDeliveryOutcome> {
  const fetchFn = params.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(params.projectId)}/messages:send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: params.deviceToken,
          notification: {
            title: params.title.slice(0, 120),
            body: params.body.slice(0, 300),
          },
          webpush: params.url ? { fcm_options: { link: params.url } } : undefined,
        },
      }),
    });
  } catch {
    return { status: 'transient_error', reason: 'FCM endpoint unreachable.' };
  }

  if (res.ok) {
    const data = (await res.json().catch(() => ({}))) as { name?: string };
    return { status: 'delivered', messageId: data.name };
  }

  const errText = await res.text().catch(() => '');
  let parsedErrorCode = '';
  let parsedMessage = '';
  try {
    const parsed = JSON.parse(errText) as { error?: { message?: string; details?: Array<{ errorCode?: string }> } };
    parsedMessage = String(parsed?.error?.message ?? '');
    parsedErrorCode = String(parsed?.error?.details?.find((d) => typeof d.errorCode === 'string')?.errorCode ?? '');
  } catch {
    parsedMessage = errText;
  }

  const lowerMsg = parsedMessage.toLowerCase();
  const isUnregistered = res.status === 404 || parsedErrorCode === 'UNREGISTERED';
  const isExplicitInvalidToken =
    res.status === 400 &&
    (lowerMsg.includes('not a valid fcm registration token') || lowerMsg.includes('invalid registration token'));

  if (isUnregistered || isExplicitInvalidToken) {
    return { status: 'invalid_token', reason: 'Device token is definitively invalid or unregistered.' };
  }
  if (res.status === 400) {
    return { status: 'payload_error', reason: 'FCM rejected request payload (device token preserved).' };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: 'auth_error', reason: `FCM authorization failed (${res.status}).` };
  }
  if (res.status === 429) {
    return { status: 'rate_limited', reason: 'FCM rate limit exceeded (device token preserved).' };
  }
  return { status: 'transient_error', reason: `FCM temporary failure (${res.status}).` };
}
