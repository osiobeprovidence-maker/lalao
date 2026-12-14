import React, { useState, useMemo } from 'react';
import {
  UserPlus,
  Search,
  X,
  MessageSquare,
  MapPin,
  Check,
  UserCheck,
  Clock,
  Link2,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';
import { UserIdentity } from '../common/UserIdentity';
import { User } from '../../types';
import { useUserBackendMutation } from '../../hooks/useUserBackendMutation';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { isSupabasePeopleDiscoveryBackendEnabled } from '../../lib/supabase';

interface AddPeopleModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddPeopleModal: React.FC<AddPeopleModalProps> = ({ isOpen, onClose }) => {
  const {
    currentUser,
    messageContacts,
    conversations,
    openChatWithUser,
    triggerShareToast,
  } = useLalao();

  const [searchQuery, setSearchQuery] = useState('');
  const [followingStates, setFollowingStates] = useState<Record<string, boolean>>({});
  const [sentRequestIds, setSentRequestIds] = useState<Record<string, boolean>>({});
  const [busyConnectId, setBusyConnectId] = useState<string | null>(null);
  const [connRefreshKey, setConnRefreshKey] = useState(0);

  // Query real discoverable people from the backend
  const { data: discoverablePeople } = useSocialBackendQuery<User[]>(
    api.social.getDiscoverablePeople,
    'getDiscoverablePeople',
    { limit: 50 },
    0,
    isSupabasePeopleDiscoveryBackendEnabled(),
  );
  const { data: connectionData } = useSocialBackendQuery<{
    incoming: Array<{ id: string; senderId: string; user: User | null }>;
    outgoing: Array<{ id: string; receiverId: string; user: User | null }>;
    connectedUserIds: string[];
    blockedUserIds: string[];
  }>(
    api.social.getDiscoverablePeople,
    'listConnectionRequests',
    {},
    connRefreshKey,
    true,
  );
  const toggleFollowUser = useUserBackendMutation(
    api.social.toggleFollowUser,
    'toggleFollowUser',
    'app-social',
  );
  const sendConnectionRequest = useUserBackendMutation(
    api.social.toggleFollowUser,
    'sendConnectionRequest',
    'app-social',
  );
  const respondConnectionRequest = useUserBackendMutation(
    api.social.toggleFollowUser,
    'respondConnectionRequest',
    'app-social',
  );

  // Combine discoverable people with existing message contacts for searchability
  const availablePeople = useMemo(() => {
    const map = new Map<string, User>();

    // 1. First add discoverable people (new members)
    (discoverablePeople || []).forEach((u) => {
      if (u.id !== currentUser?.id) {
        map.set(u.id, u);
      }
    });

    // 2. Also include message contacts so searching can find friends
    (messageContacts || []).forEach((c) => {
      if (c.id !== currentUser?.id && !map.has(c.id)) {
        map.set(c.id, c);
      }
    });

    const list = Array.from(map.values());

    if (!searchQuery.trim()) {
      return list;
    }

    const q = searchQuery.toLowerCase().trim();
    return list.filter((user) => {
      const matchName = user.name?.toLowerCase().includes(q);
      const matchUsername = user.username?.toLowerCase().includes(q);
      const matchBio = user.bio?.toLowerCase().includes(q);
      const matchLoc = user.location?.toLowerCase().includes(q);
      return matchName || matchUsername || matchBio || matchLoc;
    });
  }, [discoverablePeople, messageContacts, currentUser, searchQuery]);

  const existingConvoUserIds = useMemo(() => {
    return new Set(conversations.map((c) => c.participant?.id));
  }, [conversations]);

  const connectedSet = useMemo(
    () => new Set(connectionData?.connectedUserIds ?? []),
    [connectionData],
  );
  const blockedSet = useMemo(
    () => new Set(connectionData?.blockedUserIds ?? []),
    [connectionData],
  );
  const outgoingSet = useMemo(
    () => new Set((connectionData?.outgoing ?? []).map((r) => r.receiverId)),
    [connectionData],
  );
  const incomingBySender = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of connectionData?.incoming ?? []) {
      m.set(r.senderId, r.id);
    }
    return m;
  }, [connectionData]);

  if (!isOpen) return null;

  const handleStartChat = (user: User) => {
    openChatWithUser(user);
    onClose();
  };

  const handleSendConnect = async (user: User) => {
    if (busyConnectId || sentRequestIds[user.id] || outgoingSet.has(user.id)) return;
    setBusyConnectId(user.id);
    try {
      await sendConnectionRequest({ targetUserId: user.id as any });
      setSentRequestIds((prev) => ({ ...prev, [user.id]: true }));
      setConnRefreshKey((k) => k + 1);
      triggerShareToast(`Connection request sent to ${user.name}`);
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not send connection request');
    } finally {
      setBusyConnectId(null);
    }
  };

  const handleRespondIncoming = async (requestId: string, action: 'accept' | 'decline', user: User) => {
    setBusyConnectId(user.id);
    try {
      await respondConnectionRequest({ requestId, action } as any);
      setConnRefreshKey((k) => k + 1);
      triggerShareToast(
        action === 'accept'
          ? `Connected with ${user.name}! You can now message each other.`
          : `Declined request from ${user.name}`,
      );
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not update connection request');
    } finally {
      setBusyConnectId(null);
    }
  };

  const handleToggleFollow = async (user: User) => {
    try {
      const res = await toggleFollowUser({ targetUserId: user.id as any });
      setFollowingStates((prev) => ({ ...prev, [user.id]: res.following }));
      if (res.following) {
        triggerShareToast(`Followed ${user.name}`);
      }
    } catch (err: any) {
      triggerShareToast(err.message || 'Could not update follow status');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end justify-center md:items-stretch md:justify-end p-0 animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:w-[448px] md:max-w-[480px] md:h-full bg-[#F8F3EC] dark:bg-[#141414] rounded-t-3xl md:rounded-none border-t md:border-t-0 md:border-l border-black/[0.06] dark:border-white/[0.08] shadow-2xl flex flex-col max-h-[88vh] md:max-h-none overflow-hidden animate-in slide-in-from-bottom-8 md:slide-in-from-right md:slide-in-from-bottom-0 duration-200 md:duration-300"
      >
        {/* Grabber indicator for mobile */}
        <div className="md:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20" />
        </div>

        {/* Fixed Panel Header */}
        <div className="p-4 sm:p-5 border-b border-black/[0.04] dark:border-white/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#5E43F3]/10 flex items-center justify-center text-[#5E43F3]">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-theme-primary leading-tight font-sans">
                Add People
              </h2>
              <p className="text-xs text-theme-tertiary mt-0.5">
                Find people to connect with.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-theme-secondary hover:text-theme-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="p-4 border-b border-black/[0.04] dark:border-white/[0.06] shrink-0">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-theme-secondary absolute left-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people by name or @username..."
              className="w-full pl-10 pr-9 py-2.5 rounded-full bg-theme-surface dark:bg-[#181818] hover:bg-theme-surface-hover focus:bg-theme-base focus:ring-2 focus:ring-[#5E43F3]/20 focus:border-[#5E43F3] border border-black/[0.06] dark:border-white/[0.06] text-sm text-theme-primary placeholder:text-theme-secondary transition-all outline-none"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 p-1 rounded-full text-theme-tertiary hover:text-theme-secondary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* People List */}
        <div className="flex-1 overflow-y-auto min-h-0 divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          <div className="px-4 pt-3 pb-1 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-theme-tertiary">
              {searchQuery ? 'Search Results' : 'Suggested People'}
            </span>
            <span className="text-[11px] text-theme-tertiary">
              {availablePeople.length} people
            </span>
          </div>

          {availablePeople.length === 0 ? (
            <div className="p-10 text-center flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-full bg-black/[0.03] dark:bg-white/[0.04] flex items-center justify-center text-theme-tertiary mb-3">
                <UserPlus className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-theme-primary">
                {searchQuery ? `No results for "${searchQuery}"` : 'No people found'}
              </p>
              <p className="text-xs text-theme-tertiary mt-1 max-w-xs">
                {searchQuery
                  ? 'Try searching by their full display name or handle.'
                  : 'Connect with neighbors, follow creators, or join cycles to find people.'}
              </p>
            </div>
          ) : (
            availablePeople.map((user) => {
              const hasExistingChat = existingConvoUserIds.has(user.id);
              const isCurrentlyFollowing = followingStates[user.id] ?? user.isFollowing ?? false;
              const isBlocked = blockedSet.has(user.id);
              const isConnected = !isBlocked && (connectedSet.has(user.id) || hasExistingChat);
              const isRequestSent = !isBlocked && !isConnected && (sentRequestIds[user.id] || outgoingSet.has(user.id));
              const incomingRequestId = !isBlocked && !isConnected ? incomingBySender.get(user.id) : undefined;
              const isBusy = busyConnectId === user.id;

              return (
                <div
                  key={user.id}
                  className="p-3.5 sm:px-4 flex items-center justify-between hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar
                      src={user.avatar}
                      alt={user.name}
                      size="md"
                      online={user.isOnline}
                    />
                    <div className="min-w-0 flex-1">
                      <UserIdentity
                        user={user}
                        className="font-bold text-sm text-theme-primary truncate"
                        badgeSize="xs"
                      />
                      <div className="flex items-center gap-2 text-xs text-theme-tertiary mt-0.5">
                        <span className="truncate">@{user.username}</span>
                        {user.location && (
                          <>
                            <span>•</span>
                            <span className="truncate flex items-center gap-0.5">
                              <MapPin className="w-3 h-3 text-[#5E43F3]" />
                              {user.location.replace(/\s*\(Detected\)\s*/i, '').replace(/^GPS Detected$/i, '')}
                            </span>
                          </>
                        )}
                      </div>
                      {user.bio && (
                        <p className="text-[11px] text-theme-secondary truncate mt-1">
                          {user.bio}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    <button
                      type="button"
                      onClick={() => handleToggleFollow(user)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                        isCurrentlyFollowing
                          ? 'bg-theme-surface-hover dark:bg-[#202020] text-theme-primary border border-theme-divider hover:border-theme-divider-strong'
                          : 'bg-[#5E43F3] hover:bg-[#4E34E0] text-white'
                      }`}
                    >
                      {isCurrentlyFollowing ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          {user.relationship === 'follower' ? 'Follow Back' : 'Follow'}
                        </>
                      )}
                    </button>

                    {isBlocked ? null : isConnected ? (
                      <button
                        type="button"
                        onClick={() => handleStartChat(user)}
                        className="px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs bg-theme-surface-hover dark:bg-[#202020] text-theme-primary border border-theme-divider hover:border-theme-divider-strong"
                        title="Message connected user"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#5E43F3]" />
                        Message
                      </button>
                    ) : incomingRequestId ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRespondIncoming(incomingRequestId, 'accept', user)}
                          className="px-2.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRespondIncoming(incomingRequestId, 'decline', user)}
                          className="px-2.5 py-1.5 rounded-full text-xs font-bold border border-theme-divider bg-theme-surface-hover text-theme-secondary cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    ) : isRequestSent ? (
                      <button
                        type="button"
                        disabled
                        className="px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 bg-theme-surface-hover dark:bg-[#202020] text-theme-tertiary border border-theme-divider cursor-default"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Request Sent
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSendConnect(user)}
                        className="px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs bg-theme-surface-hover dark:bg-[#202020] text-theme-primary border border-[#5E43F3]/40 hover:bg-[#5E43F3] hover:text-white"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {isBusy ? 'Sending...' : 'Connect'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
