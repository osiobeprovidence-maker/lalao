import type { Conversation } from '../types';
import { sortConversationsWithPins } from './chatManagement';

export interface TabNotificationStates {
  hasUnreadChats: boolean;
  hasUnreadRooms: boolean;
  unreadRoomConversationIds: Set<string>;
  hasUnreadRequests: boolean;
  hasSentUpdates: boolean;
}

/**
 * Computes completely independent notification indicators for each of the 4 Messages tabs:
 * Chats, Rooms, Requests, and Sent.
 */
export function computeTabNotificationStates(params: {
  conversations: Array<Pick<Conversation, 'id' | 'unreadCount' | 'isArchived'> & { isGroup?: boolean; isGroupChat?: boolean }>;
  incomingRequests: Array<{ id: string; status?: string }>;
  outgoingRequests: Array<{ id: string; status?: string }>;
  seenRequestIds: Set<string>;
  seenSentUpdateKeys: Set<string>;
  serverUnreadRoomIds?: string[];
}): TabNotificationStates {
  let hasUnreadChats = false;
  const unreadRoomConversationIds = new Set<string>(params.serverUnreadRoomIds ?? []);

  for (const conv of params.conversations) {
    if (conv.isArchived) continue;
    const isRoom = Boolean(conv.isGroup || conv.isGroupChat);
    const hasUnread = Number(conv.unreadCount || 0) > 0;
    if (hasUnread) {
      if (isRoom) {
        unreadRoomConversationIds.add(conv.id);
      } else {
        hasUnreadChats = true;
      }
    }
  }

  const hasUnreadRequests = params.incomingRequests.some(
    (req) => !params.seenRequestIds.has(req.id),
  );

  // Sent tab only shows a dot when a sent request has a new status update (accepted/declined) not yet seen
  const hasSentUpdates = params.outgoingRequests.some((req) => {
    const status = String(req.status || 'pending').toLowerCase();
    if (status === 'pending') return false;
    return !params.seenSentUpdateKeys.has(`${req.id}:${status}`);
  });

  return {
    hasUnreadChats,
    hasUnreadRooms: unreadRoomConversationIds.size > 0,
    unreadRoomConversationIds,
    hasUnreadRequests,
    hasSentUpdates,
  };
}

/**
 * Merges incoming paginated conversations into the existing list without duplicates,
 * preserving pinned priority and descending latest-activity order.
 */
export function mergePaginatedConversations<T extends Pick<Conversation, 'id' | 'isPinned' | 'pinnedAt' | 'updatedAt'>>(
  existing: T[],
  incoming: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return sortConversationsWithPins(Array.from(byId.values()));
}

/**
 * Returns a paginated slice for Requests / Sent lists so large lists load incrementally.
 */
export function getVisiblePageSlice<T>(items: T[], limit: number): {
  visible: T[];
  hasMore: boolean;
  remaining: number;
} {
  const safeLimit = Math.max(1, limit);
  const visible = items.slice(0, safeLimit);
  const remaining = Math.max(0, items.length - visible.length);
  return {
    visible,
    hasMore: remaining > 0,
    remaining,
  };
}
