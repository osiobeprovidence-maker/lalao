import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Lock,
  MessageSquare,
  Plus,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useBackendMutation, useBackendQuery } from '../../hooks/useSupabaseBackend';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';

export type RoomAvailability = 'open' | 'full' | 'closed';

export interface DiscoverableRoom {
  id: string;
  _id?: string;
  name: string;
  username?: string;
  description?: string;
  category?: string;
  avatarUrl?: string;
  coverImage?: string;
  memberCount: number;
  maxMembers?: number;
  onlineMemberCount: number;
  isMember: boolean;
  chatroomStatus?: 'active' | 'inactive';
  isClosed?: boolean;
  rules?: string | string[];
  conversationId?: string;
}

export const MESSAGES_ROOM_CATEGORIES = [
  'All',
  'General',
  'Social',
  'Entertainment',
  'Discussion',
  'Nigeria',
] as const;

export function getRoomAvailability(room: {
  chatroomStatus?: string;
  isClosed?: boolean;
  memberCount?: number;
  maxMembers?: number;
}): RoomAvailability {
  if (room.isClosed || room.chatroomStatus === 'inactive') return 'closed';
  if (
    typeof room.maxMembers === 'number' &&
    room.maxMembers > 0 &&
    (room.memberCount ?? 0) >= room.maxMembers
  ) {
    return 'full';
  }
  return 'open';
}

interface MessagesRoomsTabProps {
  searchQuery: string;
  unreadRoomConversationIds?: Set<string>;
  onRoomEntered?: (conversationId: string) => void;
}

export const MessagesRoomsTab: React.FC<MessagesRoomsTabProps> = ({
  searchQuery,
  unreadRoomConversationIds,
  onRoomEntered,
}) => {
  const {
    currentUser,
    markConversationRead,
    setActiveChatId,
    setIsCreateGroupChatOpen,
    triggerShareToast,
  } = useLalao();

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedRoom, setSelectedRoom] = useState<DiscoverableRoom | null>(null);
  const [joinedRoomIds, setJoinedRoomIds] = useState<Record<string, boolean>>({});
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

  const rawRooms = useBackendQuery<any[]>(null, 'app-social', 'listDiscoverableGroups', {
    chatroomsOnly: true,
    limit: 60,
  });
  const joinGroupMutation = useBackendMutation(null, 'app-social', 'joinGroup');
  const openRoomConversationMutation = useBackendMutation(null, 'app-social', 'openRoomConversation');

  const isLoading = rawRooms === undefined;

  const rooms = useMemo<DiscoverableRoom[]>(() => {
    const list = Array.isArray(rawRooms) ? rawRooms : [];
    return list.map((r: any) => {
      const id = String(r.id || r._id || '');
      const memberIds: string[] = Array.isArray(r.memberIds) ? r.memberIds : [];
      const memberCount = Number(r.memberCount ?? memberIds.length ?? 0);
      const isMember =
        Boolean(r.isMember) ||
        Boolean(joinedRoomIds[id]) ||
        Boolean(currentUser?.id && memberIds.includes(currentUser.id));
      return {
        id,
        _id: r._id,
        name: r.name || 'Community Room',
        username: r.username || r.handle || undefined,
        description: r.description || '',
        category: r.category || 'General',
        avatarUrl: r.avatarUrl || r.coverImage || undefined,
        coverImage: r.coverImage || r.avatarUrl || undefined,
        memberCount: joinedRoomIds[id] && !r.isMember ? memberCount + 1 : memberCount,
        maxMembers: typeof r.maxMembers === 'number' ? r.maxMembers : undefined,
        onlineMemberCount: Number(r.onlineMemberCount ?? 0),
        isMember,
        chatroomStatus: r.chatroomStatus === 'inactive' ? 'inactive' : 'active',
        isClosed: Boolean(r.isClosed),
        rules: r.rules,
        conversationId: r.conversationId,
      };
    });
  }, [rawRooms, joinedRoomIds, currentUser?.id]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const cat = selectedCategory.toLowerCase();
    return rooms.filter((room) => {
      const matchesCat =
        cat === 'all' ||
        (room.category || 'general').toLowerCase().includes(cat) ||
        (cat === 'nigeria' &&
          `${room.name} ${room.description || ''} ${room.category || ''}`.toLowerCase().includes('nigeria'));
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q) ||
        (room.username || '').toLowerCase().includes(q) ||
        (room.description || '').toLowerCase().includes(q) ||
        (room.category || '').toLowerCase().includes(q)
      );
    });
  }, [rooms, selectedCategory, searchQuery]);

  // Keep selectedRoom synced with latest membership/counts
  const activePreviewRoom = useMemo(() => {
    if (!selectedRoom) return null;
    return rooms.find((r) => r.id === selectedRoom.id) || selectedRoom;
  }, [rooms, selectedRoom]);

  useEffect(() => {
    if (!activePreviewRoom) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRoom(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activePreviewRoom]);

  const handleEnterRoom = async (room: DiscoverableRoom) => {
    if (busyRoomId) return;
    setBusyRoomId(room.id);
    try {
      if (room.conversationId) {
        setSelectedRoom(null);
        markConversationRead(room.conversationId);
        onRoomEntered?.(room.conversationId);
        setActiveChatId(room.conversationId);
        return;
      }
      const res: any = await openRoomConversationMutation({ groupId: room.id });
      const convId = typeof res === 'string' ? res : res?.conversationId;
      if (convId) {
        setSelectedRoom(null);
        markConversationRead(String(convId));
        onRoomEntered?.(String(convId));
        setActiveChatId(String(convId));
      } else {
        triggerShareToast('Could not open this room right now.');
      }
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not enter room.');
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleJoinRoom = async (room: DiscoverableRoom) => {
    const availability = getRoomAvailability(room);
    if (availability !== 'open' || busyRoomId) return;
    setBusyRoomId(room.id);
    try {
      await joinGroupMutation({ groupId: room.id });
      setJoinedRoomIds((prev) => ({ ...prev, [room.id]: true }));
      triggerShareToast(`Joined ${room.name}`);
      const res: any = await openRoomConversationMutation({ groupId: room.id }).catch(() => null);
      const convId = typeof res === 'string' ? res : res?.conversationId;
      if (convId) {
        setSelectedRoom(null);
        setActiveChatId(String(convId));
      }
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not join room.');
    } finally {
      setBusyRoomId(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Category Filter Pills + Create Room */}
      <div className="px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 flex-1">
          {MESSAGES_ROOM_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-[#5E43F3] text-white shadow-xs'
                    : 'bg-theme-surface text-theme-secondary border border-theme-divider/80 hover:text-theme-primary'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setIsCreateGroupChatOpen(true)}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[#5E43F3]/10 text-[#5E43F3] hover:bg-[#5E43F3]/20 transition-colors cursor-pointer"
          title="Create Room"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Create</span>
        </button>
      </div>

      {/* Rooms List */}
      {isLoading ? (
        <div className="px-4 space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="p-3.5 rounded-2xl bg-theme-surface border border-theme-divider/60 animate-pulse flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-theme-surface-hover shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-32 bg-theme-surface-hover rounded" />
                <div className="h-3 w-48 bg-theme-surface-hover rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="px-6 py-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#5E43F3]/10 text-[#5E43F3] flex items-center justify-center mx-auto">
            <MessageSquare className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-bold text-theme-primary">No rooms found</p>
            <p className="text-xs text-theme-tertiary mt-1">
              Try another category or create a new community room to start a conversation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsCreateGroupChatOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Room
          </button>
        </div>
      ) : (
        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          {filteredRooms.map((room) => {
            const availability = getRoomAvailability(room);
            const isMember = Boolean(room.isMember || joinedRoomIds[room.id]);
            const isBusy = busyRoomId === room.id;
            return (
              <div
                key={room.id}
                id={`room-item-${room.id}`}
                onClick={() => {
                  if (isMember) {
                    void handleEnterRoom(room);
                  } else {
                    setSelectedRoom(room);
                  }
                }}
                className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Avatar
                    src={room.avatarUrl}
                    alt={room.name}
                    size="md"
                    className="rounded-2xl shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-theme-primary truncate">
                        {room.name}
                      </span>
                      {room.username && (
                        <span className="text-[11px] text-theme-tertiary truncate">
                          @{room.username}
                        </span>
                      )}
                    </div>
                    {room.description && (
                      <p className="text-xs text-theme-secondary truncate mt-0.5">
                        {room.description}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-theme-tertiary">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {room.memberCount} {room.memberCount === 1 ? 'member' : 'members'}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {room.onlineMemberCount} online
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {room.conversationId && unreadRoomConversationIds?.has(room.conversationId) && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0"
                      title="Unread room messages"
                      aria-label="Unread room messages"
                    />
                  )}
                  {isMember ? (
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                      Joined
                    </span>
                  ) : availability === 'open' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleJoinRoom(room);
                      }}
                      className="px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide bg-[#5E43F3] hover:bg-[#4E34E0] text-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? 'Joining...' : 'Join'}
                    </button>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                        availability === 'full'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-neutral-500/15 text-theme-tertiary'
                      }`}
                    >
                      {availability === 'full' ? 'Full' : 'Closed'}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-theme-tertiary" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Room Details / Preview Right-Side Drawer */}
      {activePreviewRoom && (() => {
        const availability = getRoomAvailability(activePreviewRoom);
        const isBusy = busyRoomId === activePreviewRoom.id;
        const rulesList = Array.isArray(activePreviewRoom.rules)
          ? activePreviewRoom.rules
          : typeof activePreviewRoom.rules === 'string' && activePreviewRoom.rules.trim()
            ? activePreviewRoom.rules.split('\n').filter(Boolean)
            : [];

        return (
          <div
            className="fixed inset-0 z-[95] bg-black/50 backdrop-blur-[2px] flex justify-end animate-in fade-in duration-200"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedRoom(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={activePreviewRoom.name}
              className="w-full sm:w-[440px] max-w-full h-[100dvh] bg-theme-base shadow-2xl flex flex-col border-l border-theme-divider animate-in slide-in-from-right duration-200"
            >
              {/* Header */}
              <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-theme-divider">
                <h3 className="text-base font-black text-theme-primary truncate">Room Details</h3>
                <button
                  type="button"
                  onClick={() => setSelectedRoom(null)}
                  className="p-2 rounded-full hover:bg-theme-surface transition cursor-pointer"
                  aria-label="Close room details"
                >
                  <X className="w-5 h-5 text-theme-secondary" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                <div className="flex items-center gap-3.5">
                  <Avatar
                    src={activePreviewRoom.avatarUrl}
                    alt={activePreviewRoom.name}
                    size="lg"
                    className="w-16 h-16 rounded-2xl shrink-0"
                  />
                  <div className="min-w-0">
                    <h4 className="text-lg font-black text-theme-primary leading-tight">
                      {activePreviewRoom.name}
                    </h4>
                    {activePreviewRoom.username && (
                      <p className="text-xs text-theme-tertiary mt-0.5">@{activePreviewRoom.username}</p>
                    )}
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                      {activePreviewRoom.category && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#5E43F3]/10 text-[#5E43F3]">
                          {activePreviewRoom.category}
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          availability === 'open'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : availability === 'full'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-neutral-500/15 text-theme-tertiary'
                        }`}
                      >
                        {availability === 'open' ? 'Open' : availability === 'full' ? 'Full' : 'Closed'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-2xl bg-theme-surface border border-theme-divider/70">
                    <p className="text-[11px] font-semibold text-theme-tertiary uppercase">Total Members</p>
                    <p className="text-lg font-black text-theme-primary mt-0.5">
                      {activePreviewRoom.memberCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-2xl bg-theme-surface border border-theme-divider/70">
                    <p className="text-[11px] font-semibold text-theme-tertiary uppercase">Online Now</p>
                    <p className="text-lg font-black text-emerald-500 mt-0.5">
                      {activePreviewRoom.onlineMemberCount}
                    </p>
                  </div>
                </div>

                {/* About */}
                <div className="space-y-1.5">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-theme-tertiary">About</h5>
                  <p className="text-sm text-theme-secondary leading-relaxed">
                    {activePreviewRoom.description || 'A LaLao community room for live discussions and local connections.'}
                  </p>
                </div>

                {/* Rules */}
                {rulesList.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-theme-tertiary flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#5E43F3]" />
                      Room Rules
                    </h5>
                    <ul className="space-y-1.5 text-xs text-theme-secondary list-disc pl-4">
                      {rulesList.map((rule, idx) => (
                        <li key={idx}>{rule}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {availability === 'closed' && !activePreviewRoom.isMember && (
                  <div className="p-3 rounded-xl bg-neutral-500/10 border border-theme-divider text-xs text-theme-secondary flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0 text-theme-tertiary" />
                    <span>This room is currently closed and not accepting new members.</span>
                  </div>
                )}
              </div>

              {/* Sticky Footer Action */}
              <div className="shrink-0 p-4 border-t border-theme-divider bg-theme-base/95">
                {activePreviewRoom.isMember ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleEnterRoom(activePreviewRoom)}
                    className="w-full py-3 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white font-bold text-sm transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? 'Opening Room...' : 'Enter Room'}
                  </button>
                ) : availability === 'full' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-3 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold text-sm cursor-not-allowed"
                  >
                    Room Full
                  </button>
                ) : availability === 'closed' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-3 rounded-xl bg-theme-surface-hover text-theme-tertiary font-bold text-sm cursor-not-allowed"
                  >
                    Room Closed
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleJoinRoom(activePreviewRoom)}
                    className="w-full py-3 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white font-bold text-sm transition-all disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? 'Joining...' : 'Join Room'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
