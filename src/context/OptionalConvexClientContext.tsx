import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ConvexReactClient } from '../lib/convexReactAdapter';

type OptionalConvexClient = InstanceType<typeof ConvexReactClient> | null;

const OptionalConvexClientContext = createContext<OptionalConvexClient>(null);

export const OptionalConvexClientProvider: React.FC<{
  client: OptionalConvexClient;
  children: React.ReactNode;
}> = ({ client, children }) => (
  <OptionalConvexClientContext.Provider value={client}>{children}</OptionalConvexClientContext.Provider>
);

export function useOptionalConvexClient(): OptionalConvexClient {
  return useContext(OptionalConvexClientContext);
}

/** Subscribes to a Convex query only when an actual client is supplied and args !== 'skip'. */
export function useOptionalConvexQuery<T = any>(
  queryReference: any,
  args: Record<string, unknown> | 'skip' = {},
): T | undefined {
  const client = useOptionalConvexClient();
  const skip = !client || args === 'skip';
  const serializedArgs = skip ? 'skip' : JSON.stringify(args ?? {});
  const [result, setResult] = useState<T | undefined>(undefined);

  useEffect(() => {
    if (!client || serializedArgs === 'skip') {
      setResult(undefined);
      return;
    }
    let active = true;
    const parsedArgs = JSON.parse(serializedArgs) as Record<string, unknown>;
    try {
      const watch = (client as any).watchQuery(queryReference, parsedArgs);
      const sync = () => {
        if (!active) return;
        try {
          setResult(watch.localQueryResult());
        } catch {
          setResult(undefined);
        }
      };
      const unsubscribe = watch.onUpdate(sync);
      sync();
      return () => {
        active = false;
        unsubscribe();
      };
    } catch {
      setResult(undefined);
      return () => {
        active = false;
      };
    }
  }, [client, queryReference, serializedArgs]);

  return skip ? undefined : result;
}

/** Calls Convex only when an actual client is supplied by the Convex root. */
export function useOptionalConvexMutation(mutationReference: any) {
  const client = useOptionalConvexClient();
  const mutate = useCallback((args: Record<string, unknown> = {}) => {
    if (!client) throw new Error('This operation requires the Convex backend.');
    return client.mutation(mutationReference, args as any);
  }, [client, mutationReference]);
  return client ? mutate : null;
}

/** Calls a Convex action only when an actual client is supplied by the Convex root. */
export function useOptionalConvexAction(actionReference: any) {
  const client = useOptionalConvexClient();
  const invoke = useCallback((args: Record<string, unknown> = {}) => {
    if (!client) throw new Error('This operation requires the Convex backend.');
    return client.action(actionReference, args as any);
  }, [client, actionReference]);
  return client ? invoke : null;
}
