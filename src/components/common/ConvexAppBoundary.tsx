import React from 'react';
import { ConvexProviderWithAuth } from '../../lib/convexReactAdapter';
import { DynamicBranding } from './DynamicBranding';
import { ConvexFeatureBoundary } from './ConvexFeatureBoundary';
import { getConvexDeploymentUrl, hasConvexDeployment } from '../../lib/supabase';
import { useOptionalConvexClient } from '../../context/OptionalConvexClientContext';
import { useAuth } from '../../context/AuthContext';

const ConvexFeatureProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const client = useOptionalConvexClient();
  if (!client) return null;
  return (
    <ConvexProviderWithAuth client={client} useAuth={useAuth}>
      <DynamicBranding />
      {children}
    </ConvexProviderWithAuth>
  );
};

export const ConvexAppBoundary: React.FC<{
  children: React.ReactNode;
  feature?: string;
  unavailableFallback?: React.ReactNode;
  allowConfiguredClient?: boolean;
}> = ({ children, feature = 'Lalao app', unavailableFallback, allowConfiguredClient = false }) => {
  const client = useOptionalConvexClient();
  const available = allowConfiguredClient
    ? client !== null && getConvexDeploymentUrl() !== null
    : hasConvexDeployment();

  return (
    <ConvexFeatureBoundary
      feature={feature}
      available={available}
      unavailableFallback={unavailableFallback}
    >
      <ConvexFeatureProvider>{children}</ConvexFeatureProvider>
    </ConvexFeatureBoundary>
  );
};
