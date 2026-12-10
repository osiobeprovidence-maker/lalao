const RETIRED_STORAGE_HOSTS = new Set([
  'majestic-ptarmigan-155.eu-west-1.convex.cloud',
]);

/** True when a URL points at a permanently retired legacy storage origin (HTTP 404). */
export function isRetiredStorageUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return RETIRED_STORAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return url.includes('majestic-ptarmigan-155.eu-west-1.convex.cloud');
  }
}

/** Return a usable media URL, or undefined when empty or hosted on a retired storage bucket. */
export function sanitizeMediaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || isRetiredStorageUrl(trimmed)) return undefined;
  return trimmed;
}

/** Return a usable avatar URL, or empty string so Avatar components render initials cleanly. */
export function sanitizeAvatarUrl(url: unknown): string {
  return sanitizeMediaUrl(url) ?? '';
}
