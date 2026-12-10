import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, AlertCircle } from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { Avatar } from '../common/Avatar';
import { UserIdentity } from '../common/UserIdentity';
import { PostImage } from '../common/PostImage';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { AppIcon } from '../common/AppIcon';
import { VideoPlayer } from './VideoPlayer';

interface SponsoredPostCardProps {
  placement: {
    campaignId: any;
    placement?: 'feed' | 'room';
    roomId?: string;
    format: 'sponsored_post' | 'promoted_post' | 'image_ad' | 'video_ad';
    headline: string;
    description?: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    ctaLabel: string;
    destinationUrl: string;
    advertiser: {
      id?: string;
      name: string;
      username?: string;
      avatarUrl?: string;
      isVerified?: boolean;
      verificationTier?: 'none' | 'verified' | 'priority' | 'creator' | 'creator_premium';
      verificationStatus?: 'active' | 'cancelled' | 'expired' | 'inactive' | 'pending_payment';
      verificationExpiresAt?: number;
    };
    impressionsCount?: number;
    originalPost?: any;
  };
  onSelectAdvertiser?: () => void;
}

export const SponsoredPostCard: React.FC<SponsoredPostCardProps> = ({
  placement,
  onSelectAdvertiser,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [hasImpressed, setHasImpressed] = useState(false);
  const recordImpression = useBackendMutation(api.ads.recordAdImpression, 'app-social', 'recordAdImpression', { invalidateSocial: false });
  const recordClick = useBackendMutation(api.ads.recordAdClick, 'app-social', 'recordAdClick', { invalidateSocial: false });

  // Count an impression only after continuous, 50%-visible viewability.
  useEffect(() => {
    if (!placement || hasImpressed) return;

    let dwellTimer: number | undefined;
    const stopDwell = () => {
      if (dwellTimer !== undefined) {
        window.clearTimeout(dwellTimer);
        dwellTimer = undefined;
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && document.visibilityState === 'visible') {
            if (dwellTimer === undefined) {
              dwellTimer = window.setTimeout(() => {
                dwellTimer = undefined;
                setHasImpressed(true);
                recordImpression({ campaignId: placement.campaignId }).catch((err) => {
                  console.warn('Impression logging failed:', err);
                  setHasImpressed(false);
                });
                observer.disconnect();
              }, 1000);
            }
          } else {
            stopDwell();
          }
        });
      },
      { threshold: 0.5 }
    );
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') stopDwell();
    };

    if (cardRef.current) {
      observer.observe(cardRef.current);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stopDwell();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [placement, hasImpressed, recordImpression]);

  // Click tracking and safe destination redirection
  const handleCtaClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await recordClick({
        campaignId: placement.campaignId,
      });

      const target = res?.destinationUrl || placement.destinationUrl;
      if (target.startsWith('/')) {
        window.location.href = target;
      } else {
        window.open(target, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      console.error('Click tracking error:', err);
      // Fallback redirect
      if (placement.destinationUrl.startsWith('/')) {
        window.location.href = placement.destinationUrl;
      } else {
        window.open(placement.destinationUrl, '_blank', 'noopener,noreferrer');
      }
    }
  };

  return (
    <div
      ref={cardRef}
      className="bg-theme-surface border border-theme-divider/70 rounded-2xl p-4 sm:p-5 shadow-xs transition-all hover:border-[#5E43F3]/30"
    >
      {/* Sponsored Header Label & Advertiser Info */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar
            src={placement.advertiser.avatarUrl}
            alt={placement.advertiser.name}
            size="md"
            className="border border-theme-divider shrink-0 cursor-pointer"
            onClick={onSelectAdvertiser}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <UserIdentity
                user={placement.advertiser}
                as="span"
                onClick={onSelectAdvertiser}
                className="font-bold text-sm text-theme-primary truncate hover:underline cursor-pointer"
                badgeSize="sm"
              />
            </div>
            {placement.advertiser.username && (
              <p className="text-xs text-theme-tertiary truncate">
                @{placement.advertiser.username}
              </p>
            )}
          </div>
        </div>

        {/* Distinct Sponsored Pill */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold shrink-0">
          <AppIcon className="w-3.5 h-3.5 rounded-xs shrink-0 object-contain" />
          <span>Sponsored</span>
        </div>
      </div>

      {/* Headline & Body Text */}
      <div className="space-y-1.5 mb-3">
        <h4 className="text-base font-bold text-theme-primary leading-snug">
          {placement.headline}
        </h4>
        {placement.description && (
          <p className="text-sm text-theme-secondary leading-relaxed whitespace-pre-wrap">
            {placement.description}
          </p>
        )}
      </div>

      {/* Media Creative Rendering */}
      {placement.mediaUrl && (
        <div className="mb-3.5 rounded-xl overflow-hidden bg-black/5 border border-theme-divider max-h-[480px]">
          {placement.mediaType === 'video' ? (
            <VideoPlayer
              mediaUrl={placement.mediaUrl}
              className="w-full max-h-[480px] object-cover"
              muted={false}
            />
          ) : (
            <img
              src={placement.mediaUrl}
              alt={placement.headline}
              className="w-full max-h-[480px] object-cover"
              loading="lazy"
            />
          )}
        </div>
      )}

      {/* Original post excerpt if Promoted Post */}
      {placement.format === 'promoted_post' && placement.originalPost && (
        <div className="mb-3 p-3 rounded-xl bg-theme-surface-hover/70 border border-theme-divider text-xs text-theme-secondary">
          <p className="line-clamp-2 italic">"{placement.originalPost.content}"</p>
        </div>
      )}

      {/* Call to Action Bar */}
      <div className="flex items-center justify-between pt-2 border-t border-theme-divider/50">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-theme-tertiary truncate max-w-[200px] sm:max-w-xs">
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{placement.destinationUrl.replace(/^https?:\/\//, '')}</span>
          </div>
          {typeof placement.impressionsCount === 'number' && (
            <p className="mt-1 text-[10px] text-theme-tertiary">{placement.impressionsCount.toLocaleString()} views</p>
          )}
        </div>

        <button
          onClick={handleCtaClick}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5E43F3] hover:bg-[#4E34E0] text-white text-xs font-bold transition-all shadow-sm shadow-[#5E43F3]/20 cursor-pointer active:scale-95"
        >
          <span>{placement.ctaLabel || 'Learn More'}</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
