import React, { useState, useEffect, useRef, useCallback } from 'react';
import MuxPlayer from '@mux/mux-player-react';
import { sanitizeMediaUrl } from '../../lib/mediaUrl';
import {
  Play,
  Pause,
  Loader2,
  AlertCircle,
  RefreshCw,
  Film,
  Volume2,
  VolumeX,
  Rewind,
  FastForward,
  RotateCcw,
  Maximize2,
  Minimize2,
  Settings,
} from 'lucide-react';

/**
 * VideoPlayer – unified component for Mux adaptive streaming and fallback MP4.
 * Handles portrait / landscape / square aspect ratios, viewport‑aware loading,
 * custom controls (play/pause, seek, volume, speed, PiP, fullscreen), and
 * accessibility.
 */
export const VideoPlayer = React.memo(
  function VideoPlayer({
    muxPlaybackId,
    mediaUrl: rawMediaUrl,
    poster,
    mediaStatus = 'ready',
    autoPlay = false,
    loop = false,
    muted = true,
    className = '',
    aspect = 'video', // fallback if we cannot determine
    onRetryProcessing,
    onExpandVideo,
    hideMuteButton,
    onMuteToggle,
    mediaWidth,
    mediaHeight,
  }: {
    muxPlaybackId?: string;
    mediaUrl?: string;
    poster?: string;
    mediaStatus?: 'uploading' | 'processing' | 'ready' | 'failed';
    autoPlay?: boolean;
    loop?: boolean;
    muted?: boolean;
    className?: string;
    aspect?: 'video' | 'square' | 'portrait' | 'auto';
    onRetryProcessing?: () => void;
    onExpandVideo?: () => void;
    hideMuteButton?: boolean;
    onMuteToggle?: (muted: boolean) => void;
    mediaWidth?: number;
    mediaHeight?: number;
  }) {
    const mediaUrl = sanitizeMediaUrl(rawMediaUrl);
    const containerRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<any>(null);

    const [isNearViewport, setIsNearViewport] = useState(false);
    const [isInViewport, setIsInViewport] = useState(false);
    const [isMuted, setIsMuted] = useState(muted);

    useEffect(() => {
      setIsMuted(muted);
      if (playerRef.current) {
        playerRef.current.muted = muted;
      }
    }, [muted]);

    const [isPlaying, setIsPlaying] = useState(false);
    const [hasEnded, setHasEnded] = useState(false);
    const [volume, setVolume] = useState(1);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [controlsVisible, setControlsVisible] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [hasError, setHasError] = useState(false);
    const fallbackAspectRatio =
      aspect === 'square' ? 1 : aspect === 'portrait' ? 9 / 16 : aspect === 'video' ? 16 / 9 : null;
    const [exactAspectRatio, setExactAspectRatio] = useState<number | null>(
      mediaWidth && mediaHeight ? mediaWidth / mediaHeight : fallbackAspectRatio
    );
    const [playbackSpeed, setPlaybackSpeed] = useState(1);
    const [showSpeedMenu, setShowSpeedMenu] = useState(false);
    const [supportsPiP, setSupportsPiP] = useState(false);

    // Determine effective playback id (Mux or fallback)
    let effectivePlaybackId = muxPlaybackId;
    if (!effectivePlaybackId && mediaUrl && mediaUrl.includes('image.mux.com')) {
      const match = mediaUrl.match(/image\.mux\.com\/([^/]+)\/thumbnail/);
      if (match && match[1]) effectivePlaybackId = match[1];
    }

    // Reset transient player state when a recycled feed card receives another source.
    useEffect(() => {
      setIsLoading(true);
      setIsPlaying(false);
      setHasEnded(false);
      setHasError(false);
      setDuration(0);
      setCurrentTime(0);
      setExactAspectRatio(mediaWidth && mediaHeight ? mediaWidth / mediaHeight : fallbackAspectRatio);
    }, [mediaUrl, effectivePlaybackId, mediaWidth, mediaHeight]);

    const isMuxReady = Boolean(effectivePlaybackId);
    const isFallbackVideo =
      !isMuxReady &&
      mediaUrl &&
      mediaUrl.length > 0 &&
      !mediaUrl.startsWith('data:image') &&
      !mediaUrl.includes('image.mux.com');
    const isVideoReady =
      isMuxReady ||
      isFallbackVideo ||
      (mediaStatus === 'ready' && mediaUrl && mediaUrl.length > 0 && !mediaUrl.startsWith('data:image'));
    const isProcessing =
      !isVideoReady && (mediaStatus === 'processing' || mediaStatus === 'uploading' || !mediaStatus);
    const isFailed = mediaStatus === 'failed';

    // Viewport detection
    useEffect(() => {
      if (!containerRef.current) return;
      // Reduced rootMargin to start loading videos earlier in the feed
      const nearObserver = new IntersectionObserver(
        ([entry]) => setIsNearViewport(entry.isIntersecting),
        { rootMargin: '150% 0px' },
      );
      const inObserver = new IntersectionObserver(
        ([entry]) => setIsInViewport(entry.isIntersecting),
        { threshold: 0.5 },
      );
      nearObserver.observe(containerRef.current);
      inObserver.observe(containerRef.current);
      return () => {
        nearObserver.disconnect();
        inObserver.disconnect();
      };
    }, []);

    // Autoplay handling (muted only)
    useEffect(() => {
      if (autoPlay && playerRef.current) {
        if (isInViewport) {
          const p = playerRef.current.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        } else {
          try {
            playerRef.current.pause();
          } catch {}
        }
      }
    }, [isInViewport, autoPlay]);

    // Bind events when the viewport-deferred media element actually mounts.
    useEffect(() => {
      const videoEl = playerRef.current?.getInternalPlayer?.() || playerRef.current;
      if (!videoEl || typeof videoEl.addEventListener !== 'function') return;
      const onLoadedMetadata = () => {
        setDuration(videoEl.duration);
        if (videoEl.readyState >= 2) setIsLoading(false);
        // Aspect‑ratio detection
        const w = videoEl.videoWidth;
        const h = videoEl.videoHeight;
        if (w && h) {
          setExactAspectRatio(w / h);
        }
      };
      const onTimeUpdate = () => setCurrentTime(videoEl.currentTime);
      const onPlay = () => setIsPlaying(true);
      const onPause = () => setIsPlaying(false);
      const onEnded = () => {
        setIsPlaying(false);
        setHasEnded(true);
        setCurrentTime(Number.isFinite(videoEl.duration) ? videoEl.duration : videoEl.currentTime);
        setIsLoading(false);
      };
      const onVolumeChange = () => {
        setVolume(videoEl.volume);
        setIsMuted(videoEl.muted);
      };
      const onWaiting = () => setIsLoading(true);
      const onCanPlay = () => { setIsLoading(false); setHasError(false); };
      const onError = () => { setHasError(true); setIsLoading(false); setIsPlaying(false); };

      videoEl.addEventListener('loadedmetadata', onLoadedMetadata);
      videoEl.addEventListener('loadeddata', onCanPlay);
      videoEl.addEventListener('timeupdate', onTimeUpdate);
      videoEl.addEventListener('play', onPlay);
      videoEl.addEventListener('pause', onPause);
      videoEl.addEventListener('ended', onEnded);
      videoEl.addEventListener('volumechange', onVolumeChange);
      videoEl.addEventListener('waiting', onWaiting);
      videoEl.addEventListener('canplay', onCanPlay);
      videoEl.addEventListener('error', onError);

      return () => {
        videoEl.removeEventListener('loadedmetadata', onLoadedMetadata);
        videoEl.removeEventListener('loadeddata', onCanPlay);
        videoEl.removeEventListener('timeupdate', onTimeUpdate);
        videoEl.removeEventListener('play', onPlay);
        videoEl.removeEventListener('pause', onPause);
        videoEl.removeEventListener('ended', onEnded);
        videoEl.removeEventListener('volumechange', onVolumeChange);
        videoEl.removeEventListener('waiting', onWaiting);
        videoEl.removeEventListener('canplay', onCanPlay);
        videoEl.removeEventListener('error', onError);
      };
    }, [isNearViewport, effectivePlaybackId, mediaUrl]);

    // PiP support detection (run once)
    useEffect(() => {
      const videoEl = playerRef.current?.getInternalPlayer?.() || playerRef.current;
      if (videoEl && typeof videoEl.requestPictureInPicture === 'function') {
        setSupportsPiP(true);
      }
    }, []);

    // Show controls on interaction
    const showControls = useCallback(() => {
      setControlsVisible(true);
      if (isPlaying) {
        const timeout = setTimeout(() => setControlsVisible(false), 2000);
        return () => clearTimeout(timeout);
      }
    }, [isPlaying]);

    const togglePlayPause = () => {
      if (!playerRef.current) return;
      const video = playerRef.current?.getInternalPlayer?.() || playerRef.current;
      if (isPlaying) video.pause();
      else {
        if (hasEnded) video.currentTime = 0;
        setHasEnded(false);
        setHasError(false);
        Promise.resolve(video.play()).catch(() => setHasError(true));
      }
    };
    const replay = (event?: React.MouseEvent) => {
      event?.stopPropagation();
      const video = playerRef.current?.getInternalPlayer?.() || playerRef.current;
      if (!video) return;
      setCurrentTime(0);
      setHasEnded(false);
      setIsLoading(false);
      video.currentTime = 0;
      Promise.resolve(video.play()).catch(() => setHasError(true));
    };
    const toggleMute = () => {
      if (!playerRef.current) return;
      const newMuted = !isMuted;
      playerRef.current.muted = newMuted;
      setIsMuted(newMuted);
      onMuteToggle?.(newMuted);
    };
    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const vol = parseFloat(e.target.value);
      if (playerRef.current) playerRef.current.volume = vol;
      setVolume(vol);
      setIsMuted(vol === 0);
    };
    const skip = (seconds: number) => {
      if (playerRef.current) {
        const newTime = Math.min(Math.max(playerRef.current.currentTime + seconds, 0), duration);
        playerRef.current.currentTime = newTime;
      }
    };
    const toggleFullscreen = () => {
      if (!containerRef.current) return;
      if (!document.fullscreenElement) {
        containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        document.exitFullscreen();
        setIsFullscreen(false);
      }
    };
    const toggleSpeedMenu = () => setShowSpeedMenu((prev) => !prev);
    const changeSpeed = (speed: number) => {
      if (playerRef.current) playerRef.current.playbackRate = speed;
      setPlaybackSpeed(speed);
      setShowSpeedMenu(false);
    };
    const enterPiP = async () => {
      const videoEl = playerRef.current?.getInternalPlayer?.() || playerRef.current;
      if (videoEl && typeof videoEl.requestPictureInPicture === 'function') {
        try {
          await videoEl.requestPictureInPicture();
        } catch (e) {
          console.warn('PiP failed', e);
        }
      }
    };

    // Progress bar click/drag
    const handleBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!playerRef.current) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const clickPos = e.clientX - rect.left;
      const percent = clickPos / rect.width;
      const newTime = percent * duration;
      playerRef.current.currentTime = newTime;
    };

    // Keep the media at its intrinsic ratio while letting it use the full feed
    // width. Capping width by viewport height made portrait videos look narrow.
    const wrapperStyle = exactAspectRatio
      ? {
          aspectRatio: exactAspectRatio,
        }
      : undefined;
    const playerMediaClass = 'block w-full h-full object-contain object-center';

    // Loading / error UI
    if (mediaStatus === 'uploading') {
      return (
        <div className={`relative w-full rounded-2xl bg-theme-inverse border border-theme-divider-inverse flex flex-col items-center justify-center p-6 gap-3 text-center ${className}`} style={wrapperStyle}>
          <div className="w-14 h-14 rounded-full bg-[#5E43F3]/15 flex items-center justify-center border border-[#5E43F3]/30 shadow-inner">
            <Loader2 className="w-7 h-7 text-[#5E43F3] animate-spin" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-white tracking-wide">Uploading video...</p>
            <p className="text-xs text-theme-tertiary">Your video is uploading securely</p>
          </div>
        </div>
      );
    }
    if (isProcessing && !isFailed) {
      const previewPoster = poster || (mediaUrl && (mediaUrl.startsWith('data:image') || mediaUrl.includes('image.mux.com')) ? mediaUrl : undefined);
      return (
        <div className={`relative w-full rounded-2xl bg-theme-inverse border border-theme-divider-inverse/80 overflow-hidden flex flex-col items-center justify-center p-6 text-center ${className}`} style={wrapperStyle}>
          {previewPoster && (
            <img
              src={previewPoster}
              alt="Video preview frame"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-25 filter blur-xs scale-105"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/60 to-black/80" />
          <div className="relative z-10 flex flex-col items-center justify-center gap-3 max-w-xs">
            <div className="w-16 h-16 rounded-2xl bg-[#5E43F3]/20 border border-[#5E43F3]/40 backdrop-blur-md flex items-center justify-center shadow-xl">
              <Loader2 className="w-8 h-8 text-[#5E43F3] animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-white tracking-wide">Video processing...</p>
              <p className="text-xs text-theme-tertiary/80 leading-relaxed">Preparing your video for optimal streaming playback</p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-theme-surface/10 backdrop-blur-md text-[11px] font-semibold text-theme-tertiary border border-white/10">
              <Film className="w-3 h-3 text-[#5E43F3]" />
              <span>HD Transcoding in background</span>
            </div>
          </div>
        </div>
      );
    }
    if (isFailed) {
      return (
        <div className={`relative w-full rounded-2xl bg-theme-inverse border border-rose-900/40 flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`} style={wrapperStyle}>
          <div className="w-12 h-12 rounded-full bg-rose-500/15 flex items-center justify-center text-rose-500 border border-rose-500/30">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-white">Video processing failed</p>
            <p className="text-xs text-theme-tertiary">Your post text remains active. Please try reprocessing.</p>
          </div>
          {onRetryProcessing && (
            <button
              type="button"
              onClick={onRetryProcessing}
              className="mt-1 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white transition shadow-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry processing
            </button>
          )}
        </div>
      );
    }

    // Ready state – render either Mux or fallback video
    const posterUrl = poster ?? (effectivePlaybackId ? `https://image.mux.com/${effectivePlaybackId}/thumbnail.jpg?time=0` : undefined);

    const renderPlayer = () => {
      if (effectivePlaybackId) {
        return (
          <MuxPlayer
            ref={playerRef}
            playbackId={effectivePlaybackId}
            poster={posterUrl}
            streamType="on-demand"
            muted={isMuted}
            loop={loop}
            playsInline
            preload="metadata"
            style={{ '--media-object-fit': 'contain', '--media-object-position': 'center' } as any}
            className={playerMediaClass}
          />
        );
      }
      // fallback MP4
      return (
        <video
          ref={playerRef}
          src={mediaUrl}
          poster={poster}
          muted={isMuted}
          loop={loop}
          playsInline
          preload="metadata"
          controls={false}
          style={{ objectFit: 'contain' }}
          className={playerMediaClass}
        />
      );
    };

    return (
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden rounded-[12px] bg-black ${className.replace('w-fit', '').replace('max-w-full', '').replace('mx-auto', '').replace('h-full', '').replace('!w-auto', '')}`}
        onMouseMove={showControls}
        onTouchStart={showControls}
        style={wrapperStyle}
      >
        {!isNearViewport ? (
          <img
            src={posterUrl}
            alt="Video poster"
            className={`${playerMediaClass} filter blur-sm transition-all duration-300`}
            loading="lazy"
          />
        ) : (
          renderPlayer()
        )}
        
        {/* Loading State: Centered Spinner and Blurred Background */}
        {isLoading && !hasError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/10 backdrop-blur-[2px]">
            <div className="p-3 rounded-full bg-black/40 backdrop-blur-md">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
            </div>
          </div>
        )}

        {/* Video Error State */}
        {hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-theme-inverse/90 backdrop-blur-sm z-30 gap-2">
            <div className="w-10 h-10 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-500">
              <AlertCircle className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-white">Video couldn't load</p>
            <button 
              onClick={(e) => {
                e.stopPropagation();
                setHasError(false);
                setIsLoading(true);
                if (playerRef.current?.load) playerRef.current.load();
              }}
              className="mt-1 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-theme-surface/10 hover:bg-theme-surface/20 text-xs font-bold text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* Play/Pause Indicator (Fades out when playing) */}
        {!isPlaying && isNearViewport && !isLoading && !hasError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 z-10">
            <button type="button" aria-label={hasEnded ? 'Replay video' : 'Play video'} onClick={hasEnded ? replay : togglePlayPause} className="w-16 h-16 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm flex items-center justify-center border border-white/30 text-white pointer-events-auto">
              {hasEnded ? <RotateCcw className="w-8 h-8" /> : <Play className="w-8 h-8 ml-1" />}
              <span className="sr-only">{hasEnded ? 'Replay' : 'Play'}</span>
            </button>
          </div>
        )}

        {/* Progress Bar (like mobile VideoProgressIndicator) */}
        {!hasError && (
          <div 
            className="absolute inset-x-0 bottom-0 h-2 cursor-pointer bg-transparent z-10"
            onClick={(e) => {
              e.stopPropagation();
              handleBarClick(e);
            }}
          >
            <div className="absolute bottom-0 inset-x-0 h-1 bg-theme-surface/30">
              <div
                className="absolute h-full bg-theme-surface transition-all duration-100 ease-linear"
                style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
              />
            </div>
          </div>
        )}

        {/* Bottom Controls */}
        {!hasError && (
          <div className="absolute bottom-4 right-4 flex items-center space-x-2 z-20">
            {!hideMuteButton && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMute();
                }}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="p-2 bg-black/40 hover:bg-black/60 rounded-full backdrop-blur-sm text-white transition"
              >
                {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>
            )}
          </div>
        )}
      </div>
    );
  },
  (prevProps, nextProps) =>
    prevProps.muxPlaybackId === nextProps.muxPlaybackId &&
    prevProps.mediaStatus === nextProps.mediaStatus &&
    prevProps.mediaUrl === nextProps.mediaUrl &&
    prevProps.poster === nextProps.poster,
);
