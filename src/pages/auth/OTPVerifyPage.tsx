import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { AppIcon } from '../../components/common/AppIcon';
import { useAuth } from '../../context/AuthContext';
import { invokeSupabaseFunction } from '../../lib/supabase';

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

export const OTPVerifyPage: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const sendVerificationOtp = (args: Record<string, unknown> = {}) =>
    invokeSupabaseFunction<any>('app-user', { operation: 'sendOtpEmail', payload: args });
  const verifyOtp = (args: Record<string, unknown> = {}) =>
    invokeSupabaseFunction<any>('app-user', { operation: 'verifyOtp', payload: args });
  const { state } = useLocation();
  const email = (state as any)?.email ?? '';

  const [otp, setOtp] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [isLoading, setIsLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const [error, setError] = useState('');
  const [verified, setVerified] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Countdown timer for resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  const handleChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, '').slice(-1);
    const next = [...otp];
    next[index] = cleaned;
    setOtp(next);
    setError('');

    // Auto-advance
    if (cleaned && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const paste = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    const next = Array(OTP_LENGTH).fill('');
    paste.split('').forEach((ch, i) => { next[i] = ch; });
    setOtp(next);
    inputRefs.current[Math.min(paste.length, OTP_LENGTH - 1)]?.focus();
  };

  const handleVerify = async () => {
    if (!verifyOtp) {
      setError('Email-code verification is currently unavailable. Please try again later.');
      return;
    }
    const code = otp.join('');
    if (code.length !== OTP_LENGTH) {
      setError('Please enter all 6 digits.');
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      const result = await verifyOtp({ otp: code });
      if (result.verified) {
        setVerified(true);
        setTimeout(() => navigate('/onboarding/phone'), 1200);
        return;
      }
      switch (result.reason) {
        case 'expired':
          setError('That code has expired. Please request a new one.');
          break;
        case 'attempts_exceeded':
          setError('Too many attempts. Please request a new code.');
          break;
        default:
          setError('Incorrect code. Please check and try again.');
      }
      setOtp(Array(OTP_LENGTH).fill(''));
      inputRefs.current[0]?.focus();
    } catch (err: any) {
      setError(err?.message || 'Could not verify the code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || sending) return;
    if (!sendVerificationOtp) {
      setError('Email-code delivery is currently unavailable. Please try again later.');
      return;
    }
    setSending(true);
    setError('');
    setOtp(Array(OTP_LENGTH).fill(''));
    inputRefs.current[0]?.focus();

    try {
      await sendVerificationOtp({});
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err: any) {
      const message = String(err?.message ?? err ?? '');
      if (message.includes('Please wait before requesting another code')) {
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      }
      setError(message.includes('Too many codes')
        ? 'Too many codes requested. Please try again later.'
        : message.includes('Please wait')
          ? 'Please wait a moment before requesting another code.'
          : 'Could not send the verification code. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const maskedEmail = useMemo(() => {
    if (!email || !email.includes('@')) return 'your email address';
    return email.replace(/(.{2})(.+)(@.+)/, (_, a: string, b: string, c: string) => a + '*'.repeat(b.length) + c);
  }, [email]);

  return (
    <div className="min-h-screen bg-theme-surface flex flex-col items-center justify-center px-6 py-12">
      {/* Back button */}
      <div className="w-full max-w-sm mb-8">
        <Link
          to="/signup"
          className="inline-flex items-center gap-2 text-sm font-semibold text-theme-tertiary hover:text-theme-primary transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </Link>
      </div>

      <div className="w-full max-w-sm space-y-10 text-center">
        {/* Icon */}
        <div className="flex justify-center">
          {verified ? (
            <div className="w-20 h-20 rounded-3xl bg-emerald-50 flex items-center justify-center animate-in zoom-in duration-300">
              <CheckCircle2 className="w-10 h-10 text-emerald-500" />
            </div>
          ) : (
            <div className="w-20 h-20 rounded-3xl bg-[#5E43F3]/10 flex items-center justify-center">
              <AppIcon className="w-10 h-10" fallbackClassName="text-[#5E43F3] fill-[#5E43F3]" />
            </div>
          )}
        </div>

        {/* Heading */}
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-black text-theme-primary tracking-tight">
            {verified ? 'Verified!' : 'Check your inbox'}
          </h1>
          <p className="text-theme-tertiary text-sm leading-relaxed">
            {verified
              ? 'Your email is verified. Setting up your Lalao profile…'
              : (
                <>
                  We sent a 6-digit code to{' '}
                  <span className="font-bold text-theme-primary">{maskedEmail}</span>
                </>
              )}
          </p>
        </div>

        {!verified && (
          <>
            {/* OTP Input Boxes */}
            <div className="flex justify-center gap-2.5" onPaste={handlePaste}>
              {otp.map((digit, i) => (
                <input
                  key={i}
                  ref={(el) => { inputRefs.current[i] = el; }}
                  id={`otp-input-${i}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleChange(i, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(i, e)}
                  className={`w-12 h-14 text-center text-xl sm:text-2xl font-black rounded-xl border-2 transition-all focus:outline-none ${
                    error
                      ? 'border-red-400 bg-red-50 text-red-700'
                      : digit
                        ? 'border-[#5E43F3] bg-indigo-50/50 text-[#5E43F3]'
                        : 'border-theme-divider bg-theme-base text-theme-primary focus:border-[#5E43F3] focus:ring-2 focus:ring-[#5E43F3]/20'
                  }`}
                />
              ))}
            </div>

            {/* Error */}
            {error && (
              <p role="alert" className="text-sm font-semibold text-red-600 -mt-4">{error}</p>
            )}

            {/* Verify Button */}
            <button
              type="button"
              onClick={handleVerify}
              disabled={isLoading || otp.join('').length !== OTP_LENGTH}
              className="w-full py-3.5 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-lg shadow-[#5E43F3]/25 disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <><Loader2 className="w-4 h-4 animate-spin" /><span>Verifying...</span></>
              ) : (
                'Verify Code'
              )}
            </button>

            {/* Resend */}
            <div className="flex items-center justify-center gap-1.5 text-sm">
              <span className="text-theme-tertiary">Didn't get it?</span>
              <button
                type="button"
                onClick={handleResend}
                disabled={resendCooldown > 0 || sending || !sendVerificationOtp}
                className={`font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  resendCooldown > 0 || sending || !sendVerificationOtp ? 'text-theme-tertiary' : 'text-[#5E43F3] hover:text-[#4E34E0]'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`} />
                {!sendVerificationOtp ? 'Email verification unavailable' : sending ? 'Sending…' : resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
