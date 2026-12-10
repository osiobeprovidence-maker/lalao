export const ADMIN_ROLES = new Set(['admin', 'superadmin', 'moderator']);
export const STRICT_ADMIN_ROLES = new Set(['admin', 'superadmin']);
export const ALLOWED_USER_ROLES = new Set(['user', 'moderator', 'admin', 'superadmin']);

export type AdminActor = {
  _id?: unknown;
  role?: unknown;
  isSuspended?: unknown;
};

export function assertAdminRole(
  user: AdminActor | null | undefined,
  options: { requireStrictAdmin?: boolean } = {},
): { ok: true; actorId: string; role: string } | { ok: false; error: string; status: number } {
  if (!user || typeof user._id !== 'string' || !user._id) {
    return { ok: false, error: 'Unauthorized.', status: 401 };
  }
  if (user.isSuspended) {
    return { ok: false, error: 'Suspended accounts cannot perform administrative actions.', status: 403 };
  }
  const role = String(user.role || 'user');
  const allowed = options.requireStrictAdmin ? STRICT_ADMIN_ROLES : ADMIN_ROLES;
  if (!allowed.has(role)) {
    return { ok: false, error: 'Admin authorization required.', status: 403 };
  }
  return { ok: true, actorId: user._id, role };
}

export function assertRoleChangeAllowed(params: {
  actorId: string;
  actorRole: string;
  targetUserId: string;
  nextRole: string;
}): { ok: true } | { ok: false; error: string; status: number } {
  const { actorId, actorRole, targetUserId, nextRole } = params;
  if (!STRICT_ADMIN_ROLES.has(actorRole)) {
    return { ok: false, error: 'Only admins can change user roles.', status: 403 };
  }
  if (!targetUserId) {
    return { ok: false, error: 'Target user ID is required.', status: 400 };
  }
  if (actorId === targetUserId) {
    return { ok: false, error: 'You cannot change your own role.', status: 403 };
  }
  if (!ALLOWED_USER_ROLES.has(nextRole)) {
    return { ok: false, error: 'Invalid role specified.', status: 400 };
  }
  if (nextRole === 'superadmin' && actorRole !== 'superadmin') {
    return { ok: false, error: 'Only a superadmin can assign the superadmin role.', status: 403 };
  }
  return { ok: true };
}

export function buildAuditLogEntry(params: {
  actorId: string;
  action: string;
  targetType: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  now?: number;
}): Record<string, unknown> {
  const now = params.now ?? Date.now();
  return {
    _id: `audit_${crypto.randomUUID().replace(/-/g, '')}`,
    adminId: params.actorId,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId ?? null,
    metadata: params.metadata ? JSON.stringify(params.metadata) : null,
    createdAt: now,
  };
}
