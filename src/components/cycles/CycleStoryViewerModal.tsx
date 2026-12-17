import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Pause,
  Play,
  MoreHorizontal,
  Eye,
  Heart,
  MessageCircle,
  Send,
  Trash2,
  Share2,
  User as UserIcon,
  VolumeX,
  Volume2,
  Flag,
  Plus,
  CheckCircle2,
  Smile,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';
import { UserIdentity } from '../common/UserIdentity';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { api } from '../../../convex/_generated/api';
import { AnimatedAudioVisualizer } from './AnimatedAudioVisualizer';
import {
  clampCycleMusicDuration,
  clampVisualizerScale,
  MAX_CYCLE_DURATION_SECONDS,
  resolveVideoAudioPriority,
  shouldStopCyclePlayback,
} from '../../utils/cycleAudioExperience';
import { markCycleItemViewedLocal } from '../../utils/cycleViewedState';

export const CycleStoryViewerModal: React.FC = () => {
  const {
    activeCycleId,
    activeStoryIndex,
    setActiveStoryIndex,
    closeCycleStory,
    cycles,
    openCycleStory,
    currentUser,
    reactToCycleStory,
    replyToCycleStory,
    deleteCycleStoryItem,
    setIsCreateCycleOpen,
    setActiveUserProfile,
    triggerShareToast,
  } = useLalao();

  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [commentText, setCommentText] = useState('');
  const [isViewersSheetOpen, setIsViewersSheetOpen] = useState(false);
  const [activeSheetTab, setActiveSheetTab] = useState<'viewers' | 'likes' | 'replies'>('viewers');
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [floatingHearts, setFloatingHearts] = useState<{ id: number; x: number }[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showUnmuteHint, setShowUnmuteHint] = useState(false);
  const [readyMediaKey, setReadyMediaKey] = useState<string | null>(null);
  const [isStoryAudioPlaying, setIsStoryAudioPlaying] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const storyAudioRef = useRef<HTMLAudioElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const touchStartXRef = useRef<number | null>(null);
  const STORY_DURATION = 5500; // 5.5 seconds per slide (used for non-video)
  const progressIntervalRef = useRef<number | null>(null);

  const activeCycle = cycles.find((c) => c.id === activeCycleId);
  const isMyCycle =
    activeCycle?.user?.id === currentUser.id || activeCycle?.id === 'cycle_user_me';

  const items = activeCycle?.items || [];
  const currentItem = items[activeStoryIndex] || items[0];
  const { data: liveInsights } = useSocialBackendQuery<{
    viewers: any[];
    likers: any[];
    replies: any[];
    viewsCount: number;
    likesCount: number;
    repliesCount: number;
  }>(
    api.social.getDiscoverablePeople,
    'getStoryInsights',
    currentItem?.id ? { storyId: currentItem.id } : {},
    4_000,
    Boolean(isMyCycle && isViewersSheetOpen && currentItem?.id),
  );
  const mediaKey = currentItem?.mediaUrl ? `${currentItem.id}:${currentItem.mediaUrl}` : '';
  const hasMedia = Boolean(currentItem?.mediaUrl && (currentItem.mediaType === 'image' || currentItem.mediaType === 'video'));
  const isMediaLoading = hasMedia && readyMediaKey !== mediaKey;

  // Resolve persisted audio attachment from creativeElements or top-level audioUrl
  const attachedAudio = React.useMemo(() => {
    if (!currentItem) return null;
    const elements: any[] = Array.isArray((currentItem as any).creativeElements)
      ? (currentItem as any).creativeElements
      : [];
    const viz = elements.find((el) => el?.kind === 'audio_visualizer' && el?.audioUrl);
    if (viz) {
      return {
        audioUrl: String(viz.audioUrl),
        title: String(viz.title || (currentItem as any).audioTitle || 'Sound'),
        artist: String(viz.artist || ''),
        startSeconds: Number(viz.startSeconds || 0),
        clipDurationSeconds: Number(viz.clipDurationSeconds || 30),
        showVisualizer: viz.showVisualizer !== false,
        visualizerStyle: viz.visualizerStyle || 'classic_equalizer',
        visualizerX: typeof viz.visualizerX === 'number' ? viz.visualizerX : 0.5,
        visualizerY: typeof viz.visualizerY === 'number' ? viz.visualizerY : 0.72,
        visualizerScale: clampVisualizerScale(Number(viz.visualizerScale ?? 1)),
        showSoundInfo: viz.showSoundInfo !== false,
      };
    }
    if ((currentItem as any).audioUrl) {
      return {
        audioUrl: String((currentItem as any).audioUrl),
        title: String((currentItem as any).audioTitle || 'Sound'),
        artist: '',
        startSeconds: 0,
        clipDurationSeconds: 30,
        showVisualizer: true,
        visualizerStyle: 'classic_equalizer' as const,
        visualizerX: 0.5,
        visualizerY: 0.72,
        visualizerScale: 1,
        showSoundInfo: true,
      };
    }
    return null;
  }, [currentItem]);

  // Synchronize & clean up published Cycle audio playback across slides, Cycles, and unmount
  useEffect(() => {
    const el = storyAudioRef.current;
    if (!el) return;
    el.pause();
    setIsStoryAudioPlaying(false);
    if (!activeCycleId || !attachedAudio?.audioUrl) {
      el.src = '';
      return;
    }
    el.src = attachedAudio.audioUrl;
    el.muted = isMuted;
    el.currentTime = attachedAudio.startSeconds || 0;
    if (!isMuted && !isPaused) {
      el.play().then(
        () => setIsStoryAudioPlaying(true),
        () => setIsStoryAudioPlaying(false), // Browser autoplay blocked -> top Play button remains ready
      );
    }
    return () => {
      el.pause();
      setIsStoryAudioPlaying(false);
    };
  }, [activeCycleId, currentItem?.id, attachedAudio?.audioUrl]);

  // Keep attached audio muted state & play/pause strictly synchronized with top player controls
  useEffect(() => {
    const el = storyAudioRef.current;
    if (!el || !attachedAudio?.audioUrl) return;
    el.muted = isMuted;
    if (isPaused || isMuted) {
      if (!el.paused) el.pause();
      setIsStoryAudioPlaying(false);
      return;
    }
    const startAt = attachedAudio.startSeconds || 0;
    const maxClip = clampCycleMusicDuration(attachedAudio.clipDurationSeconds || 30);
    const endAt = startAt + maxClip;
    if (el.currentTime < startAt || el.currentTime >= endAt) {
      el.currentTime = startAt;
    }
    el.play().then(
      () => setIsStoryAudioPlaying(true),
      () => setIsStoryAudioPlaying(false),
    );
  }, [isPaused, isMuted, attachedAudio?.audioUrl, attachedAudio?.startSeconds, attachedAudio?.clipDurationSeconds]);

  const formatTime = (timeStr?: string | number) => {
    if (!timeStr) return '';
    const date = new Date(timeStr);
    if (isNaN(date.getTime())) return timeStr as string;
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    if (diffInSeconds < 60) return 'Just now';
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}h ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return 'Yesterday';
    return `${diffInDays}d ago`;
  };

  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);
  const lastSwipeTime = useRef<number>(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    setIsPaused(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    setIsPaused(false);
    if (!touchStartX.current || !touchEndX.current) return;
    const diff = touchStartX.current - touchEndX.current;
    const swipeThreshold = 50;

    if (Math.abs(diff) > swipeThreshold) {
      lastSwipeTime.current = Date.now();
      if (diff > 0) {
        handleNextSlideRef.current();
      } else {
        handlePrevSlide();
      }
    }
    
    touchStartX.current = null;
    touchEndX.current = null;
  };

  const handleNextSlide = () => {
    setProgress(0);
    if (activeStoryIndex < items.length - 1) {
      setActiveStoryIndex(activeStoryIndex + 1);
    } else {
      // Find next cycle with items
      const currentIndex = cycles.findIndex((c) => c.id === activeCycleId);
      const nextCycle = cycles.slice(currentIndex + 1).find((c) => c.items && c.items.length > 0);
      if (nextCycle) {
        openCycleStory(nextCycle.id, 0);
      } else {
        closeCycleStory();
      }
    }
  };

  const handlePrevSlide = () => {
    setProgress(0);
    if (activeStoryIndex > 0) {
      setActiveStoryIndex(activeStoryIndex - 1);
    } else {
      // Find previous cycle
      const currentIndex = cycles.findIndex((c) => c.id === activeCycleId);
      const prevCycles = cycles.slice(0, currentIndex).filter((c) => c.items && c.items.length > 0);
      const prevCycle = prevCycles[prevCycles.length - 1];
      if (prevCycle) {
        openCycleStory(prevCycle.id, prevCycle.items.length - 1);
      } else {
        closeCycleStory();
      }
    }
  };

  const handleNextSlideRef = useRef(handleNextSlide);
  useEffect(() => {
    handleNextSlideRef.current = handleNextSlide;
  });

  // Auto-progress timer — only used for non-video slides
  useEffect(() => {
    if (!activeCycleId || !currentItem || isPaused || isViewersSheetOpen || isMoreMenuOpen) {
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
      return;
    }

    // For video slides, progress is driven by the video element's timeupdate
    if (currentItem.mediaType === 'video') return;

    const stepMs = 50;
    const increment = (stepMs / STORY_DURATION) * 100;

    progressIntervalRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) return 100;
        return Math.min(100, prev + increment);
      });
    }, stepMs);

    return () => {
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    };
  }, [activeCycleId, activeStoryIndex, isPaused, isViewersSheetOpen, isMoreMenuOpen, currentItem]);

  // When non-video slide progress reaches 100%, advance
  useEffect(() => {
    if (currentItem?.mediaType !== 'video' && progress >= 100) {
      setProgress(0);
      handleNextSlideRef.current();
    }
  }, [progress, currentItem]);

  // Video-driven progress: sync from the <video> element and enforce 60-second hard cap
  const handleVideoTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    const effectiveDuration = Math.min(v.duration, MAX_CYCLE_DURATION_SECONDS);
    if (shouldStopCyclePlayback(v.currentTime, effectiveDuration)) {
      v.pause();
      if (storyAudioRef.current) {
        storyAudioRef.current.pause();
      }
      setIsStoryAudioPlaying(false);
      setProgress(100);
      handleNextSlideRef.current();
      return;
    }
    setProgress(Math.min(100, (v.currentTime / effectiveDuration) * 100));
  }, []);

  const handleVideoEnded = useCallback(() => {
    if (storyAudioRef.current) {
      storyAudioRef.current.pause();
    }
    setIsStoryAudioPlaying(false);
    setProgress(100);
    handleNextSlideRef.current();
  }, []);

  // Play / pause the video when isPaused changes
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isPaused) {
      v.pause();
    } else {
      v.play().catch(() => {
        // Autoplay blocked — try muted
        v.muted = true;
        setIsMuted(true);
        setShowUnmuteHint(true);
        v.play().catch(() => {});
      });
    }
  }, [isPaused, currentItem]);

  // When slide changes, reset video and attempt unmuted play
  useEffect(() => {
    setProgress(0);
    setShowUnmuteHint(false);
    const v = videoRef.current;
    if (!v) return;
    if (currentItem?.mediaType === 'video') {
      v.currentTime = 0;
      v.muted = resolveVideoAudioPriority({ hasAddedMusic: Boolean(attachedAudio), userMuted: isMuted }).videoMuted;
      if (!isPaused) {
        v.play().catch(() => {
          v.muted = true;
          setIsMuted(true);
          setShowUnmuteHint(true);
          v.play().catch(() => {});
        });
      }
    }
  }, [activeStoryIndex, activeCycleId]);

  // Record viewed state immediately when viewing another user's active Cycle slide
  useEffect(() => {
    if (!activeCycleId || !currentItem?.id || isMyCycle) return;
    markCycleItemViewedLocal(currentUser?.id, currentItem.id);
  }, [activeCycleId, currentItem?.id, isMyCycle, currentUser?.id]);

  // Prevent background scrolling
  useEffect(() => {
    if (activeCycleId) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [activeCycleId]);

  if (!activeCycleId || !activeCycle || items.length === 0 || !currentItem) return null;

  const authorName = isMyCycle
    ? currentUser.username || currentUser.name
    : activeCycle.user?.username || activeCycle.user?.name || activeCycle.name || 'User';

  const authorAvatar = isMyCycle
    ? currentUser.avatar
    : activeCycle.user?.avatar || activeCycle.avatar;
  const authorUser = isMyCycle ? currentUser : activeCycle.user;

  const handleOpenProfile = () => {
    setIsPaused(true);
    const userToOpen = activeCycle.user || {
      id: activeCycle.id,
      name: activeCycle.name || 'Creator',
      username: (activeCycle.name || 'creator').toLowerCase().replace(/\s+/g, '_'),
      avatar: activeCycle.avatar || '',
      userType: 'person' as const,
      bio: activeCycle.description || '',
      location: activeCycle.location || 'Local',
      followersCount: 1450000,
      followingCount: 320,
      postsCount: 524,
      viewsCount: 2840000,
      isFollowing: true,
    };
    closeCycleStory();
    setActiveUserProfile(userToOpen);
  };

  const handleSendComment = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!commentText.trim() || !currentItem) return;
    replyToCycleStory(activeCycle.id, currentItem.id, commentText.trim());
    setCommentText('');
    setIsPaused(false);
  };

  const handleLikeToggle = () => {
    if (!currentItem) return;
    reactToCycleStory(activeCycle.id, currentItem.id, '❤️');

    // Trigger floating heart animation
    const id = Date.now();
    const x = Math.random() * 30 + 55; // 55% to 85% width
    setFloatingHearts((prev) => [...prev, { id, x }]);
    setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((item) => item.id !== id));
    }, 1500);
  };

  const handleShareStory = () => {
    triggerShareToast(`Link to @${authorName}'s story copied!`);
  };

  const realViewers = liveInsights?.viewers ?? currentItem.viewers ?? [];
  const realLikers = liveInsights?.likers ?? [];
  const realReplies = liveInsights?.replies ?? currentItem.replies ?? [];
  const totalViews = liveInsights?.viewsCount ?? currentItem.viewsCount ?? realViewers.length;
  const totalLikes = liveInsights?.likesCount ?? currentItem.likesCount ?? realLikers.length;
  const totalReplies = liveInsights?.repliesCount ?? currentItem.repliesCount ?? realReplies.length;

  return (
    <div
      id="modal-cycle-story-viewer-backdrop"
      className="fixed inset-0 z-50 bg-gradient-to-br from-[#12121a] via-[#0e0f16] to-[#161322] flex items-center justify-center select-none animate-in fade-in duration-200 overflow-hidden"
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeCycleStory();
        if (e.key === 'ArrowRight') handleNextSlide();
        if (e.key === 'ArrowLeft') handlePrevSlide();
        if (e.key === ' ') setIsPaused((p) => !p);
      }}
      tabIndex={0}
    >
      {/* Subtle Ambient Media Backdrop (Desktop / Tablet) */}
      {currentItem.mediaType === 'image' && currentItem.mediaUrl && (
        <img
          src={currentItem.mediaUrl}
          alt=""
          aria-hidden
          className="hidden sm:block absolute inset-0 w-full h-full object-cover opacity-20 blur-3xl scale-110 brightness-50 pointer-events-none select-none"
        />
      )}

      {/* Desktop Subtle Left/Right Navigation Arrows */}
      <button
        type="button"
        onClick={handlePrevSlide}
        aria-label="Previous story"
        className="hidden sm:flex fixed left-4 lg:left-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 backdrop-blur-md items-center justify-center text-white/85 hover:text-white cursor-pointer z-40 transition-all border border-white/15"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={handleNextSlide}
        aria-label="Next story"
        className="hidden sm:flex fixed right-4 lg:right-8 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 backdrop-blur-md items-center justify-center text-white/85 hover:text-white cursor-pointer z-40 transition-all border border-white/15"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Main Story Viewport — Edge-to-edge on Mobile (100vw x 100dvh), Centered Stage on Tablet/Desktop */}
      <div
        id="cycle-story-viewer-card"
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current === null) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
          const deltaX = endX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (Math.abs(deltaX) > 48) {
            if (deltaX < 0) handleNextSlide();
            else handlePrevSlide();
          }
        }}
        className="w-[100vw] h-[100dvh] sm:h-[94dvh] sm:max-h-[920px] sm:w-[min(92vw,520px)] md:w-[min(86vw,560px)] lg:w-[min(62vw,600px)] sm:rounded-3xl relative overflow-hidden bg-gradient-to-b from-[#171720] via-[#121219] to-[#171720] text-white shadow-2xl flex flex-col justify-between"
      >
        {/* 1. TOP SEGMENTED PROGRESS BARS */}
        <div className="absolute top-0 left-0 right-0 z-30 px-3 pt-3 flex items-center gap-1.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
          {items.map((item, idx) => {
            let widthPercent = 0;
            if (idx < activeStoryIndex) widthPercent = 100;
            else if (idx === activeStoryIndex) widthPercent = progress;

            return (
              <div
                key={item.id}
                className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden cursor-pointer backdrop-blur-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveStoryIndex(idx);
                }}
              >
                <div
                  className="h-full bg-white rounded-full transition-all duration-75"
                  style={{ width: `${widthPercent}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* 2. TOP HEADER (Avatar, Username, Time, Pause/Play, 3-Dots) */}
        <div className="absolute top-6 left-0 right-0 z-30 px-4 py-2 flex items-center justify-between bg-gradient-to-b from-black/70 via-black/30 to-transparent">
          {/* User Profile & Info */}
          <div
            id="btn-cycle-story-author-header"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenProfile();
            }}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
          >
            <div className="relative p-[1.5px] rounded-full border border-white/60 group-hover:border-white transition-colors shrink-0">
              <Avatar
                src={authorAvatar}
                alt={authorName}
                size="sm"
                className="w-9 h-9"
              />
            </div>
            <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-1.5">
                <UserIdentity
                  user={authorUser}
                  prefixUsername
                  className="font-bold text-sm text-white truncate drop-shadow-sm group-hover:underline"
                  badgeSize="xs"
                />
              </div>
              <span className="text-[11px] text-white/65 font-medium drop-shadow-xs">
                {formatTime(currentItem.createdAt)}
              </span>
            </div>
          </div>

          {/* Right Header Controls: Pause/Play & 3-Dots Menu */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Pause/Play Toggle Button */}
            <button
              id="btn-cycle-story-play-pause"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const nextPaused = !isPaused;
                setIsPaused(nextPaused);
                if (nextPaused) {
                  if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
                  if (storyAudioRef.current && !storyAudioRef.current.paused) storyAudioRef.current.pause();
                  setIsStoryAudioPlaying(false);
                } else {
                  if (videoRef.current && videoRef.current.paused) {
                    void videoRef.current.play().catch(() => {});
                  }
                  if (attachedAudio?.audioUrl && storyAudioRef.current && !isMuted) {
                    storyAudioRef.current.muted = false;
                    void storyAudioRef.current.play().then(
                      () => setIsStoryAudioPlaying(true),
                      () => setIsStoryAudioPlaying(false),
                    );
                  }
                }
              }}
              aria-label={isPaused ? 'Resume story' : 'Pause story'}
              className="w-8 h-8 rounded-full bg-black/55 hover:bg-[#5E43F3] active:scale-95 backdrop-blur-xs flex items-center justify-center text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
              title={isPaused ? 'Resume' : 'Pause'}
            >
              {isPaused ? (
                <Play className="w-4 h-4 fill-white text-white translate-x-[1px]" />
              ) : (
                <Pause className="w-4 h-4 fill-white text-white" />
              )}
            </button>

            {/* Mute/Unmute Button for Videos & Audio Cycles */}
            {(currentItem.mediaType === 'video' || Boolean(attachedAudio?.audioUrl)) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = !isMuted;
                  setIsMuted(next);
                  setShowUnmuteHint(false);
                  const priority = resolveVideoAudioPriority({
                    hasAddedMusic: Boolean(attachedAudio?.audioUrl),
                    userMuted: next,
                  });
                  if (videoRef.current) {
                    videoRef.current.muted = priority.videoMuted;
                    if (!priority.videoMuted) videoRef.current.volume = 1;
                  }
                  if (storyAudioRef.current && attachedAudio?.audioUrl) {
                    storyAudioRef.current.muted = !priority.playAddedMusic;
                    if (priority.playAddedMusic && !isPaused) {
                      void storyAudioRef.current.play().then(
                        () => setIsStoryAudioPlaying(true),
                        () => setIsStoryAudioPlaying(false),
                      );
                    } else {
                      storyAudioRef.current.pause();
                      setIsStoryAudioPlaying(false);
                    }
                  }
                }}
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                className="w-8 h-8 rounded-full bg-black/55 hover:bg-[#5E43F3] active:scale-95 backdrop-blur-xs flex items-center justify-center text-white cursor-pointer transition-colors mr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                title={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted ? <VolumeX className="w-4 h-4 text-white" /> : <Volume2 className="w-4 h-4 text-white" />}
              </button>
            )}

            {/* 3-Dots Menu Button */}
            <button
              id="btn-cycle-story-more-menu"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsPaused(true);
                setIsMoreMenuOpen(true);
              }}
              aria-label="Story options"
              className="w-8 h-8 rounded-full bg-black/55 hover:bg-[#5E43F3] active:scale-95 backdrop-blur-xs flex items-center justify-center text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
              title="Options"
            >
              <MoreHorizontal className="w-4 h-4 text-white" />
            </button>

            {/* Mobile Inline Close Button (prevents overlap with header controls) */}
            <button
              id="btn-close-cycle-story-mobile"
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeCycleStory();
              }}
              aria-label="Close story"
              className="flex w-8 h-8 rounded-full bg-black/55 hover:bg-[#5E43F3] active:scale-95 backdrop-blur-xs items-center justify-center text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
              title="Close Story (Esc)"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>
        </div>

        {/* 3. TAP NAVIGATION HOTSPOTS (Left: Prev, Center: Hold Pause, Right: Next) */}
        <div
          className="absolute inset-0 z-20 flex"
          onMouseDown={() => setIsPaused(true)}
          onMouseUp={() => setIsPaused(false)}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {/* Left tap zone */}
          <div
            className="w-1/3 h-full cursor-pointer"
            onClick={(e) => {
              if (Date.now() - lastSwipeTime.current < 300) return;
              e.stopPropagation();
              handlePrevSlide();
            }}
          />
          {/* Middle zone */}
          <div className="w-1/3 h-full cursor-pointer" />
          {/* Right tap zone */}
          <div
            className="w-1/3 h-full cursor-pointer"
            onClick={(e) => {
              if (Date.now() - lastSwipeTime.current < 300) return;
              e.stopPropagation();
              handleNextSlide();
            }}
          />
        </div>

        {/* Floating Heart Burst Layer */}
        {floatingHearts.map((fh) => (
          <div
            key={fh.id}
            className="absolute bottom-20 z-40 text-2xl sm:text-3xl pointer-events-none animate-bounce"
            style={{
              left: `${fh.x}%`,
              animation: 'floatUp 1.3s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
            }}
          >
            ❤️
          </div>
        ))}

        {/* 4. STORY CONTENT CANVAS */}
        <div className="flex-1 w-full h-full flex items-center justify-center overflow-hidden relative bg-gradient-to-b from-[#171720] via-[#121219] to-[#171720]">
          {/* Shared Audio Controller & Visualizer for BOTH Image-with-Audio and Video-with-Audio */}
          {attachedAudio && (
            <>
              <audio
                ref={storyAudioRef}
                preload="auto"
                className="hidden"
                onPlay={() => setIsStoryAudioPlaying(true)}
                onPause={() => setIsStoryAudioPlaying(false)}
                onEnded={() => setIsStoryAudioPlaying(false)}
                onTimeUpdate={(e) => {
                  const maxClip = clampCycleMusicDuration(attachedAudio.clipDurationSeconds || 30);
                  const endAt = attachedAudio.startSeconds + maxClip;
                  if (e.currentTarget.currentTime >= endAt) {
                    e.currentTarget.pause();
                    e.currentTarget.currentTime = attachedAudio.startSeconds;
                    setIsStoryAudioPlaying(false);
                  }
                }}
              />
              <div
                style={{
                  left: `${Math.max(12, Math.min(88, attachedAudio.visualizerX * 100))}%`,
                  top: `${Math.max(12, Math.min(85, attachedAudio.visualizerY * 100))}%`,
                  transform: `translate(-50%, -50%) scale(${attachedAudio.visualizerScale})`,
                }}
                className="absolute z-30 pointer-events-none"
              >
                <AnimatedAudioVisualizer
                  styleType={attachedAudio.visualizerStyle}
                  isPlaying={isStoryAudioPlaying && !isPaused}
                  showVisualizer={attachedAudio.showVisualizer}
                  showSoundInfo={attachedAudio.showSoundInfo}
                  title={attachedAudio.title}
                  artist={attachedAudio.artist}
                />
              </div>
            </>
          )}
          {/* Live Animated GIF/WebP Sticker Overlays */}
          {Array.isArray((currentItem as any)?.creativeElements) &&
            (currentItem as any).creativeElements
              .filter((el: any) => el?.kind === 'animated_sticker' && typeof el?.imageUrl === 'string')
              .map((st: any, idx: number) => (
                <div
                  key={st.id || `anim-sticker-${idx}`}
                  style={{
                    left: `${Math.max(5, Math.min(95, Number(st.x ?? 0.5) * 100))}%`,
                    top: `${Math.max(5, Math.min(95, Number(st.y ?? 0.5) * 100))}%`,
                    transform: `translate(-50%, -50%) rotate(${Number(st.rotation ?? 0)}deg) scale(${Number(st.scale ?? 1)})`,
                  }}
                  className="absolute z-30 pointer-events-none select-none"
                >
                  <img
                    src={st.imageUrl}
                    alt="Animated sticker"
                    draggable={false}
                    className="w-24 h-24 object-contain"
                  />
                </div>
              ))}
          {currentItem.mediaType === 'image' && currentItem.mediaUrl ? (
            <div className="w-full h-full relative flex items-center justify-center overflow-hidden">
              {/* Blurred, darkened ambient fill of the current photo */}
              <img
                src={currentItem.mediaUrl}
                alt=""
                aria-hidden
                className="absolute inset-0 w-full h-full object-cover opacity-50 blur-3xl scale-110 brightness-75 pointer-events-none select-none"
              />
              {/* Main crisp photo preserving original aspect ratio */}
              <img
                src={currentItem.mediaUrl}
                alt="Cycle Story"
                className="relative z-10 w-full h-full object-contain select-none drop-shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
                onLoad={() => setReadyMediaKey(mediaKey)}
                onError={() => setReadyMediaKey(mediaKey)}
              />
              <div className="absolute inset-x-0 bottom-0 z-10 h-36 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none" />
              {currentItem.caption && (
                <div className="absolute bottom-16 left-4 right-4 z-20 pointer-events-none text-center">
                  <p className="text-base font-semibold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)] leading-snug whitespace-pre-wrap">
                    {currentItem.caption}
                  </p>
                </div>
              )}
            </div>
          ) : currentItem.mediaType === 'video' && currentItem.mediaUrl ? (
            <div className="w-full h-full relative flex items-center justify-center overflow-hidden">
              {/* Blurred, darkened ambient video fill */}
              <video
                src={currentItem.mediaUrl}
                className="absolute inset-0 w-full h-full object-cover opacity-45 blur-3xl scale-110 brightness-75 pointer-events-none"
                muted
                loop
                playsInline
                aria-hidden
              />
              {/* Main playable video preserving original aspect ratio */}
              <video
                ref={videoRef}
                key={currentItem.id + '-' + currentItem.mediaUrl}
                src={currentItem.mediaUrl}
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
                playsInline
                muted={resolveVideoAudioPriority({ hasAddedMusic: Boolean(attachedAudio), userMuted: isMuted }).videoMuted}
                onPlay={() => {
                  if (attachedAudio && storyAudioRef.current && storyAudioRef.current.paused && !isMuted && !isPaused) {
                    void storyAudioRef.current.play().then(
                      () => setIsStoryAudioPlaying(true),
                      () => setIsStoryAudioPlaying(false),
                    );
                  }
                }}
                onPause={() => {
                  if (storyAudioRef.current && !storyAudioRef.current.paused) {
                    storyAudioRef.current.pause();
                  }
                  setIsStoryAudioPlaying(false);
                }}
                onSeeked={(e) => {
                  if (attachedAudio && storyAudioRef.current) {
                    storyAudioRef.current.currentTime = (attachedAudio.startSeconds || 0) + e.currentTarget.currentTime;
                  }
                }}
                onLoadStart={() => setReadyMediaKey(null)}
                onLoadedData={() => setReadyMediaKey(mediaKey)}
                onCanPlay={() => setReadyMediaKey(mediaKey)}
                onWaiting={() => setReadyMediaKey(null)}
                onTimeUpdate={handleVideoTimeUpdate}
                onEnded={handleVideoEnded}
                onError={() => setReadyMediaKey(mediaKey)}
              />
              {/* Unmute hint */}
              {showUnmuteHint && (
                <button
                  type="button"
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.muted = false;
                      videoRef.current.volume = 1;
                    }
                    setIsMuted(false);
                    setShowUnmuteHint(false);
                  }}
                  className="absolute top-20 right-4 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-xs font-semibold"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  Tap to unmute
                </button>
              )}
              <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />
              {currentItem.caption && (
                <div className="absolute bottom-16 left-4 right-4 z-20 pointer-events-none text-center">
                  <p className="text-base font-semibold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)] leading-snug whitespace-pre-wrap">
                    {currentItem.caption}
                  </p>
                </div>
              )}
            </div>
          ) : (
            /* Plain text / gradient status canvas */
            <div
              className={`w-full h-full flex flex-col items-center justify-center p-8 text-center relative overflow-hidden ${
                currentItem.backgroundColor?.startsWith('from-')
                  ? `bg-gradient-to-br ${currentItem.backgroundColor}`
                  : 'bg-gradient-to-b from-[#002244] via-[#051E3D] to-[#0A192F]'
              }`}
            >
              {/* Ambient decorative rings */}
              <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-white/5 blur-3xl pointer-events-none" />
              <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-white/5 blur-3xl pointer-events-none" />

              {currentItem.text && (
                <p className="relative z-10 text-3xl sm:text-4xl font-bold text-white leading-relaxed drop-shadow-md whitespace-pre-wrap w-full">
                  {currentItem.text}
                </p>
              )}
            </div>
          )}
          {isMediaLoading && (
            <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none" role="status" aria-label="Loading status">
              <span className="h-9 w-9 rounded-full border-2 border-white/25 border-t-[#5E43F3] animate-spin" />
            </div>
          )}
        </div>

        {/* 5. BOTTOM INTERACTION BAR */}
        <div className="relative z-30 p-4 pb-6 bg-gradient-to-t from-black/95 via-black/70 to-transparent flex flex-col gap-2">
          {isMyCycle ? (
            /* ============================================================
               OWNER'S VIEW (Screenshot 1: Eye, Heart, Comment Count Pill)
               ============================================================ */
            <div className="flex items-center justify-between">
              {/* Interactive Stats Pill */}
              <button
                id="btn-owner-story-stats-pill"
                type="button"
                onClick={() => {
                  setIsPaused(true);
                  setIsViewersSheetOpen(true);
                }}
                className="flex items-center gap-4 bg-black/55 hover:bg-black/75 active:scale-98 backdrop-blur-md rounded-full px-4 py-2 border border-white/20 text-white text-xs font-semibold cursor-pointer transition-all shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                title="View story insights & viewers"
              >
                {/* 👁 Viewers */}
                <div className="flex items-center gap-1.5 hover:text-[#5E43F3] transition-colors">
                  <Eye className="w-4 h-4 text-white/90" />
                  <span>{totalViews}</span>
                </div>

                <div className="w-[1px] h-3 bg-white/25" />

                {/* 🤍 Likes */}
                <div className="flex items-center gap-1.5 hover:text-[#5E43F3] transition-colors">
                  <Heart className="w-4 h-4 text-white/90" />
                  <span>{totalLikes}</span>
                </div>

                <div className="w-[1px] h-3 bg-white/25" />

                {/* 💬 Replies */}
                <div className="flex items-center gap-1.5 hover:text-[#5E43F3] transition-colors">
                  <MessageCircle className="w-4 h-4 text-white/90" />
                  <span>{totalReplies}</span>
                </div>
              </button>

              {/* Quick "Add Status" action */}
              <button
                id="btn-owner-add-cycle-status"
                type="button"
                onClick={() => {
                  closeCycleStory();
                  setIsCreateCycleOpen(true);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-black/55 hover:bg-[#5E43F3] active:scale-95 text-white text-xs font-bold border border-white/20 backdrop-blur-md transition-all cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Add</span>
              </button>
            </div>
          ) : (
            /* ============================================================
               VIEWER'S VIEW (Screenshot 2: Comment Input, Heart, Message)
               ============================================================ */
            <div className="space-y-2">
              {/* Quick Reaction Emojis Bar (if emoji toggle open or input active) */}
              {showEmojiPicker && (
                <div className="flex items-center justify-between bg-[#0D0D0D]/95 backdrop-blur-md rounded-full px-4 py-1.5 border border-white/15 animate-in fade-in slide-in-from-bottom-2">
                  {['🔥', '❤️', '😂', '😮', '😢', '👏', '🙌'].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        reactToCycleStory(activeCycle.id, currentItem.id, emoji);
                        setShowEmojiPicker(false);
                      }}
                      className="text-lg hover:scale-130 active:scale-95 transition-transform cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2.5">
                {/* Rounded Comment Input Pill */}
                <form
                  onSubmit={handleSendComment}
                  className="flex-1 flex items-center bg-black/55 hover:bg-black/65 focus-within:bg-black/75 border border-white/25 focus-within:border-[#5E43F3] rounded-full px-4 py-2.5 backdrop-blur-md transition-all shadow-inner"
                >
                  <input
                    ref={commentInputRef}
                    id="input-cycle-story-comment"
                    aria-label="Comment on this story"
                    type="text"
                    value={commentText}
                    onFocus={() => {
                      setIsPaused(true);
                      setShowEmojiPicker(true);
                    }}
                    onBlur={() => {
                      if (!commentText.trim()) {
                        setIsPaused(false);
                      }
                    }}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Comment on this story..."
                    className="w-full bg-transparent text-xs sm:text-sm text-white placeholder:text-white/65 focus:outline-none"
                  />

                  {commentText.trim() ? (
                    <button
                      type="submit"
                      className="ml-2 w-7 h-7 rounded-full bg-[#5E43F3] hover:bg-[#4E34E0] active:scale-90 flex items-center justify-center text-white transition-all shrink-0 cursor-pointer shadow-xs"
                      title="Send Comment"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker((p) => !p)}
                      className="ml-1 text-white/70 hover:text-[#5E43F3] transition-colors cursor-pointer shrink-0"
                    >
                      <Smile className="w-4 h-4" />
                    </button>
                  )}
                </form>

                {/* Heart Reaction Button */}
                <button
                  id="btn-cycle-story-heart-like"
                  type="button"
                  onClick={handleLikeToggle}
                  className="p-2 text-white hover:text-blue-500 active:scale-125 transition-transform cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full"
                  title={currentItem.isLiked ? 'Unlike' : 'Like'}
                >
                  <Heart
                    className={`w-6 h-6 transition-colors ${
                      currentItem.isLiked
                        ? 'fill-blue-500 text-blue-500 scale-110 drop-shadow-[0_0_8px_rgba(59,130,246,0.6)]'
                        : 'text-white'
                    }`}
                  />
                </button>

                {/* Message / Comment Icon Button */}
                <button
                  id="btn-cycle-story-message-icon"
                  type="button"
                  onClick={() => {
                    commentInputRef.current?.focus();
                    setShowEmojiPicker(true);
                  }}
                  className="p-2 text-white hover:text-[#5E43F3] active:scale-95 transition-transform cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3] rounded-full"
                  title="Reply to story"
                >
                  <MessageCircle className="w-6 h-6 text-white" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 6. THREE-DOTS OPTIONS SHEET */}
        {isMoreMenuOpen && (
          <div
            id="cycle-story-more-menu-backdrop"
            onClick={() => {
              setIsMoreMenuOpen(false);
              setIsPaused(false);
            }}
            className="absolute inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end animate-in fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-[#0D0D0D] text-white border-t border-white/10 rounded-t-3xl p-5 flex flex-col gap-2 animate-in slide-in-from-bottom max-w-md mx-auto"
            >
              {isMyCycle ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsPaused(false);
                      deleteCycleStoryItem(currentItem.id);
                      if (items.length <= 1) closeCycleStory();
                      else handleNextSlide();
                    }}
                    className="w-full py-3 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-rose-400 text-sm font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                  >
                    <Trash2 className="w-5 h-5" />
                    <span>Delete This Status</span>
                  </button>
                </>
              ) : (
                <>
                  {/* User Profile Summary */}
                  <div
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      handleOpenProfile();
                    }}
                    className="flex items-center gap-3 pb-3 border-b border-white/10 cursor-pointer hover:opacity-90"
                  >
                    <Avatar src={authorAvatar} alt={authorName} size="md" />
                    <div className="min-w-0 flex-1">
                      <UserIdentity user={authorUser} className="text-sm font-bold text-white" badgeSize="xs" />
                      <p className="text-xs text-white/65 truncate">@{authorName}</p>
                    </div>
                    <span className="text-xs font-bold text-[#5E43F3] bg-[#5E43F3]/20 px-2.5 py-1 rounded-full">
                      Profile
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      handleOpenProfile();
                    }}
                    className="w-full py-3 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-white text-sm font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                  >
                    <UserIcon className="w-5 h-5 text-[#5E43F3]" />
                    <span>View @{authorName}&apos;s Profile</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsPaused(false);
                      handleShareStory();
                    }}
                    className="w-full py-3 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-white text-sm font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                  >
                    <Share2 className="w-5 h-5 text-[#5E43F3]" />
                    <span>Share Story</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsPaused(false);
                      triggerShareToast(`Muted updates from @${authorName}`);
                    }}
                    className="w-full py-3 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-white/65 hover:text-white text-sm font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                  >
                    <VolumeX className="w-5 h-5 text-[#5E43F3]" />
                    <span>Mute Updates</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsPaused(false);
                      triggerShareToast('Story reported to moderators');
                    }}
                    className="w-full py-3 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-rose-400 text-sm font-semibold transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                  >
                    <Flag className="w-5 h-5" />
                    <span>Report Story</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  setIsPaused(false);
                }}
                className="w-full py-2.5 mt-2 rounded-xl bg-white/10 hover:bg-[#5E43F3] text-white text-xs font-bold transition-colors cursor-pointer text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* 7. OWNER VIEW: SLIDE-UP ACTIVITY & VIEWERS SHEET */}
        {isViewersSheetOpen && (
          <div
            id="story-viewers-sheet-backdrop"
            onClick={() => {
              setIsViewersSheetOpen(false);
              setIsPaused(false);
            }}
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-xs flex items-end animate-in fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-[#0D0D0D] text-white border-t border-white/10 rounded-t-3xl p-5 max-h-[70%] flex flex-col animate-in slide-in-from-bottom max-w-md mx-auto"
            >
              {/* Sheet Header with Navigation Tabs */}
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveSheetTab('viewers')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      activeSheetTab === 'viewers'
                        ? 'bg-[#5E43F3] text-white'
                        : 'bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Views ({totalViews})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSheetTab('likes')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      activeSheetTab === 'likes'
                        ? 'bg-[#5E43F3] text-white'
                        : 'bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    <span>Likes ({totalLikes})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSheetTab('replies')}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      activeSheetTab === 'replies'
                        ? 'bg-[#5E43F3] text-white'
                        : 'bg-white/5 text-white/65 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Replies ({totalReplies})</span>
                  </button>
                </div>

                <button
                  onClick={() => {
                    setIsViewersSheetOpen(false);
                    setIsPaused(false);
                  }}
                  aria-label="Close activity sheet"
                  className="p-1 rounded-full text-white/65 hover:text-white hover:bg-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Tab 1: Viewers List (Real DB records) */}
              {activeSheetTab === 'viewers' && (
                <div className="flex-1 overflow-y-auto divide-y divide-white/10 py-2 min-h-[160px]">
                  {realViewers.length > 0 ? (
                    realViewers.map((viewer: any) => (
                      <div
                        key={viewer.id}
                        onClick={() => {
                          setIsViewersSheetOpen(false);
                          closeCycleStory();
                          setActiveUserProfile({
                            id: viewer.id,
                            name: viewer.name,
                            username: viewer.username || viewer.name.toLowerCase().replace(/\s+/g, '_'),
                            avatar: viewer.avatar,
                            userType: 'person',
                            isVerified: viewer.isVerified,
                            verificationTier: viewer.verificationTier,
                            verificationStatus: viewer.verificationStatus,
                            verificationExpiresAt: viewer.verificationExpiresAt,
                            bio: '',
                            location: '',
                            followersCount: 0,
                            followingCount: 0,
                          });
                        }}
                        className="py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-white/5 px-2 rounded-xl transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar src={viewer?.avatar} alt={viewer?.name || 'Viewer'} size="sm" />
                          <div>
                            <p className="text-xs font-bold text-white leading-tight">
                              <UserIdentity user={viewer} className="text-xs font-bold text-white" badgeSize="xs" />
                            </p>
                            <p className="text-[10px] text-white/65">
                              @{viewer?.username || 'user'}{viewer?.viewedAt ? ` · ${viewer.viewedAt}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] px-2.5 py-1 rounded-full bg-white/5 text-white/65 font-medium">
                          Profile
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-xs text-white/65">
                      <Eye className="w-6 h-6 mx-auto mb-2 text-[#5E43F3]" />
                      No viewers yet. People who view your status will appear here!
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Likes List (Real DB records) */}
              {activeSheetTab === 'likes' && (
                <div className="flex-1 overflow-y-auto divide-y divide-white/10 py-2 min-h-[160px]">
                  {realLikers.length > 0 ? (
                    realLikers.map((liker: any) => (
                      <div
                        key={`like_${liker.id}`}
                        className="py-2.5 flex items-center justify-between text-left px-2 rounded-xl hover:bg-white/5 transition-colors"
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar src={liker?.avatar} alt={liker?.name || 'Liker'} size="sm" />
                          <div>
                            <p className="text-xs font-bold text-white leading-tight">
                              <UserIdentity user={liker} className="text-xs font-bold text-white" badgeSize="xs" />
                            </p>
                            <p className="text-[10px] text-white/65">
                              @{liker?.username || 'user'}{liker?.likedAt ? ` · ${liker.likedAt}` : ''}
                            </p>
                          </div>
                        </div>
                        <Heart className="w-4 h-4 fill-[#5E43F3] text-[#5E43F3]" />
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-xs text-white/65">
                      <Heart className="w-6 h-6 mx-auto mb-2 text-[#5E43F3]" />
                      No likes yet on this status.
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Replies List (Real DB records) */}
              {activeSheetTab === 'replies' && (
                <div className="flex-1 overflow-y-auto divide-y divide-white/10 py-2 min-h-[160px]">
                  {realReplies.length > 0 ? (
                    realReplies.map((reply: any) => (
                      <div
                        key={reply.id}
                        className="py-3 flex flex-col gap-1.5 px-2 rounded-xl bg-white/5 mb-2 border border-white/10"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Avatar src={reply.avatar || reply.user?.avatar} alt={reply.name || reply.user?.name || 'User'} size="xs" />
                            <span className="text-xs font-bold text-white">
                              <UserIdentity user={reply.user || reply} className="text-xs font-bold text-white" badgeSize="xs" />
                            </span>
                          </div>
                          <span className="text-[10px] text-white/65">{reply.createdAt}</span>
                        </div>
                        <p className="text-xs text-white/80 pl-7 leading-relaxed">
                          {reply.text}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-xs text-white/65">
                      <MessageCircle className="w-6 h-6 mx-auto mb-2 text-[#5E43F3]" />
                      No comments or replies on this status yet.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
