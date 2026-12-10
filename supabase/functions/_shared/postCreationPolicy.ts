export type CreatePostValidationResult =
  | { ok: true; record: Record<string, unknown> }
  | { ok: false; error: string; status: number };

export function buildValidatedPostRecord(params: {
  authorId: string;
  args: Record<string, unknown>;
  now?: number;
  postId?: string;
}): CreatePostValidationResult {
  const { authorId, args } = params;
  if (!authorId) return { ok: false, error: 'Unauthorized.', status: 401 };

  const text = typeof args.text === 'string' ? args.text.trim() : '';
  const location = typeof args.location === 'string' ? args.location.trim() : '';
  const mediaUrl = typeof args.mediaUrl === 'string' && args.mediaUrl.trim() ? args.mediaUrl.trim() : null;
  const mediaStorageId = typeof args.mediaStorageId === 'string' && args.mediaStorageId.trim() ? args.mediaStorageId.trim() : null;
  const gifUrl = typeof args.gifUrl === 'string' && args.gifUrl.trim() ? args.gifUrl.trim() : null;
  const muxUploadId = typeof args.muxUploadId === 'string' && args.muxUploadId.trim() ? args.muxUploadId.trim() : null;
  const muxPlaybackId = typeof args.muxPlaybackId === 'string' && args.muxPlaybackId.trim() ? args.muxPlaybackId.trim() : null;
  const pollQuestion = typeof args.pollQuestion === 'string' && args.pollQuestion.trim() ? args.pollQuestion.trim() : null;

  const hasContent = Boolean(text || mediaUrl || mediaStorageId || gifUrl || muxUploadId || muxPlaybackId || pollQuestion);
  if (!hasContent) {
    return { ok: false, error: 'Post must include text, media, a GIF, or a poll.', status: 400 };
  }

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (
    typeof args.latitude === 'number' &&
    typeof args.longitude === 'number' &&
    args.latitude >= -90 &&
    args.latitude <= 90 &&
    args.longitude >= -180 &&
    args.longitude <= 180
  ) {
    latitude = args.latitude;
    longitude = args.longitude;
  }

  const nearbyEnabled = Boolean(args.nearbyEnabled) && latitude !== null && longitude !== null;
  const now = params.now ?? Date.now();
  const postId = params.postId ?? `post_${crypto.randomUUID().replace(/-/g, '')}`;

  return {
    ok: true,
    record: {
      _id: postId,
      _creationTime: now,
      authorId,
      text,
      location,
      latitude,
      longitude,
      createdAt: now,
      likesCount: 0,
      commentsCount: 0,
      repostsCount: 0,
      audience: typeof args.audience === 'string' ? args.audience : 'everyone',
      replyPermission: typeof args.replyPermission === 'string' ? args.replyPermission : 'everyone',
      gifUrl,
      pollQuestion,
      pollOptions: typeof args.pollOptions === 'object' && args.pollOptions !== null ? args.pollOptions : null,
      rallyRefId: typeof args.rallyRefId === 'string' ? args.rallyRefId : null,
      pageRefId: typeof args.pageRefId === 'string' ? args.pageRefId : null,
      groupRefId: typeof args.groupRefId === 'string' ? args.groupRefId : null,
      contentTopics: Array.isArray(args.contentTopics) ? args.contentTopics : null,
      muxUploadId,
      muxAssetId: typeof args.muxAssetId === 'string' ? args.muxAssetId : null,
      muxPlaybackId,
      mediaStatus: typeof args.mediaStatus === 'string' ? args.mediaStatus : 'ready',
      mediaUrl,
      mediaStorageId,
      mediaType: typeof args.mediaType === 'string' ? args.mediaType : null,
      mediaWidth: typeof args.mediaWidth === 'number' ? args.mediaWidth : null,
      mediaHeight: typeof args.mediaHeight === 'number' ? args.mediaHeight : null,
      soundId: typeof args.soundId === 'string' ? args.soundId : null,
      soundTitle: typeof args.soundTitle === 'string' ? args.soundTitle : null,
      soundAuthorName: typeof args.soundAuthorName === 'string' ? args.soundAuthorName : null,
      soundAudioUrl: typeof args.soundAudioUrl === 'string' ? args.soundAudioUrl : null,
      soundStartOffset: typeof args.soundStartOffset === 'number' ? args.soundStartOffset : null,
      soundVolume: typeof args.soundVolume === 'number' ? args.soundVolume : null,
      originalAudioVolume: typeof args.originalAudioVolume === 'number' ? args.originalAudioVolume : null,
      locationAccuracy: typeof args.locationAccuracy === 'number' ? args.locationAccuracy : null,
      locationCapturedAt: typeof args.locationCapturedAt === 'number' ? args.locationCapturedAt : null,
      locationCountry: typeof args.locationCountry === 'string' ? args.locationCountry : null,
      locationState: typeof args.locationState === 'string' ? args.locationState : null,
      locationCity: typeof args.locationCity === 'string' ? args.locationCity : null,
      locationNeighborhood: typeof args.locationNeighborhood === 'string' ? args.locationNeighborhood : null,
      locationStatus: typeof args.locationStatus === 'string' ? args.locationStatus : 'unverified',
      nearbyEnabled,
      moderationStatus: 'safe',
    },
  };
}
