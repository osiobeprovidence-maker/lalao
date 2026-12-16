import type { Conversation, DirectMessage } from '../types';

export interface PerUserConversationState {
  deletedAt?: number | null;
  archivedAt?: number | null;
  pinnedAt?: number | null;
  mutedUntil?: number | null;
  markedUnread?: boolean;
}

/**
 * Filters messages for a single user based on their personal `deletedAt` boundary.
 * Messages with `createdAt <= deletedAt` are hidden for THIS user only;
 * new messages arriving after `deletedAt` appear normally.
 */
export function filterMessagesByUserDeletedAt<T extends { createdAt?: number }>(
  messages: T[],
  deletedAt?: number | null,
): T[] {
  if (typeof deletedAt !== 'number' || deletedAt <= 0) return messages;
  return messages.filter((m) => typeof m.createdAt === 'number' && m.createdAt > deletedAt);
}

/**
 * Determines whether a conversation should be visible in a user's conversation list
 * given their personal `deletedAt` timestamp and post-delete messages.
 */
export function isConversationVisibleForUser(
  messages: Array<{ createdAt?: number }>,
  deletedAt?: number | null,
): boolean {
  if (typeof deletedAt !== 'number' || deletedAt <= 0) return true;
  return filterMessagesByUserDeletedAt(messages, deletedAt).length > 0;
}

/**
 * Sorts conversations with pinned chats on top (newest pin first), then by most recent activity.
 */
export function sortConversationsWithPins<T extends Pick<Conversation, 'isPinned' | 'pinnedAt' | 'updatedAt'>>(
  conversations: T[],
): T[] {
  return [...conversations].sort((a, b) => {
    const aPinned = Boolean(a.isPinned);
    const bPinned = Boolean(b.isPinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
}

/**
 * Splits conversations into active (non-archived) and archived lists, preserving pin ordering.
 */
export function partitionConversationsByArchive<T extends Pick<Conversation, 'isArchived' | 'isPinned' | 'pinnedAt' | 'updatedAt'>>(
  conversations: T[],
): { active: T[]; archived: T[] } {
  const active: T[] = [];
  const archived: T[] = [];
  for (const conv of conversations) {
    if (conv.isArchived) archived.push(conv);
    else active.push(conv);
  }
  return {
    active: sortConversationsWithPins(active),
    archived: sortConversationsWithPins(archived),
  };
}

/**
 * Searches messages within a single conversation (case-insensitive substring match on text or fileName).
 */
export function searchConversationMessages(
  messages: DirectMessage[],
  query: string,
): DirectMessage[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  return messages.filter((msg) => {
    const textMatch = typeof msg.text === 'string' && msg.text.toLowerCase().includes(normalized);
    const fileMatch = typeof msg.fileName === 'string' && msg.fileName.toLowerCase().includes(normalized);
    return textMatch || fileMatch;
  });
}

export const DELETE_CHAT_CONFIRM_TITLE = 'Delete this conversation?';
export const DELETE_CHAT_CONFIRM_DESCRIPTION =
  'This will permanently delete your copy of this conversation and remove its messages from your chat history. The other person will still have their conversation and messages. You can still contact each other.';
