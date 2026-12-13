export type ConnectionStatus =
  | 'not_connected'
  | 'request_sent'
  | 'request_received'
  | 'connected'
  | 'blocked';

export type ConnectionRequestRecord = {
  id: string;
  senderId: string;
  receiverId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
};

export type UserBlockRecord = {
  blockerId: string;
  blockedId: string;
};

/**
 * Resolves the canonical connection state between viewerId and targetUserId.
 * - Blocked (either direction) always wins and revokes messaging immediately.
 * - Accepted connection OR existing direct conversation => 'connected'.
 * - Following alone NEVER grants messaging permission.
 */
export function resolveConnectionState(params: {
  viewerId: string;
  targetUserId: string;
  requests: ConnectionRequestRecord[];
  blocks: UserBlockRecord[];
  hasExistingConversation?: boolean;
}): ConnectionStatus {
  const { viewerId, targetUserId, requests, blocks, hasExistingConversation = false } = params;
  if (!viewerId || !targetUserId || viewerId === targetUserId) return 'not_connected';

  const isBlocked = blocks.some(
    (b) =>
      (b.blockerId === viewerId && b.blockedId === targetUserId) ||
      (b.blockerId === targetUserId && b.blockedId === viewerId),
  );
  if (isBlocked) return 'blocked';

  const pairRequests = requests.filter(
    (r) =>
      (r.senderId === viewerId && r.receiverId === targetUserId) ||
      (r.senderId === targetUserId && r.receiverId === viewerId),
  );

  if (pairRequests.some((r) => r.status === 'accepted') || hasExistingConversation) {
    return 'connected';
  }

  const pending = pairRequests.find((r) => r.status === 'pending');
  if (pending) {
    return pending.senderId === viewerId ? 'request_sent' : 'request_received';
  }

  return 'not_connected';
}

/**
 * Determines whether viewerId is authorized to initiate or send a private message
 * to targetUserId. Chatrooms (isGroupChat = true) bypass private connection checks.
 */
export function canPrivateMessage(params: {
  viewerId: string;
  targetUserId: string;
  requests: ConnectionRequestRecord[];
  blocks: UserBlockRecord[];
  hasExistingConversation?: boolean;
  isGroupChat?: boolean;
}): { allowed: boolean; reason?: string; state: ConnectionStatus } {
  if (params.isGroupChat) {
    return { allowed: true, state: 'connected' };
  }

  const state = resolveConnectionState(params);
  if (state === 'blocked') {
    return {
      allowed: false,
      state,
      reason: 'Messaging is unavailable because one of you has blocked this account.',
    };
  }
  if (state === 'connected') {
    return { allowed: true, state };
  }
  if (state === 'request_sent') {
    return {
      allowed: false,
      state,
      reason: 'Cannot send messages while your connection request is still pending.',
    };
  }
  if (state === 'request_received') {
    return {
      allowed: false,
      state,
      reason: 'Accept the connection request before messaging this user.',
    };
  }
  return {
    allowed: false,
    state,
    reason: 'You must have an accepted connection before starting a private conversation.',
  };
}
