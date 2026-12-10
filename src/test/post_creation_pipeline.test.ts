import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildValidatedPostRecord } from '../../supabase/functions/_shared/postCreationPolicy.ts';

test('builds a valid text-only post record', () => {
  const res = buildValidatedPostRecord({
    authorId: 'user_123',
    args: { text: 'Hello Lalao!', audience: 'everyone', replyPermission: 'everyone' },
    now: 1700000000000,
    postId: 'post_text_1',
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.record._id, 'post_text_1');
  assert.equal(res.record.authorId, 'user_123');
  assert.equal(res.record.text, 'Hello Lalao!');
  assert.equal(res.record.mediaUrl, null);
  assert.equal(res.record.mediaType, null);
  assert.equal(res.record.mediaStatus, 'ready');
});

test('builds a valid Cloudinary image post record with dimensions and group/gif metadata', () => {
  const res = buildValidatedPostRecord({
    authorId: 'user_123',
    args: {
      text: 'Sunset photo',
      mediaUrl: 'https://res.cloudinary.com/dsfqf6zqv/image/upload/v1/posts/abc.jpg',
      mediaType: 'image',
      mediaStatus: 'ready',
      mediaWidth: 1600,
      mediaHeight: 900,
      groupRefId: 'group_42',
      gifUrl: 'https://media.giphy.com/media/123/giphy.gif',
    },
    now: 1700000000000,
    postId: 'post_img_1',
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.record.mediaUrl, 'https://res.cloudinary.com/dsfqf6zqv/image/upload/v1/posts/abc.jpg');
  assert.equal(res.record.mediaType, 'image');
  assert.equal(res.record.mediaStatus, 'ready');
  assert.equal(res.record.mediaWidth, 1600);
  assert.equal(res.record.mediaHeight, 900);
  assert.equal(res.record.groupRefId, 'group_42');
  assert.equal(res.record.gifUrl, 'https://media.giphy.com/media/123/giphy.gif');
});

test('builds a valid Mux video post record in processing state', () => {
  const res = buildValidatedPostRecord({
    authorId: 'user_123',
    args: {
      text: 'Check out this clip',
      mediaType: 'video',
      muxUploadId: 'mux_up_999',
      mediaStatus: 'processing',
      mediaWidth: 1080,
      mediaHeight: 1920,
    },
    now: 1700000000000,
    postId: 'post_vid_1',
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.record.muxUploadId, 'mux_up_999');
  assert.equal(res.record.mediaType, 'video');
  assert.equal(res.record.mediaStatus, 'processing');
  assert.equal(res.record.mediaWidth, 1080);
  assert.equal(res.record.mediaHeight, 1920);
});

test('rejects empty post with no text, media, GIF, Mux upload, or poll', () => {
  const res = buildValidatedPostRecord({
    authorId: 'user_123',
    args: { text: '   ' },
  });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.status, 400);
});

test('rejects unauthenticated post creation', () => {
  const res = buildValidatedPostRecord({
    authorId: '',
    args: { text: 'Hello' },
  });
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.equal(res.status, 401);
});

test('enforces Cloudinary-direct images, R2-direct videos, and correct Mux polling contract in PostComposer', () => {
  const composerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/create/PostComposer.tsx'),
    'utf8'
  );
  assert.ok(composerSrc.includes('r2Response?.uploadUrl'));
  assert.ok(composerSrc.includes('r2Response?.publicUrl'));
  assert.ok(!composerSrc.includes('upload_url'));
  assert.ok(!composerSrc.includes('upload_id'));
  assert.ok(composerSrc.includes('pollMuxStatus({ postId, muxUploadId })'));
  assert.ok(composerSrc.includes('muxUploadId: finalMuxUploadId'));
  assert.ok(composerSrc.includes('mediaStatus: finalMediaStatus'));
  assert.ok(composerSrc.includes('gifUrl: gifUrl || undefined'));
  assert.ok(composerSrc.includes('groupRefId: selectedGroupRefId || undefined'));
  assert.ok(!composerSrc.includes('await generateUploadUrl()'));
});

test('enforces composer exit to home feed on confirmed publish, duplicate-submit lock, and state preservation on failure', () => {
  const composerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/create/PostComposer.tsx'),
    'utf8'
  );
  const contextSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/LalaoContext.tsx'),
    'utf8'
  );

  // Duplicate submission guard via synchronous ref lock
  assert.ok(composerSrc.includes('if (isSubmitting || submitLockRef.current) return;'));
  assert.ok(composerSrc.includes('submitLockRef.current = true;'));
  assert.ok(composerSrc.includes('submitLockRef.current = false;'));

  // Must confirm created?.id before resetting/closing
  assert.ok(composerSrc.includes('if (!created?.id) {'));
  assert.ok(composerSrc.includes("setActiveTab('home');"));
  assert.ok(composerSrc.includes('onClose?.();'));

  // LalaoContext must confirm server post ID before prepending feed and closing composer
  assert.ok(contextSrc.includes("throw new Error('Post creation was not confirmed by the server.');"));
  assert.ok(contextSrc.includes('setPosts((prev) => [newPost, ...prev]);'));
});

test('enforces draft media persistence, blob URL rejection, and user-scoped Recent Uploads', () => {
  const composerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/create/PostComposer.tsx'),
    'utf8'
  );
  const socialSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/functions/app-social/index.ts'),
    'utf8'
  );

  // Draft save must persist Cloudinary URLs / Mux upload IDs and reject blob: URLs
  assert.ok(socialSrc.includes("if (rawMediaUrl.startsWith('blob:'))"));
  assert.ok(composerSrc.includes('mediaUrl: draftMediaUrl'));
  assert.ok(composerSrc.includes('mediaType: draftMediaType'));
  assert.ok(composerSrc.includes("draft.mediaUrl.startsWith('mux:')"));

  // Recent Uploads must be strictly scoped to currentUser._id and deduplicated
  assert.ok(socialSrc.includes("if (operation === 'getRecentUploads')"));
  assert.ok(socialSrc.includes(".eq('authorId', currentUser._id)"));
  assert.ok(socialSrc.includes(".like('mediaUrl', 'https://res.cloudinary.com/%')"));
  assert.ok(composerSrc.includes("'getRecentUploads'"));
  assert.ok(composerSrc.includes('Recent Uploads'));
});

test('enforces Mux video draft status recovery and never treats muxUploadId as a playback URL', () => {
  const composerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/create/PostComposer.tsx'),
    'utf8'
  );
  const userFnSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/functions/app-user/index.ts'),
    'utf8'
  );

  assert.ok(userFnSrc.includes("if (operation === 'checkMuxUploadStatus')"));
  assert.ok(userFnSrc.includes('https://stream.mux.com/${playbackId}.m3u8'));
  assert.ok(userFnSrc.includes('https://image.mux.com/${playbackId}/thumbnail.jpg'));
  assert.ok(composerSrc.includes("checkMuxUploadStatus({ muxUploadId: restoredMuxUploadId })"));
  assert.ok(composerSrc.includes("restoredMuxState?.status === 'failed'"));
  assert.ok(composerSrc.includes('muxPlaybackId: finalMuxPlaybackId'));
});

test('PostComposer never attaches unverified default location (e.g. Udu) when GPS is not detected', () => {
  const composerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/create/PostComposer.tsx'),
    'utf8'
  );
  assert.ok(composerSrc.includes("const verifiedGpsLocationName = location.isGpsDetected ? (location.name || '').trim() : '';"));
  assert.ok(composerSrc.includes("const postLocationName = rallyLocation.trim() || (attachedLocation || '').trim() || verifiedGpsLocationName;"));
  assert.ok(!composerSrc.includes("rallyLocation.trim() || attachedLocation || location.name || ''"));
});
