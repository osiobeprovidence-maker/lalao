export type RoomPermission =
  | 'manageSettings'
  | 'inviteMembers'
  | 'removeMembers'
  | 'deleteMessages'
  | 'muteMembers'
  | 'manageStatuses'
  | 'manageRoles'
  | 'pinMessages';

export interface RoomRoleDefinition {
  id: string;
  name: string;
  color: string;
  description?: string;
  priority: number;
  isSelfAssignable?: boolean;
  permissions: Record<RoomPermission, boolean>;
}

const NO_ADMIN_PERMS: Record<RoomPermission, boolean> = {
  manageSettings: false,
  inviteMembers: false,
  removeMembers: false,
  deleteMessages: false,
  muteMembers: false,
  manageStatuses: false,
  manageRoles: false,
  pinMessages: false,
};

export const DEFAULT_ROOM_ROLES: readonly RoomRoleDefinition[] = [
  {
    id: 'owner',
    name: 'Owner',
    color: '#F59E0B',
    description: 'Room creator with full control',
    priority: 100,
    permissions: {
      manageSettings: true,
      inviteMembers: true,
      removeMembers: true,
      deleteMessages: true,
      muteMembers: true,
      manageStatuses: true,
      manageRoles: true,
      pinMessages: true,
    },
  },
  {
    id: 'admin',
    name: 'Admin',
    color: '#8B5CF6',
    description: 'Room administrator',
    priority: 80,
    permissions: {
      manageSettings: true,
      inviteMembers: true,
      removeMembers: true,
      deleteMessages: true,
      muteMembers: true,
      manageStatuses: true,
      manageRoles: true,
      pinMessages: true,
    },
  },
  {
    id: 'moderator',
    name: 'Moderator',
    color: '#10B981',
    description: 'Keeps room discussions healthy and safe',
    priority: 60,
    permissions: {
      manageSettings: false,
      inviteMembers: true,
      removeMembers: true,
      deleteMessages: true,
      muteMembers: true,
      manageStatuses: true,
      manageRoles: false,
      pinMessages: true,
    },
  },
  {
    id: 'vip',
    name: 'VIP',
    color: '#EC4899',
    description: 'Recognised community contributor',
    priority: 40,
    permissions: { ...NO_ADMIN_PERMS, inviteMembers: true },
  },
  {
    id: 'member',
    name: 'Member',
    color: '#6366F1',
    description: 'Room participant',
    priority: 20,
    permissions: { ...NO_ADMIN_PERMS },
  },
  {
    id: 'newcomer',
    name: 'Newcomer',
    color: '#94A3B8',
    description: 'Recently joined member',
    priority: 10,
    permissions: { ...NO_ADMIN_PERMS },
  },
] as const;

export const DEFAULT_SELF_ASSIGNABLE_ROLES: readonly RoomRoleDefinition[] = [
  'Music Producer',
  'Afrobeats Fan',
  'Football Fan',
  'Gamer',
  'Artist',
  'Student',
  'Entrepreneur',
].map((name, idx) => ({
  id: name.toLowerCase().replace(/\s+/g, '_'),
  name,
  color: '#5E43F3',
  priority: 15 - idx,
  isSelfAssignable: true,
  permissions: { ...NO_ADMIN_PERMS },
}));

/**
 * Guarantees self-assignable roles can NEVER grant administrative permissions.
 */
export function sanitizeSelfAssignableRole(role: RoomRoleDefinition): RoomRoleDefinition {
  if (!role.isSelfAssignable) return role;
  return {
    ...role,
    permissions: { ...NO_ADMIN_PERMS },
  };
}

export function hasRoomPermission(roleId: string | undefined, permission: RoomPermission): boolean {
  const key = (roleId || 'member').toLowerCase();
  const def = DEFAULT_ROOM_ROLES.find((r) => r.id === key);
  return Boolean(def?.permissions[permission]);
}

/**
 * Enforces owner protection: an owner cannot accidentally lose ownership through ordinary role changes.
 */
export function canModifyMemberRole(
  actorRole: string,
  targetCurrentRole: string,
  nextRole: string,
): boolean {
  if (!hasRoomPermission(actorRole, 'manageRoles')) return false;
  if (targetCurrentRole.toLowerCase() === 'owner') return false;
  if (nextRole.toLowerCase() === 'owner') return false;
  return true;
}

export const ROOM_STATUS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface RoomStatusItem {
  id?: string;
  _id?: string;
  createdAt?: number;
  expiresAt?: number;
  isDeleted?: boolean;
  moderationStatus?: string;
}

/**
 * Returns only active (non-expired, non-deleted, non-moderated) room statuses.
 * When empty, the UI must hide the status strip completely.
 */
export function filterActiveRoomStatuses<T extends RoomStatusItem>(
  statuses: T[] | undefined | null,
  now: number = Date.now(),
): T[] {
  if (!Array.isArray(statuses) || statuses.length === 0) return [];
  return statuses.filter((s) => {
    if (s.isDeleted) return false;
    const mod = (s.moderationStatus || 'approved').toLowerCase();
    if (mod === 'removed' || mod === 'hidden' || mod === 'rejected') return false;
    const expiry =
      typeof s.expiresAt === 'number' && s.expiresAt > 0
        ? s.expiresAt
        : typeof s.createdAt === 'number'
          ? s.createdAt + ROOM_STATUS_TTL_MS
          : 0;
    return expiry > now;
  });
}

export interface RoomMemberItem {
  id?: string;
  userId?: string;
  name?: string;
  username?: string;
  role?: string;
  isOnline?: boolean;
  joinedAt?: number;
}

export function filterRoomMembers<T extends RoomMemberItem>(
  members: T[],
  options: {
    search?: string;
    role?: string;
    onlineOnly?: boolean;
    recentlyJoinedOnly?: boolean;
    now?: number;
  } = {},
): T[] {
  const q = (options.search || '').trim().toLowerCase();
  const roleFilter = (options.role || 'all').trim().toLowerCase();
  const now = options.now ?? Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  return members.filter((m) => {
    if (options.onlineOnly && !m.isOnline) return false;
    if (options.recentlyJoinedOnly) {
      if (typeof m.joinedAt !== 'number' || now - m.joinedAt > sevenDaysMs) return false;
    }
    if (roleFilter !== 'all' && roleFilter.length > 0) {
      if ((m.role || 'member').toLowerCase() !== roleFilter) return false;
    }
    if (q.length > 0) {
      const hay = `${m.name || ''} ${m.username || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
