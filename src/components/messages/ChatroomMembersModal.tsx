import React, { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Check, Search, Shield, UserPlus, Users, X } from 'lucide-react';
import type { Id } from '../../../convex/_generated/dataModel';
import { api } from '../../../convex/_generated/api';
import type { VerificationTier } from '../../types';
import { useBackendMutation, useBackendQuery } from '../../hooks/useSupabaseBackend';
import { UserIdentity } from '../common/UserIdentity';
import {
  DEFAULT_ROOM_ROLES,
  DEFAULT_SELF_ASSIGNABLE_ROLES,
  filterRoomMembers,
} from '../../utils/roomRolesAndStatuses';

export interface ChatroomMember {
  id: Id<'users'>;
  name: string;
  username: string;
  avatar: string;
  role?: string;
  joinedAt?: number;
  isOnline: boolean;
  isVerified: boolean;
  verificationTier: VerificationTier;
  isFollowing: boolean;
  relationship: 'none' | 'following' | 'follower' | 'friends';
}

interface ChatroomMembersModalProps {
  isOpen?: boolean;
  groupId: string;
  onlineOnly: boolean;
  currentUserId?: string;
  onClose: () => void;
  onOpenProfile: (member: ChatroomMember) => void;
}

export const ChatroomMembersModal: React.FC<ChatroomMembersModalProps> = ({
  isOpen = true,
  groupId,
  onlineOnly,
  currentUserId,
  onClose,
  onOpenProfile,
}) => {
  const members = useBackendQuery<ChatroomMember[] | null>(api.groups.listChatroomMembers, 'app-social', 'listChatroomMembers', { groupId, onlineOnly });
  const toggleFollow = useBackendMutation(api.social.toggleFollowUser, 'app-social', 'toggleFollowUser');
  const updateRoomMemberRole = useBackendMutation(null, 'app-social', 'updateRoomMemberRole');
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [onlyOnlineFilter, setOnlyOnlineFilter] = useState(onlineOnly);
  const [recentlyJoinedFilter, setRecentlyJoinedFilter] = useState(false);
  const [claimingRole, setClaimingRole] = useState<string | null>(null);
  const [claimedRole, setClaimedRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredMembers = useMemo(
    () =>
      filterRoomMembers(members ?? [], {
        search: memberSearch,
        role: roleFilter,
        onlineOnly: onlyOnlineFilter,
        recentlyJoinedOnly: recentlyJoinedFilter,
      }),
    [members, memberSearch, roleFilter, onlyOnlineFilter, recentlyJoinedFilter],
  );

  const claimSelfRole = async (roleId: string) => {
    if (!currentUserId || claimingRole) return;
    setClaimingRole(roleId);
    setError(null);
    try {
      await updateRoomMemberRole({ groupId, targetUserId: currentUserId, role: roleId });
      setClaimedRole(roleId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update your room role.');
    } finally {
      setClaimingRole(null);
    }
  };

  // Android back button / popstate handling (mirrors ShoppingHistoryScreen)
  useEffect(() => {
    if (!isOpen) return;

    window.history.pushState({ modal: 'room_members' }, '');

    const handlePopState = () => {
      onClose();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, onClose]);

  const handleBack = () => {
    if (window.history.state?.modal === 'room_members') {
      window.history.back();
    } else {
      onClose();
    }
  };

  const followMember = async (member: ChatroomMember) => {
    const id = member.id.toString();
    if (member.isFollowing || followingIds.has(id) || pendingIds.has(id)) return;
    setPendingIds((current) => new Set(current).add(id));
    setError(null);
    try {
      await toggleFollow({ targetUserId: member.id });
      setFollowingIds((current) => new Set(current).add(id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not follow this member.');
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="room-members-overlay"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        id="room-members-container"
        className="bg-theme-surface w-full sm:max-w-md md:max-w-lg h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 relative z-10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - follows Shopping History pattern */}
        <header className="px-4 sm:px-5 py-4 border-b border-theme-divider-light bg-theme-surface sticky top-0 z-20 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                id="btn-back-room-members"
                type="button"
                onClick={handleBack}
                className="p-1.5 -ml-1 rounded-full text-theme-secondary hover:text-theme-primary hover:bg-theme-surface-hover active:scale-95 transition-all cursor-pointer"
                title="Back"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
              </button>
              <div>
                <h2 className="text-base font-bold text-theme-primary flex items-center gap-2 leading-tight">
                  <span>{onlineOnly ? 'Online Members' : 'Room Members'}</span>
                  {members !== undefined && members !== null && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-theme-surface-hover text-theme-secondary">
                      {members.length}
                    </span>
                  )}
                </h2>
                <p className="text-[11px] text-theme-tertiary">
                  {members === undefined
                    ? 'Loading members...'
                    : members === null
                      ? 'Member list unavailable'
                      : `${members.length} ${onlineOnly ? 'online' : 'members'} in this room`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                id="btn-close-room-members"
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-full text-theme-tertiary hover:text-theme-secondary hover:bg-theme-surface-hover transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {error && (
          <p role="alert" className="mx-4 mt-3 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-400">
            {error}
          </p>
        )}

        {/* Rooms 2.1: Member Directory Search, Role Filters & Self-Assignable Roles */}
        <div className="shrink-0 space-y-2.5 border-b border-theme-divider bg-theme-surface px-4 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-tertiary" />
            <input
              type="search"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search members by name, @username, or role..."
              aria-label="Search room members"
              className="w-full rounded-xl border border-theme-divider bg-theme-base py-2 pl-9 pr-3 text-xs text-theme-primary placeholder:text-theme-tertiary focus:border-[#5E43F3] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setRoleFilter('all')}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                roleFilter === 'all'
                  ? 'bg-[#5E43F3] text-white'
                  : 'border border-theme-divider bg-theme-base text-theme-secondary hover:bg-theme-surface-hover'
              }`}
            >
              All Roles
            </button>
            {DEFAULT_ROOM_ROLES.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => setRoleFilter(role.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  roleFilter === role.id
                    ? 'bg-[#5E43F3] text-white'
                    : 'border border-theme-divider bg-theme-base text-theme-secondary hover:bg-theme-surface-hover'
                }`}
              >
                {role.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyOnlineFilter((prev) => !prev)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                onlyOnlineFilter
                  ? 'bg-emerald-500 text-white'
                  : 'border border-theme-divider bg-theme-base text-theme-secondary hover:bg-theme-surface-hover'
              }`}
            >
              Online
            </button>
            <button
              type="button"
              onClick={() => setRecentlyJoinedFilter((prev) => !prev)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                recentlyJoinedFilter
                  ? 'bg-amber-500 text-white'
                  : 'border border-theme-divider bg-theme-base text-theme-secondary hover:bg-theme-surface-hover'
              }`}
            >
              Recently Joined
            </button>
          </div>

          {/* Self-assignable interest roles (never grant admin/mod permissions) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-theme-tertiary">
              <Shield className="h-3 w-3 text-[#5E43F3]" />
              Your tag:
            </span>
            {DEFAULT_SELF_ASSIGNABLE_ROLES.map((role) => {
              const isClaimed = claimedRole === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  disabled={claimingRole !== null}
                  onClick={() => void claimSelfRole(role.id)}
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                    isClaimed
                      ? 'bg-[#5E43F3] text-white'
                      : 'border border-theme-divider bg-theme-base text-theme-secondary hover:border-[#5E43F3]/50'
                  }`}
                >
                  {claimingRole === role.id ? '...' : role.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Member List / Independent Scroll */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {members === undefined ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-8 h-8 border-3 border-[#5E43F3] border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-theme-tertiary">Loading members...</p>
            </div>
          ) : members === null ? (
            <div className="py-16 px-6 text-center flex flex-col items-center justify-center space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-theme-surface-hover flex items-center justify-center text-theme-tertiary mb-1">
                <Users className="w-8 h-8 stroke-[1.5]" />
              </div>
              <h3 className="text-base font-bold text-theme-primary">Access Restricted</h3>
              <p className="text-xs text-theme-tertiary max-w-xs leading-relaxed">
                You need to be a room member to view its members.
              </p>
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center justify-center space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-theme-surface-hover flex items-center justify-center text-theme-tertiary mb-1">
                <Users className="w-8 h-8 stroke-[1.5]" />
              </div>
              <h3 className="text-base font-bold text-theme-primary">
                {memberSearch || roleFilter !== 'all' || onlyOnlineFilter || recentlyJoinedFilter
                  ? 'No matching members'
                  : onlineOnly
                    ? 'No members online'
                    : 'No members yet'}
              </h3>
              <p className="text-xs text-theme-tertiary max-w-xs leading-relaxed">
                {memberSearch || roleFilter !== 'all' || onlyOnlineFilter || recentlyJoinedFilter
                  ? 'Try adjusting your search or role filters.'
                  : onlineOnly
                    ? 'No members are online in this room right now.'
                    : 'This room has no members yet.'}
              </p>
            </div>
          ) : (
            filteredMembers.map((member) => {
              const memberId = member.id.toString();
              const isSelf = memberId === currentUserId;
              const isFollowing = member.isFollowing || followingIds.has(memberId);
              const isConnected = member.relationship === 'friends';
              const isPending = pendingIds.has(memberId);
              const memberRole = String((member as any).role || 'member');
              const roleMeta =
                DEFAULT_ROOM_ROLES.find((r) => r.id === memberRole) ??
                DEFAULT_SELF_ASSIGNABLE_ROLES.find((r) => r.id === memberRole);

              return (
                <article
                  key={memberId}
                  className="flex min-w-0 items-center gap-3 rounded-2xl border border-theme-divider/90 bg-theme-surface p-3.5 hover:border-[#5E43F3]/50 hover:shadow-md transition-all group"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(member)}
                    className="relative shrink-0 cursor-pointer"
                    aria-label={`View ${member.username}'s profile`}
                  >
                    <img
                      src={member.avatar || '/icon-192.png'}
                      alt=""
                      className="h-11 w-11 rounded-full bg-theme-base object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <span
                      className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-theme-surface ${
                        member.isOnline ? 'bg-emerald-500' : 'bg-neutral-500'
                      }`}
                      aria-label={member.isOnline ? 'Online' : 'Offline'}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(member)}
                        className="flex max-w-full items-center gap-1.5 text-left cursor-pointer"
                      >
                        <UserIdentity
                          user={member}
                          className="text-sm font-semibold text-theme-primary group-hover:text-[#5E43F3] transition-colors"
                          badgeSize="xs"
                        />
                      </button>
                      {roleMeta && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={{
                            backgroundColor: `${roleMeta.color}20`,
                            color: roleMeta.color,
                          }}
                        >
                          {roleMeta.name}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-theme-tertiary">
                      @{member.username} · {member.isOnline ? 'Online' : 'Offline'}
                    </p>
                  </div>
                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => void followMember(member)}
                      disabled={isFollowing || isConnected || isPending}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                        isConnected || isFollowing
                          ? 'border border-theme-divider bg-theme-surface-hover text-theme-secondary opacity-80 cursor-default'
                          : isPending
                            ? 'border border-[#5E43F3]/30 bg-[#5E43F3]/10 text-[#5E43F3] cursor-wait'
                            : 'bg-[#5E43F3] hover:bg-[#4E34E0] active:scale-95 text-white shadow-xs'
                      }`}
                    >
                      {isConnected ? (
                        <>
                          <Check size={13} /> Connected
                        </>
                      ) : isFollowing ? (
                        <>
                          <Check size={13} /> Following
                        </>
                      ) : isPending ? (
                        'Following...'
                      ) : (
                        <>
                          <UserPlus size={13} />{' '}
                          {member.relationship === 'follower' ? 'Follow back' : 'Follow'}
                        </>
                      )}
                    </button>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
