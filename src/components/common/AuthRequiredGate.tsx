import React from 'react';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getAuthGateCopy, saveIntendedDestination } from '../../utils/publicAccessPolicy';

interface AuthRequiredGateProps {
  feature: string;
}

export const AuthRequiredGate: React.FC<AuthRequiredGateProps> = ({ feature }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { title, description } = getAuthGateCopy(feature);

  const handleGoToAuth = (target: '/login' | '/signup') => {
    const intended = `${location.pathname}${location.search || `?tab=${encodeURIComponent(feature)}`}`;
    saveIntendedDestination(intended);
    navigate(target, { state: { from: intended } });
  };

  return (
    <section className="mx-auto my-10 max-w-md rounded-2xl border border-theme-divider bg-theme-surface p-6 text-center shadow-lg">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-[#3B82F6]">
        <Lock className="h-6 w-6" />
      </div>
      <h2 className="text-lg font-bold text-theme-primary">{title}</h2>
      <p className="mt-1.5 text-sm text-theme-secondary leading-relaxed">{description}</p>
      <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => handleGoToAuth('/login')}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
        >
          <LogIn className="h-4 w-4" />
          Sign In
        </button>
        <button
          type="button"
          onClick={() => handleGoToAuth('/signup')}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-theme-divider bg-theme-surface-hover hover:border-[#2563EB] px-5 py-2.5 text-sm font-bold text-theme-primary cursor-pointer"
        >
          <UserPlus className="h-4 w-4" />
          Create Account
        </button>
      </div>
    </section>
  );
};
