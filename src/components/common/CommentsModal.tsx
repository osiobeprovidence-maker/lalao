// @ts-nocheck
import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Heart, CornerDownRight, Pin, CheckCircle, Search, Smile, Image as ImageIcon, Play, Pause, Volume2, VolumeX, Mic, Square, MoreHorizontal, Trash2, ArrowBigUp, ArrowBigDown, MessageCircle, Share2 } from 'lucide-react';
import { splitTopicPostText } from '../../utils/postPreview';
import {
  extractSearchableKeywords,
  computeEligibleSearchablePhrases,
  segmentTextWithSearchablePhrases,
  countVisibleReplies,
} from '../../utils/keywordExtractor';
import { formatTopicDisplayName } from '../feed/TopicDiscussionsModal';
import { CommentComposer } from './CommentComposer';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from './Avatar';
import { getPublicIdentityLabel, UserIdentity } from './UserIdentity';
import { api } from '../../../convex/_generated/api';
import { VideoPlayer } from '../feed/VideoPlayer';
import { useBackendQuery } from '../../hooks/useSupabaseBackend';

const QUICK_EMOJIS = ['❤️', '🙌', '🔥', '👏', '🎉', '😍', '🎊', '🍾'];

// A sub-component for rendering a recursive comment thread
export const CommentThread = ({
  comment,
  postId,
  postAuthorId,
  depth = 0,
  onReply,
  onLike,
  onDelete,
  setActiveUserProfile,
  onSearchKeyword,
  eligiblePhrases = [],
  currentUser,
}: {
  comment: any;
  postId: string;
  postAuthorId: string;
  depth?: number;
  onReply: (id: string, username: string) => void;
  onLike: (postId: string, commentId: string) => void;
  onDelete: (commentId: string) => void;
  setActiveUserProfile: (u: any) => void;
  onSearchKeyword?: (keyword: string) => void;
  eligiblePhrases?: string[];
  currentUser: any;
}) => {
  const isAuthor = comment.author.id === currentUser.id;
  const isPostAuthor = comment.author.id === postAuthorId;
  
  const [showMenu, setShowMenu] = useState(false);
  const [isRepliesExpanded, setIsRepliesExpanded] = useState(false);

  // Render media
  const renderMedia = () => {
    if (!comment.mediaUrl) return null;
    if (comment.mediaType === 'image' || comment.mediaType === 'gif') {
      return (
        <img src={comment.mediaUrl} alt="Comment media" className="mt-2 h-20 w-20 rounded-xl object-cover" loading="lazy" />
      );
    }
    if (comment.mediaType === 'voice') {
      return (
        <audio controls src={comment.mediaUrl} className="mt-2 h-8 w-full max-w-[200px]" />
      );
    }
    return null;
  };

  return (
    <div className={`flex items-start gap-3 group ${depth > 0 ? 'mt-3' : ''}`}>
      <Avatar
        src={comment.author.avatar}
        alt={comment.author.name}
        size={depth > 0 ? 'xs' : 'sm'}
        className="mt-0.5 shrink-0 cursor-pointer transition hover:opacity-90"
        onClick={() => setActiveUserProfile(comment.author)}
      />
      <div className="min-w-0 flex-1">
        <div className={`rounded-2xl ${depth === 0 ? 'bg-theme-base px-3 py-2.5' : 'bg-theme-surface border border-theme-divider-light px-2.5 py-2'}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <UserIdentity
              user={comment.author}
              onClick={() => setActiveUserProfile(comment.author)}
              className="cursor-pointer text-[11px] font-bold text-theme-primary hover:underline"
              badgeSize="xs"
            />
            {isPostAuthor && <span className="rounded bg-theme-surface-active px-1.5 py-0.2 text-[9px] font-medium text-theme-secondary">Author</span>}
            <span className="text-[10px] text-theme-tertiary">{comment.createdAt}</span>
          </div>
          {comment.text && (
            <p className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-theme-primary">
              {segmentTextWithSearchablePhrases(comment.text, eligiblePhrases).map((seg, idx) =>
                seg.isSearchable && seg.query ? (
                  <button
                    key={`${idx}-${seg.query}`}
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('lalao_pending_search_query', seg.query!);
                      } catch {
                        // ignore
                      }
                      window.dispatchEvent(new CustomEvent('lalao:search-keyword', { detail: { query: seg.query } }));
                      onSearchKeyword?.(seg.query!);
                    }}
                    className="inline-flex items-center gap-0.5 text-blue-500 hover:text-blue-400 hover:underline font-medium cursor-pointer align-baseline"
                    title={`Search "${seg.query}"`}
                  >
                    <span>{seg.text}</span>
                    <Search className="w-2.5 h-2.5 shrink-0 inline" />
                  </button>
                ) : (
                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                ),
              )}
            </p>
          )}
          {renderMedia()}

          <div className="mt-2 flex items-center gap-3">
            {!comment.isDeleted && (
              <>
                <button onClick={() => onReply(comment.id, comment.author.username)} className="text-[10px] font-semibold text-theme-tertiary hover:text-theme-secondary">Reply</button>
                <button onClick={() => onLike(postId, comment.id)} className={`inline-flex items-center gap-1 text-[10px] font-medium transition-colors ${comment.isLiked ? 'text-blue-600 font-semibold' : 'text-theme-tertiary hover:text-blue-600'}`}>
                  <Heart className={`h-3 w-3 ${comment.isLiked ? 'fill-blue-600 text-blue-600' : ''}`} />
                  {comment.likesCount > 0 ? comment.likesCount : 'Like'}
                </button>
              </>
            )}
            
            {isAuthor && !comment.isDeleted && (
              <div className="relative ml-auto">
                <button onClick={() => setShowMenu(!showMenu)} className="p-1 text-theme-tertiary hover:text-theme-secondary rounded-full">
                  <MoreHorizontal className="h-3 w-3" />
                </button>
                {showMenu && (
                  <div className="absolute right-0 top-full mt-1 w-32 rounded-xl bg-theme-surface p-1 shadow-lg border border-theme-divider-light z-10">
                    <button 
                      onClick={() => {
                        if (confirm("Delete this reply?")) {
                          onDelete(comment.id);
                        }
                        setShowMenu(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-medium text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {comment.replies && comment.replies.length > 0 && (() => {
          const replyCount = countVisibleReplies(comment.replies);
          if (replyCount === 0) return null;
          return (
            <div className={`mt-2 ${depth < 3 ? 'ml-2 border-l-2 border-theme-divider-light pl-3' : ''}`}>
              {!isRepliesExpanded ? (
                <button
                  type="button"
                  onClick={() => setIsRepliesExpanded(true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-theme-secondary hover:text-theme-primary py-1 cursor-pointer"
                >
                  <CornerDownRight className="w-3 h-3 text-theme-tertiary" />
                  <span>View {replyCount} {replyCount === 1 ? 'reply' : 'replies'}</span>
                </button>
              ) : (
                <>
                  {comment.replies.map((reply: any) => (
                    <CommentThread
                      key={reply.id}
                      comment={reply}
                      postId={postId}
                      postAuthorId={postAuthorId}
                      depth={depth + 1}
                      onReply={onReply}
                      onLike={onLike}
                      onDelete={onDelete}
                      setActiveUserProfile={setActiveUserProfile}
                      onSearchKeyword={onSearchKeyword}
                      eligiblePhrases={eligiblePhrases}
                      currentUser={currentUser}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() => setIsRepliesExpanded(false)}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-theme-tertiary hover:text-theme-secondary py-1 cursor-pointer"
                  >
                    <span>Hide replies</span>
                  </button>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
};

export const CommentsModal: React.FC = () => {
  const {
    activeCommentsPostId,
    setActiveCommentsPostId,
    posts,
    addComment,
    deleteComment,
    toggleLikeComment,
    toggleLikePost,
    triggerShareToast,
    setActiveTab,
    currentUser,
    setActiveUserProfile,
    generateUploadUrl
  } = useLalao();

  const post = posts.find((p) => p.id === activeCommentsPostId);
  const comments = useBackendQuery<any[]>(
    api.social.getCommentsForPost,
    'app-social',
    'getCommentsForPost',
    activeCommentsPostId ? { postId: activeCommentsPostId } : 'skip',
    { unauthenticatedFallback: [] },
  );

  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ commentId: string; username: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isMutedPreview, setIsMutedPreview] = useState(true);

  const commentsListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeCommentsPostId) {
      commentsListRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [activeCommentsPostId]);

  useEffect(() => {
    if (!activeCommentsPostId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveCommentsPostId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCommentsPostId, setActiveCommentsPostId]);

  if (!activeCommentsPostId || !post) return null;

  const handleStartReply = (commentId: string, username: string) => {
    setReplyingTo({ commentId, username });
  };

  const cancelReply = () => {
    setReplyingTo(null);
  };

  const onCommentAdded = () => {
    setTimeout(() => {
      commentsListRef.current?.scrollTo({ top: commentsListRef.current.scrollHeight, behavior: 'smooth' });
    }, 300);
  };

  const mediaContent = post.mediaUrl || (post as any).muxPlaybackId ? (
    <div className="relative flex h-full min-h-[220px] w-full items-center justify-center overflow-hidden bg-theme-surface-hover md:min-h-0">
      {post.mediaType === 'video' ? (
        <VideoPlayer
          muxPlaybackId={(post as any).muxPlaybackId}
          mediaUrl={post.mediaUrl}
          mediaStatus={(post as any).mediaStatus}
          aspect="square"
          autoPlay={true}
          className="mx-auto w-full max-h-[400px] object-contain"
        />
      ) : (
        <img
          src={post.mediaUrl}
          alt="Post attachment"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain bg-theme-surface-hover"
          loading="lazy"
        />
      )}
    </div>
  ) : null;

  return (
    <div id="comments-screen" className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[2px] p-0 md:p-6">
      <div className={`flex h-full w-full flex-col overflow-hidden border border-theme-divider/80 bg-theme-surface shadow-2xl md:h-[85vh] ${post.mediaUrl ? 'md:max-w-[1200px]' : 'md:max-w-[760px]'} md:rounded-[28px] md:mx-auto md:my-auto`}>
        <div className="flex h-full flex-col md:flex-row">
          {mediaContent && (
            <div className="relative flex min-h-[220px] w-full items-center justify-center overflow-hidden bg-theme-surface-hover md:w-[54%] md:min-h-0">
              {mediaContent}
            </div>
          )}

          <div className={`flex min-h-0 flex-1 flex-col bg-theme-surface ${mediaContent ? 'md:max-w-[460px]' : 'w-full'}`}>
            <div className="flex items-center justify-between border-b border-theme-divider-light bg-theme-surface px-4 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveCommentsPostId(null)}
                  aria-label="Close post detail"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-theme-secondary hover:bg-theme-surface-hover"
                >
                  <X className="h-4 w-4 stroke-[2.2]" />
                </button>
                <div>
                  <h3 className="text-base font-bold text-theme-primary">Post</h3>
                  <p className="text-[11px] font-medium text-theme-tertiary">{post.commentsCount} {post.commentsCount === 1 ? 'reply' : 'replies'}</p>
                </div>
              </div>
            </div>

            <div ref={commentsListRef} className="flex-1 overflow-y-auto bg-theme-surface px-4 py-4 space-y-4 min-h-0">
              {/* Full Untruncated Post Detail */}
              <div className="rounded-2xl border border-theme-divider-light bg-theme-base/60 p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Avatar src={post.author.avatar} alt={getPublicIdentityLabel(post.author)} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <UserIdentity user={post.author} className="text-sm font-bold text-theme-primary" badgeSize="xs" />
                      <span className="text-xs text-theme-tertiary">· {post.createdAt}</span>
                    </div>
                  </div>
                </div>

                {Array.isArray(post.contentTopics) && post.contentTopics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {post.contentTopics.map((slug) => (
                      <span
                        key={slug}
                        className="inline-flex items-center rounded-full bg-[#5E43F3]/10 px-2.5 py-0.5 text-xs font-bold text-[#5E43F3]"
                      >
                        #{formatTopicDisplayName(String(slug))}
                      </span>
                    ))}
                  </div>
                )}

                {post.text && (() => {
                  const isTopic = Array.isArray(post.contentTopics) && post.contentTopics.length > 0;
                  const { title, body } = isTopic ? splitTopicPostText(post.text) : { title: null, body: post.text };
                  return (
                    <div className="space-y-2">
                      {title && (
                        <h2 className="text-lg font-bold text-theme-primary leading-snug break-words">
                          {title}
                        </h2>
                      )}
                      {body && (
                        <p className="text-[15px] text-theme-primary leading-relaxed break-words whitespace-pre-line">
                          {body}
                        </p>
                      )}
                      {(() => {
                        const kwList = extractSearchableKeywords(post.text, 3);
                        if (kwList.length === 0) return null;
                        return (
                          <div className="pt-1 flex flex-wrap items-center gap-1.5">
                            {kwList.map((kw) => (
                              <button
                                key={kw}
                                type="button"
                                onClick={() => {
                                  try {
                                    sessionStorage.setItem('lalao_pending_search_query', kw);
                                  } catch {
                                    // ignore
                                  }
                                  window.dispatchEvent(new CustomEvent('lalao:search-keyword', { detail: { query: kw } }));
                                  setActiveCommentsPostId(null);
                                  setActiveTab('discover');
                                }}
                                className="inline-flex items-center gap-1 rounded-full bg-theme-surface border border-theme-divider px-2.5 py-0.5 text-[11px] font-medium text-theme-secondary hover:border-[#5E43F3]/40 hover:text-[#5E43F3] transition cursor-pointer"
                                title={`Search "${kw}"`}
                              >
                                <Search className="w-2.5 h-2.5 text-[#5E43F3] shrink-0" />
                                <span className="truncate max-w-[180px]">{kw}</span>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {post.gifUrl && (
                  <div className="overflow-hidden rounded-xl border border-theme-divider">
                    <img src={post.gifUrl} alt="GIF attachment" className="w-full max-h-[320px] object-contain bg-theme-surface-hover" />
                  </div>
                )}

                {/* Universal Upvote / Downvote & Actions */}
                <div className="flex items-center justify-between pt-2 border-t border-theme-divider-light text-xs text-theme-tertiary">
                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center rounded-full border border-theme-divider bg-theme-surface px-1 py-0.5">
                      <button
                        type="button"
                        aria-label="Upvote post"
                        onClick={() => toggleLikePost(post.id)}
                        className={`flex items-center justify-center p-1 rounded-full transition-colors cursor-pointer ${
                          post.isLiked
                            ? 'text-blue-600 bg-blue-600/12'
                            : 'text-theme-tertiary hover:text-blue-600'
                        }`}
                      >
                        <ArrowBigUp className={`w-4 h-4 ${post.isLiked ? 'fill-blue-600' : ''}`} />
                      </button>
                      <span className={`px-1.5 text-xs font-bold tabular-nums ${post.isLiked ? 'text-blue-600' : 'text-theme-secondary'}`}>
                        {post.likesCount}
                      </span>
                      <button
                        type="button"
                        aria-label="Downvote post"
                        onClick={() => { if (post.isLiked) toggleLikePost(post.id); }}
                        className="flex items-center justify-center p-1 rounded-full text-theme-tertiary hover:text-amber-600 transition-colors cursor-pointer"
                      >
                        <ArrowBigDown className="w-4 h-4" />
                      </button>
                    </div>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <MessageCircle className="w-4 h-4" />
                      {post.commentsCount}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Share post"
                    onClick={() => {
                      navigator.clipboard?.writeText(`${window.location.origin}/app?post=${post.id}`).catch(() => {});
                      triggerShareToast('Post link copied!');
                    }}
                    className="p-1.5 rounded-full hover:bg-theme-surface-hover hover:text-theme-primary transition cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Comments & Threaded Replies */}
              {!comments ? (
                <div className="flex items-center justify-center py-8"><span className="text-sm text-theme-tertiary">Loading replies...</span></div>
              ) : comments.length > 0 ? (
                <div className="space-y-4">
                  {(() => {
                    const corpus: Array<{ text?: string; authorId?: string; audience?: string; moderationStatus?: string }> = [
                      { text: post.text, authorId: post.author?.id, audience: post.audience, moderationStatus: post.moderationStatus },
                    ];
                    const collectComments = (list: any[]) => {
                      for (const c of list || []) {
                        corpus.push({ text: c.text, authorId: c.author?.id });
                        if (Array.isArray(c.replies) && c.replies.length > 0) collectComments(c.replies);
                      }
                    };
                    collectComments(comments);
                    const eligiblePhrases = computeEligibleSearchablePhrases(corpus);
                    return comments.map((comment: any) => (
                      <CommentThread
                        key={comment.id}
                        comment={comment}
                        postId={post.id}
                        postAuthorId={post.author.id}
                        onReply={handleStartReply}
                        onLike={toggleLikeComment}
                        onDelete={deleteComment}
                        setActiveUserProfile={setActiveUserProfile}
                        onSearchKeyword={() => {
                          setActiveCommentsPostId(null);
                          setActiveTab('discover');
                        }}
                        eligiblePhrases={eligiblePhrases}
                        currentUser={currentUser}
                      />
                    ));
                  })()}
                </div>
              ) : (
                <div className="py-12 text-center text-theme-tertiary">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-theme-base"><Smile className="h-6 w-6" /></div>
                  <p className="mt-2 text-sm font-semibold text-theme-secondary">No replies yet</p>
                  <p className="text-xs">Be the first to join the conversation.</p>
                </div>
              )}
            </div>

            <div className="border-t border-theme-divider-light p-3 bg-theme-surface w-full rounded-b-[28px] shrink-0">
              <CommentComposer
                postId={post.id}
                replyingTo={replyingTo}
                onCancelReply={cancelReply}
                onCommentAdded={onCommentAdded}
                currentUser={currentUser}
              />
            </div>

          </div>
        </div>
      </div>
    </div>
  );
};
