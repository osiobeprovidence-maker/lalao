import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, MapPin, Users, Calendar, Chrome, Loader2 } from 'lucide-react';
import { AppIcon } from '../../components/common/AppIcon';
import { createUserWithEmailAndPassword, signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { initiatePlaysoleLogin, PLAYSOLE_ENABLED } from '../../lib/playsoleAuth';
import { ensureCurrentUserRecord, invokeSupabaseFunction, isSupabaseConfigured, isSupabaseDataBackendEnabled } from '../../lib/supabase';

export const SignUpPage: React.FC = () => {
  const navigate = useNavigate();
  const canUsePlaysole = PLAYSOLE_ENABLED && isSupabaseConfigured();
  const { selectFirebaseIdentity, syncFirebaseUser } = useAuth();
  const provisionUserRecord = async (
    hints: { email?: string; name?: string; avatarUrl?: string },
    options?: { accessToken?: string | null },
  ) => {
    return ensureCurrentUserRecord(hints, options);
  };

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please enter a valid email and password.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      if (!auth) {
        setError('Authentication is not configured in this environment.');
        setIsLoading(false);
        return;
      }
      await selectFirebaseIdentity();
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const readyUser = userCredential.user ?? auth.currentUser;
      if (!readyUser) {
        throw new Error('Authentication is still loading. Please try again.');
      }
      syncFirebaseUser(readyUser);
      const freshIdToken = await readyUser.getIdToken(true);

      let attempts = 0;
      const maxAttempts = 3;
      while (attempts < maxAttempts) {
        try {
          await provisionUserRecord(
            {
              email: readyUser.email ?? undefined,
              name: readyUser.displayName ?? undefined,
              avatarUrl: readyUser.photoURL ?? undefined,
            },
            { accessToken: freshIdToken },
          );
          break;
        } catch (e: any) {
          if (e.message?.includes("Not authenticated")) {
            await new Promise(r => setTimeout(r, 400));
            attempts++;
          } else {
            throw e;
          }
        }
      }
      if (attempts >= maxAttempts) throw new Error('Server authentication timeout.');

      try {
        if (isSupabaseDataBackendEnabled()) {
          await invokeSupabaseFunction(
            'app-user',
            { operation: 'sendOtpEmail', payload: { email: readyUser.email ?? undefined } },
            { accessToken: freshIdToken },
          );
          navigate('/verify', { state: { email: readyUser.email ?? undefined } });
          return;
        }
      } catch (otpErr: any) {
        // Account & profile are already created; if OTP email service is temporarily unavailable (503),
        // let the new user enter the app instead of stranding them in an email-already-in-use loop.
        if (otpErr?.status === 503) {
          navigate('/app', { replace: true });
          return;
        }
        setError(otpErr?.message || 'Could not send the verification code. Please try again.');
        return;
      }
      navigate('/app', { replace: true });
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use' || String(err?.message || '').includes('already use this email')) {
        setError('An account with this email already exists. Sign in using Google, Playsole One, or the sign-in method you used before.');
      } else {
        setError(err.message || 'Failed to create account. Try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-theme-surface">
      {/* Left Panel: Brand & Benefits */}
      <div className="hidden lg:flex lg:w-[45%] xl:w-1/2 bg-theme-base flex-col p-12 xl:p-16 justify-between border-r border-indigo-50">
        
        <div>
          {/* Logo */}
          <div className="flex items-center gap-2.5 mb-16">
            <AppIcon className="w-8 h-8 rounded-full overflow-hidden object-cover shrink-0" fallbackClassName="text-[#5E43F3] fill-[#5E43F3]" />
            <span className="lalao-wordmark text-2xl text-theme-primary">lalao</span>
          </div>

          <h1 className="text-4xl xl:text-5xl font-black text-theme-primary tracking-tight leading-tight mb-4">
            Join your community.
          </h1>
          <p className="text-lg text-theme-secondary mb-12 max-w-md">
            Create your account and discover people, places, events and opportunities around you.
          </p>

          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-indigo-100/80 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5 text-[#3823A4]" />
              </div>
              <span className="text-theme-secondary font-medium">Discover what's happening around you</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-indigo-100/80 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5 text-[#3823A4]" />
              </div>
              <span className="text-theme-secondary font-medium">Connect with your community</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-indigo-100/80 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5 text-[#3823A4]" />
              </div>
              <span className="text-theme-secondary font-medium">Find local events, businesses and activities</span>
            </div>
          </div>
        </div>

        <p className="text-sm text-theme-tertiary">© 2026 Lalao Inc.</p>
      </div>

      {/* Right Panel: Registration Form */}
      <div className="flex-1 flex flex-col px-6 py-8 sm:px-12 lg:px-16 xl:px-24 justify-center items-center relative">
        
        {/* Mobile Header */}
        <div className="lg:hidden w-full max-w-sm mb-10 flex items-center gap-2.5">
          <AppIcon className="w-8 h-8 rounded-full overflow-hidden object-cover shrink-0" fallbackClassName="text-[#5E43F3] fill-[#5E43F3]" />
          <span className="lalao-wordmark text-2xl text-theme-primary">lalao</span>
        </div>

        <div className="w-full max-w-sm">
          <div className="animate-in fade-in slide-in-from-right-4 duration-300">
            <h2 className="text-2xl sm:text-3xl font-black text-theme-primary tracking-tight mb-2">Create your account</h2>
            <p className="text-theme-tertiary text-sm mb-8">Join Lalao and start connecting with your community.</p>

            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="px-4 py-3 rounded-xl bg-red-50 text-red-600 text-sm font-semibold border border-red-100">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-theme-tertiary tracking-wider uppercase">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="w-full px-4 py-3.5 rounded-xl border-2 border-theme-divider bg-theme-surface text-base text-theme-primary placeholder-neutral-400 focus:outline-none focus:border-[#3823A4] focus:ring-4 focus:ring-[#3823A4]/10 transition-all"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-theme-tertiary tracking-wider uppercase">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
                  className="w-full px-4 py-3.5 rounded-xl border-2 border-theme-divider bg-theme-surface text-base text-theme-primary placeholder-neutral-400 focus:outline-none focus:border-[#3823A4] focus:ring-4 focus:ring-[#3823A4]/10 transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-4 rounded-xl bg-[#3823A4] text-white font-black text-base flex items-center justify-center gap-3 transition-transform active:scale-[0.98] shadow-lg shadow-[#3823A4]/25 hover:bg-[#25167A] cursor-pointer disabled:opacity-70 mt-2"
              >
                {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : (
                  <>
                    <span>Continue</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>

            <div className="flex items-center gap-4 my-8">
              <div className="flex-1 h-px bg-theme-surface-active" />
              <span className="text-xs font-bold text-theme-tertiary uppercase tracking-widest">or</span>
              <div className="flex-1 h-px bg-theme-surface-active" />
            </div>

            <div className="space-y-3">
              <button
                type="button"
                disabled={!canUsePlaysole}
                onClick={() => { if (canUsePlaysole) initiatePlaysoleLogin(); }}
                className="w-full py-3.5 rounded-xl border border-black/10 dark:border-white/15 bg-black text-white hover:bg-neutral-900 font-bold text-base flex items-center justify-center gap-3 active:scale-[0.98] transition-all cursor-pointer shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                <img
                  src="https://one.playsole.xyz/brand/playsole-logo.png"
                  alt="Playsole"
                  className="w-5 h-5 object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = 'https://one.playsole.xyz/brand/playsole-logo.png';
                  }}
                />
                <span>{canUsePlaysole ? 'Sign in with Playsole' : 'Playsole sign-in unavailable'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    if (!auth) {
                      setError('Authentication is not configured in this environment.');
                      return;
                    }
                    await selectFirebaseIdentity();
                    const provider = new GoogleAuthProvider();
                    const credential = await signInWithPopup(auth, provider);
                    const freshIdToken = await credential.user.getIdToken(true);

                    let attempts = 0;
                    const maxAttempts = 3;
                    while (attempts < maxAttempts) {
                      try {
                        await provisionUserRecord(
                          {
                            email: credential.user.email ?? undefined,
                            name: credential.user.displayName ?? undefined,
                            avatarUrl: credential.user.photoURL ?? undefined,
                          },
                          { accessToken: freshIdToken },
                        );
                        break;
                      } catch (e: any) {
                        if (e.message?.includes("Not authenticated")) {
                          await new Promise(r => setTimeout(r, 400));
                          attempts++;
                        } else {
                          throw e;
                        }
                      }
                    }
                    if (attempts >= maxAttempts) throw new Error('Server authentication timeout.');

                    navigate('/onboarding/phone');
                  } catch (err: any) {
                    const message = String(err?.message || '');
                    setError(message.includes('already use this email')
                      ? 'This email already belongs to a Lalao account. Sign in with the provider you used before, or link Google from Security & Authentication.'
                      : (err.message || 'Google sign-up failed.'));
                  }
                }}
                className="w-full py-3.5 rounded-xl border-2 border-theme-divider bg-theme-surface text-theme-secondary font-bold text-base flex items-center justify-center gap-3 hover:bg-theme-base active:scale-[0.98] transition-all cursor-pointer"
              >
                <Chrome className="w-5 h-5" />
                <span>Continue with Google</span>
              </button>
            </div>

            <p className="text-center text-sm font-semibold text-theme-tertiary mt-8">
              Already have an account?{' '}
              <Link to="/login" className="text-[#3823A4] hover:text-[#25167A] transition-colors">Sign in</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
