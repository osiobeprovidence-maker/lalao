import React from 'react';
import { isSupabaseDataBackendEnabled } from '../../lib/supabase';
import { ErrorBoundary } from './ErrorBoundary';

/** Mounts a Live Room feature under Supabase with error isolation. */
export function ConvexRoomsBoundary({ children }: { children: React.ReactNode }) {
  if (!isSupabaseDataBackendEnabled()) {
    return (
      <section className="rounded-2xl border border-theme-divider bg-theme-surface p-6 text-center">
        <h2 className="font-semibold text-theme-primary">Live Rooms are unavailable</h2>
        <p className="mt-2 text-sm text-theme-tertiary">The room service is not configured for this deployment.</p>
      </section>
    );
  }

  return (
    <ErrorBoundary
      fallback={
        <section className="rounded-2xl border border-theme-divider bg-theme-surface p-6 text-center">
          <h2 className="font-semibold text-theme-primary">Live Rooms could not connect</h2>
          <p className="mt-2 text-sm text-theme-tertiary">The rest of Lalao remains available. Try again later.</p>
        </section>
      }
    >
      {children}
    </ErrorBoundary>
  );
}
