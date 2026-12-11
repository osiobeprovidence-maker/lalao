/**
 * Automatic application update & version-check coordinator for Lalao.
 * - Preserves auth sessions, localStorage, IndexedDB, and user drafts.
 * - Uses a version-keyed reload guard in sessionStorage to prevent reload loops.
 * - Never registers a second Service Worker; coordinates with the existing /sw.js registration.
 */

declare const __APP_VERSION__: string | undefined;

export const CURRENT_APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__
    : 'dev';

const RELOAD_GUARD_KEY = 'lalao_reloaded_for_version';
const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

export function shouldTriggerUpdateReload(
  currentVersion: string,
  deployedVersion: string | null | undefined,
  lastReloadedVersion: string | null,
): boolean {
  if (!deployedVersion || !currentVersion || currentVersion === 'dev') return false;
  if (deployedVersion === currentVersion) return false;
  if (lastReloadedVersion === deployedVersion) return false;
  return true;
}

function performSafeSingleReload(targetVersion: string): void {
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === targetVersion) return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, targetVersion);
  } catch {
    // ignore storage errors
  }
  window.location.reload();
}

export async function checkDeployedVersion(
  registration?: ServiceWorkerRegistration | null,
): Promise<boolean> {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return false;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { version?: string };
    const deployedVersion = typeof data?.version === 'string' ? data.version.trim() : '';
    const lastReloaded = (() => {
      try {
        return sessionStorage.getItem(RELOAD_GUARD_KEY);
      } catch {
        return null;
      }
    })();

    if (!shouldTriggerUpdateReload(CURRENT_APP_VERSION, deployedVersion, lastReloaded)) {
      return false;
    }

    // Trigger SW update check first so the new controller activates cleanly
    if (registration) {
      try {
        await registration.update();
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      } catch {
        // Proceed with reload even if SW update check fails
      }
    }

    performSafeSingleReload(deployedVersion);
    return true;
  } catch {
    // Offline or transient network error — keep app usable and retry later
    return false;
  }
}

export function attachServiceWorkerAutoUpdate(registration: ServiceWorkerRegistration): void {
  if (typeof window === 'undefined') return;

  // If a new SW is already waiting, activate it immediately
  if (registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        installing.postMessage({ type: 'SKIP_WAITING' });
      }
    });
  });

  // Reload once when the new SW controller takes over
  let controllerChanged = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controllerChanged) return;
    controllerChanged = true;
    performSafeSingleReload(`sw-${CURRENT_APP_VERSION}`);
  });

  // Periodic update check (every 5 min) + on tab visibility return
  const runCheck = () => {
    if (document.visibilityState === 'hidden') return;
    void registration.update().catch(() => {});
    void checkDeployedVersion(registration);
  };

  window.setInterval(runCheck, CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      runCheck();
    }
  });

  // Initial check after load
  void checkDeployedVersion(registration);
}
