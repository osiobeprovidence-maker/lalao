import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { handlePlaysoleCallback, initiatePlaysoleLogin, PLAYSOLE_CONFIG, savePlaysoleSession } from '../../lib/playsoleAuth';
import { createLalaoSupabaseClient, invokeSupabaseFunction, isSupabaseConfigured } from '../../lib/supabase';
import { AppIcon } from '../../components/common/AppIcon';
import { Loader2, AlertCircle, ArrowLeft, CheckCircle } from 'lucide-react';

export const PlaysoleCallbackPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [statusMessage, setStatusMessage] = useState('Verifying credentials with Playsole One...');
  const [error, setError] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const [isLinkFlow, setIsLinkFlow] = useState(false);
  const processedRequestRef = useRef<string | null>(null);
  const linkChallengeRef = useRef<string | null>(null);

  useEffect(() => {
    // Process each callback (code/state/error) exactly once. This also lets a
    // failed attempt be retried in the same tab with a fresh authorization.
    const requestSignature = searchParams.toString();
    if (processedRequestRef.current === requestSignature) return;
    processedRequestRef.current = requestSignature;
    setIsComplete(false);
    setError(null);
    setStatusMessage('Verifying credentials with Playsole One...');

    const processAuth = async () => {
      const code = searchParams.get('code');
      const state = searchParams.get('state');
      const errorParam = searchParams.get('error');
      const errorDesc = searchParams.get('error_description');
      const linkChallenge = sessionStorage.getItem(PLAYSOLE_CONFIG.linkChallengeKey);
      linkChallengeRef.current = linkChallenge;
      setIsLinkFlow(Boolean(linkChallenge));

      if (errorParam) {
        if (errorParam === 'access_denied') {
          setError('Authorization was cancelled.');
        } else {
          setError(errorDesc || `Authentication failed (${errorParam}).`);
        }
        return;
      }

      if (!code) {
        setError('Missing authorization code from Playsole One.');
        return;
      }

      try {
        if (!isSupabaseConfigured()) throw new Error('Playsole sign-in is not configured for this application. Please try again later.');
        setStatusMessage('Exchanging authorization code...');
        const exchangeFn = (args: any) => invokeSupabaseFunction<any>('app-user', { operation: 'exchangeAuthCode', payload: args });

        const session = await handlePlaysoleCallback(code, state || '', exchangeFn, {
          persist: false,
          intent: linkChallenge ? 'link' : 'login',
        });
        if (!linkChallenge && session.loginStatus === 'link_required') {
          setError('A Lalao account may already use this sign-in email. Sign in to that account first, then link Playsole from Security & Authentication.');
          return;
        }
        if (!linkChallenge && session.loginStatus === 'email_verification_required') {
          setError('Verify your email with Playsole One before using it to sign in to Lalao.');
          return;
        }

        const viteEnv: Record<string, string | undefined> =
          ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {}) as Record<string, string | undefined>;
        const client = createLalaoSupabaseClient(
          { url: viteEnv.VITE_SUPABASE_URL!, publishableKey: viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY! },
          async () => session.idToken,
        );

        // The single-use challenge was created under the existing account's
        // authenticated session. This mutation separately validates Playsole.
        if (linkChallenge) {
          setStatusMessage('Verifying the additional sign-in method...');
          const { error: linkErr } = await client.functions.invoke('app-user', {
            body: { operation: 'completeAuthLink', payload: { challenge: linkChallenge } },
          });
          if (linkErr) throw new Error('Could not complete Playsole account linking.');
          sessionStorage.removeItem(PLAYSOLE_CONFIG.linkChallengeKey);
          linkChallengeRef.current = null;
          setStatusMessage('Sign-in method linked. Returning to Lalao...');
          setIsComplete(true);
          return;
        }

        setStatusMessage('Checking your Lalao account...');
        const { data: result, error: resolveErr } = await client.functions.invoke<any>('app-user', {
          body: { operation: 'resolvePlaysoleLogin', payload: {} },
        });
        if (resolveErr || !result) throw new Error('Could not resolve Playsole login.');
        if (result.status === 'link_required') {
          setError('A Lalao account may already use this sign-in email. Sign in to that account first, then link Playsole from Security & Authentication.');
          return;
        }
        if (result.status === 'email_verification_required') {
          setError('Verify your email with Playsole One before using it to sign in to Lalao.');
          return;
        }

        savePlaysoleSession(session);
        setStatusMessage('Welcome! Redirecting to Lalao...');
        let postLoginRedirect = '/app';
        try {
          const stored = sessionStorage.getItem('lalao_post_login_redirect');
          sessionStorage.removeItem('lalao_post_login_redirect');
          if (stored && stored.startsWith('/') && !stored.startsWith('//')) {
            postLoginRedirect = stored;
          }
        } catch {
          // Fall back to the app root when sessionStorage is unavailable.
        }
        navigate(postLoginRedirect, { replace: true });
      } catch (err: any) {
        // Keep provider tokens and authentication internals out of browser logs.
        setError(err?.message || 'An unexpected error occurred during Playsole One authentication.');
      }
    };

    processAuth();
  }, [searchParams, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-theme-surface px-4 py-12">
      <div className="w-full max-w-md p-8 rounded-2xl bg-theme-base border border-theme-divider shadow-xl text-center space-y-6">
        {/* Brand header */}
        <div className="flex items-center justify-center gap-3">
          <AppIcon className="w-10 h-10 rounded-full overflow-hidden object-cover shadow-sm" fallbackClassName="text-[#5E43F3] fill-[#5E43F3]" />
          <div className="text-sm font-semibold text-theme-tertiary">×</div>
          <div className="w-10 h-10 rounded-xl bg-black flex items-center justify-center p-1.5 shadow-sm border border-white/10">
            <img src="https://one.playsole.xyz/logo.svg" alt="Playsole One" className="w-full h-full object-contain" onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = 'https://one.playsole.xyz/brand/logo-icon-256.png';
            }} />
          </div>
        </div>

        {error ? (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-theme-primary">Sign-In Failed</h2>
              <p className="text-sm text-theme-secondary mt-1 max-w-xs mx-auto">{error}</p>
            </div>
            <div className="pt-2 space-y-2.5">
              {isLinkFlow && (
                <button type="button" onClick={() => navigate('/app', { replace: true })} className="w-full py-2.5 rounded-xl bg-[#5E43F3] text-white text-sm font-semibold">
                  Return to account settings
                </button>
              )}
              <button
                type="button"
                onClick={() => initiatePlaysoleLogin(
                  linkChallengeRef.current ? { linkChallenge: linkChallengeRef.current } : undefined,
                )}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl border border-black/10 dark:border-white/15 bg-black text-white hover:bg-neutral-900 text-sm font-semibold transition-all cursor-pointer active:scale-[0.98] shadow-md"
              >
                <img src="https://one.playsole.xyz/brand/playsole-logo.png" alt="Playsole" className="w-4 h-4 object-contain" />
                <span>Re-authorize with Playsole</span>
              </button>

              <Link
                to="/login"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-theme-divider hover:bg-theme-surface-hover text-theme-secondary text-sm font-medium transition-all cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </Link>
            </div>
          </div>
        ) : isComplete ? (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 mx-auto flex items-center justify-center">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-theme-primary">Sign-in method linked</h2>
              <p className="text-sm text-theme-secondary mt-1">Playsole One can now access this Lalao account.</p>
            </div>
            <button type="button" onClick={() => navigate('/app', { replace: true })} className="w-full py-3 rounded-xl bg-[#5E43F3] text-white text-sm font-semibold">
              Return to Lalao
            </button>
          </div>
        ) : (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className="flex justify-center">
              <Loader2 className="w-8 h-8 text-[#5E43F3] animate-spin" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-theme-primary">Signing in with Playsole One</h2>
              <p className="text-sm text-theme-secondary mt-1">{statusMessage}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
