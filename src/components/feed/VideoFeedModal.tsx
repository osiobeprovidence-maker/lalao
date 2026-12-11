import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../convex/_generated/api';
import { useLalao } from '../../context/LalaoContext';
import { useBackendQuery } from '../../hooks/useSupabaseBackend';
import {
  X,
  ArrowBigUp,
  ArrowBigDown,
  MessageCircle,
  Repeat,
  Bookmark,
  Share,
  Volume2,
  VolumeX,
  MoreHorizontal,
  Music,
  Disc,
  ChevronUp,
  ChevronDown,
  Loader2,
} from 'lucide-react';
import { VideoPlayer } from './VideoPlayer';
import { Post } from '../../types';
import { VerificationBadge } from '../common/VerificationBadge';
import { getPublicIdentityLabel } from '../common/UserIdentity';

type VideoFeedPost = Pick<
  Post,
  | 'id'
  | 'author'
  | 'text'
  | 'mediaUrl'
  | 'mediaType'
  | 'likesCount'
  | 'commentsCount'
  | 'repostsCount'
  | 'isLiked'
  | 'isReposted'
  | 'soundId'
  | 'soundTitle'
  | 'soundAuthorName'
  | 'soundAudioUrl'
  | 'soundStartOffset'
  | 'soundVolume'
  | 'originalAudioVolume'
> & {
  muxPlaybackId?: string;
  mediaStatus?: Post['mediaStatus'];
};

type ScrollSnapshot = {
  main: HTMLElement | null;
  mainTop: number;
  mainOverflow: string;
  windowY: number;
  bodyOverflow: string;
  htmlOverflow: string;
};

export const VideoFeedModal: React.FC = () => {
  const {
    activeVideoFeedPostId,
    setActiveVideoFeedPostId,
    posts,
  } = useLalao();

  const [isMuted, setIsMuted] = useState(true);
  const isOpen = Boolean(activeVideoFeedPostId);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const didInitialScrollRef = useRef(false);

  const discoveryResult = useBackendQuery<any>(
    api.social.listVideoPosts,
    'app-social',
    'listVideoPosts',
    isOpen ? { limit: 200 } : 'skip',
    { unauthenticatedFallback: { posts: [], nextCursor: null } },
  );

  const videoPosts = useMemo(() => {
    const merged = new Map<string, VideoFeedPost>();
    for (const post of posts) {
      if (post.mediaType === 'video' || post.muxPlaybackId) merged.set(post.id, post);
    }
    for (const post of discoveryResult?.posts ?? []) {
      if (merged.has(post.id)) continue;
      merged.set(post.id, {
        id: post.id,
        author: post.author,
        text: post.text || '',
        mediaUrl: post.mediaUrl,
        mediaType: post.mediaType,
        muxPlaybackId: post.muxPlaybackId,
        mediaStatus: post.mediaStatus,
        likesCount: post.likesCount || 0,
        commentsCount: post.commentsCount || 0,
        repostsCount: post.repostsCount || 0,
        isLiked: post.isLiked || false,
        isReposted: post.isReposted || false,
        soundId: post.soundId,
        soundTitle: post.soundTitle,
        soundAuthorName: post.soundAuthorName,
        soundAudioUrl: post.soundAudioUrl,
        soundStartOffset: post.soundStartOffset,
        soundVolume: post.soundVolume,
        originalAudioVolume: post.originalAudioVolume,
      });
    }
    return Array.from(merged.values());
  }, [posts, discoveryResult?.posts]);

  // Lock background page scroll (html, body, and main) while the fixed viewer is open
  useEffect(() => {
    if (!isOpen) {
      didInitialScrollRef.current = false;
      return;
    }

    const main = document.querySelector('main');
    const snapshot: ScrollSnapshot = {
      main,
      mainTop: main?.scrollTop ?? 0,
      mainOverflow: main?.style.overflow ?? '',
      windowY: window.scrollY,
      bodyOverflow: document.body.style.overflow,
      htmlOverflow: document.documentElement.style.overflow,
    };
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (main) main.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = snapshot.htmlOverflow;
      document.body.style.overflow = snapshot.bodyOverflow;
      if (snapshot.main) {
        snapshot.main.style.overflow = snapshot.mainOverflow;
        snapshot.main.scrollTop = snapshot.mainTop;
      }
      window.scrollTo({ top: snapshot.windowY, behavior: 'instant' });
    };
  }, [isOpen]);

  // Jump immediately to the selected video when the modal first opens
  useEffect(() => {
    if (!isOpen || !activeVideoFeedPostId || didInitialScrollRef.current) return;
    const slide = slideRefs.current.get(activeVideoFeedPostId);
    if (slide) {
      slide.scrollIntoView({ behavior: 'instant', block: 'start' });
      didInitialScrollRef.current = true;
    }
  }, [isOpen, activeVideoFeedPostId, videoPosts.length]);

  // Track the active snapped video inside the viewer's scroll container
  useEffect(() => {
    if (!isOpen || !scrollContainerRef.current || videoPosts.length === 0) return;
    const root = scrollContainerRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestId: string | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestId = entry.target.getAttribute('data-video-post-id');
          }
        }
        if (bestId && bestRatio >= 0.6) {
          setActiveVideoFeedPostId(bestId);
        }
      },
      { root, threshold: [0.6, 0.85] },
    );

    for (const el of slideRefs.current.values()) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [isOpen, videoPosts, setActiveVideoFeedPostId]);

  const activeIndex = videoPosts.findIndex((post) => post.id === activeVideoFeedPostId);

  const scrollToOffset = (offset: -1 | 1) => {
    const target = videoPosts[activeIndex + offset];
    if (!target) return;
    const el = slideRefs.current.get(target.id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      setActiveVideoFeedPostId(target.id);
    }
  };

  if (!activeVideoFeedPostId) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col overflow-hidden overscroll-none bg-theme-base text-theme-primary animate-in fade-in duration-200"
      onWheel={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
    >
      <header className="z-[110] flex shrink-0 items-center justify-between border-b border-theme-divider bg-theme-surface/95 px-4 py-3 backdrop-blur-md md:px-6">
        <button
          type="button"
          onClick={() => setActiveVideoFeedPostId(null)}
          className="inline-flex items-center gap-2 rounded-full border border-theme-divider bg-theme-base/70 px-3 py-2 text-sm font-semibold text-theme-primary transition hover:border-[#5E43F3]/70 hover:bg-[#5E43F3]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
          aria-label="Close video viewer"
        >
          <X className="h-5 w-5" />
          <span className="hidden sm:inline">Close</span>
        </button>
        <div className="text-center">
          <p className="text-sm font-bold text-theme-primary">Video</p>
          {activeIndex >= 0 && (
            <p className="text-[11px] text-theme-tertiary">
              {activeIndex + 1} of {videoPosts.length}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => scrollToOffset(-1)}
            disabled={activeIndex <= 0}
            className="hidden sm:inline-flex rounded-full border border-theme-divider bg-theme-base/70 p-2 text-theme-primary transition hover:bg-[#5E43F3]/15 disabled:cursor-not-allowed disabled:opacity-35"
            aria-label="Previous video"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollToOffset(1)}
            disabled={activeIndex < 0 || activeIndex >= videoPosts.length - 1}
            className="hidden sm:inline-flex rounded-full border border-theme-divider bg-theme-base/70 p-2 text-theme-primary transition hover:bg-[#5E43F3]/15 disabled:cursor-not-allowed disabled:opacity-35"
            aria-label="Next video"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="rounded-full border border-theme-divider bg-theme-base/70 p-2 text-theme-primary transition hover:bg-theme-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
            aria-label="More options"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div
        ref={scrollContainerRef}
        data-testid="video-viewer-scroll-area"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain snap-y snap-mandatory"
      >
        {videoPosts.length > 0 ? (
          videoPosts.map((post) => {
            const isActive = post.id === activeVideoFeedPostId;
            return (
              <div
                key={post.id}
                data-video-post-id={post.id}
                ref={(el) => {
                  if (el) slideRefs.current.set(post.id, el);
                  else slideRefs.current.delete(post.id);
                }}
                className="flex h-full min-h-full w-full snap-start snap-always flex-col items-center justify-center px-4 py-4 md:px-8"
              >
                <VideoFeedItem
                  post={post}
                  isActive={isActive}
                  isMuted={isMuted}
                  onToggleMute={() => setIsMuted((muted) => !muted)}
                />
              </div>
            );
          })
        ) : (
          <div className="flex h-full min-h-64 items-center justify-center gap-3 text-sm text-theme-tertiary" role="status">
            <Loader2 className="h-5 w-5 animate-spin text-[#5E43F3]" />
            Loading selected video…
          </div>
        )}
      </div>
    </div>
  );
};

const VideoFeedItem: React.FC<{
  post: VideoFeedPost;
  isActive: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
}> = ({ post, isActive, isMuted, onToggleMute }) => {
  const {
    toggleLikePost,
    toggleSavePost,
    toggleRepostPost,
    setActiveCommentsPostId,
    openSoundDetail,
    triggerShareToast,
  } = useLalao();
  const itemRef = useRef<HTMLElement | null>(null);
  const creatorName = getPublicIdentityLabel(post.author);

  // Auto-play active video and pause inactive videos inside the snap-scroll viewer
  useEffect(() => {
    const videoEl = itemRef.current?.querySelector('video') as HTMLVideoElement | null;
    if (!videoEl) return;
    if (isActive) {
      videoEl.play().catch(() => undefined);
    } else if (!videoEl.paused) {
      videoEl.pause();
    }
  }, [isActive]);

  const handleShare = async () => {
    const videoUrl = post.muxPlaybackId
      ? `https://stream.mux.com/${post.muxPlaybackId}.m3u8`
      : post.mediaUrl || window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Video on Lalao', text: post.text, url: videoUrl });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(videoUrl);
        triggerShareToast('Video link copied to clipboard');
      } else {
        triggerShareToast('Sharing is not available in this browser');
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') triggerShareToast('Could not share this video');
    }
  };

  return (
    <article ref={itemRef} className="flex w-full max-w-[640px] flex-col">
      <div className="relative mx-auto flex max-h-[60dvh] w-full max-w-[min(92vw,640px)] items-center justify-center overflow-hidden rounded-2xl border border-theme-divider bg-black shadow-2xl shadow-black/30">
        <VideoPlayer
          muxPlaybackId={post.muxPlaybackId}
          mediaUrl={post.mediaUrl}
          mediaStatus={post.mediaStatus}
          poster={post.muxPlaybackId ? `https://image.mux.com/${post.muxPlaybackId}/thumbnail.jpg?time=1.5&width=640&fit_mode=preserve` : undefined}
          aspect="auto"
          autoPlay={isActive}
          muted={isMuted}
          hideMuteButton
          className="max-h-[60dvh] w-full object-contain"
        />
        <button
          type="button"
          onClick={onToggleMute}
          className="absolute bottom-3 right-3 z-40 rounded-full border border-white/20 bg-black/65 p-2.5 text-white shadow-lg transition hover:bg-[#5E43F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5E43F3]"
          aria-label={isMuted ? 'Unmute video' : 'Mute video'}
        >
          {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>

      <div className="mt-3 border-t border-theme-divider px-1 pt-3">
        <div className="mb-2 flex min-w-0 items-center gap-3">
          <img
            src={post.author.avatar || 'https://via.placeholder.com/150'}
            alt={creatorName}
            className="h-10 w-10 shrink-0 rounded-full border border-theme-divider object-cover"
          />
          <div className="min-w-0">
            <h2 className="flex items-center gap-1 truncate text-[15px] font-bold leading-tight text-theme-primary">
              {creatorName}
              <VerificationBadge user={post.author} size="xs" />
            </h2>
            <p className="mt-0.5 text-xs text-theme-tertiary">Lalao video</p>
          </div>
        </div>

        {post.text && (
          <p className="mb-2 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-theme-secondary">
            {post.text}
          </p>
        )}

        {(post.soundTitle || post.soundAudioUrl) && (
          <div className="mb-3">
            <button
              type="button"
              onClick={() => {
                if (post.soundId) openSoundDetail?.(post.soundId);
              }}
              disabled={!post.soundId}
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-theme-divider bg-theme-surface px-3 py-1.5 text-xs font-semibold text-theme-primary transition hover:bg-theme-surface-hover disabled:cursor-default"
            >
              <Disc className="h-3.5 w-3.5 shrink-0 text-[#5E43F3]" />
              <span className="truncate">{post.soundTitle || 'Original audio'}</span>
              {post.soundAuthorName && <span className="truncate text-theme-tertiary">· {post.soundAuthorName}</span>}
              {!post.soundTitle && <Music className="h-3.5 w-3.5 shrink-0 text-theme-tertiary" />}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-theme-divider pt-2.5 text-theme-secondary">
          <div className="inline-flex items-center rounded-full border border-theme-divider bg-theme-base/80 px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => toggleLikePost(post.id)}
              aria-label={`${post.isLiked ? 'Remove upvote' : 'Upvote'} video, ${post.likesCount || 0} votes`}
              className={`inline-flex min-h-9 items-center justify-center rounded-full p-1.5 transition ${
                post.isLiked ? 'text-blue-600 bg-blue-600/12' : 'hover:text-blue-600'
              }`}
            >
              <ArrowBigUp className={`h-5 w-5 ${post.isLiked ? 'fill-blue-600' : ''}`} />
            </button>
            <span className={`px-1.5 text-sm font-bold tabular-nums ${post.isLiked ? 'text-blue-600' : ''}`}>
              {post.likesCount || 0}
            </span>
            <button
              type="button"
              onClick={() => { if (post.isLiked) toggleLikePost(post.id); }}
              aria-label="Downvote video"
              className="inline-flex min-h-9 items-center justify-center rounded-full p-1.5 transition hover:text-amber-600"
            >
              <ArrowBigDown className="h-5 w-5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActiveCommentsPostId(post.id)}
            aria-label={`Comments, ${post.commentsCount || 0}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-1 transition hover:text-theme-primary"
          >
            <MessageCircle className="h-5 w-5" />
            <span className="text-sm font-semibold tabular-nums">{post.commentsCount || 0}</span>
          </button>
          <button
            type="button"
            onClick={() => toggleRepostPost(post.id)}
            aria-label={`${post.isReposted ? 'Undo repost' : 'Repost'} video, ${post.repostsCount || 0}`}
            className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-1 transition hover:text-theme-primary ${post.isReposted ? 'text-[#5E43F3]' : ''}`}
          >
            <Repeat className="h-5 w-5" />
            <span className="text-sm font-semibold tabular-nums">{post.repostsCount || 0}</span>
          </button>
          <button
            type="button"
            onClick={() => toggleSavePost?.(post.id)}
            aria-label="Bookmark video"
            className="inline-flex min-h-10 items-center rounded-lg px-1 transition hover:text-[#5E43F3]"
          >
            <Bookmark className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Share video"
            className="inline-flex min-h-10 items-center rounded-lg px-1 transition hover:text-[#5E43F3]"
          >
            <Share className="h-5 w-5" />
          </button>
        </div>
      </div>
    </article>
  );
};
