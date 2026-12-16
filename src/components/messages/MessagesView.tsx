import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import {
  Search,
  Plus,
  ChevronRight,
  X,
  MessageSquare,
  Check,
  CheckCheck,
  RotateCw,
  ArrowDown,
  CheckCircle2,
  UserPlus,
  Settings,
  Clock,
  History,
  Users,
  MoreVertical,
  Pin,
  BellOff,
  Bell,
  Archive,
  ArchiveRestore,
  Trash2,
  Mail,
  User as UserIcon,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';
import { Badge } from '../common/Badge';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { UserIdentity } from '../common/UserIdentity';
import { ChatModal } from './ChatModal';
import { AddPeopleModal } from './AddPeopleModal';
import { MessagesRoomsTab } from './MessagesRoomsTab';
import { DeleteChatConfirmModal } from './DeleteChatConfirmModal';
import { partitionConversationsByArchive } from '../../utils/chatManagement';
import {
  computeTabNotificationStates,
  getVisiblePageSlice,
  mergePaginatedConversations,
} from '../../utils/messagesPagination';
import { useConversationListTyping } from '../../lib/realtimeTyping';
import { useOnlineUserIds } from '../../lib/realtimePresence';
import {
  CYCLE_VIEWED_UPDATED_EVENT,
  getLocalViewedCycleItemIds,
  hasUnwatchedCycleItems,
} from '../../utils/cycleViewedState';
import { CycleSettingsPanel } from '../cycles/CycleSettingsPanel';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { isSupabasePeopleDiscoveryBackendEnabled } from '../../lib/supabase';

export const MessagesView: React.FC = () => {
  const {
    conversations,
    cycles,
    messageContacts,
    activeChatId,
    setActiveChatId,
    openCycleStory,
    setIsCreateCycleOpen,
    currentUser,
    triggerShareToast,
    openChatWithUser,
    setIsCreateGroupChatOpen,
    setActiveUserProfile,
    deleteConversationForUser,
    archiveConversation,
    pinConversation,
    muteConversation,
    markConversationUnread,
    setChatSearchRequestedId,
  } = useLalao();

  const { data: discoverableCount } = useSocialBackendQuery<number>(
    api.social.getDiscoverablePeopleCount,
    'getDiscoverablePeopleCount',
    {},
    0,
    isSupabasePeopleDiscoveryBackendEnabled(),
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [activeMessagesTab, setActiveMessagesTab] = useState<'chats' | 'rooms' | 'requests' | 'sent'>('chats');
  const [connRefreshKey, setConnRefreshKey] = useState(0);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'messages' | 'cycles'>('messages');
  const [isAddPeopleOpen, setIsAddPeopleOpen] = useState(false);
  const [openMenuConvId, setOpenMenuConvId] = useState<string | null>(null);
  const [showArchivedChats, setShowArchivedChats] = useState(false);
  const [deleteTargetConv, setDeleteTargetConv] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingConv, setIsDeletingConv] = useState(false);

  // Server-side cursor-based conversation pagination (20 per page)
  const fetchConversationsPage = useBackendMutation<any>(null, 'app-social', 'listConversationsPage');
  const [paginatedConvs, setPaginatedConvs] = useState<any[]>([]);
  const [nextConvCursor, setNextConvCursor] = useState<{ updatedAt: number; id: string } | null>(null);
  const [hasMoreConvs, setHasMoreConvs] = useState(false);
  const [isLoadingMoreConvs, setIsLoadingMoreConvs] = useState(false);
  const [convPageError, setConvPageError] = useState<string | null>(null);
  const [serverUnreadRoomIds, setServerUnreadRoomIds] = useState<string[]>([]);
  const isLoadingMoreRef = useRef(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Independent tab notification seen state (Requests & Sent) + incremental pagination
  const [seenRequestIds, setSeenRequestIds] = useState<Set<string>>(() => new Set());
  const [seenSentUpdateKeys, setSeenSentUpdateKeys] = useState<Set<string>>(() => new Set());
  const [requestsPageLimit, setRequestsPageLimit] = useState(20);
  const [sentPageLimit, setSentPageLimit] = useState(20);

  const loadConversationsPage = useCallback(
    async (cursor: { updatedAt: number; id: string } | null, reset = false) => {
      if (isLoadingMoreRef.current) return;
      isLoadingMoreRef.current = true;
      setIsLoadingMoreConvs(true);
      setConvPageError(null);
      try {
        const res: any = await fetchConversationsPage({
          limit: 20,
          cursorUpdatedAt: cursor?.updatedAt ?? null,
          cursorId: cursor?.id ?? null,
          includeArchived: showArchivedChats,
        });
        const items = Array.isArray(res?.items) ? res.items : [];
        setPaginatedConvs((prev) => (reset ? items : mergePaginatedConversations(prev, items)));
        setNextConvCursor(res?.nextCursor ?? null);
        setHasMoreConvs(Boolean(res?.hasMore));
        if (Array.isArray(res?.tabUnreadSummary?.unreadRoomConversationIds)) {
          setServerUnreadRoomIds(res.tabUnreadSummary.unreadRoomConversationIds);
        }
      } catch (err: any) {
        setConvPageError(err?.message || 'Could not load more conversations.');
      } finally {
        isLoadingMoreRef.current = false;
        setIsLoadingMoreConvs(false);
      }
    },
    [fetchConversationsPage, showArchivedChats],
  );

  useEffect(() => {
    if (!currentUser?.id) return;
    void loadConversationsPage(null, true);
  }, [currentUser?.id, showArchivedChats, loadConversationsPage]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMoreConvs || activeMessagesTab !== 'chats') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMoreConvs && !isLoadingMoreRef.current) {
          void loadConversationsPage(nextConvCursor, false);
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreConvs, nextConvCursor, activeMessagesTab, loadConversationsPage]);

  useEffect(() => {
    if (!openMenuConvId) return;
    const close = () => setOpenMenuConvId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenuConvId]);

  const { data: connectionData } = useSocialBackendQuery<{
    incoming: Array<{ id: string; senderId: string; status: string; createdAt: number; user: any }>;
    outgoing: Array<{ id: string; receiverId: string; status: string; createdAt: number; user: any }>;
    connectedUserIds: string[];
    blockedUserIds: string[];
  }>(
    api.social.getDiscoverablePeople,
    'listConnectionRequests',
    {},
    connRefreshKey,
    true,
  );
  const respondConnectionRequest = useBackendMutation(
    api.social.toggleFollowUser,
    'app-social',
    'respondConnectionRequest',
  );

  const incomingRequests = connectionData?.incoming ?? [];
  const outgoingRequests = connectionData?.outgoing ?? [];

  const handleRespondRequest = async (requestId: string, action: 'accept' | 'decline', userName?: string) => {
    setBusyRequestId(requestId);
    try {
      await respondConnectionRequest({ requestId, action } as any);
      setConnRefreshKey((k) => k + 1);
      triggerShareToast(
        action === 'accept'
          ? `Connected with ${userName || 'user'}! You can now message each other.`
          : `Declined request from ${userName || 'user'}`,
      );
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not update connection request');
    } finally {
      setBusyRequestId(null);
    }
  };
  
  const [selectedMode, setSelectedMode] = useState(currentUser?.disappearingMode || 'off');
  const [customValue, setCustomValue] = useState(currentUser?.disappearingCustomValue?.toString() || '1');
  const [customUnit, setCustomUnit] = useState(currentUser?.disappearingCustomUnit || 'days');
  
  const updateDisappearingMessages = useBackendMutation(api.social.updateDisappearingMessages, 'app-social', 'updateDisappearingMessages');
  
  const handleSaveSettings = () => {
    updateDisappearingMessages({
      mode: selectedMode,
      customValue: selectedMode === 'custom' ? parseInt(customValue) || 1 : undefined,
      customUnit: selectedMode === 'custom' ? customUnit : undefined
    }).catch(console.error);
    triggerShareToast('Message settings updated');
    setIsSettingsOpen(false);
  };

  // Pull to refresh state
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [refreshSuccess, setRefreshSuccess] = useState(false);

  const startYRef = useRef<number | null>(null);
  const pullThreshold = 56;
  const maxPullDistance = 84;

  const handleRefresh = useCallback(() => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshSuccess(false);

    // Simulate network sync for direct messages and 24h stories
    setTimeout(() => {
      setIsRefreshing(false);
      setRefreshSuccess(true);
      triggerShareToast('Messages and status updated!');

      setTimeout(() => {
        setRefreshSuccess(false);
        setPullDistance(0);
      }, 600);
    }, 900);
  }, [isRefreshing, triggerShareToast]);

  // Touch Handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 2 && !isRefreshing) {
      startYRef.current = e.touches[0].clientY;
      setIsPulling(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!startYRef.current || isRefreshing) return;

    if (window.scrollY <= 2) {
      const currentY = e.touches[0].clientY;
      const diff = currentY - startYRef.current;

      if (diff > 0) {
        const pull = Math.min(maxPullDistance, diff * 0.45);
        setPullDistance(pull);
      }
    } else {
      setPullDistance(0);
      setIsPulling(false);
    }
  };

  const handleTouchEnd = () => {
    if (!isPulling || isRefreshing) return;
    setIsPulling(false);
    startYRef.current = null;

    if (pullDistance >= pullThreshold) {
      handleRefresh();
    } else {
      setPullDistance(0);
    }
  };

  // Mouse Handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (window.scrollY <= 2 && !isRefreshing) {
      startYRef.current = e.clientY;
      setIsPulling(true);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!startYRef.current || isRefreshing || !isPulling) return;
    const diff = e.clientY - startYRef.current;
    if (diff > 0 && window.scrollY <= 2) {
      const pull = Math.min(maxPullDistance, diff * 0.4);
      setPullDistance(pull);
    }
  };

  const handleMouseUp = () => {
    if (!isPulling || isRefreshing) return;
    setIsPulling(false);
    startYRef.current = null;
    if (pullDistance >= pullThreshold) {
      handleRefresh();
    } else {
      setPullDistance(0);
    }
  };

  // Reliable ownership check: isOwnCycle = cycle.authorId === authenticatedUser.id
  const isCycleOwnedByMe = (c: any) =>
    Boolean(c?.isOwnCycle || c?.authorId === currentUser.id || c?.user?.id === currentUser.id || c?.id === 'cycle_user_me');

  // Current user's own active Cycle (never treated as consumed/viewed)
  const myCycle = cycles.find((c) => isCycleOwnedByMe(c));
  const myHasItems = Boolean(myCycle && myCycle.items && myCycle.items.length > 0);

  // Other community members' Cycles (independent viewing state)
  const otherCycles = cycles.filter(
    (c) => !isCycleOwnedByMe(c) && c.items && c.items.length > 0
  );

  const { getTypingPreview } = useConversationListTyping({
    conversationIds: conversations.map((c) => c.id),
    currentUserId: currentUser?.id,
    enabled: Boolean(currentUser?.id && conversations.length > 0),
  });
  const onlineUserIds = useOnlineUserIds();
  const [viewedCycleTick, setViewedCycleTick] = useState(0);

  useEffect(() => {
    const onViewedUpdated = () => setViewedCycleTick((t) => t + 1);
    window.addEventListener(CYCLE_VIEWED_UPDATED_EVENT, onViewedUpdated);
    return () => window.removeEventListener(CYCLE_VIEWED_UPDATED_EVENT, onViewedUpdated);
  }, []);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isSettingsOpen]);

  const localViewedCycleIds = useMemo(
    () => getLocalViewedCycleItemIds(currentUser?.id),
    [currentUser?.id, viewedCycleTick],
  );

  const unifiedChats = useMemo(() => {
    const query = searchQuery.toLowerCase();

    // 1. Deduplicate direct 1-to-1 conversations by participant.id (keeping the most active/recent)
    //    while preserving all distinct group chats and page conversations by conv.id.
    const dedupedConvsMap = new Map<string, (typeof conversations)[number]>();
    for (const conv of conversations) {
      const isDirect = !(conv as any).isGroupChat && !(conv as any).isPageConvo;
      const key = isDirect && conv.participant?.id ? `direct:${conv.participant.id}` : `conv:${conv.id}`;
      const existing = dedupedConvsMap.get(key);
      if (!existing) {
        dedupedConvsMap.set(key, conv);
      } else {
        const existingLastTs = existing.messages?.[existing.messages.length - 1]?.createdAt ?? 0;
        const nextLastTs = conv.messages?.[conv.messages.length - 1]?.createdAt ?? 0;
        const primary =
          nextLastTs > existingLastTs || (nextLastTs === existingLastTs && (conv.messages?.length ?? 0) > (existing.messages?.length ?? 0))
            ? conv
            : existing;
        const secondary = primary === conv ? existing : conv;
        dedupedConvsMap.set(key, {
          ...primary,
          unreadCount: (primary.unreadCount || 0) + (secondary.unreadCount || 0),
        });
      }
    }
    const dedupedConvs = Array.from(dedupedConvsMap.values());

    // 2. Filter deduplicated conversations by search
    const matchedConvs = dedupedConvs.filter(
      (c) =>
        c.participant.name.toLowerCase().includes(query) ||
        c.lastMessage.toLowerCase().includes(query)
    );

    // 3. Track participant IDs & usernames to avoid showing a contact who already has a conversation
    const convParticipantIds = new Set(dedupedConvs.map((c) => c.participant.id));
    const convParticipantUsernames = new Set(
      dedupedConvs.map((c) => c.participant.username?.toLowerCase()).filter(Boolean),
    );

    // 4. Get contacts matching search that don't have a conversation
    const matchedContacts = messageContacts.filter(
      (c) =>
        !convParticipantIds.has(c.id) &&
        !(c.username && convParticipantUsernames.has(c.username.toLowerCase())) &&
        (c.name.toLowerCase().includes(query) ||
         c.username.toLowerCase().includes(query))
    );

    return { matchedConvs, matchedContacts };
  }, [conversations, messageContacts, searchQuery]);

  const effectiveOffset = isRefreshing ? 54 : pullDistance;
  const isReadyToRelease = pullDistance >= pullThreshold;

  return (
    <>
    {isSettingsOpen && (
      <div
        className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-[2px] flex justify-end animate-in fade-in duration-200"
        onClick={(e) => {
          if (e.target === e.currentTarget) setIsSettingsOpen(false);
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Message Settings"
          className="bg-[#F8F3EC] dark:bg-[#141414] w-full sm:w-[460px] max-w-full h-[100dvh] flex flex-col shadow-2xl border-l border-black/[0.08] dark:border-white/[0.08] animate-in slide-in-from-right duration-200"
        >
          
          <div className="flex items-center justify-between p-4 border-b border-black/[0.04] dark:border-white/[0.06] shrink-0">
            <h2 className="text-lg font-bold text-theme-primary">Message Settings</h2>
            <button
              onClick={() => setIsSettingsOpen(false)}
              className="p-2 rounded-full text-theme-secondary hover:bg-theme-surface-hover transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-1 px-4 pt-2 border-b border-black/[0.04] dark:border-white/[0.06] shrink-0">
            <button
              type="button"
              onClick={() => setSettingsTab('messages')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                settingsTab === 'messages'
                  ? 'border-[#2563EB] text-theme-primary'
                  : 'border-transparent text-theme-tertiary hover:text-theme-secondary'
              }`}
            >
              Disappearing Messages
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab('cycles')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                settingsTab === 'cycles'
                  ? 'border-[#2563EB] text-theme-primary'
                  : 'border-transparent text-theme-tertiary hover:text-theme-secondary'
              }`}
            >
              Cycle Settings
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-6">
            {settingsTab === 'cycles' ? (
              <CycleSettingsPanel onSaved={() => setIsSettingsOpen(false)} />
            ) : (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-theme-primary flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#5E43F3]" />
                  Disappearing Messages
                </h3>
                <p className="text-xs text-theme-tertiary mt-1">
                  Choose when messages automatically clear from your chats. This applies to new messages.
                </p>
              </div>

              <div className="space-y-2">
                {[
                  { id: 'off', label: 'Off', desc: 'Messages remain normally.' },
                  { id: 'after_read', label: 'After messages are read', desc: 'Messages disappear shortly after being read.' },
                  { id: '24_hours', label: '24 hours', desc: 'Messages disappear 24 hours after they are sent.' },
                  { id: '7_days', label: '7 days', desc: 'Messages disappear 7 days after they are sent.' },
                  { id: '1_month', label: '1 month', desc: 'Messages disappear 1 month after they are sent.' },
                  { id: 'custom', label: 'Custom', desc: 'Set a custom duration.' }
                ].map(opt => (
                  <label key={opt.id} className="flex items-start gap-3 p-3 rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-theme-surface dark:bg-[#181818] hover:bg-theme-surface-hover dark:hover:bg-[#1E1E1E] transition-colors cursor-pointer">
                    <div className="mt-0.5 relative flex items-center justify-center w-5 h-5 rounded-full border border-theme-divider-strong shrink-0">
                      {selectedMode === opt.id && <div className="w-2.5 h-2.5 rounded-full bg-[#5E43F3]" />}
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-theme-primary">{opt.label}</div>
                      <div className="text-xs text-theme-tertiary mt-0.5">{opt.desc}</div>
                    </div>
                    <input type="radio" name="disappearingMode" className="hidden" checked={selectedMode === opt.id} onChange={() => setSelectedMode(opt.id)} />
                  </label>
                ))}
              </div>

              {selectedMode === 'custom' && (
                <div className="flex items-center gap-3 p-4 bg-theme-surface dark:bg-[#181818] rounded-xl border border-black/[0.06] dark:border-white/[0.06] animate-in slide-in-from-top-2 duration-200">
                  <input
                    type="number"
                    min="1"
                    value={customValue}
                    onChange={(e) => setCustomValue(e.target.value)}
                    className="w-20 px-3 py-2 bg-theme-base border border-black/[0.06] dark:border-white/[0.06] rounded-lg text-theme-primary outline-none focus:border-[#5E43F3] text-sm text-center"
                  />
                  <select
                    value={customUnit}
                    onChange={(e) => setCustomUnit(e.target.value)}
                    className="flex-1 px-3 py-2 bg-theme-base border border-black/[0.06] dark:border-white/[0.06] rounded-lg text-theme-primary outline-none focus:border-[#5E43F3] text-sm appearance-none cursor-pointer"
                  >
                    <option value="hours">Hours</option>
                    <option value="days">Days</option>
                    <option value="weeks">Weeks</option>
                    <option value="months">Months</option>
                  </select>
                </div>
              )}
            </div>
            )}
          </div>

          {settingsTab === 'messages' && (
          <div className="p-4 border-t border-black/[0.04] dark:border-white/[0.06] shrink-0">
            <button
              onClick={handleSaveSettings}
              className="w-full py-2.5 bg-[#2563EB] text-white font-bold rounded-xl hover:bg-[#1D4ED8] active:scale-95 transition-all text-sm shadow-sm"
            >
              Save Settings
            </button>
          </div>
          )}
        </div>
      </div>
    )}
    <div
      id="messages-responsive-shell"
      className="flex h-[100dvh] lg:h-[calc(100dvh-1px)] w-full min-h-0 overflow-hidden bg-theme-base lg:border-x lg:border-theme-divider"
    >
      {/* Left Pane: Conversation List (always visible on lg+ desktop, hidden on mobile when a chat is active) */}
      <div
        id="messages-view-container"
        className={`${
          activeChatId ? 'hidden lg:flex' : 'flex'
        } flex-col w-full lg:w-[370px] xl:w-[400px] lg:shrink-0 lg:border-r lg:border-theme-divider min-h-0 overflow-y-auto overscroll-y-contain bg-theme-base pb-24 lg:pb-6 relative select-none`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
      {/* Top Header */}
      <div className="sticky top-0 z-20 bg-theme-base/95 backdrop-blur-md border-b border-black/[0.04] dark:border-white/[0.06] px-4 py-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <div
            onClick={handleRefresh}
            className="cursor-pointer group flex items-center gap-1.5"
            title="Tap to refresh messages"
          >
            <h1 className="text-xl font-black tracking-tight text-theme-primary font-sans group-hover:text-[#5E43F3] transition-colors">
              Messages
            </h1>
          </div>
          <div className="flex items-center gap-1">
            <button
              id="btn-messages-add-people"
              onClick={() => setIsAddPeopleOpen(true)}
              className="relative p-1.5 rounded-full text-[#707070] dark:text-[#707070] hover:text-[#5E43F3] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
              title="Add people"
              aria-label="Add people"
            >
              <UserPlus className="w-5 h-5" />
              {discoverableCount > 0 && (
                <span
                  id="badge-discover-people-count"
                  className="absolute -top-1 -right-1 px-1.5 py-0.2 rounded-full text-[10px] font-black bg-[#5E43F3] text-white border-2 border-theme-base shadow-xs animate-in zoom-in-75 duration-200"
                >
                  {discoverableCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setIsCreateGroupChatOpen(true)}
              className="p-1.5 rounded-full text-[#707070] dark:text-[#707070] hover:text-[#5E43F3] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
              title="New group chat"
              aria-label="New group chat"
            >
              <Users className="w-5 h-5" />
            </button>
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="p-1.5 rounded-full text-[#707070] dark:text-[#707070] hover:text-theme-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
              title="Message settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-theme-secondary absolute left-3 pointer-events-none" />
          <input
            id="input-messages-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages & contacts..."
            className="w-full pl-9 pr-9 py-2 rounded-full bg-theme-surface dark:bg-[#141414] hover:bg-theme-surface-hover focus:bg-theme-base focus:ring-2 focus:ring-[#5E43F3]/20 focus:border-[#5E43F3] border border-black/[0.06] dark:border-white/[0.06] text-sm text-theme-primary placeholder:text-theme-secondary transition-all outline-none"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3 p-1 rounded-full text-theme-tertiary hover:text-theme-secondary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Pull-to-Refresh Visual Indicator Banner */}
      <div
        style={{
          height: `${effectiveOffset}px`,
          opacity: effectiveOffset > 4 ? 1 : 0,
        }}
        className={`w-full overflow-hidden bg-gradient-to-b from-[#f8f5f1] to-[#f6f3ee] border-b border-theme-divider/80 flex items-center justify-center transition-[height,opacity] ${
          isPulling ? 'duration-0' : 'duration-300 ease-out'
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs font-semibold text-theme-secondary">
          {isRefreshing ? (
            <>
              <div className="w-5 h-5 rounded-full bg-[#5E43F3]/10 flex items-center justify-center">
                <RotateCw className="w-3.5 h-3.5 text-[#5E43F3] animate-spin" />
              </div>
              <span className="text-[#5E43F3] font-bold">Syncing messages & status...</span>
            </>
          ) : refreshSuccess ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span className="text-emerald-700 font-bold">Messages up to date</span>
            </>
          ) : (
            <>
              <div
                style={{
                  transform: `rotate(${Math.min(180, (pullDistance / pullThreshold) * 180)}deg)`,
                }}
                className={`w-5 h-5 rounded-full flex items-center justify-center transition-transform ${
                  isReadyToRelease ? 'bg-[#5E43F3] text-white' : 'bg-theme-surface-active text-theme-secondary'
                }`}
              >
                <ArrowDown className="w-3 h-3 stroke-[2.5]" />
              </div>
              <span className={isReadyToRelease ? 'text-[#5E43F3] font-bold' : 'text-theme-tertiary'}>
                {isReadyToRelease ? 'Release to refresh' : 'Pull down to update'}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Status / Story Cycles Section */}
      <div className="pt-3 pb-3 border-b border-black/[0.04] dark:border-white/[0.06]">
        <div className="px-4 flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#707070] dark:text-[#707070]">
              Status
            </h2>
          </div>
        </div>

        {/* Story Scroll Ribbon - Perfectly Aligned Row */}
        <div className="flex items-center gap-4 overflow-x-auto no-scrollbar px-4 py-1">
          {/* User's Own Status */}
          <div
            onClick={() => {
              if (myHasItems && myCycle) {
                openCycleStory(myCycle.id, 0);
              } else {
                setIsCreateCycleOpen(true);
              }
            }}
            className="w-16 flex flex-col items-center shrink-0 cursor-pointer group text-center"
          >
            <div className="relative w-14 h-14">
              <div
                className={`w-full h-full rounded-full flex items-center justify-center transition-transform group-hover:scale-105 p-[2.5px] ${
                  myHasItems
                    ? 'bg-gradient-to-tr from-[#5E43F3] via-fuchsia-500 to-amber-400'
                    : 'bg-theme-surface-active'
                }`}
              >
                <div className="w-full h-full bg-theme-surface p-[1.5px] rounded-full flex items-center justify-center">
                  <Avatar src={currentUser.avatar} alt={currentUser.name} size="md" className="w-full h-full" />
                </div>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCreateCycleOpen(true);
                }}
                className="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-[#5E43F3] text-white flex items-center justify-center border-[2px] border-theme-base shadow-xs hover:bg-[#4E34E0]"
                title="Post to Cycle"
              >
                <Plus className="w-3 h-3 stroke-[3]" />
              </button>
            </div>
            <span className="text-[11px] font-bold text-theme-primary mt-1.5 truncate w-full text-center block leading-tight">
              {myHasItems ? 'My Status' : 'Add Status'}
            </span>
          </div>

          {/* Other Users' Active Cycles */}
          {otherCycles.map((cycle) => {
            const user = cycle.user;
            const firstName = user?.name ? user.name.split(' ')[0] : (cycle.name || 'Resident');
            const isUnwatched = hasUnwatchedCycleItems({
              items: (cycle.items || []) as any[],
              viewerId: currentUser?.id,
              localViewedIds: localViewedCycleIds,
              serverHasUnseen: cycle.hasUnseen,
            });

            return (
              <div
                key={cycle.id}
                onClick={() => openCycleStory(cycle.id, 0)}
                className="w-16 flex flex-col items-center shrink-0 cursor-pointer group text-center"
              >
                <div className="relative w-14 h-14">
                  <div
                    className={`w-full h-full rounded-full flex items-center justify-center transition-all group-hover:scale-105 ${
                      isUnwatched
                        ? 'p-[2.5px] bg-gradient-to-tr from-[#5E43F3] via-fuchsia-500 to-pink-500 shadow-xs'
                        : 'p-[2px] bg-neutral-400/50 dark:bg-neutral-600/75'
                    }`}
                  >
                    <div className="w-full h-full bg-theme-surface p-[1.5px] rounded-full flex items-center justify-center">
                      <Avatar
                        src={user?.avatar || cycle.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400'}
                        alt={user?.name || cycle.name || 'User'}
                        size="md"
                        className="w-full h-full"
                      />
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-theme-primary mt-1.5 truncate w-full text-center block leading-tight">
                  {firstName}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Chats Section */}
      <div className="pt-2">
        {/* Messages Tabs: Chats | Rooms | Requests | Sent */}
        {(() => {
          const allTrackedConvs = mergePaginatedConversations(paginatedConvs, conversations);
          const tabNotifications = computeTabNotificationStates({
            conversations: allTrackedConvs,
            incomingRequests,
            outgoingRequests,
            seenRequestIds,
            seenSentUpdateKeys,
            serverUnreadRoomIds,
          });
          return (
            <>
        <div className="px-4 mb-3 flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-black/[0.06] dark:border-white/[0.08]">
          {(
            [
              { id: 'chats', label: 'Chats', hasDot: tabNotifications.hasUnreadChats },
              { id: 'rooms', label: 'Rooms', hasDot: tabNotifications.hasUnreadRooms },
              { id: 'requests', label: 'Requests', hasDot: tabNotifications.hasUnreadRequests },
              { id: 'sent', label: 'Sent', hasDot: tabNotifications.hasSentUpdates },
            ] as const
          ).map((tab) => {
            const isActive = activeMessagesTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`tab-messages-${tab.id}`}
                onClick={() => {
                  setActiveMessagesTab(tab.id);
                  if (tab.id === 'requests' && incomingRequests.length > 0) {
                    setSeenRequestIds((prev) => {
                      const next = new Set(prev);
                      incomingRequests.forEach((r) => next.add(r.id));
                      return next;
                    });
                  }
                  if (tab.id === 'sent' && outgoingRequests.length > 0) {
                    setSeenSentUpdateKeys((prev) => {
                      const next = new Set(prev);
                      outgoingRequests.forEach((r) => {
                        const status = String(r.status || 'pending').toLowerCase();
                        if (status !== 'pending') next.add(`${r.id}:${status}`);
                      });
                      return next;
                    });
                  }
                }}
                className={`relative flex items-center gap-1.5 px-3 py-2 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive ? 'text-theme-primary' : 'text-theme-tertiary hover:text-theme-secondary'
                }`}
              >
                <span>{tab.label}</span>
                {tab.hasDot && (
                  <span
                    className="w-2 h-2 rounded-full bg-sky-500 shrink-0"
                    aria-label={`Unread ${tab.label.toLowerCase()} notifications`}
                  />
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-[#5E43F3]" />
                )}
              </button>
            );
          })}
        </div>

        {activeMessagesTab === 'rooms' ? (
          <MessagesRoomsTab searchQuery={searchQuery}
            unreadRoomConversationIds={tabNotifications.unreadRoomConversationIds}
            onRoomEntered={(convId) => {
              setServerUnreadRoomIds((prev) => prev.filter((id) => id !== convId));
              setPaginatedConvs((prev) =>
                prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)),
              );
            }}
          />
        ) : activeMessagesTab === 'requests' ? (
          <div className="px-4 pb-8 space-y-2.5">
            {incomingRequests.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-bold text-theme-primary">No incoming requests</p>
                <p className="text-xs text-theme-tertiary mt-1">
                  When someone wants to connect and message you, their request will appear here.
                </p>
              </div>
            ) : (() => {
              const page = getVisiblePageSlice(incomingRequests, requestsPageLimit);
              return (
                <>
                  {page.visible.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-theme-surface p-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar
                          src={req.user?.avatar}
                          alt={req.user?.name || 'User'}
                          size="md"
                          online={req.user?.isOnline}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-theme-primary truncate">
                            {req.user?.name || 'Lalao User'}
                          </p>
                          <p className="text-xs text-theme-tertiary truncate">
                            @{req.user?.username || 'user'}
                          </p>
                          {req.user?.bio && (
                            <p className="text-xs text-theme-secondary line-clamp-1 mt-0.5">
                              {req.user.bio}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyRequestId === req.id}
                          onClick={() => void handleRespondRequest(req.id, 'accept', req.user?.name)}
                          className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#5E43F3] hover:bg-[#4E34E0] text-white cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyRequestId === req.id}
                          onClick={() => void handleRespondRequest(req.id, 'decline', req.user?.name)}
                          className="px-3 py-1.5 rounded-full text-xs font-bold border border-theme-divider bg-theme-surface-hover text-theme-secondary cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                  {page.hasMore && (
                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => setRequestsPageLimit((n) => n + 20)}
                        className="px-4 py-2 rounded-full border border-theme-divider bg-theme-surface hover:bg-theme-surface-hover text-xs font-bold text-[#5E43F3] cursor-pointer"
                      >
                        Load more requests ({page.remaining} remaining)
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        ) : activeMessagesTab === 'sent' ? (
          <div className="px-4 pb-8 space-y-2.5">
            {outgoingRequests.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-bold text-theme-primary">No pending sent requests</p>
                <p className="text-xs text-theme-tertiary mt-1">
                  People you invite to connect from Add People will appear here until they respond.
                </p>
              </div>
            ) : (
              outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-black/[0.06] dark:border-white/[0.08] bg-theme-surface p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar
                      src={req.user?.avatar}
                      alt={req.user?.name || 'User'}
                      size="md"
                      online={req.user?.isOnline}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-theme-primary truncate">
                        {req.user?.name || 'Lalao User'}
                      </p>
                      <p className="text-xs text-theme-tertiary truncate">
                        @{req.user?.username || 'user'}
                      </p>
                      {req.user?.bio && (
                        <p className="text-xs text-theme-secondary line-clamp-1 mt-0.5">
                          {req.user.bio}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-theme-divider bg-theme-surface-hover px-3 py-1 text-xs font-bold text-theme-tertiary shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    Request Sent
                  </span>
                </div>
              ))
            )}
          </div>
        ) : (
        <>
        <div className="px-4 mb-1 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#707070] dark:text-[#707070]">
            {showArchivedChats ? 'Archived Chats' : 'Direct Chats'}
          </h2>
          <div className="flex items-center gap-3">
            {(() => {
              const { archived } = partitionConversationsByArchive(unifiedChats.matchedConvs);
              if (archived.length === 0 && !showArchivedChats) return null;
              return (
                <button
                  type="button"
                  onClick={() => setShowArchivedChats((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#5E43F3] hover:underline cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                  {showArchivedChats ? 'Back to Chats' : `Archived (${archived.length})`}
                </button>
              );
            })()}
            {!showArchivedChats && unifiedChats.matchedContacts.length > 0 && (
              <span className="text-[11px] font-semibold text-theme-tertiary">
                {unifiedChats.matchedContacts.length} {unifiedChats.matchedContacts.length === 1 ? 'friend' : 'friends'} to chat
              </span>
            )}
          </div>
        </div>

        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          {/* 1. Render Conversations (Pinned on top, Active vs Archived) */}
          {(() => {
            const { active, archived } = partitionConversationsByArchive(unifiedChats.matchedConvs);
            const listToRender = showArchivedChats ? archived : active;
            if (showArchivedChats && listToRender.length === 0) {
              return (
                <div className="p-8 text-center text-sm text-theme-tertiary">
                  No archived conversations.
                </div>
              );
            }
            return listToRender.map((conv) => {
              const lastMsg = conv.messages && conv.messages.length > 0 ? conv.messages[conv.messages.length - 1] : null;
              const isLastMine = lastMsg?.isMine;
              const isMenuOpen = openMenuConvId === conv.id;

              return (
                <div
                  key={conv.id}
                  id={`conv-item-${conv.id}`}
                  onClick={() => setActiveChatId(conv.id)}
                  className="relative p-4 flex items-center justify-between hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={conv.participant?.avatar}
                      alt={conv.participant?.name || 'Contact'}
                      size="md"
                      online={Boolean(!(conv as any).isGroupChat && conv.participant?.id && onlineUserIds.has(conv.participant.id))}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <UserIdentity user={conv.participant} className="font-bold text-sm text-theme-primary" badgeSize="xs" />
                        {conv.participant?.badge && <Badge type={conv.participant.badge} />}
                        {conv.isPinned && (
                          <Pin className="w-3 h-3 text-[#5E43F3] shrink-0" title="Pinned chat" />
                        )}
                        {conv.isMuted && (
                          <BellOff className="w-3 h-3 text-theme-tertiary shrink-0" title="Notifications muted" />
                        )}
                      </div>
                      {(conv as any).isPageConvo && !(conv as any).amIUserA && (
                        <div className="text-[10px] font-black tracking-wider text-[#5E43F3] bg-[#5E43F3]/10 border border-[#5E43F3]/20 px-1.5 py-0.5 rounded-sm uppercase mt-1 w-fit mb-0.5">
                          Manager View
                        </div>
                      )}
                      {(conv as any).isPageConvo && (conv as any).amIUserA && (
                        <div className="text-[10px] font-black tracking-wider text-theme-tertiary bg-theme-surface-hover border border-theme-divider px-1.5 py-0.5 rounded-sm uppercase mt-1 w-fit mb-0.5">
                          Business Chat
                        </div>
                      )}
                      {(conv as any).isGroupChat && (
                        <div className={`text-[10px] font-black tracking-wider px-1.5 py-0.5 rounded-sm uppercase mt-1 w-fit mb-0.5 ${
                          (conv as any).groupChat?.isChatroom
                            ? 'text-[#5E43F3] bg-[#5E43F3]/10 border border-[#5E43F3]/20'
                            : 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/40'
                        }`}>
                          {(conv as any).groupChat?.isChatroom ? 'Chatroom' : 'Group Chat'}
                        </div>
                      )}
                      <div className="flex items-center gap-1 text-xs text-theme-tertiary truncate mt-0.5 max-w-[220px]">
                        {(() => {
                          const typingPreview = getTypingPreview(conv.id);
                          if (typingPreview) {
                            return (
                              <span className="truncate font-semibold text-[#5E43F3] dark:text-indigo-400">
                                {typingPreview}
                              </span>
                            );
                          }
                          return (
                            <>
                              {isLastMine && (
                                <span className="shrink-0" title={lastMsg?.status === 'read' ? 'Read' : lastMsg?.status === 'delivered' ? 'Delivered' : 'Sent'}>
                                  {lastMsg?.status === 'read' ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-sky-500 stroke-[2.4]" />
                                  ) : lastMsg?.status === 'delivered' ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-theme-tertiary stroke-[2.2]" />
                                  ) : (
                                    <Check className="w-3 h-3 text-theme-tertiary stroke-[2.2]" />
                                  )}
                                </span>
                              )}
                              <span className="truncate">{conv.lastMessage}</span>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    <div className="text-right">
                      <span className="text-[11px] text-theme-tertiary block">{conv.timestamp}</span>
                      {conv.unreadCount > 0 && (
                        <span className="inline-block mt-1 w-2 h-2 rounded-full bg-[#5E43F3]" />
                      )}
                    </div>
                    <div className="relative">
                      <button
                        type="button"
                        aria-label="Conversation options"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuConvId((prev) => (prev === conv.id ? null : conv.id));
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-theme-tertiary hover:text-theme-primary hover:bg-theme-surface-hover transition-colors cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-9 z-50 w-52 rounded-2xl bg-theme-surface border border-theme-divider shadow-xl py-1.5 animate-in fade-in zoom-in-95 duration-100"
                        >
                          {!(conv as any).isGroupChat && conv.participant?.id && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuConvId(null);
                                setActiveUserProfile(conv.participant);
                              }}
                              className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                            >
                              <UserIcon className="w-3.5 h-3.5 text-theme-tertiary" />
                              View Profile
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              setChatSearchRequestedId(conv.id);
                              setActiveChatId(conv.id);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                          >
                            <Search className="w-3.5 h-3.5 text-theme-tertiary" />
                            Search Conversation
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              void pinConversation(conv.id, !conv.isPinned);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                          >
                            <Pin className="w-3.5 h-3.5 text-theme-tertiary" />
                            {conv.isPinned ? 'Unpin Chat' : 'Pin Chat'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              void muteConversation(conv.id, !conv.isMuted);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                          >
                            {conv.isMuted ? (
                              <Bell className="w-3.5 h-3.5 text-theme-tertiary" />
                            ) : (
                              <BellOff className="w-3.5 h-3.5 text-theme-tertiary" />
                            )}
                            {conv.isMuted ? 'Unmute Notifications' : 'Mute Notifications'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              void markConversationUnread(conv.id, true);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5 text-theme-tertiary" />
                            Mark as Unread
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              void archiveConversation(conv.id, !conv.isArchived);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover flex items-center gap-2.5 cursor-pointer"
                          >
                            {conv.isArchived ? (
                              <ArchiveRestore className="w-3.5 h-3.5 text-theme-tertiary" />
                            ) : (
                              <Archive className="w-3.5 h-3.5 text-theme-tertiary" />
                            )}
                            {conv.isArchived ? 'Unarchive Chat' : 'Archive Chat'}
                          </button>
                          <div className="my-1 border-t border-theme-divider" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuConvId(null);
                              setDeleteTargetConv({
                                id: conv.id,
                                name: conv.participant?.name || 'this user',
                              });
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete Chat
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            });
          })()}

          {/* 2. Render Contacts without a conversation */}
          {unifiedChats.matchedContacts.map((contact) => (
            <div
              key={contact.id}
              id={`contact-item-${contact.id}`}
              onClick={() => openChatWithUser(contact)}
              className="p-4 flex items-center justify-between hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={contact.avatar}
                  alt={contact.name}
                  size="md"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <UserIdentity user={contact} className="font-bold text-sm text-theme-primary" badgeSize="xs" />
                    {contact.badge && <Badge type={contact.badge} />}
                  </div>
                  <div className="flex items-center gap-1 text-xs text-theme-tertiary truncate mt-0.5 max-w-[220px]">
                    <span className="truncate">Start a conversation</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-3">
                <ChevronRight className="w-4 h-4 text-theme-tertiary" />
              </div>
            </div>
          ))}

          {unifiedChats.matchedConvs.length === 0 && unifiedChats.matchedContacts.length === 0 && (
            <div className="p-8 text-center text-theme-tertiary space-y-2">
              <MessageSquare className="w-8 h-8 mx-auto text-theme-tertiary" />
              <p className="text-xs font-semibold">No chats found</p>
            </div>
          )}

          {/* Cursor-based Infinite Scroll Sentinel, Loading, Error Retry & End-of-List */}
          <div ref={loadMoreSentinelRef} className="py-3 px-4 text-center">
            {isLoadingMoreConvs && (
              <div className="inline-flex items-center gap-2 text-xs text-theme-tertiary">
                <RotateCw className="w-3.5 h-3.5 animate-spin" />
                <span>Loading conversations...</span>
              </div>
            )}
            {!isLoadingMoreConvs && convPageError && (
              <div className="inline-flex items-center gap-2 text-xs text-red-500">
                <span>{convPageError}</span>
                <button
                  type="button"
                  onClick={() => void loadConversationsPage(nextConvCursor, false)}
                  className="font-bold text-[#5E43F3] hover:underline cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}
            {!isLoadingMoreConvs && !convPageError && !hasMoreConvs && paginatedConvs.length > 0 && (
              <p className="text-[11px] text-theme-tertiary/70">End of conversations</p>
            )}
          </div>
        </div>
        </>
        )}
            </>
          );
        })()}
      </div>
      </div>
      {/* End Left Pane */}

      {/* Right Pane: Active Conversation on all screens when selected, or Desktop Empty State */}
      <div
        id="messages-active-chat-pane"
        className={
          activeChatId
            ? 'flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden bg-theme-base'
            : 'hidden lg:flex lg:flex-1 lg:flex-col lg:items-center lg:justify-center min-w-0 min-h-0 bg-theme-base p-8 text-center'
        }
      >
        {activeChatId ? (
          <ChatModal />
        ) : (
          <div className="max-w-xs space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#5E43F3]/10 text-[#5E43F3] flex items-center justify-center">
              <MessageSquare className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-theme-primary">Select a conversation</h3>
            <p className="text-xs text-theme-tertiary leading-relaxed">
              Choose a direct chat or community room from the left to view messages and start chatting.
            </p>
          </div>
        )}
      </div>
    </div>

    <AddPeopleModal
      isOpen={isAddPeopleOpen}
      onClose={() => setIsAddPeopleOpen(false)}
    />

    <DeleteChatConfirmModal
      isOpen={Boolean(deleteTargetConv)}
      participantName={deleteTargetConv?.name}
      isDeleting={isDeletingConv}
      onCancel={() => setDeleteTargetConv(null)}
      onConfirm={async () => {
        if (!deleteTargetConv) return;
        setIsDeletingConv(true);
        try {
          await deleteConversationForUser(deleteTargetConv.id);
          setDeleteTargetConv(null);
        } finally {
          setIsDeletingConv(false);
        }
      }}
    />
    </>
  );
};
