import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { AppIcon } from '../../components/common/AppIcon';

export const WelcomePage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-theme-surface">
      {/* Mobile Top Half — Full-Bleed Blue Hero with 3D Artwork */}
      <div className="lg:hidden relative w-full h-[50vh] min-h-[280px] overflow-hidden bg-gradient-to-b from-[#1148eb] via-[#0f45eb] to-[#0c2bd7] flex flex-col justify-between p-5 shrink-0">
        {/* Logo */}
        <div className="relative z-20 flex items-center gap-2">
          <AppIcon
            className="w-7 h-7 rounded-full overflow-hidden object-cover shrink-0 shadow-md"
            fallbackClassName="text-white fill-white"
          />
          <span className="lalao-wordmark text-white text-xl tracking-wide drop-shadow-sm">lalao</span>
        </div>

        {/* 3D Community Hero Artwork */}
        <div className="absolute inset-0 pointer-events-none select-none z-10 flex items-end justify-center pt-10">
          <img
            src="/login-hero-artwork-fade.webp"
            alt="Lalao 3D Community"
            className="w-full max-w-[420px] h-full object-contain object-bottom"
          />
        </div>
      </div>

      {/* Desktop Left Panel — Exact Lalao Branding Hero (matches LoginPage) */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden bg-gradient-to-b from-[#1148eb] via-[#0f45eb] to-[#0c2bd7] flex-col justify-between p-10 xl:p-14">
        {/* 3D Community Hero Artwork Layer */}
        <div className="absolute top-0 inset-x-0 pointer-events-none select-none z-10 flex flex-col items-center">
          <img
            src="/login-hero-artwork-fade.webp"
            alt="Lalao 3D Community"
            className="w-full max-w-[660px] h-auto object-contain"
          />
        </div>

        {/* Logo */}
        <div className="relative z-20 flex items-center gap-2.5">
          <AppIcon
            className="w-8 h-8 rounded-full overflow-hidden object-cover shrink-0 shadow-md"
            fallbackClassName="text-white fill-white"
          />
          <span className="lalao-wordmark text-white text-2xl tracking-wide drop-shadow-sm">lalao</span>
        </div>

        {/* Hero copy */}
        <div className="relative z-20 space-y-6 max-w-lg mt-auto pb-4">
          <div className="space-y-3">
            <h1 className="text-4xl xl:text-[46px] font-black text-white leading-[1.12] tracking-tight drop-shadow-md">
              Your community,<br />
              <span className="text-white drop-shadow-md">closer than ever.</span>
            </h1>
            <p className="text-base xl:text-lg text-white/85 leading-relaxed drop-shadow-sm max-w-md">
              Connect with people around you, join rallies, discover local events and grow together.
            </p>
          </div>

          {/* Social proof row */}
          <div className="flex items-center gap-3.5 pt-1">
            <div className="flex -space-x-2">
              {[
                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=80&auto=format&fit=crop&q=80',
                'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=80&auto=format&fit=crop&q=80',
                'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?w=80&auto=format&fit=crop&q=80',
                'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=80&auto=format&fit=crop&q=80',
              ].map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt="member"
                  className="w-9 h-9 rounded-full border-2 border-white/60 object-cover shadow-sm"
                />
              ))}
              <div className="w-9 h-9 rounded-full border-2 border-white/60 bg-white/20 backdrop-blur-sm flex items-center justify-center text-white text-xs font-bold shadow-sm">
                +
              </div>
            </div>
            <div>
              <p className="text-white font-bold text-sm leading-tight drop-shadow-sm">12,400+ members</p>
              <p className="text-white/75 text-xs leading-tight">across Delta State &amp; beyond</p>
            </div>
          </div>
        </div>

        {/* Bottom tag */}
        <p className="relative z-20 text-white/50 text-xs">© 2026 Lalao · Udu, Delta State</p>
      </div>

      {/* Right / Mobile Bottom Half — Welcome CTA */}
      <div className="flex-1 flex flex-col justify-center items-center px-6 py-8 sm:px-12 lg:py-12 bg-theme-surface">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black text-theme-primary tracking-tight">
              Welcome to Lalao
            </h2>
            <p className="text-theme-tertiary text-sm leading-relaxed">
              Let's set up your profile so you can discover local conversations, topics, and people around you.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => navigate('/onboarding/phone')}
              className="w-full py-3.5 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-lg shadow-[#5E43F3]/25 cursor-pointer"
            >
              <span>Get Started</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/login')}
              className="w-full py-3.5 rounded-xl border border-theme-divider bg-theme-base hover:bg-theme-surface-hover text-theme-primary font-bold text-sm flex items-center justify-center transition-all active:scale-[0.98] cursor-pointer"
            >
              Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
