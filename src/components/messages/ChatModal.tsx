import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Send,
  Phone,
  Mic,
  Smile,
  X,
  Check,
  CheckCheck,
  MoreHorizontal,
  Camera,
  Image as ImageIcon,
  Play,
  Pause,
  Trash2,
  Square,
  Video,
  PhoneMissed,
  PhoneOff,
  Users,
  Megaphone,
  Search,
  Bell,
  BellOff,
  Mail,
  Archive,
  ArchiveRestore,
  User as UserIcon,
} from 'lucide-react';
import { useBackendMutation, useBackendQuery } from '../../hooks/useSupabaseBackend';
import { useConversationTyping } from '../../lib/realtimeTyping';
import { formatPeerActivityText, useConversationActivity } from '../../lib/realtimeChatActivity';
import { useUserOnlineStatus } from '../../lib/realtimePresence';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';
import { getPublicIdentityLabel, UserIdentity } from '../common/UserIdentity';
import { DirectMessage, User } from '../../types';
import { compressImage } from '../../lib/imageCompression';
import { ChatroomMembersModal, type ChatroomMember } from './ChatroomMembersModal';
import { DeleteChatConfirmModal } from './DeleteChatConfirmModal';
import { searchConversationMessages } from '../../utils/chatManagement';
import { RoomEggIndicator } from '../rewards/RoomEggIndicator';
import { LalaoEggDashboardModal } from '../rewards/LalaoEggDashboardModal';
import { SponsoredPostCard } from '../feed/SponsoredPostCard';
import { RoomAdPurchaseModal } from '../ads/RoomAdPurchaseModal';
import { LocalRoomAdDemoCard } from '../ads/LocalRoomAdDemoCard';
import type { Id } from '../../../convex/_generated/dataModel';
import { getChatroomMessageExpiresAt } from '../../../convex/lib/chatroomMessageExpiry';

// ─── Receipt Indicator ──────────────────────────────────────────────────────

export const MessageReceiptIndicator: React.FC<{
  status?: DirectMessage['status'];
  className?: string;
  theme?: 'dark-bubble' | 'light-bg';
}> = ({ status = 'read', className = '', theme = 'dark-bubble' }) => {
  if (status === 'sending') {
    return (
      <span
        className={`inline-flex items-center ${
          theme === 'dark-bubble' ? 'text-indigo-200/70' : 'text-theme-tertiary'
        } ${className}`}
        title="Sending..."
      >
        <Check className="w-3 h-3 stroke-[2] opacity-60" />
      </span>
    );
  }
  if (status === 'sent') {
    return (
      <span
        className={`inline-flex items-center ${
          theme === 'dark-bubble' ? 'text-indigo-200/90' : 'text-theme-tertiary'
        } ${className}`}
        title="Sent"
      >
        <Check className="w-3 h-3 stroke-[2.4]" />
      </span>
    );
  }
  if (status === 'delivered') {
    return (
      <span
        className={`inline-flex items-center ${
          theme === 'dark-bubble' ? 'text-indigo-200' : 'text-theme-tertiary'
        } ${className}`}
        title="Delivered"
      >
        <CheckCheck className="w-3.5 h-3.5 stroke-[2.4]" />
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center ${
        theme === 'dark-bubble' ? 'text-sky-300' : 'text-[#0095F6]'
      } ${className}`}
      title="Read / Seen"
    >
      <CheckCheck className="w-3.5 h-3.5 stroke-[2.6]" />
    </span>
  );
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDur(secs: number): string {
  if (!secs || isNaN(secs) || !isFinite(secs)) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function getBestMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/mp4',
  ];
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

// ─── Stickers ────────────────────────────────────────────────────────────────

interface StickerItem {
  id: string;
  name: string;
  render: () => React.ReactNode;
}

const STICKERS: StickerItem[] = [
  {
    id: 'sticker_swoosh',
    name: 'Wavy Eye',
    render: () => (
      <svg viewBox="0 0 100 70" className="w-16 h-12 object-contain filter drop-shadow-xs">
        <path
          d="M10 45 C 15 25, 30 15, 60 18 C 85 20, 95 35, 90 48 C 85 58, 65 60, 45 58 C 25 56, 12 52, 10 45 Z"
          fill="#FFD214" stroke="#1E1E1E" strokeWidth="3.5"
        />
        <path d="M40 32 Q 55 23 70 34" fill="none" stroke="#1E1E1E" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="48" cy="38" rx="6" ry="7" fill="#1E1E1E" />
        <ellipse cx="68" cy="40" rx="5" ry="6" fill="#1E1E1E" />
        <circle cx="50" cy="36" r="2" fill="#FFFFFF" />
        <circle cx="70" cy="38" r="1.8" fill="#FFFFFF" />
        <path d="M25 48 C 35 52, 50 52, 60 48" fill="none" stroke="#1E1E1E" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sticker_truck',
    name: 'Flower Truck',
    render: () => (
      <svg viewBox="0 0 100 85" className="w-16 h-14 object-contain filter drop-shadow-xs">
        <circle cx="52" cy="22" r="11" fill="#FF80B5" />
        <circle cx="68" cy="25" r="10" fill="#FF6584" />
        <circle cx="58" cy="32" r="12" fill="#FFA3C8" />
        <circle cx="42" cy="28" r="9" fill="#FF85A2" />
        <path d="M60 12 C 60 8, 65 6, 68 9 C 71 6, 76 8, 76 12 C 76 18, 68 22, 68 22 C 68 22, 60 18, 60 12 Z" fill="#FF2E93" />
        <path d="M22 48 L 45 48 L 52 35 L 75 35 L 85 48 L 88 56 L 18 56 Z" fill="#7E57C2" stroke="#4A148C" strokeWidth="3" />
        <polygon points="54,37 72,37 80,48 54,48" fill="#E1BEE7" />
        <circle cx="34" cy="62" r="9" fill="#FFD54F" stroke="#3E2723" strokeWidth="3" />
        <circle cx="34" cy="62" r="4" fill="#3E2723" />
        <circle cx="74" cy="62" r="9" fill="#FFD54F" stroke="#3E2723" strokeWidth="3" />
        <circle cx="74" cy="62" r="4" fill="#3E2723" />
      </svg>
    ),
  },
  {
    id: 'sticker_hoodie',
    name: 'Hooded Smile',
    render: () => (
      <svg viewBox="0 0 90 90" className="w-14 h-14 object-contain filter drop-shadow-xs">
        <path d="M20 75 C 15 45, 25 15, 45 15 C 65 15, 75 45, 70 75 Z" fill="#8E24AA" stroke="#4A148C" strokeWidth="3.5" />
        <ellipse cx="48" cy="52" rx="18" ry="16" fill="#FFF176" stroke="#4A148C" strokeWidth="2.5" />
        <ellipse cx="44" cy="48" rx="3.5" ry="4.5" fill="#212121" />
        <circle cx="45" cy="46" r="1.2" fill="#FFFFFF" />
        <ellipse cx="56" cy="49" rx="3" ry="4" fill="#212121" />
        <circle cx="57" cy="47" r="1" fill="#FFFFFF" />
        <path d="M46 56 Q 50 60 54 56" fill="none" stroke="#212121" strokeWidth="2" strokeLinecap="round" />
        <polygon points="38,70 58,70 52,78 44,78" fill="#FF9800" stroke="#E65100" strokeWidth="2" />
      </svg>
    ),
  },
  {
    id: 'sticker_star',
    name: 'Chubby Star',
    render: () => (
      <svg viewBox="0 0 90 90" className="w-14 h-14 object-contain filter drop-shadow-xs">
        <path
          d="M45 10 C 48 24, 60 22, 70 28 C 78 33, 72 48, 80 58 C 85 66, 75 75, 65 76 C 56 77, 52 84, 45 84 C 38 84, 34 77, 25 76 C 15 75, 5 66, 10 58 C 18 48, 12 33, 20 28 C 30 22, 42 24, 45 10 Z"
          fill="#FFCA28" stroke="#D79A00" strokeWidth="3.5"
        />
        <polygon points="35,16 39,24 33,26" fill="#212121" />
        <polygon points="55,16 51,24 57,26" fill="#212121" />
        <path d="M45 68 L 45 80" stroke="#D79A00" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    ),
  },
];

// ─── Live Waveform (during recording) ────────────────────────────────────────

const LiveWaveform: React.FC<{ analyser: AnalyserNode | null; barCount?: number; color?: string }> = ({
  analyser,
  barCount = 40,
  color = '#f43f5e',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!analyser) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dataArr = new Uint8Array(analyser.frequencyBinCount);

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArr);

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const barW = W / barCount - 1.5;
      const step = Math.floor(dataArr.length / barCount);

      for (let i = 0; i < barCount; i++) {
        const value = dataArr[i * step] / 255;
        const barH = Math.max(3, value * H);
        const x = i * (barW + 1.5);
        const y = (H - barH) / 2;

        ctx.fillStyle = color;
        const radius = Math.min(barW / 2, barH / 2, 3);
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, radius);
        ctx.fill();
      }
    };

    draw();
    return () => cancelAnimationFrame(rafRef.current);
  }, [analyser, barCount, color]);

  return <canvas ref={canvasRef} width={240} height={36} className="w-full h-9" />;
};

// ─── Static Waveform bars (for preview/playback) ──────────────────────────────

const StaticWaveform: React.FC<{
  bars: number[];
  progress: number; // 0–1
  onSeek?: (ratio: number) => void;
  activeColor?: string;
  inactiveColor?: string;
}> = ({ bars, progress, onSeek, activeColor = '#ffffff', inactiveColor = 'rgba(255,255,255,0.3)' }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleClick = (e: React.MouseEvent) => {
    if (!onSeek || !containerRef.current) return;
    e.stopPropagation();
    const rect = containerRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio);
  };

  return (
    <div
      ref={containerRef}
      className="flex items-center gap-[2px] cursor-pointer select-none flex-1"
      style={{ height: 28 }}
      onClick={handleClick}
    >
      {bars.map((h, i) => {
        const ratio = (i + 1) / bars.length;
        const active = ratio <= progress;
        return (
          <div
            key={i}
            style={{
              width: 3,
              height: `${Math.max(15, h)}%`,
              backgroundColor: active ? activeColor : inactiveColor,
              borderRadius: 2,
              transition: 'height 0.05s',
            }}
          />
        );
      })}
    </div>
  );
};

// ─── Audio Player (in chat message) ──────────────────────────────────────────

export const CustomAudioPlayer = ({
  url,
  duration,
  isMine,
  waveformBars,
}: {
  url: string;
  duration?: number;
  isMine?: boolean;
  waveformBars?: number[];
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [realDuration, setRealDuration] = useState(duration || 0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bars = waveformBars || Array.from({ length: 30 }, (_, i) => 30 + Math.abs(Math.sin(i * 0.7)) * 60);

  useEffect(() => {
    const audio = new Audio(url);
    audioRef.current = audio;

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      setProgress(audio.duration ? audio.currentTime / audio.duration : 0);
    };
    const onEnded = () => { setIsPlaying(false); setProgress(0); setCurrentTime(0); };
    const onDurationChange = () => { if (audio.duration && isFinite(audio.duration)) setRealDuration(audio.duration); };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('durationchange', onDurationChange);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.pause();
      audio.src = '';
    };
  }, [url]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch(console.warn);
    }
    setIsPlaying(!isPlaying);
  };

  const handleSeek = (ratio: number) => {
    if (!audioRef.current) return;
    const dur = audioRef.current.duration;
    if (!dur || !isFinite(dur)) return;
    audioRef.current.currentTime = ratio * dur;
    setProgress(ratio);
  };

  const displayTime = isPlaying ? currentTime : realDuration;

  return (
    <div className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl w-[240px] ${
      isMine ? 'bg-black text-white dark:bg-[#0a0a0a]' : 'bg-[#5E43F3] text-white'
    }`}>
      <button
        onClick={togglePlay}
        className="w-8 h-8 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition-colors shrink-0"
      >
        {isPlaying
          ? <Pause className="w-3.5 h-3.5" />
          : <Play className="w-3.5 h-3.5 ml-0.5" />
        }
      </button>

      <StaticWaveform
        bars={bars}
        progress={progress}
        onSeek={handleSeek}
        activeColor="#ffffff"
        inactiveColor="rgba(255,255,255,0.28)"
      />

      <span className="text-[10px] font-mono opacity-75 shrink-0 min-w-[30px] text-right">
        {formatDur(displayTime)}
      </span>
    </div>
  );
};

// ─── Voice Recording State Machine ───────────────────────────────────────────

type VoiceState = 'idle' | 'recording' | 'preview' | 'playing' | 'paused' | 'sending';

// ─── Helpers for Timestamps ───────────────────────────────────────────────

function formatMessageTime(createdAt: number): string {
  if (!createdAt) return '';
  const date = new Date(createdAt);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDateSeparator(createdAt: number): string {
  if (!createdAt) return '';
  const date = new Date(createdAt);
  const now = new Date();
  
  const isToday = date.getDate() === now.getDate() && date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
  
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = date.getDate() === yesterday.getDate() && date.getMonth() === yesterday.getMonth() && date.getFullYear() === yesterday.getFullYear();

  const timeString = formatMessageTime(createdAt);

  if (isToday) return timeString;
  if (isYesterday) return `Yesterday · ${timeString}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${timeString}`;
}

// ─── ChatModal ────────────────────────────────────────────────────────────────

interface ChatModalProps {
  backLabel?: string;
  onBack?: () => void;
  roomHostName?: string;
}

export const ChatModal: React.FC<ChatModalProps> = ({ backLabel = 'Back to messages', onBack, roomHostName }) => {
  const {
    activeChatId,
    setActiveChatId,
    setActiveGroupId,
    conversations,
    sendDirectMessage,
    triggerShareToast,
    permissions,
    setActivePermissionPrompt,
    setActiveUserProfile,
    currentUser,
    markConversationRead,
    editMessage,
    deleteMessage,
    deleteConversationForUser,
    archiveConversation,
    muteConversation,
    markConversationUnread,
    chatSearchRequestedId,
    setChatSearchRequestedId,
    isCreatorPremiumActive,
    openCreatorSubscription,
  } = useLalao();


  // Text / editing state
  const [inputMessage, setInputMessage] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; text: string } | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [activeContextMenu, setActiveContextMenu] = useState<string | null>(null);
  const [isRoomOptionsOpen, setIsRoomOptionsOpen] = useState(false);
  const [isDirectOptionsOpen, setIsDirectOptionsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isDeletingChat, setIsDeletingChat] = useState(false);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const hasActiveSubscription = Boolean(
    isCreatorPremiumActive ||
      currentUser?.isVerified ||
      (currentUser?.verificationTier && currentUser.verificationTier !== 'none'),
  );
  const wallpaperStorageKey =
    currentUser?.id && activeChatId ? `lalao_chat_wallpaper_${currentUser.id}_${activeChatId}` : null;
  const [chatWallpaper, setChatWallpaper] = useState<string | null>(null);
  const setConversationWallpaperMutation = useBackendMutation<any>(null, 'app-social', 'setConversationWallpaper');

  const handleWallpaperSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeChatId) return;
    if (!file.type.startsWith('image/')) {
      triggerShareToast('Please select an image from your gallery');
      return;
    }
    try {
      const compressed = await compressImage(file, { maxWidth: 900, maxHeight: 900, quality: 0.72 });
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : null;
        if (!dataUrl) return;
        try {
          await setConversationWallpaperMutation({
            conversationId: activeChatId,
            wallpaperUrl: dataUrl,
          });
          setChatWallpaper(dataUrl);
          broadcastWallpaperUpdate(dataUrl);
          triggerShareToast('Chat wallpaper updated for both of you');
        } catch (err: any) {
          triggerShareToast(err?.message || 'Could not update chat wallpaper');
        }
      };
      reader.readAsDataURL(compressed);
    } catch {
      triggerShareToast('Could not load wallpaper image');
    }
  };

  const handleRemoveWallpaper = async () => {
    if (!activeChatId) return;
    try {
      await setConversationWallpaperMutation({
        conversationId: activeChatId,
        wallpaperUrl: null,
      });
      setChatWallpaper(null);
      broadcastWallpaperUpdate(null);
      triggerShareToast('Chat wallpaper removed');
    } catch (err: any) {
      triggerShareToast(err?.message || 'Could not remove wallpaper');
    }
  };

  useEffect(() => {
    if (chatSearchRequestedId && chatSearchRequestedId === activeChatId) {
      setIsSearchOpen(true);
      setChatSearchRequestedId(null);
    }
  }, [chatSearchRequestedId, activeChatId, setChatSearchRequestedId]);
  const [roomMembersView, setRoomMembersView] = useState<'all' | 'online' | null>(null);
  const [isEggDashboardOpen, setIsEggDashboardOpen] = useState(false);
  const [isRoomAdModalOpen, setIsRoomAdModalOpen] = useState(false);
  const [isLocalRoomAdDemoEnabled, setIsLocalRoomAdDemoEnabled] = useState(
    () => import.meta.env.DEV && window.localStorage.getItem('lalao_room_ad_demo') !== 'disabled',
  );
  const eggStatus = useBackendQuery<any>(null, 'app-wallet', 'getMyEggStatus');
  const recordEggHeartbeat = useBackendMutation(null, 'app-wallet', 'recordRoomHeartbeat');

  // Media upload state
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [isViewOnce, setIsViewOnce] = useState(false);
  const [locallyConsumedIds, setLocallyConsumedIds] = useState<Set<string>>(() => new Set());
  const [activeViewOnceMedia, setActiveViewOnceMedia] = useState<{
    id: string;
    url?: string;
    text?: string;
    fileName?: string;
    type: 'image' | 'video' | 'voice' | 'audio' | 'text' | 'sticker' | 'gif' | 'file';
    duration?: number;
  } | null>(null);
  const generateUploadUrl = useBackendMutation(null, 'app-social', 'generateUploadUrl');
  const markViewOnceOpenedMutation = useBackendMutation(null, 'app-social', 'markViewOnceOpened');
  const setChatroomPresence = useBackendMutation(null, 'app-social', 'setChatroomPresence');

  // Voice recording state machine
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [previewBars, setPreviewBars] = useState<number[]>([]);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  // Refs for recording
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const durationRef = useRef(0);

  // Refs for preview playback
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const prevMessagesRef = useRef<DirectMessage[]>([]);
  const [newMessagesCount, setNewMessagesCount] = useState(0);
  const previousMessageCountRef = useRef<number>(0);
  const olderPageScrollRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);

  const conv = conversations.find((c) => c.id === activeChatId);
  const roomChat = (conv as any)?.groupChat;
  const isRoomChat = Boolean(roomChat?.isChatroom);
  const roomId = roomChat?.isChatroom ? String(roomChat._id ?? roomChat.id ?? (conv as any)?.groupChatId ?? '') : '';
  const isBackendConversation = Boolean(activeChatId && !activeChatId.startsWith('conv_') && !activeChatId.startsWith('mock_'));
  const [messageLimit, setMessageLimit] = useState(50);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [optimisticMessages, setOptimisticMessages] = useState<DirectMessage[]>([]);

  const { typingUsers, typingText, notifyTyping, stopTyping } = useConversationTyping({
    conversationId: isBackendConversation ? activeChatId : null,
    currentUserId: currentUser?.id,
    currentUserName: currentUser?.name || currentUser?.username,
    currentUserAvatar: currentUser?.avatar,
    enabled: Boolean(isBackendConversation && activeChatId && currentUser?.id),
  });
  const { peerActivity, broadcastWallpaperUpdate } = useConversationActivity({
    conversationId: isBackendConversation ? activeChatId : null,
    currentUserId: currentUser?.id,
    currentUserName: currentUser?.name || currentUser?.username,
    enabled: Boolean(isBackendConversation && activeChatId && currentUser?.id && !isRoomChat && !(conv as any)?.isGroupChat),
    onWallpaperChange: (nextUrl) => setChatWallpaper(nextUrl),
  });

  useEffect(() => {
    setChatWallpaper(conv?.wallpaperUrl ?? null);
  }, [activeChatId, conv?.wallpaperUrl]);
  const participantPresence = useUserOnlineStatus(!isRoomChat && !(conv as any)?.isGroupChat ? conv?.participant?.id : null);

  useEffect(() => {
    setMessageLimit(50);
    setOptimisticMessages([]);
    setSendError(null);
  }, [activeChatId]);

  // Active-chat 3s visibility-aware sync (works cleanly under strict service_role RLS without creating extra clients)
  useEffect(() => {
    if (!isBackendConversation || !activeChatId) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setRealtimeTick((t) => t + 1);
      }
    }, 3000);
    return () => {
      window.clearInterval(interval);
    };
  }, [isBackendConversation, activeChatId]);

  const messagesResponse = useBackendQuery<any>(
    null,
    'app-social',
    'getConversationMessages',
    isBackendConversation && activeChatId
      ? { conversationId: activeChatId, limit: messageLimit, _rt: realtimeTick }
      : 'skip',
  );
  const paginatedMessages = useMemo(() => {
    const raw = Array.isArray(messagesResponse)
      ? messagesResponse
      : Array.isArray(messagesResponse?.page)
        ? messagesResponse.page
        : Array.isArray(messagesResponse?.messages)
          ? messagesResponse.messages
          : [];
    const hasMore = Boolean(messagesResponse?.continueCursor || (raw.length >= messageLimit));
    return {
      results: raw,
      status: messagesResponse === undefined ? 'LoadingFirstPage' : hasMore ? 'CanLoadMore' : 'Exhausted',
      loadMore: (numItems: number) => setMessageLimit((prev) => prev + numItems),
    };
  }, [messagesResponse, messageLimit]);
  const groupAdPlacement = useBackendQuery<any>(
    null,
    'app-social',
    'getGroupAdPlacement',
    !import.meta.env.DEV && isRoomChat && conv ? { conversationId: (conv as any).id } : 'skip',
  );
  const sortedMessages = useMemo(
    () => {
      const source = paginatedMessages.results.length
        ? paginatedMessages.results as DirectMessage[]
        : conv?.messages ?? [];
      const merged = [...source];
      for (const opt of optimisticMessages) {
        if (!merged.some((m) => m.id === opt.id || (m.isMine && m.text === opt.text && Math.abs((m.createdAt || 0) - (opt.createdAt || 0)) < 15000))) {
          merged.push(opt);
        }
      }
      return merged.sort((a, b) => a.createdAt - b.createdAt);
    },
    [conv?.messages, paginatedMessages.results, optimisticMessages],
  );
  const [expiryTick, setExpiryTick] = useState(0);
  const visibleMessages = useMemo(
    () => isRoomChat
      ? sortedMessages.filter((message) => getChatroomMessageExpiresAt(message.createdAt || 0, message.expiresAt) > Date.now())
      : sortedMessages,
    [isRoomChat, sortedMessages, expiryTick],
  );

  useEffect(() => {
    if (!isRoomChat) return;
    const now = Date.now();
    const nextExpiry = visibleMessages.reduce<number | null>((nearest, message) => {
      const expiresAt = getChatroomMessageExpiresAt(message.createdAt || 0, message.expiresAt);
      return nearest === null || expiresAt < nearest ? expiresAt : nearest;
    }, null);
    if (nextExpiry === null) return;

    const timer = window.setTimeout(
      () => setExpiryTick((tick) => tick + 1),
      Math.max(0, nextExpiry - now + 25),
    );
    return () => window.clearTimeout(timer);
  }, [isRoomChat, visibleMessages, expiryTick]);

  useEffect(() => {
    previousMessageCountRef.current = 0;
    olderPageScrollRef.current = null;
    prevMessagesRef.current = [];
    setNewMessagesCount(0);
  }, [activeChatId]);

  const roomAdSlot = import.meta.env.DEV
    ? isLocalRoomAdDemoEnabled
      ? <div className="mx-auto w-full max-w-2xl py-2"><LocalRoomAdDemoCard /></div>
      : null
    : groupAdPlacement?.placement ? (
    <div className="mx-auto w-full max-w-2xl py-2" aria-label="Sponsored room advertisement">
      <SponsoredPostCard placement={groupAdPlacement.placement} />
    </div>
  ) : groupAdPlacement?.opportunity ? (
    <button
      type="button"
      onClick={() => setIsRoomAdModalOpen(true)}
      className="group mx-auto flex w-full max-w-2xl items-center gap-3 rounded-xl border border-dashed border-[#5E43F3]/30 bg-gradient-to-r from-[#5E43F3]/[0.06] via-theme-surface to-cyan-500/[0.06] px-3.5 py-3 text-left transition-colors hover:border-[#5E43F3]/60 hover:bg-[#5E43F3]/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
      aria-label={`Advertise here in ${roomChat?.name || 'this room'}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#818CF8] to-[#5E43F3] text-white shadow-sm"><Megaphone size={17}/></span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-extrabold text-theme-primary">Advertise here</span>
        <span className="mt-0.5 block truncate text-[11px] text-theme-tertiary">Promote your business or reach room members.</span>
      </span>
      <span className="shrink-0 rounded-full bg-[#5E43F3]/10 px-2.5 py-1 text-[10px] font-bold text-[#5E43F3] transition-colors group-hover:bg-[#5E43F3] group-hover:text-white">Create</span>
    </button>
  ) : null;
  const groupAdAnchorMessageId = (groupAdPlacement?.placement as any)?.anchorMessageId as string | undefined;
  const localAdAnchorIndex = Math.floor((visibleMessages.length - 1) / 2);

  useEffect(() => {
    if (!roomId || !currentUser?.id) return;
    const connectionId = `${currentUser.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const updatePresence = (isOnline: boolean) => {
      void setChatroomPresence({ groupId: roomId, connectionId, isOnline }).catch((reason) => {
        console.warn('[ChatModal] Could not update room presence:', reason);
      });
    };
    const syncVisibility = () => {
      updatePresence(document.visibilityState === 'visible');
    };

    syncVisibility();
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        updatePresence(true);
        if (isRoomChat && roomId) {
          recordEggHeartbeat({ roomId: roomId as any }).catch(() => {});
        }
      }
    }, 25_000);

    // Initial heartbeat on entering room
    if (isRoomChat && roomId && document.visibilityState === 'visible') {
      recordEggHeartbeat({ roomId: roomId as any }).catch(() => {});
    }
    document.addEventListener('visibilitychange', syncVisibility);

    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', syncVisibility);
      updatePresence(false);
    };
  }, [roomId, currentUser?.id, setChatroomPresence]);

  useEffect(() => {
    if (activeChatId) markConversationRead(activeChatId);
  }, [activeChatId, conv?.messages?.length]);

  useEffect(() => {
    const container = chatScrollRef.current;
    if (!container) return;

    const scrollToBottom = () => {
      container.scrollTop = container.scrollHeight;
    };

    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 180;
    const messageCount = visibleMessages.length;
    const previousCount = previousMessageCountRef.current;

    if (olderPageScrollRef.current) {
      const anchor = olderPageScrollRef.current;
      container.scrollTop = anchor.scrollTop + container.scrollHeight - anchor.scrollHeight;
      olderPageScrollRef.current = null;
      previousMessageCountRef.current = messageCount;
      return;
    }

    if (!activeChatId) {
      previousMessageCountRef.current = messageCount;
      return;
    }

    if (messageCount > previousCount || isNearBottom) {
      scrollToBottom();
      setNewMessagesCount(0);
    } else if (messageCount > 0 && previousCount > 0 && messageCount !== previousCount) {
      setNewMessagesCount((count) => count + (messageCount - previousCount));
    }

    previousMessageCountRef.current = messageCount;
  }, [activeChatId, visibleMessages.length]);

  const handleScroll = useCallback(() => {
    const container = chatScrollRef.current;
    if (!container) return;

    const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 180;
    if (isNearBottom) {
      setNewMessagesCount(0);
    }
    if (
      isBackendConversation &&
      container.scrollTop < 80 &&
      paginatedMessages.status === 'CanLoadMore' &&
      !olderPageScrollRef.current
    ) {
      olderPageScrollRef.current = { scrollHeight: container.scrollHeight, scrollTop: container.scrollTop };
      paginatedMessages.loadMore(50);
    }
  }, [isBackendConversation, paginatedMessages.status, paginatedMessages.loadMore]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopMic();
      cleanupPreview();
    };
  }, []);

  // Notification sound for incoming messages
  useEffect(() => {
    if (!conv) return;
    const prevCount = prevMessagesRef.current.length;
    const currentCount = conv.messages.length;
    if (currentCount > prevCount && prevCount > 0) {
      const newMessages = conv.messages.slice(prevCount);
      if (newMessages.some((m) => !m.isMine)) playNotificationSound();
    }
    prevMessagesRef.current = conv.messages;
  }, [conv?.messages]);

  if (!activeChatId || !conv) return null;
  const roomImage = roomChat?.avatarUrl || roomChat?.coverImage || conv.participant.avatar;
  const roomMemberCount = Number(roomChat?.memberCount ?? conv.participant.followersCount ?? 0);
  const roomOnlineMemberCount = Number(roomChat?.onlineMemberCount ?? 0);

  // ── Helpers ──────────────────────────────────────────────────────────────

  function playNotificationSound() {
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(500, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.1);
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.05);
      g.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.3);
    } catch (_) {}
  }

  function stopMic() {
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    if (analyserRef.current) { try { analyserRef.current.disconnect(); } catch (_) {} analyserRef.current = null; }
    if (audioCtxRef.current) { try { audioCtxRef.current.close(); } catch (_) {} audioCtxRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    setAnalyserNode(null);
  }

  function cleanupPreview() {
    if (previewTimerRef.current) { clearInterval(previewTimerRef.current); previewTimerRef.current = null; }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current = null;
    }
    if (previewUrl) { URL.revokeObjectURL(previewUrl); }
  }

  // Capture waveform snapshot from analyser for preview bars
  function snapshotWaveformBars(analyser: AnalyserNode): number[] {
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const N = 32;
    const step = Math.floor(data.length / N);
    return Array.from({ length: N }, (_, i) => {
      const v = data[i * step] / 255;
      return Math.max(15, v * 90);
    });
  }

  // ── Recording ─────────────────────────────────────────────────────────────

  async function startRecording() {
    setMicError(null);
    chunksRef.current = [];
    durationRef.current = 0;
    setRecordingDuration(0);

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err: any) {
      const msg = err?.name === 'NotAllowedError'
        ? 'Microphone permission denied. Please allow mic access in your browser settings.'
        : 'Could not access microphone. Please check your device settings.';
      setMicError(msg);
      return;
    }

    streamRef.current = stream;

    // Set up analyser for live waveform
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AC();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      analyserRef.current = analyser;
      setAnalyserNode(analyser);
    } catch (_) {}

    const mimeType = getBestMimeType();
    const recorderOpts = mimeType ? { mimeType } : {};
    const recorder = new MediaRecorder(stream, recorderOpts);
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
      }
    };

    recorder.onstop = () => {
      stopMic();

      const mType = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: mType });
      const url = URL.createObjectURL(blob);

      // Capture final waveform bars (will be a bit stale but acceptable)
      const bars = analyserRef.current
        ? snapshotWaveformBars(analyserRef.current)
        : Array.from({ length: 32 }, (_, i) => 20 + Math.abs(Math.sin(i * 0.5)) * 60);

      setPreviewBlob(blob);
      setPreviewUrl(url);
      setPreviewDuration(durationRef.current);
      setPreviewBars(bars);
      setPlaybackProgress(0);
      setVoiceState('preview');
    };

    // Start with 250ms timeslice — data arrives every 250ms.
    // This is the critical fix: without timeslice, data only arrives on stop(),
    // making browsers that background-pause the recorder lose all audio.
    recorder.start(250);

    setVoiceState('recording');

    recordingTimerRef.current = setInterval(() => {
      durationRef.current += 1;
      setRecordingDuration((p) => p + 1);
    }, 1000);
  }

  function stopRecording() {
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopMic();
      setVoiceState('idle');
    }
  }

  function cancelRecording() {
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    const recorder = mediaRecorderRef.current;
    // Override onstop so it doesn't transition to preview
    if (recorder) {
      recorder.onstop = () => { stopMic(); };
      if (recorder.state !== 'inactive') recorder.stop();
      else stopMic();
    } else {
      stopMic();
    }
    chunksRef.current = [];
    setRecordingDuration(0);
    durationRef.current = 0;
    setVoiceState('idle');
  }

  // ── Preview playback ──────────────────────────────────────────────────────

  function playPreview() {
    if (!previewUrl) return;
    const audio = new Audio(previewUrl);
    previewAudioRef.current = audio;

    audio.onended = () => {
      setVoiceState('preview');
      setPlaybackProgress(0);
      if (previewTimerRef.current) { clearInterval(previewTimerRef.current); previewTimerRef.current = null; }
      if (previewAudioRef.current) { previewAudioRef.current = null; }
    };

    audio.play().catch(console.warn);
    setVoiceState('playing');

    previewTimerRef.current = setInterval(() => {
      if (!previewAudioRef.current) return;
      const dur = previewAudioRef.current.duration;
      const t = previewAudioRef.current.currentTime;
      if (dur && isFinite(dur)) setPlaybackProgress(t / dur);
    }, 100);
  }

  function pausePreview() {
    if (previewAudioRef.current) previewAudioRef.current.pause();
    if (previewTimerRef.current) { clearInterval(previewTimerRef.current); previewTimerRef.current = null; }
    setVoiceState('paused');
  }

  function resumePreview() {
    if (previewAudioRef.current) {
      previewAudioRef.current.play().catch(console.warn);
      setVoiceState('playing');
      previewTimerRef.current = setInterval(() => {
        if (!previewAudioRef.current) return;
        const dur = previewAudioRef.current.duration;
        const t = previewAudioRef.current.currentTime;
        if (dur && isFinite(dur)) setPlaybackProgress(t / dur);
      }, 100);
    }
  }

  function seekPreview(ratio: number) {
    if (!previewAudioRef.current) return;
    const dur = previewAudioRef.current.duration;
    if (!dur || !isFinite(dur)) return;
    previewAudioRef.current.currentTime = ratio * dur;
    setPlaybackProgress(ratio);
  }

  function discardPreview() {
    if (previewAudioRef.current) { previewAudioRef.current.pause(); previewAudioRef.current = null; }
    if (previewTimerRef.current) { clearInterval(previewTimerRef.current); previewTimerRef.current = null; }
    if (previewUrl) { URL.revokeObjectURL(previewUrl); }
    setPreviewBlob(null);
    setPreviewUrl(null);
    setPreviewDuration(0);
    setPreviewBars([]);
    setPlaybackProgress(0);
    setVoiceState('idle');
    setIsViewOnce(false);
  }

  // ── Send voice note ───────────────────────────────────────────────────────

  async function sendVoiceNote() {
    if (!previewBlob || voiceState === 'sending') return;

    // Stop preview playback
    if (previewAudioRef.current) { previewAudioRef.current.pause(); previewAudioRef.current = null; }
    if (previewTimerRef.current) { clearInterval(previewTimerRef.current); previewTimerRef.current = null; }

    setVoiceState('sending');

    try {
      const uploadMeta: any = await generateUploadUrl();
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');
      const result = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': previewBlob.type || 'audio/webm' },
        body: previewBlob,
      });
      if (!result.ok) throw new Error(`Upload failed: ${result.status}`);
      let storageId: string | undefined = typeof uploadMeta === 'object' ? (uploadMeta?.publicUrl || uploadMeta?.storageId) : undefined;
      if (!storageId) {
        try {
          const body = await result.json();
          storageId = body?.storageId;
        } catch {}
      }

      sendDirectMessage(
        conv.id,
        '🎙️ Voice note',
        undefined,
        replyingTo?.id,
        storageId,
        previewDuration || 1,
        { type: 'voice', viewOnce: isViewOnce }
      );

      // Clean up
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewBlob(null);
      setPreviewUrl(null);
      setPreviewDuration(0);
      setPreviewBars([]);
      setPlaybackProgress(0);
      setReplyingTo(null);
      setVoiceState('idle');
      setIsViewOnce(false);
    } catch (err) {
      console.error('Failed to upload voice note', err);
      triggerShareToast('Failed to send voice note. Please try again.');
      setVoiceState('preview');
    }
  }

  // ── Mic button handler ───────────────────────────────────────────────────

  const handleMicClick = async () => {
    if (voiceState === 'recording') {
      stopRecording();
      return;
    }
    if (voiceState !== 'idle') return;

    if (permissions.microphone !== 'granted') {
      setActivePermissionPrompt('microphone');
      return;
    }
    await startRecording();
  };

  // ── Text send ────────────────────────────────────────────────────────────

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputMessage.trim();
    if (!trimmed || isSending) return;
    setSendError(null);
    if (editingMsg) {
      editMessage(editingMsg.id, trimmed);
      setEditingMsg(null);
      setInputMessage('');
      return;
    }
    const tempId = `opt_${Date.now()}`;
    const optimistic: DirectMessage = {
      id: tempId,
      senderId: currentUser?.id || '',
      senderName: currentUser?.name || 'You',
      text: trimmed,
      timestamp: 'Just now',
      createdAt: Date.now(),
      isMine: true,
      isRead: false,
      status: 'sending' as any,
      type: 'text',
      viewOnce: isViewOnce,
    };
    setIsSending(true);
    stopTyping();
    setOptimisticMessages((prev) => [...prev, optimistic]);
    try {
      await sendDirectMessage(conv.id, trimmed, undefined, replyingTo?.id, undefined, undefined, {
        type: 'text',
        viewOnce: isViewOnce,
      });
      setInputMessage('');
      setReplyingTo(null);
      setIsViewOnce(false);
      setRealtimeTick((t) => t + 1);
      window.setTimeout(() => {
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId));
      }, 4000);
    } catch (err: any) {
      // Roll back optimistic message and preserve user's input text so nothing is silently lost
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId));
      setSendError(err?.message || 'Message failed to send. Tap Send to retry.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendSticker = (sticker: StickerItem) => {
    sendDirectMessage(conv.id, `Sent ${sticker.name}`, sticker.id, undefined, undefined, undefined, {
      type: 'sticker',
      viewOnce: isViewOnce,
    });
    setIsViewOnce(false);
    triggerShareToast(`Sent sticker to ${conv.participant.name}`);
  };

  const handleViewCommunity = () => {
    if (roomChat?.isChatroom) return;
    const targetGroupId =
      (conv as any).groupChat?._id ||
      (conv as any).groupChatId ||
      ((conv as any).isGroupChat ? conv.participant.id : null);

    if (targetGroupId) {
      setActiveGroupId(targetGroupId);
      setActiveChatId(null);
      return;
    }
    setActiveUserProfile(conv.participant);
    setActiveChatId(null);
  };

  const openMessageSenderProfile = (msg: DirectMessage) => {
    if (!msg.senderId) return;

    const senderData =
      msg.senderId === currentUser?.id
        ? currentUser
        : msg.senderId === conv.participant.id
          ? conv.participant
          : null;
    const username = msg.senderUsername?.trim().replace(/^@+/, '') || senderData?.username || '';
    const name = msg.senderName?.trim() || senderData?.name || '';

    const senderProfile: User = {
      ...senderData,
      id: msg.senderId,
      name: name || username || 'Member',
      username: username || name || 'member',
      avatar: senderData?.avatar || '',
      userType: senderData?.userType || 'person',
      isVerified: msg.senderIsVerified ?? senderData?.isVerified,
      verificationTier: msg.senderVerificationTier ?? senderData?.verificationTier,
      verificationExpiresAt: msg.senderVerificationExpiresAt ?? senderData?.verificationExpiresAt,
    };

    setActiveUserProfile(senderProfile);
    setActiveChatId(null);
  };

  // ── Media handling ───────────────────────────────────────────────────────

  const handleOpenViewOnce = async (msg: DirectMessage) => {
    if (msg.isMine || msg.viewOnceOpened || locallyConsumedIds.has(msg.id)) return;
    setLocallyConsumedIds((prev) => new Set(prev).add(msg.id));
    try {
      const res: any = await markViewOnceOpenedMutation({ messageId: msg.id as any });
      const resolvedType = (res?.type || msg.type || (res?.audioUrl || msg.audioUrl ? 'voice' : res?.mediaUrl || msg.mediaUrl ? 'image' : 'text')) as any;
      setActiveViewOnceMedia({
        id: msg.id,
        url: res?.audioUrl || res?.mediaUrl || msg.audioUrl || msg.mediaUrl,
        text: res?.text ?? msg.text,
        fileName: res?.fileName,
        type: resolvedType,
        duration: res?.audioDuration ?? msg.audioDuration,
      });
    } catch (err: any) {
      triggerShareToast(err?.message || 'This View Once message is no longer available.');
    }
  };

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    
    if (!isVideo && !isImage) {
      triggerShareToast('Unsupported file type');
      return;
    }
    
    setMediaType(isVideo ? 'video' : 'image');
    setMediaFile(file);
    setMediaPreviewUrl(URL.createObjectURL(file));
  };
  
  const cancelMediaPreview = () => {
    if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
    setMediaFile(null);
    setMediaPreviewUrl(null);
    setMediaType(null);
    setInputMessage('');
    setIsViewOnce(false);
  };
  
  const handleSendMedia = async () => {
    if (!mediaFile || !activeChatId) return;
    
    setIsUploadingMedia(true);
    try {
      const fileToUpload = mediaType === 'image' && mediaFile.type.startsWith('image/')
        ? await compressImage(mediaFile, { maxWidth: 1400, quality: 0.82 })
        : mediaFile;

      const uploadMeta: any = await generateUploadUrl();
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');
      const result = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': fileToUpload.type || 'application/octet-stream' },
        body: fileToUpload,
      });
      
      if (!result.ok) throw new Error('Failed to upload media');
      let storageId: string | undefined = typeof uploadMeta === 'object' ? (uploadMeta?.publicUrl || uploadMeta?.storageId) : undefined;
      if (!storageId) {
        try {
          const body = await result.json();
          storageId = body?.storageId;
        } catch {}
      }
      
      sendDirectMessage(activeChatId, inputMessage.trim(), undefined, replyingTo?.id, undefined, undefined, {
        type: mediaType as 'image' | 'video',
        mediaStorageId: storageId,
        mimeType: mediaFile.type,
        fileName: mediaFile.name,
        fileSize: mediaFile.size,
        viewOnce: isViewOnce
      });
      
      cancelMediaPreview();
      setReplyingTo(null);
    } catch (err) {
      console.error('Failed to send media', err);
      triggerShareToast('Failed to send media');
    } finally {
      setIsUploadingMedia(false);
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  const isVoiceActive = voiceState !== 'idle';

  return (
    <div
      id="chat-screen"
      className={`w-full h-full min-h-0 flex-1 flex justify-center overflow-hidden animate-in fade-in duration-200 ${
        isRoomChat ? 'dark bg-[#0B0C10] text-white' : 'bg-theme-base'
      }`}
    >
      
      {/* ── VIEW ONCE PLAYER ─────────────────────────────────────────────────── */}
      {activeViewOnceMedia && (
        <div className="fixed inset-0 z-[100] bg-black/95 flex flex-col backdrop-blur-sm">
          <div className="flex justify-end p-4">
            <button onClick={() => setActiveViewOnceMedia(null)} className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors">
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-4">
            {(activeViewOnceMedia.type === 'image' || activeViewOnceMedia.type === 'gif') && activeViewOnceMedia.url && (
              <img src={activeViewOnceMedia.url} alt="View Once" className="max-w-full max-h-full object-contain" />
            )}
            {activeViewOnceMedia.type === 'video' && activeViewOnceMedia.url && (
              <video
                src={activeViewOnceMedia.url}
                autoPlay
                playsInline
                onEnded={() => setActiveViewOnceMedia(null)}
                className="max-w-full max-h-full object-contain"
              />
            )}
            {(activeViewOnceMedia.type === 'voice' || activeViewOnceMedia.type === 'audio') && activeViewOnceMedia.url && (
              <div className="w-full max-w-md bg-[#1a1a1a] rounded-2xl p-6 border border-white/10">
                <div className="flex flex-col items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-[#2563EB]/20 flex items-center justify-center text-[#3B82F6]">
                    <Mic className="w-8 h-8" />
                  </div>
                  <span className="text-white font-medium">View Once Audio</span>
                  <div className="w-full">
                    <CustomAudioPlayer url={activeViewOnceMedia.url} duration={activeViewOnceMedia.duration} isMine={false} />
                  </div>
                </div>
              </div>
            )}
            {(activeViewOnceMedia.type === 'text' || activeViewOnceMedia.type === 'sticker' || activeViewOnceMedia.type === 'file') && (
              <div className="w-full max-w-md bg-[#1a1a1a] rounded-2xl p-6 border border-white/10 text-center space-y-3">
                <span className="inline-block rounded-full bg-[#2563EB]/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#60A5FA]">
                  View Once {activeViewOnceMedia.type}
                </span>
                <p className="text-base font-medium text-white whitespace-pre-wrap break-words">
                  {activeViewOnceMedia.text || activeViewOnceMedia.fileName || 'View Once content'}
                </p>
                {activeViewOnceMedia.url && (
                  <a
                    href={activeViewOnceMedia.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white"
                  >
                    Open Attachment Once
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <div
        className={`w-full h-full flex flex-col border-x min-h-0 overflow-hidden ${
          isRoomChat
            ? 'bg-[#0B0C10] text-white border-white/10'
            : 'bg-theme-base border-black/[0.04] dark:border-white/[0.06]'
        }`}
      >

        {/* Header */}
        <header
          className={`sticky top-0 z-20 shrink-0 border-b shadow-2xs backdrop-blur-md px-3 sm:px-4 py-2.5 ${
            isRoomChat
              ? 'border-white/10 bg-[#111218]/95 text-white'
              : 'border-theme-divider/70 bg-theme-base/95'
          }`}
        >
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <button
                id="btn-chat-back"
                type="button"
                onClick={() => onBack ? onBack() : setActiveChatId(null)}
                className="p-1.5 -ml-1 shrink-0 rounded-full text-theme-secondary hover:text-theme-primary hover:bg-theme-surface-hover active:scale-95 transition-all cursor-pointer"
                aria-label={backLabel}
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
              </button>

              {isRoomChat ? (
                <div className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                  <Avatar src={roomImage || undefined} alt={roomChat.name || 'Room'} size="sm" className="h-9 w-9 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <h1 className="truncate text-sm sm:text-[15px] font-bold leading-tight text-theme-primary">
                      {roomChat.name || conv.participant.name}
                    </h1>
                    <div className="mt-0.5 flex min-w-0 items-center gap-1.5 truncate text-[11px] leading-tight text-theme-tertiary">
                      {typingText ? (
                        <span className="truncate font-semibold text-[#5E43F3] dark:text-indigo-400">
                          {typingText}
                        </span>
                      ) : (
                        <>
                          <span className="truncate">
                            {roomMemberCount} {roomMemberCount === 1 ? 'member' : 'members'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {roomOnlineMemberCount} online
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleViewCommunity}
                  className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
                  title="View profile"
                >
                <div className="shrink-0">
                  <Avatar src={conv.participant.avatar || undefined} alt={getPublicIdentityLabel(conv.participant)} size="sm" className="w-9 h-9" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <UserIdentity user={conv.participant} className="text-sm font-bold text-theme-primary" badgeSize="xs" />
                  </div>
                  {typingText ? (
                    <span className="block truncate text-[11px] font-semibold text-[#5E43F3] dark:text-indigo-400">
                      {typingText}
                    </span>
                  ) : (conv as any).isGroupChat ? (
                    <span className="block truncate text-[11px] text-theme-tertiary">
                      {`${conv.participant.followersCount || 1} members`}
                    </span>
                  ) : participantPresence.statusLabel ? (
                    <span className={`block truncate text-[11px] font-medium ${participantPresence.isOnline ? 'text-emerald-500' : 'text-theme-tertiary'}`}>
                      {participantPresence.statusLabel}
                    </span>
                  ) : null}
                </div>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isRoomChat && eggStatus && eggStatus.isEnabled && (
                <RoomEggIndicator
                  points={eggStatus.availablePoints}
                  nairaValue={eggStatus.availableNairaValue}
                  progressPercent={eggStatus.progressPercent}
                  eggState={eggStatus.eggState}
                  onClick={() => setIsEggDashboardOpen(true)}
                />
              )}
              {isRoomChat ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsRoomOptionsOpen((open) => !open)}
                    aria-label="Room options"
                    aria-haspopup="menu"
                    aria-expanded={isRoomOptionsOpen}
                    className="rounded-full p-2 text-theme-secondary hover:bg-theme-surface-hover hover:text-theme-primary transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                  {isRoomOptionsOpen && (
                    <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-48 overflow-hidden rounded-xl border border-theme-divider bg-theme-surface py-1 shadow-xl">
                      <button type="button" role="menuitem" onClick={() => { setRoomMembersView('all'); setIsRoomOptionsOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-theme-primary hover:bg-theme-surface-hover">
                        <Users size={15} /> View members
                      </button>
                      <button type="button" role="menuitem" onClick={() => { setRoomMembersView('online'); setIsRoomOptionsOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-theme-primary hover:bg-theme-surface-hover">
                        <span className="h-2 w-2 rounded-full bg-emerald-500" /> View online members
                      </button>
                      {import.meta.env.DEV && (
                        <button
                          type="button"
                          role="menuitem"
                          aria-pressed={isLocalRoomAdDemoEnabled}
                          onClick={() => {
                            const enabled = !isLocalRoomAdDemoEnabled;
                            setIsLocalRoomAdDemoEnabled(enabled);
                            window.localStorage.setItem('lalao_room_ad_demo', enabled ? 'enabled' : 'disabled');
                            setIsRoomOptionsOpen(false);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-theme-primary hover:bg-theme-surface-hover"
                        >
                          <Megaphone size={15} /> Local ad demo: {isLocalRoomAdDemoEnabled ? 'On' : 'Off'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsDirectOptionsOpen((open) => !open)}
                    aria-label="Conversation options"
                    aria-haspopup="menu"
                    aria-expanded={isDirectOptionsOpen}
                    className="rounded-full p-2 text-theme-secondary hover:bg-theme-surface-hover hover:text-theme-primary transition-colors cursor-pointer"
                    title="More actions"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                  {isDirectOptionsOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-full z-40 mt-1 w-52 overflow-hidden rounded-2xl border border-theme-divider bg-theme-surface py-1.5 shadow-xl animate-in fade-in zoom-in-95 duration-100"
                    >
                      {conv.participant?.id && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsDirectOptionsOpen(false);
                            setActiveUserProfile(conv.participant);
                          }}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
                        >
                          <UserIcon className="w-3.5 h-3.5 text-theme-tertiary" />
                          View Profile
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          setIsSearchOpen((v) => !v);
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-theme-tertiary" />
                        Search Conversation
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          if (!hasActiveSubscription) {
                            triggerShareToast('Chat wallpapers are available on any Lalao Pro subscription');
                            openCreatorSubscription?.();
                            return;
                          }
                          wallpaperInputRef.current?.click();
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <ImageIcon className="w-3.5 h-3.5 text-theme-tertiary" />
                          Chat Wallpaper
                        </span>
                        <span className="rounded-full bg-[#5E43F3]/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#5E43F3] dark:text-[#A594FF]">
                          PRO
                        </span>
                      </button>
                      {chatWallpaper && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsDirectOptionsOpen(false);
                            handleRemoveWallpaper();
                          }}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-secondary hover:bg-theme-surface-hover cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5 text-theme-tertiary" />
                          Remove Wallpaper
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          void muteConversation(conv.id, !conv.isMuted);
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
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
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          void markConversationUnread(conv.id, true);
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5 text-theme-tertiary" />
                        Mark as Unread
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          void archiveConversation(conv.id, !conv.isArchived);
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-theme-primary hover:bg-theme-surface-hover cursor-pointer"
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
                        role="menuitem"
                        onClick={() => {
                          setIsDirectOptionsOpen(false);
                          setIsDeleteConfirmOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Chat
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* In-Conversation Search Bar */}
        {isSearchOpen && (
          <div className="shrink-0 border-b border-theme-divider bg-theme-surface px-3 sm:px-4 py-2.5 space-y-2">
            <div className="flex items-center gap-2 rounded-xl border border-theme-divider bg-theme-base px-3 py-1.5">
              <Search className="w-3.5 h-3.5 text-theme-tertiary shrink-0" />
              <input
                type="text"
                autoFocus
                value={chatSearchQuery}
                onChange={(e) => setChatSearchQuery(e.target.value)}
                placeholder="Search messages in this chat..."
                className="w-full bg-transparent text-xs sm:text-sm text-theme-primary placeholder:text-theme-tertiary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen(false);
                  setChatSearchQuery('');
                  setHighlightedMsgId(null);
                }}
                aria-label="Close search"
                className="text-theme-tertiary hover:text-theme-primary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {chatSearchQuery.trim() && (() => {
              const matches = searchConversationMessages(visibleMessages, chatSearchQuery);
              if (matches.length === 0) {
                return <p className="text-[11px] text-theme-tertiary px-1">No matching messages found.</p>;
              }
              return (
                <div className="max-h-36 overflow-y-auto divide-y divide-theme-divider rounded-xl border border-theme-divider bg-theme-base">
                  {matches.slice(0, 15).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setHighlightedMsgId(m.id);
                        const el = document.getElementById(`chat-msg-${m.id}`);
                        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className={`w-full px-3 py-2 text-left hover:bg-theme-surface-hover transition-colors cursor-pointer ${
                        highlightedMsgId === m.id ? 'bg-[#5E43F3]/10' : ''
                      }`}
                    >
                      <p className="text-xs text-theme-primary truncate">{m.text || m.fileName}</p>
                      <span className="text-[10px] text-theme-tertiary">{m.timestamp}</span>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

        {/* Hidden Gallery Picker for Pro Chat Wallpaper */}
        <input
          ref={wallpaperInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleWallpaperSelect}
        />

        {/* Messages */}
        <div
          ref={chatScrollRef}
          onScroll={handleScroll}
          style={
            chatWallpaper
              ? {
                  backgroundImage: `linear-gradient(rgba(12, 12, 18, 0.42), rgba(12, 12, 18, 0.42)), url(${chatWallpaper})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }
              : undefined
          }
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-4 py-4 space-y-3 bg-theme-base [scrollbar-gutter:stable]"
        >
          {paginatedMessages.status === 'LoadingMore' && (
            <div className="text-center text-[11px] text-theme-tertiary">Loading older messages…</div>
          )}
          {visibleMessages.map((msg: DirectMessage, index: number, arr: DirectMessage[]) => {
            const prevMsg = index > 0 ? arr[index - 1] : null;
            
            let showSeparator = false;
            if (!prevMsg) {
              showSeparator = true;
            } else if (msg.createdAt && prevMsg.createdAt) {
              const gap = msg.createdAt - prevMsg.createdAt;
              const dateMsg = new Date(msg.createdAt);
              const datePrev = new Date(prevMsg.createdAt);
              if (gap > 30 * 60 * 1000 || dateMsg.getHours() !== datePrev.getHours() || dateMsg.getDate() !== datePrev.getDate()) {
                showSeparator = true;
              }
            }
            
            const timeString = msg.createdAt ? formatMessageTime(msg.createdAt) : msg.timestamp;
            const senderData =
              msg.senderId === currentUser?.id
                ? currentUser
                : msg.senderId === conv.participant.id
                  ? conv.participant
                  : null;
            const senderUsername = msg.senderUsername?.trim().replace(/^@+/, '') || senderData?.username || '';
            const senderName = msg.senderName?.trim() || senderData?.name || '';
            const senderLabel = senderUsername ? `@${senderUsername}` : senderName || 'Member';

            return (
              <React.Fragment key={msg.id}>
                {showSeparator && msg.createdAt && (
                  <div className="flex items-center justify-center my-4 opacity-50">
                    <div className="flex-1 h-px bg-theme-divider-strong"></div>
                    <span className="mx-4 text-[11px] font-medium text-theme-tertiary">
                      {formatDateSeparator(msg.createdAt)}
                    </span>
                    <div className="flex-1 h-px bg-theme-divider-strong"></div>
                  </div>
                )}
                
                <div
                  id={`chat-msg-${msg.id}`}
                  className="flex flex-col items-start animate-in zoom-in-95 duration-150 relative"
                >
                  <div className="flex min-w-0 max-w-full items-center gap-1.5 text-theme-tertiary mb-1">
                    {msg.senderId ? (
                      <button
                        type="button"
                        onClick={() => openMessageSenderProfile(msg)}
                        className="min-w-0 max-w-[65vw] truncate text-left text-xs font-bold tracking-wide transition-colors hover:text-[#5E43F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3] focus-visible:ring-offset-2 focus-visible:ring-offset-theme-base sm:max-w-xs"
                        aria-label={`View ${senderLabel}'s profile`}
                      >
                        <UserIdentity
                          user={{
                            name: senderLabel,
                            isVerified: msg.senderIsVerified,
                            verificationTier: msg.senderVerificationTier,
                            verificationExpiresAt: msg.senderVerificationExpiresAt,
                          }}
                          className="text-xs font-bold tracking-wide"
                          badgeSize="xs"
                        />
                      </button>
                    ) : (
                      <UserIdentity
                        user={{
                          name: senderLabel,
                          isVerified: msg.senderIsVerified,
                          verificationTier: msg.senderVerificationTier,
                          verificationExpiresAt: msg.senderVerificationExpiresAt,
                        }}
                        className="min-w-0 max-w-[65vw] text-xs font-bold tracking-wide sm:max-w-xs"
                        badgeSize="xs"
                      />
                    )}
                    <span className="shrink-0 text-[10px] opacity-70">{timeString}</span>
                    {msg.isMine && <MessageReceiptIndicator status={msg.status || 'read'} theme="light-bg" className="ml-0.5" />}
                  </div>

                <div
                  className={`flex justify-start relative group border-l border-t ${msg.isMine ? 'border-neutral-800' : 'border-[#5E43F3]/40'} pl-3 pt-2 pb-1 mt-0.5 w-fit max-w-[min(70vw,520px)]`}
                  onClick={() => setActiveContextMenu(activeContextMenu === msg.id ? null : msg.id)}
                >
                  <div className="flex min-w-0 max-w-[min(90vw,48rem)] sm:max-w-[75vw] w-fit flex-col items-start cursor-pointer">
                    {msg.replyToMessageText && (
                      <div className={`flex flex-col gap-0.5 mb-2 opacity-80 border-l border-t ${msg.isMine ? 'border-neutral-800' : 'border-[#5E43F3]/40'} pl-2 pt-1 w-fit max-w-full`}>
                        <span className="text-[10px] text-theme-tertiary font-medium">
                          {msg.replyToSenderUsername ? `Replying to @${msg.replyToSenderUsername}` : 'Replying to message'}
                        </span>
                        <span className="max-w-[min(70vw,24rem)] truncate text-[11px] italic text-theme-tertiary">{msg.replyToMessageText}</span>
                      </div>
                    )}

                    {msg.type === 'call' || (msg.text && (msg.text.includes('Voice call') || msg.text.includes('Video call') || msg.text.includes('call ·') || msg.text.includes('Missed') || msg.text.includes('Declined'))) ? (
                      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/10 w-full max-w-xs shadow-xs my-1">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            msg.text.includes('Missed') || msg.text.includes('Declined')
                              ? 'bg-rose-500/15 text-rose-400'
                              : 'bg-emerald-500/15 text-emerald-400'
                          }`}>
                            {msg.text.includes('Missed') ? (
                              <PhoneMissed className="w-4 h-4 stroke-[2.2]" />
                            ) : msg.text.includes('Declined') ? (
                              <PhoneOff className="w-4 h-4 stroke-[2.2]" />
                            ) : msg.text.includes('video') || msg.text.includes('Video') ? (
                              <Video className="w-4 h-4 stroke-[2.2]" />
                            ) : (
                              <Phone className="w-4 h-4 stroke-[2.2]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="block text-xs font-semibold text-theme-primary truncate">
                              {msg.text.replace(/^[📞📹]\s*/, '')}
                            </span>
                            <span className="block text-[10px] text-theme-tertiary">
                              {msg.text.includes('Missed') ? 'Missed call' : (msg.text.includes('Declined') ? 'Declined' : 'Completed')}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : msg.viewOnce ? (
                      msg.viewOnceOpened ? (
                        <div className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border ${msg.isMine ? 'border-neutral-800 bg-black' : 'border-[#5E43F3]/20 bg-[#5E43F3]'}`}>
                          <CheckCheck className="w-4 h-4 text-theme-tertiary opacity-70" />
                          <span className="text-xs font-medium text-theme-tertiary italic">Opened</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenViewOnce(msg)}
                          disabled={msg.isMine}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border ${msg.isMine ? 'border-neutral-800 bg-black cursor-default' : 'border-[#5E43F3]/30 bg-[#5E43F3]/10 hover:bg-[#5E43F3]/20 cursor-pointer transition-colors'}`}
                        >
                          <div className={`flex items-center justify-center w-5 h-5 rounded-full border-[1.5px] ${msg.isMine ? 'border-theme-tertiary text-theme-tertiary' : 'border-[#5E43F3] text-[#5E43F3]'}`}>
                            <span className="text-[9px] font-bold">1</span>
                          </div>
                          <span className={`text-xs font-medium ${msg.isMine ? 'text-theme-tertiary' : 'text-[#5E43F3]'}`}>
                            {msg.audioUrl ? 'Voice message' : (msg.type === 'video' ? 'Video' : 'Photo')}
                          </span>
                        </button>
                      )
                    ) : msg.isSticker && msg.stickerId ? (
                      <div className="p-2 hover:scale-105 transition-transform -ml-2">
                        {STICKERS.find((s) => s.id === msg.stickerId)?.render() || null}
                      </div>
                    ) : msg.audioUrl ? (
                      <CustomAudioPlayer
                        url={msg.audioUrl}
                        duration={msg.audioDuration}
                        isMine={msg.isMine}
                      />
                    ) : msg.mediaUrl ? (
                      <div className="flex flex-col gap-1 max-w-[280px]">
                        {msg.type === 'video' ? (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setActiveViewOnceMedia({ id: msg.id + '_view', url: msg.mediaUrl!, type: 'video' }); }}
                            className="rounded-md overflow-hidden w-full focus:outline-none"
                          >
                            <video src={msg.mediaUrl} className="rounded-md w-full max-h-[300px] object-contain bg-black/50 pointer-events-none" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setActiveViewOnceMedia({ id: msg.id + '_view', url: msg.mediaUrl!, type: 'image' }); }}
                            className="rounded-md overflow-hidden w-full focus:outline-none"
                          >
                            <img src={msg.mediaUrl} alt="attachment" className="rounded-md w-full max-h-[300px] object-contain bg-black/50" />
                          </button>
                        )}
                        {msg.text && (
                          <div className={`w-fit min-w-0 max-w-full px-3 py-2 text-sm leading-relaxed rounded-sm ${msg.isMine ? 'bg-black text-white dark:bg-[#0a0a0a]' : 'bg-[#5E43F3] text-white'}`}>
                            <p className="whitespace-pre-wrap break-words [word-break:normal] [overflow-wrap:anywhere]">{msg.text}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className={`w-fit min-w-0 max-w-full px-3 py-2 text-sm leading-relaxed rounded-sm ${
                        msg.isMine ? 'bg-black text-white dark:bg-[#0a0a0a]' : 'bg-[#5E43F3] text-white'
                      }`}>
                        <p className="whitespace-pre-wrap break-words [word-break:normal] [overflow-wrap:anywhere]">{msg.text}</p>
                      </div>
                    )}

                    {msg.isEdited && (
                      <span className="text-[10px] text-theme-tertiary mt-1 select-none italic">edited</span>
                    )}
                  </div>

                  {/* Context Menu */}
                  {activeContextMenu === msg.id && (
                    <div className="absolute top-full left-4 mt-1 bg-theme-surface border border-theme-divider rounded-xl shadow-lg shadow-black/10 flex flex-col min-w-[120px] z-10 overflow-hidden animate-in fade-in slide-in-from-top-2">
                      {msg.isMine ? (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); setReplyingTo({ id: msg.id, text: msg.text }); setActiveContextMenu(null); document.getElementById('input-direct-message')?.focus(); }}
                            className="text-left px-3 py-2 text-xs text-theme-primary hover:bg-theme-surface-hover transition-colors"
                          >Reply</button>
                          {/* Edit: only show if message has text (caption). Media-only messages are not editable. */}
                          {(!msg.mediaUrl || msg.text) && (
                            <button
                              onClick={(e) => { e.stopPropagation(); setEditingMsg({ id: msg.id, text: msg.text }); setInputMessage(msg.text); setActiveContextMenu(null); document.getElementById('input-direct-message')?.focus(); }}
                              className="text-left px-3 py-2 text-xs text-theme-primary hover:bg-theme-surface-hover transition-colors"
                            >Edit{msg.mediaUrl ? ' Caption' : ''}</button>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); if (window.confirm('Delete this message?')) { deleteMessage(msg.id); } setActiveContextMenu(null); }}
                            className="text-left px-3 py-2 text-xs text-red-500 hover:bg-red-500/10 transition-colors"
                          >Delete</button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); setReplyingTo({ id: msg.id, text: msg.text }); setActiveContextMenu(null); document.getElementById('input-direct-message')?.focus(); }}
                            className="text-left px-3 py-2 text-xs text-theme-primary hover:bg-theme-surface-hover transition-colors"
                          >Reply</button>
                          <button
                            onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(msg.text); triggerShareToast('Copied'); setActiveContextMenu(null); }}
                            className="text-left px-3 py-2 text-xs text-theme-primary hover:bg-theme-surface-hover transition-colors"
                          >Copy</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
                {isRoomChat && (import.meta.env.DEV
                  ? isLocalRoomAdDemoEnabled && index === localAdAnchorIndex
                  : groupAdPlacement?.placement && msg.id === groupAdAnchorMessageId) && roomAdSlot}
            </React.Fragment>
          );
        })}
          {isRoomChat && visibleMessages.length === 0 && roomAdSlot}
          {typingUsers.length > 0 && (
            <div className="flex items-end gap-2 mt-1" role="status" aria-live="polite" aria-label={typingText || 'Typing'}>
              <Avatar
                src={typingUsers[0]?.avatar || (!isRoomChat ? conv.participant.avatar : undefined)}
                alt={typingUsers[0]?.name || 'Typing'}
                size="xs"
                className="w-7 h-7 shrink-0"
              />
              <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-theme-surface border border-black/[0.06] dark:border-white/[0.08] flex items-center gap-1.5 shadow-2xs">
                <span className="w-1.5 h-1.5 rounded-full bg-theme-tertiary motion-safe:animate-bounce motion-reduce:animate-pulse [animation-delay:0ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-theme-tertiary motion-safe:animate-bounce motion-reduce:animate-pulse [animation-delay:150ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-theme-tertiary motion-safe:animate-bounce motion-reduce:animate-pulse [animation-delay:300ms]" />
              </div>
            </div>
          )}
      </div>

        <footer className="sticky bottom-0 z-20 shrink-0 border-t border-black/[0.04] dark:border-white/[0.06] bg-theme-base/95 backdrop-blur-md px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2.5 sm:px-4">
          {(replyingTo || editingMsg) && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-theme-divider bg-theme-surface px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-2 overflow-hidden">
                <div className="h-4 w-0.5 rounded-full bg-[#5E43F3]" />
                <span className="truncate text-[11px] text-theme-secondary">
                  {replyingTo ? 'Replying: ' : 'Editing: '}
                  <span className="text-theme-primary">{replyingTo?.text || editingMsg?.text}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setReplyingTo(null); setEditingMsg(null); setInputMessage(''); }}
                className="rounded-full p-1 text-theme-tertiary hover:bg-theme-surface-hover hover:text-theme-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {micError && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2">
              <span className="flex-1 text-xs text-rose-400">{micError}</span>
              <button onClick={() => setMicError(null)} className="text-rose-400 hover:text-rose-300">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {newMessagesCount > 0 && (
            <button
              type="button"
              onClick={() => {
                const container = chatScrollRef.current;
                if (!container) return;
                container.scrollTop = container.scrollHeight;
                setNewMessagesCount(0);
              }}
              className="mb-2 flex w-full items-center justify-center gap-2 rounded-full border border-[#5E43F3]/30 bg-[#5E43F3]/10 px-3 py-1.5 text-[11px] font-semibold text-[#5E43F3] shadow-sm transition-colors hover:bg-[#5E43F3]/15"
            >
              {newMessagesCount} new message{newMessagesCount > 1 ? 's' : ''}
            </button>
          )}

          {voiceState === 'recording' && (
            <div className="mb-2 flex flex-col gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/5 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-500">Recording</span>
                  <span className="font-mono text-sm text-rose-400 tabular-nums">
                    {Math.floor(recordingDuration / 60)}:{(recordingDuration % 60).toString().padStart(2, '0')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={cancelRecording} className="flex items-center gap-1 rounded-full bg-theme-surface-hover px-2.5 py-1 text-xs font-medium text-theme-secondary hover:text-theme-primary">
                    <Trash2 className="h-3 w-3" /> Cancel
                  </button>
                  <button type="button" onClick={stopRecording} className="flex items-center gap-1.5 rounded-full bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-600">
                    <Square className="h-3 w-3 fill-white" /> Stop
                  </button>
                </div>
              </div>
              <LiveWaveform analyser={analyserNode} barCount={40} color="#f43f5e" />
            </div>
          )}

          {mediaPreviewUrl && (
            <div className="mb-2 flex flex-col gap-2 rounded-xl border border-theme-divider bg-theme-surface p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-theme-primary">{mediaType === 'video' ? 'Video Preview' : 'Image Preview'}</span>
                <button type="button" onClick={cancelMediaPreview} className="rounded-full p-1 text-theme-secondary hover:bg-theme-surface-hover">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex max-h-[200px] justify-center overflow-hidden rounded-md bg-black/20">
                {mediaType === 'video' ? (
                  <video src={mediaPreviewUrl} controls className="max-h-[200px] object-contain" />
                ) : (
                  <img src={mediaPreviewUrl} alt="preview" className="max-h-[200px] object-contain" />
                )}
              </div>
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => {
                  const val = e.target.value;
                  setInputMessage(val);
                  if (val.trim().length > 0) {
                    notifyTyping();
                  } else {
                    stopTyping();
                  }
                }}
                placeholder="Add a caption (optional)"
                className="w-full rounded-md border border-theme-divider bg-theme-base px-3 py-2 text-sm text-theme-primary outline-none focus:border-[#5E43F3]"
              />
              <div className="mt-1 flex items-center justify-between">
                <button type="button" onClick={() => setIsViewOnce(!isViewOnce)} className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold ${isViewOnce ? 'border-[#5E43F3] bg-[#5E43F3] text-white' : 'border-theme-divider-strong text-theme-tertiary hover:bg-theme-surface-hover'}`}>
                  1
                </button>
                <div className="flex gap-2">
                  <button type="button" onClick={cancelMediaPreview} className="rounded-md px-4 py-2 text-sm font-medium text-theme-secondary hover:bg-theme-surface-hover">
                    Cancel
                  </button>
                  <button type="button" onClick={handleSendMedia} disabled={isUploadingMedia} className="flex items-center gap-1.5 rounded-md bg-[#5E43F3] px-4 py-2 text-sm font-medium text-white hover:bg-[#4E34E0] disabled:opacity-50">
                    {isUploadingMedia ? 'Sending...' : 'Send'}
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Peer Activity Bar (Typing / Looking at chat / Screenshot / Away) right above composer */}
          {!isRoomChat && !(conv as any)?.isGroupChat && (() => {
            const activity = formatPeerActivityText({
              isTyping: typingUsers.length > 0,
              typingText,
              peerActivity,
              fallbackName: conv.participant?.name || conv.participant?.username,
            });
            if (!activity) return null;
            return (
              <div
                id="chat-live-activity-bar"
                className={`mb-2 flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold w-fit transition-all animate-in fade-in duration-150 ${
                  activity.kind === 'screenshot'
                    ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                    : activity.kind === 'typing'
                      ? 'bg-[#5E43F3]/12 text-[#5E43F3] dark:text-[#A594FF]'
                      : activity.kind === 'viewing'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-theme-surface-hover text-theme-tertiary'
                }`}
              >
                {activity.kind === 'screenshot' ? (
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                ) : activity.kind === 'typing' ? (
                  <span className="inline-flex items-center gap-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:0ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:300ms]" />
                  </span>
                ) : activity.kind === 'viewing' ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-theme-tertiary/60 shrink-0" />
                )}
                <span>{activity.text}</span>
              </div>
            );
          })()}

          {voiceState === 'idle' && !mediaPreviewUrl && (
            <form onSubmit={handleSend} className="flex items-end gap-2">
              <div className="relative flex flex-1 items-end rounded-2xl border border-theme-divider bg-theme-surface transition-all focus-within:border-[#5E43F3] focus-within:ring-2 focus-within:ring-[#5E43F3]/15">
                <textarea
                  id="input-direct-message"
                  rows={1}
                  value={inputMessage}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInputMessage(val);
                    if (val.trim().length > 0) {
                      notifyTyping();
                    } else {
                      stopTyping();
                    }
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (inputMessage.trim()) {
                        void handleSend(e as unknown as React.FormEvent);
                        e.currentTarget.style.height = 'auto';
                      }
                    }
                  }}
                  placeholder="Message"
                  className="max-h-28 min-h-[44px] w-full resize-none bg-transparent py-2.5 pl-4 pr-28 text-sm leading-5 text-theme-primary placeholder:text-theme-tertiary outline-none"
                  autoFocus
                />

                <div className="absolute bottom-1.5 right-2 flex items-center gap-0.5 text-theme-tertiary">
                  <button
                    type="button"
                    onClick={() => setIsViewOnce((v) => !v)}
                    className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold transition-colors cursor-pointer ${
                      isViewOnce
                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                        : 'border-theme-divider-strong text-theme-tertiary hover:bg-theme-surface-hover'
                    }`}
                    title={isViewOnce ? 'View Once enabled (click to cancel)' : 'Send as View Once'}
                    aria-pressed={isViewOnce}
                  >
                    1
                  </button>
                  <label className="cursor-pointer rounded-full p-1.5 text-theme-tertiary transition-colors hover:bg-theme-surface-hover hover:text-theme-secondary" title="Attach photo or video">
                    <ImageIcon className="h-4 w-4" />
                    <input type="file" accept="image/*,video/*" className="hidden" onChange={handleMediaSelect} />
                  </label>
                  <label className="cursor-pointer rounded-full p-1.5 text-theme-tertiary transition-colors hover:bg-theme-surface-hover hover:text-theme-secondary" title="Take a photo">
                    <Camera className="h-4 w-4" />
                    <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleMediaSelect} />
                  </label>
                  <button type="button" onClick={handleMicClick} className="cursor-pointer rounded-full p-1.5 text-theme-tertiary transition-colors hover:bg-theme-surface-hover hover:text-theme-secondary" title="Voice Note">
                    <Mic className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <button
                id="btn-send-message"
                type="submit"
                disabled={!inputMessage.trim() || isSending}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all ${inputMessage.trim() && !isSending ? 'bg-[#5E43F3] text-white shadow-md shadow-[#5E43F3]/20 hover:bg-[#4E34E0] active:scale-95 cursor-pointer' : 'bg-theme-surface-active text-theme-tertiary'}`}
                title={isSending ? 'Sending...' : 'Send message'}
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          )}

          {(voiceState === 'preview' || voiceState === 'playing' || voiceState === 'paused' || voiceState === 'sending') && (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-[#5E43F3]/30 bg-[#5E43F3]/5 px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <button type="button" onClick={() => { if (voiceState === 'preview') playPreview(); else if (voiceState === 'playing') pausePreview(); else if (voiceState === 'paused') resumePreview(); }} disabled={voiceState === 'sending'} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5E43F3] text-white hover:bg-[#4E34E0] disabled:opacity-50">
                  {voiceState === 'playing' ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
                </button>
                <StaticWaveform bars={previewBars.length ? previewBars : Array.from({ length: 32 }, (_, i) => 25 + Math.abs(Math.sin(i * 0.6)) * 55)} progress={playbackProgress} onSeek={seekPreview} activeColor="#5E43F3" inactiveColor="rgba(94,67,243,0.25)" />
                <span className="min-w-[30px] shrink-0 text-right font-mono text-[10px] text-theme-tertiary tabular-nums">{formatDur(previewDuration)}</span>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setIsViewOnce(!isViewOnce)} className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold ${isViewOnce ? 'border-[#5E43F3] bg-[#5E43F3] text-white' : 'border-theme-divider-strong text-theme-tertiary hover:bg-theme-surface-hover'}`} title="View once">1</button>
                  <button type="button" onClick={discardPreview} disabled={voiceState === 'sending'} className="flex items-center gap-1.5 rounded-full bg-theme-surface-hover px-2.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-40">
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
                <button type="button" onClick={sendVoiceNote} disabled={voiceState === 'sending'} className="flex items-center gap-1.5 rounded-full bg-[#5E43F3] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#4E34E0] disabled:opacity-60">
                  {voiceState === 'sending' ? <span className="flex items-center gap-1.5"><div className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Sending…</span> : <><Send className="h-3 w-3" /> Send</>}
                </button>
              </div>
            </div>
          )}
        </footer>
      </div>
      {isEggDashboardOpen && (
        <LalaoEggDashboardModal
          isOpen={isEggDashboardOpen}
          onClose={() => setIsEggDashboardOpen(false)}
          roomId={roomId}
          roomName={roomChat?.name || conv?.participant?.name}
        />
      )}
      {isRoomAdModalOpen && isRoomChat && roomId && (
        <RoomAdPurchaseModal
          roomId={roomId as Id<'groupChats'>}
          roomName={roomChat?.name || conv.participant.name || 'this room'}
          onClose={() => setIsRoomAdModalOpen(false)}
        />
      )}
      {roomMembersView && isRoomChat && roomId && (
        <ChatroomMembersModal
          isOpen={Boolean(roomMembersView)}
          groupId={roomId}
          onlineOnly={roomMembersView === 'online'}
          currentUserId={currentUser?.id}
          onClose={() => setRoomMembersView(null)}
          onOpenProfile={(member: ChatroomMember) => {
            setRoomMembersView(null);
            setActiveUserProfile({
              id: member.id.toString(),
              name: member.name,
              username: member.username,
              avatar: member.avatar,
              isVerified: member.isVerified,
              verificationTier: member.verificationTier,
              isFollowing: member.isFollowing,
              relationship: member.relationship,
            });
          }}
        />
      )}

      <DeleteChatConfirmModal
        isOpen={isDeleteConfirmOpen}
        participantName={conv.participant?.name}
        isDeleting={isDeletingChat}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        onConfirm={async () => {
          setIsDeletingChat(true);
          try {
            await deleteConversationForUser(conv.id);
            setIsDeleteConfirmOpen(false);
          } finally {
            setIsDeletingChat(false);
          }
        }}
      />
    </div>
  );
};
