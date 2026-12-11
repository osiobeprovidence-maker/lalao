import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApplicationProviders } from './RootProviders';
import { AuthProvider, useAuth } from './context/AuthContext';
import { isSupabaseConfigured } from './lib/supabase';
import { attachServiceWorkerAutoUpdate } from './lib/appUpdater';
import App from './App.tsx';
import './index.css';

// ─── Stale chunk guard ───────────────────────────────────────────────────────
// When a new deployment rotates chunk hashes, browsers with a cached index.html
// will try to load old chunk filenames and get a 404.  Catch that specific
// error and do a single hard-reload so users always get the fresh bundle.
// A session-storage flag prevents an infinite reload loop if the server itself
// is broken.
if (typeof window !== 'undefined') {
  // Vite ≥ 4.4 emits this event specifically for failed preload/dynamic imports
  window.addEventListener('vite:preloadError', () => {
    if (!sessionStorage.getItem('__chunk_reload')) {
      sessionStorage.setItem('__chunk_reload', '1');
      window.location.reload();
    }
  });

  // Fallback: catch failed <script> tag loads (older Vite or non-module errors)
  window.addEventListener(
    'error',
    (event) => {
      const src = (event.target as HTMLScriptElement | null)?.src ?? '';
      const isChunkFail =
        src.includes('/assets/') &&
        (src.endsWith('.js') || src.endsWith('.css'));
      if (isChunkFail && !sessionStorage.getItem('__chunk_reload')) {
        sessionStorage.setItem('__chunk_reload', '1');
        window.location.reload();
      }
    },
    true,
  );

  // Clear the guard once everything has loaded successfully,
  // so the next deployment can trigger a reload again if needed.
  window.addEventListener('load', () => {
    sessionStorage.removeItem('__chunk_reload');
  });
}
// ─────────────────────────────────────────────────────────────────────────────

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApplicationProviders
      supabaseConfigured={isSupabaseConfigured()}
      AuthenticationProvider={AuthProvider}
      useAuthHook={useAuth}
    >
      <App />
    </ApplicationProviders>
  </StrictMode>,
);

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(
        (registration) => {
          console.log('ServiceWorker registration successful with scope: ', registration.scope);
          attachServiceWorkerAutoUpdate(registration);
        },
        (err) => {
          console.log('ServiceWorker registration failed: ', err);
        },
      );
    });
  } else {
    // In development, ensure any previously registered service workers and caches are purged
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      if (registrations.length > 0) {
        Promise.all(registrations.map((r) => r.unregister())).then(() => {
          if (typeof caches !== 'undefined') {
            caches.keys().then((keys) => {
              Promise.all(keys.map((k) => caches.delete(k))).then(() => {
                globalThis.location?.reload();
              });
            });
          } else {
            globalThis.location?.reload();
          }
        });
      }
    });
  }
}
