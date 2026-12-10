import React from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../../../convex/_generated/api';
import { useBackendQueryWithStatus } from '../../hooks/useSupabaseBackend';

interface AdminRouteProps {
  children: React.ReactNode;
}

/**
 * Server-backed admin route guard.
 * Calls getMyRole via Supabase (or Convex fallback) — if not super_admin, redirects to /app.
 */
export const AdminRoute: React.FC<AdminRouteProps> = ({ children }) => {
  const { data: role, error, status, isLoading } = useBackendQueryWithStatus<string>(
    api.admin.getMyRole,
    'app-user',
    'getMyRole',
    {},
    { unauthenticatedFallback: 'user' },
  );

  // Fail closed on HTTP 401 or any query error rather than hanging on "Verifying access…"
  if (status === 401 || error) {
    return <Navigate to="/app" replace />;
  }

  // Loading
  if (isLoading || role === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-theme-inverse">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-4 border-[#5E43F3]/30 border-t-[#5E43F3] animate-spin" />
          <p className="text-xs text-theme-tertiary">Verifying access…</p>
        </div>
      </div>
    );
  }

  // Not authorized
  if (role !== 'super_admin') {
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
};
