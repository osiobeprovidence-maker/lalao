export const CYCLE_VIEWED_UPDATED_EVENT = 'lalao:cycle-viewed-updated';

function getStorageKey(viewerId?: string | null): string {
  return `lalao_viewed_cycle_items:${viewerId || 'anon'}`;
}

export function getLocalViewedCycleItemIds(viewerId?: string | null): Set<string> {
  if (typeof window === 'undefined' || !viewerId) return new Set();
  try {
    const raw = window.localStorage.getItem(getStorageKey(viewerId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

export function markCycleItemViewedLocal(viewerId?: string | null, itemId?: string | null): void {
  if (typeof window === 'undefined' || !viewerId || !itemId) return;
  try {
    const existing = getLocalViewedCycleItemIds(viewerId);
    if (existing.has(itemId)) return;
    existing.add(itemId);
    // Keep bounded to the most recent 500 viewed item IDs
    const trimmed = Array.from(existing).slice(-500);
    window.localStorage.setItem(getStorageKey(viewerId), JSON.stringify(trimmed));
    window.dispatchEvent(new Event(CYCLE_VIEWED_UPDATED_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export interface CycleViewableItem {
  id: string;
  isViewed?: boolean;
  viewedBy?: string[];
}

/**
 * Single source of truth for whether a user's active Cycles have unwatched items.
 * - Unwatched (any active item not viewed) -> true (colourful LALAO ring)
 * - Partially watched (some viewed, some unwatched) -> true (colourful LALAO ring)
 * - Fully watched (all active items viewed) -> false (muted neutral ring)
 * - New Cycle posted later (new item.id not in viewed set) -> true (restores colourful ring)
 */
export function hasUnwatchedCycleItems(params: {
  items: CycleViewableItem[];
  viewerId?: string | null;
  localViewedIds?: Set<string>;
  serverHasUnseen?: boolean;
}): boolean {
  const { items, viewerId, localViewedIds, serverHasUnseen } = params;
  if (!Array.isArray(items) || items.length === 0) return false;

  const viewedSet = localViewedIds ?? getLocalViewedCycleItemIds(viewerId);

  return items.some((item) => {
    if (!item?.id) return false;
    if (viewedSet.has(item.id)) return false;
    if (item.isViewed === true) return false;
    if (viewerId && Array.isArray(item.viewedBy) && item.viewedBy.includes(viewerId)) return false;
    // If server explicitly marked the whole cycle as seen (serverHasUnseen === false) and item has no per-item flag
    if (serverHasUnseen === false && item.isViewed === undefined && !Array.isArray(item.viewedBy)) {
      return false;
    }
    return true;
  });
}
