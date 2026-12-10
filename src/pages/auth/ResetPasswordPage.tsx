import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, ArrowRight, Loader2, Check, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AppIcon } from '../../components/common/AppIcon';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '../../lib/firebase';

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showCf, setShowCf] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [actionCode] = useState(() => new URLSearchParams(window.location.search).get('oobCode') ?? '');
  const [isCodeValid, setIsCodeValid] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    if (!auth || !actionCode) {
      setIsCodeValid(false);
      setError('This password reset link is invalid or incomplete. Request a new reset email.');
      return () => { active = false; };
    }
    void verifyPasswordResetCode(auth, actionCode)
      .then(() => { if (active) setIsCodeValid(true); })
      .catch(() => {
        if (active) {
          setIsCodeValid(false);
          setError('This password reset link has expired or was already used. Request a new reset email.');
        }
      });
    return () => { active = false; };
  }, [actionCode]);

  const strength = password.length === 0 ? 0 : password.length < 6 ? 1 : password.length < 10 ? 2 : /[^a-zA-Z0-9]/.test(password) ? 4 : 3;
  const strengthLabels = ['', 'Weak', 'Fair', 'Strong', 'Very strong'];
  const strengthColors = ['', 'bg-red-400', 'bg-amber-400', 'bg-blue-500', 'bg-emerald-500'];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (!auth || !actionCode || isCodeValid !== true) { setError('This password reset link is not valid. Request a new reset email.'); return; }
    setError('');
    setIsLoading(true);
    try {
      await confirmPasswordReset(auth, actionCode, password);
      setDone(true);
      setTimeout(() => navigate('/login'), 2000);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setError(code === 'auth/weak-password'
        ? 'Choose a stronger password.'
        : code === 'auth/expired-action-code' || code === 'auth/invalid-action-code'
          ? 'This password reset link has expired or was already used. Request a new reset email.'
          : 'We could not update your password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-theme-surface flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex items-center gap-2.5">
          <AppIcon className="w-8 h-8 rounded-full overflow-hidden object-cover shrink-0" fallbackClassName="text-[#5E43F3] fill-[#5E43F3]" />
          <span className="lalao-wordmark text-2xl text-theme-primary">lalao</span>
        </div>

        {!done ? (
          <>
            <div className="space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-[#5E43F3]/10 flex items-center justify-center mb-4">
                <ShieldCheck className="w-6 h-6 text-[#5E43F3]" />
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-theme-primary tracking-tight">New password</h1>
              <p className="text-theme-tertiary text-sm">Create a strong password for your Lalao account.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-100 text-red-700 text-sm font-medium">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-theme-secondary tracking-wide uppercase">New Password</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 8 characters"
                    className="w-full px-4 py-3 rounded-xl border border-theme-divider bg-theme-base text-sm text-theme-primary placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#5E43F3]/30 focus:border-[#5E43F3] transition-all pr-11"
                  />
                  <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2 text-theme-tertiary hover:text-theme-secondary cursor-pointer">
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {password.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex gap-1">
                      {[1, 2, 3, 4].map((s) => (
                        <div key={s} className={`flex-1 h-1.5 rounded-full transition-all ${strength >= s ? strengthColors[strength] : 'bg-theme-surface-hover'}`} />
                      ))}
                    </div>
                    <p className={`text-xs font-semibold ${['', 'text-red-500', 'text-amber-500', 'text-blue-600', 'text-emerald-600'][strength]}`}>
                      {strengthLabels[strength]}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-theme-secondary tracking-wide uppercase">Confirm Password</label>
                <div className="relative">
                  <input
                    type={showCf ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Repeat password"
                    className={`w-full px-4 py-3 rounded-xl border bg-theme-base text-sm text-theme-primary placeholder-neutral-400 focus:outline-none focus:ring-2 transition-all pr-11 ${
                      confirm && confirm !== password ? 'border-red-300 focus:ring-red-200 focus:border-red-400' :
                      confirm && confirm === password ? 'border-emerald-300 focus:ring-emerald-200 focus:border-emerald-400' :
                      'border-theme-divider focus:ring-[#5E43F3]/30 focus:border-[#5E43F3]'
                    }`}
                  />
                  <button type="button" onClick={() => setShowCf(!showCf)} className="absolute right-3 top-1/2 -translate-y-1/2 text-theme-tertiary hover:text-theme-secondary cursor-pointer">
                    {showCf ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  {confirm && confirm === password && (
                    <div className="absolute right-10 top-1/2 -translate-y-1/2">
                      <Check className="w-4 h-4 text-emerald-500 stroke-[3]" />
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading || isCodeValid !== true}
                className="w-full py-3.5 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-lg shadow-[#5E43F3]/25 disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? <><Loader2 className="w-4 h-4 animate-spin" /><span>Updating...</span></> : <><span>Reset Password</span><ArrowRight className="w-4 h-4" /></>}
              </button>
            </form>
          </>
        ) : (
          <div className="text-center space-y-6 py-8">
            <div className="flex justify-center">
              <div className="w-20 h-20 rounded-3xl bg-emerald-50 flex items-center justify-center animate-in zoom-in duration-300">
                <Check className="w-10 h-10 text-emerald-500 stroke-[2.5]" />
              </div>
            </div>
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-black text-theme-primary">Password updated!</h2>
              <p className="text-theme-tertiary text-sm">Redirecting you to login...</p>
            </div>
            <div className="w-8 h-8 border-3 border-[#5E43F3] border-t-transparent rounded-full animate-spin mx-auto" />
          </div>
        )}
      </div>
    </div>
  );
};
