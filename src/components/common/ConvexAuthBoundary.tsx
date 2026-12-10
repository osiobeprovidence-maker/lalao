import React from 'react';
import { ConvexProviderWithAuth } from '../../lib/convexReactAdapter';
import { useAuth } from '../../context/AuthContext';
import { useOptionalConvexClient } from '../../context/OptionalConvexClientContext';
import { ErrorBoundary } from './ErrorBoundary';

/** Provides Convex only to legacy auth/onboarding routes that still call Convex hooks. */
export function ConvexAuthBoundary({
  children,
  unavailableFallback,
}: {
  children: React.ReactNode;
  unavailableFallback?: React.ReactNode;
}) {
  const client = useOptionalConvexClient();
  if (!client) {
    return unavailableFallback !== undefined ? unavailableFallback : (
      <main className="min-h-screen bg-theme-base text-theme-primary flex items-center justify-center p-6">
        <section className="max-w-md rounded-2xl border border-theme-divider bg-theme-surface p-6 text-center">
          <h1 className="text-xl font-bold">Authentication service unavailable</h1>
          <p className="mt-2 text-sm text-theme-tertiary">
            This sign-in step still requires its configured authentication service. Please try again later.
          </p>
        </section>
      </main>
    );
  }

  return (
    <ConvexProviderWithAuth client={client} useAuth={useAuth}>
      <ErrorBoundary fallback={<main className="min-h-screen bg-theme-base text-theme-primary flex items-center justify-center p-6"><p>Authentication service could not connect. Please try again later.</p></main>}>
        {children}
      </ErrorBoundary>
    </ConvexProviderWithAuth>
  );
}
