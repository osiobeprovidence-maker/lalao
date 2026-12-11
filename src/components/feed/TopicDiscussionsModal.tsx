import React, { useMemo, useState } from 'react';
import { X, MessageCircle, Flame, Clock, Plus, Hash } from 'lucide-react';
import { useLalao } from '../../context/LalaoContext';
import { getTopicIcon } from '../../utils/topicIcons';
import { Avatar } from '../common/Avatar';

interface TopicDiscussionsModalProps {
  topicSlug: string | null;
  onClose: () => void;
}

export function formatTopicDisplayName(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const TopicDiscussionsModal: React.FC<TopicDiscussionsModalProps> = ({
  topicSlug,
  onClose,
}) => {
  const { posts, setActiveCommentsPostId, setCreateFlowType } = useLalao();
  const [sortBy, setSortBy] = useState<'new' | 'popular'>('new');

  const topicPosts = useMemo(() => {
    if (!topicSlug) return [];
    const normalized = topicSlug.toLowerCase();
    const filtered = (posts || []).filter((p) =>
      Array.isArray(p.contentTopics) &&
      p.contentTopics.some((t) => String(t).toLowerCase() === normalized),
    );

    if (sortBy === 'popular') {
      return [...filtered].sort(
        (a, b) =>
          (b.likesCount || 0) + (b.commentsCount || 0) * 2 -
          ((a.likesCount || 0) + (a.commentsCount || 0) * 2),
      );
    }
    return filtered;
  }, [posts, topicSlug, sortBy]);

  if (!topicSlug) return null;

  const displayName = formatTopicDisplayName(topicSlug);
  const TopicIcon = getTopicIcon(topicSlug) || Hash;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-[26px] border border-theme-divider bg-theme-surface shadow-xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-theme-divider-light bg-theme-base/60 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#5E43F3]/12 text-[#5E43F3] shrink-0">
              <TopicIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-theme-primary truncate">
                  {displayName}
                </h2>
                <span className="rounded-full bg-[#5E43F3]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#5E43F3]">
                  Topic
                </span>
              </div>
              <p className="text-xs text-theme-tertiary truncate">
                {topicPosts.length} {topicPosts.length === 1 ? 'discussion' : 'discussions'} in #{topicSlug}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                setCreateFlowType('post');
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#5E43F3] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#4E34E0] transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New Discussion</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close topic view"
              className="flex h-8 w-8 items-center justify-center rounded-full text-theme-tertiary hover:bg-theme-surface-hover hover:text-theme-primary transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sort Bar */}
        <div className="flex items-center gap-2 border-b border-theme-divider-light px-5 py-2.5 bg-theme-surface">
          <button
            type="button"
            onClick={() => setSortBy('new')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
              sortBy === 'new'
                ? 'bg-[#5E43F3] text-white'
                : 'bg-theme-base text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            New
          </button>
          <button
            type="button"
            onClick={() => setSortBy('popular')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition ${
              sortBy === 'popular'
                ? 'bg-[#5E43F3] text-white'
                : 'bg-theme-base text-theme-secondary hover:text-theme-primary'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            Popular
          </button>
        </div>

        {/* Discussions List */}
        <div className="flex-1 overflow-y-auto divide-y divide-theme-divider-light">
          {topicPosts.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-semibold text-theme-primary">
                No discussions in #{displayName} yet
              </p>
              <p className="mt-1 text-xs text-theme-tertiary">
                Be the first to start a conversation on this topic.
              </p>
            </div>
          ) : (
            topicPosts.map((p) => {
              const parts = (p.text || '').split('\n\n');
              const hasTitle = parts.length > 1 && parts[0].trim().length <= 160;
              const title = hasTitle ? parts[0].trim() : null;
              const body = hasTitle ? parts.slice(1).join('\n\n').trim() : (p.text || '').trim();

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    setActiveCommentsPostId(p.id);
                  }}
                  className="w-full text-left px-5 py-4 hover:bg-theme-base/60 transition flex flex-col gap-2"
                >
                  <div className="flex items-center gap-2 text-xs text-theme-tertiary">
                    <Avatar src={p.author?.avatar} alt={p.author?.name || 'User'} size="xs" />
                    <span className="font-semibold text-theme-primary">{p.author?.name}</span>
                    <span>•</span>
                    <span>{p.createdAt}</span>
                  </div>
                  {title && (
                    <h3 className="text-[15px] font-bold text-theme-primary leading-snug">
                      {title}
                    </h3>
                  )}
                  {body && (
                    <p className="text-sm text-theme-secondary line-clamp-3 whitespace-pre-line">
                      {body}
                    </p>
                  )}
                  <div className="flex items-center gap-4 text-xs text-theme-tertiary pt-1">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <MessageCircle className="h-3.5 w-3.5" />
                      {p.commentsCount || 0} comments
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
