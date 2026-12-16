import { withLalaoAuth } from '../_shared/withLalaoAuth.ts';
import { ADMIN_SOCIAL_OPERATIONS, handleAdminSocialOperation } from '../_shared/adminSocialHandlers.ts';
import { PLUM_ROOMY_OPERATIONS, handlePlumRoomyOperation } from '../_shared/plumRoomyHandlers.ts';
import { SOCIAL_RECOVERY_OPERATIONS, handleSocialRecoveryOperation } from '../_shared/socialRecoveryHandlers.ts';
import { buildValidatedPostRecord } from '../_shared/postCreationPolicy.ts';
import {
  canAccessLiveRoom,
  canModerateLiveRoom,
  isLiveRoomMessageVisible,
  ROOM_STATUS_TTL_MS,
  TOPIC_EXTENSION_MS,
  validateRoomStatusInput,
  validateRoomTopicInput,
} from '../_shared/liveRoomsPolicy.ts';
import { isPostMatchingTopic } from '../_shared/topicKeywords.ts';
import { sanitizeAvatarUrl, sanitizeMediaUrl } from '../_shared/mediaUrl.ts';

const AFTER_READ_MESSAGE_TTL_MS = 60_000;
const MESSAGE_READ_CLOCK_SKEW_MS = 5_000;

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

function formatRelativeTime(ms: number | undefined | null): string {
  if (!ms) return 'Just now';
  const diff = Date.now() - ms;
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (minutes < 1 || Number.isNaN(minutes)) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return `${hours} hr ago`;
  if (days === 1) return 'Yesterday';
  try {
    return new Date(ms).toLocaleDateString();
  } catch {
    return 'Just now';
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radius = 6371e3;
  const toRad = (degrees: number) => degrees * Math.PI / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaPhi = toRad(lat2 - lat1);
  const deltaLambda = toRad(lon2 - lon1);
  const a = Math.sin(deltaPhi / 2) ** 2
    + Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) ** 2;
  return Math.round(radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function resolveUserVerification(user: Record<string, any> | null | undefined) {
  if (!user) return { isVerified: false, verificationTier: 'none' };
  const rawTier = user.verificationTier;
  const tier = rawTier === 'creator_premium' ? 'creator' : rawTier;
  const status = user.verificationStatus;
  const expiresAt = typeof user.verificationExpiresAt === 'number' ? user.verificationExpiresAt : undefined;
  const verified = Boolean(
    (tier === 'verified' || tier === 'priority' || tier === 'creator')
    && (!status || status === 'active')
    && (expiresAt === undefined || expiresAt === 0 || expiresAt > Date.now()),
  );
  return {
    isVerified: verified,
    verificationTier: verified ? tier : 'none',
  };
}

function jsonArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.toLowerCase())
    : [];
}

const connectionUserSelect = [
  '_id', 'name', 'username', 'avatarUrl', 'bio', 'locationName',
  'followersCount', 'followingCount', 'verificationTier', 'verificationStatus',
  'verificationExpiresAt', 'suspended',
].join(',');

const feedPostSelect = [
  '_id', 'authorId', 'text', 'mediaUrl', 'mediaStorageId', 'muxUploadId',
  'muxAssetId', 'muxPlaybackId', 'mediaType', 'location', 'latitude',
  'longitude', 'createdAt', 'likesCount', 'commentsCount', 'repostsCount',
  'audience', 'replyPermission', 'gifUrl', 'contentTopics', 'pollQuestion',
  'pollOptions', 'rallyRefId', 'pageRefId', 'groupRefId', 'soundId',
  'soundTitle', 'soundAuthorName', 'soundAudioUrl', 'soundStartOffset',
  'soundVolume', 'originalAudioVolume', 'moderationStatus', 'nearbyEnabled',
].join(',');

const profilePostSelect = [
  '_id', 'authorId', 'text', 'mediaUrl', 'mediaStorageId', 'mediaType',
  'createdAt', 'location', 'likesCount', 'commentsCount', 'repostsCount',
  'audience', 'replyPermission', 'gifUrl', 'contentTopics', 'pollQuestion',
  'pollOptions', 'rallyRefId', 'pageRefId', 'groupRefId', 'soundId',
  'soundTitle', 'soundAuthorName', 'soundAudioUrl', 'soundStartOffset',
  'soundVolume', 'originalAudioVolume',
].join(',');

const feedUserSelect = [
  '_id', 'name', 'username', 'avatarUrl', 'userType', 'bio',
  'locationName', 'followersCount', 'followingCount',
  'publicIdentityType', 'verificationTier', 'verificationStatus',
  'verificationExpiresAt',
].join(',');

const feedPageSelect = [
  '_id', 'name', 'username', 'avatar', 'type', 'followersCount', 'location',
].join(',');

function projectConnectionUser(
  user: Record<string, any>,
  followedAt: number,
  isFollowing: boolean,
) {
  return {
    id: user._id,
    name: user.name ?? 'User',
    username: user.username ?? 'user',
    avatar: sanitizeAvatarUrl(user.avatarUrl) || sanitizeAvatarUrl(user.avatar),
    bio: user.bio ?? '',
    location: (user.locationName ?? user.location ?? '')
      .replace(/\s*\(Detected\)\s*/i, '')
      .replace(/^GPS Detected$/i, '')
      .trim(),
    isFollowing,
    followersCount: user.followersCount ?? 0,
    followingCount: user.followingCount ?? 0,
    ...resolveUserVerification(user),
    followedAt,
  };
}

const ANON_CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

const authenticatedSocialFetch = withLalaoAuth(async (request, context) => {
    if (request.method !== 'POST') return jsonError('Method not allowed.', 405);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError('Invalid request.', 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonError('Invalid request.', 400);
    }

    const input = body as { operation?: unknown; payload?: unknown };
    const operation = input.operation;
    if (![
      'listFeedPosts', 'getRelationship', 'getMyFollowers', 'getMyFollowing', 'toggleFollowUser',
      'listNotifications', 'getUnreadNotificationCount', 'markAllNotificationsRead',
      'markNotificationRead', 'hasActivePushToken', 'upsertWebPushSubscription',
      'deactivateWebPushSubscription', 'registerFcmToken', 'unregisterFcmToken',
      'toggleLikePost', 'toggleLikeComment',
      'createPost', 'deletePost', 'addCommentToPost', 'deleteComment',
      'getCommentsForPost', 'toggleRepost', 'listUserPosts', 'listVideoPosts',
      'listProfilePosts', 'listUserReplies', 'listUserRallies',
      'getDiscoverablePeople', 'getDiscoverablePeopleCount',
      'getMessageContacts',
      'getOrCreateConversation', 'listConversations', 'listConversationsPage', 'getConversationMessages',
      'sendConnectionRequest', 'respondConnectionRequest', 'listConnectionRequests',
      'blockUser', 'unblockUser',
      'sendMessage', 'editMessage', 'deleteMessage', 'markConversationRead',
      'deleteConversationForUser', 'archiveConversation', 'pinConversation', 'muteConversation', 'markConversationUnread', 'setConversationWallpaper',
      'updateDisappearingMessages', 'markViewOnceOpened',
      'createGroupChat', 'inviteUserToGroupChat', 'startPageConversation',
      // Drafts, Topics, Rallies, Cycles, Reports, Sounds, Ads, Groups, Pages, Events & Shop
      'getDrafts', 'saveDraft', 'deleteDraft', 'getRecentUploads',
      'listActiveTopics', 'listPlatformTopics', 'getMyContentPreferences',
      'saveBulkContentPreferences', 'resetContentPreferences', 'updateUserHomePreference', 'addCustomTopic',
      'listActiveRallies', 'createRally', 'toggleJoinRally',
      'listActiveCycles', 'createStory', 'createGroupCycle', 'recordStoryInteraction', 'getStoryInsights', 'deleteStory',
      'getCycleSettings', 'updateCycleSettings', 'listCycleAudioLibrary', 'uploadCycleAudio',
      'listUserStickers', 'addUserSticker', 'renameStickerCollection', 'deleteUserSticker',
      'createReport', 'submitCommunitySuggestion',
      'listSounds', 'getSoundById', 'listVideosUsingSound', 'createSound', 'deleteSound', 'toggleFavouriteSound',
      'getSponsoredPlacement', 'getGroupAdPlacement', 'recordAdImpression', 'recordAdClick',
      'getMyCampaigns', 'getAdvertisableRooms',
      'generateCloudinarySignature', 'generateUploadUrl', 'resolveStorageUrl',
      'listDiscoverableGroups', 'getMyGroups', 'getGroup', 'getGroupPosts', 'getGroupRallies',
      'getGroupMembers', 'getGroupJoinRequests', 'getGroupAnalytics', 'createGroup',
      'updateRoomMemberRole',
      'requestToJoin', 'leaveGroup', 'toggleFollowGroup', 'setChatroomPresence', 'listChatroomMembers',
      // Live Rooms operations
      'getChatroomConversation', 'listRoomStatuses', 'getRoomTopics', 'listPinnedMessages',
      'getRoomMentionMembers', 'pinRoomMessage', 'unpinRoomMessage', 'createRoomTopic',
      'extendRoomTopic', 'postRoomStatus', 'deleteRoomStatus', 'viewStory',
      ...ADMIN_SOCIAL_OPERATIONS,
      ...PLUM_ROOMY_OPERATIONS,
      ...SOCIAL_RECOVERY_OPERATIONS,
      'updateGroupProfile', 'updateGroupPrivacy', 'updateCommunitySettings',
      'reviewJoinRequest', 'inviteMember', 'updateMemberRole', 'transferOwnership', 'removeMember',
      'listDiscoverablePages', 'getMyPages', 'getMyFollowedCommunities',
      'getPageLocations', 'addPageLocation', 'removePageLocation',
      'createPage', 'updatePage', 'deletePage', 'toggleFollowPage',
      'createPageEvent', 'deletePageEvent', 'listAllEvents',
      'listAllProducts', 'getCart', 'addToCart', 'updateCartQuantity', 'removeFromCart', 'clearCart',
    ].includes(String(operation))) {
      return jsonError('Unsupported social operation.', 400);
    }
    if (input.payload !== undefined && (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload))) {
      return jsonError('Invalid social parameters.', 400);
    }

    const args = (input.payload ?? {}) as Record<string, unknown>;
    if (operation === 'listFeedPosts') {
      const currentUser = context.currentUser as Record<string, any> | null;
      if (typeof currentUser?._id !== 'string') return jsonError('Authentication required.', 401);
    }
    if (operation !== 'listFeedPosts') {
      const currentUser = context.currentUser as Record<string, any> | null;
      if (typeof currentUser?._id !== 'string') return jsonError('Lalao profile not found.', 404);
      const admin = context.supabaseAdmin;

      if (operation === 'getDiscoverablePeople') {
        if (Object.keys(args).some((key) => key !== 'limit')
          || (args.limit !== undefined
            && (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 0 || args.limit > 100))) {
          return jsonError('Invalid people discovery request.', 400);
        }
        const { data, error } = await admin.rpc('get_lalao_discoverable_people', {
          p_viewer_id: currentUser._id,
          p_limit: typeof args.limit === 'number' ? args.limit : 25,
        });
        if (error) return jsonError('Could not load discoverable people. Please try again.', 500);
        if (!Array.isArray(data)) return jsonError('Could not load discoverable people. Please try again.', 500);
        return Response.json(data);
      }

      if (operation === 'getDiscoverablePeopleCount') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid people discovery count request.', 400);
        const { data, error } = await admin.rpc('get_lalao_discoverable_people_count', {
          p_viewer_id: currentUser._id,
        });
        if (error || typeof data !== 'number' || !Number.isSafeInteger(data) || data < 0) {
          return jsonError('Could not load discoverable people count. Please try again.', 500);
        }
        return Response.json(data);
      }

      if (operation === 'getMessageContacts') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid message contacts request.', 400);
        const { data, error } = await admin.rpc('get_lalao_message_contacts', {
          p_viewer_id: currentUser._id,
        });
        if (error) return jsonError('Could not load message contacts. Please try again.', 500);
        if (!Array.isArray(data)) return jsonError('Could not load message contacts. Please try again.', 500);
        return Response.json(data);
      }

      if (operation === 'getOrCreateConversation') {
        if (Object.keys(args).some((key) => key !== 'otherUserId')) return jsonError('Invalid conversation request.', 400);
        const otherUserId = typeof args.otherUserId === 'string' ? args.otherUserId : '';
        if (!otherUserId) return jsonError('Other user ID is required.', 400);
        if (otherUserId === currentUser._id) return jsonError('You cannot start a conversation with yourself.', 400);

        // Enforce block check in both directions
        const { data: blockRows } = await admin
          .from('userBlocks')
          .select('_id')
          .or(`and(blockerId.eq.${currentUser._id},blockedId.eq.${otherUserId}),and(blockerId.eq.${otherUserId},blockedId.eq.${currentUser._id})`)
          .limit(1);
        if (Array.isArray(blockRows) && blockRows.length > 0) {
          return jsonError('Messaging is unavailable because one of you has blocked this account.', 403);
        }

        // Allow if an existing direct conversation exists, an accepted connection exists, OR users are mutual followers (friends in Direct Chats)
        const [{ data: existingConvs }, { data: acceptedConn }, { data: followsOut }, { data: followsIn }] = await Promise.all([
          admin
            .from('conversations')
            .select('_id')
            .is('groupChatId', null)
            .is('pageB', null)
            .or(`and(userA.eq.${currentUser._id},userB.eq.${otherUserId}),and(userA.eq.${otherUserId},userB.eq.${currentUser._id})`)
            .limit(1),
          admin
            .from('connectionRequests')
            .select('_id')
            .eq('status', 'accepted')
            .or(`and(senderId.eq.${currentUser._id},receiverId.eq.${otherUserId}),and(senderId.eq.${otherUserId},receiverId.eq.${currentUser._id})`)
            .limit(1),
          admin
            .from('follows')
            .select('_id')
            .eq('followerId', currentUser._id)
            .eq('followingId', otherUserId)
            .limit(1),
          admin
            .from('follows')
            .select('_id')
            .eq('followerId', otherUserId)
            .eq('followingId', currentUser._id)
            .limit(1),
        ]);

        const hasExistingConv = Array.isArray(existingConvs) && existingConvs.length > 0;
        const hasAcceptedConnection = Array.isArray(acceptedConn) && acceptedConn.length > 0;
        const isMutualFollow = Array.isArray(followsOut) && followsOut.length > 0 && Array.isArray(followsIn) && followsIn.length > 0;
        if (!hasExistingConv && !hasAcceptedConnection && !isMutualFollow) {
          return jsonError('You must have an accepted connection before starting a private conversation.', 403);
        }

        const { data, error } = await admin.rpc('create_lalao_conversation', {
          p_caller_id: currentUser._id,
          p_other_user_id: otherUserId,
        });
        if (error) return jsonError(error.message || 'Could not create conversation. Please try again.', 400);
        if (typeof data !== 'string') return jsonError('Could not create conversation. Please try again.', 500);
        return Response.json({ conversationId: data });
      }

      if (operation === 'sendConnectionRequest') {
        const targetUserId = typeof args.targetUserId === 'string' ? args.targetUserId.trim() : '';
        if (!targetUserId) return jsonError('Target user ID is required.', 400);
        if (targetUserId === currentUser._id) return jsonError('You cannot send a connection request to yourself.', 400);

        const { data: blockRows } = await admin
          .from('userBlocks')
          .select('_id')
          .or(`and(blockerId.eq.${currentUser._id},blockedId.eq.${targetUserId}),and(blockerId.eq.${targetUserId},blockedId.eq.${currentUser._id})`)
          .limit(1);
        if (Array.isArray(blockRows) && blockRows.length > 0) {
          return jsonError('Cannot connect with this user.', 403);
        }

        const { data: existingReqs } = await admin
          .from('connectionRequests')
          .select('*')
          .or(`and(senderId.eq.${currentUser._id},receiverId.eq.${targetUserId}),and(senderId.eq.${targetUserId},receiverId.eq.${currentUser._id})`);

        const reqs = Array.isArray(existingReqs) ? existingReqs : [];
        if (reqs.some((r: any) => r.status === 'accepted')) {
          return Response.json({ status: 'connected', alreadyConnected: true });
        }
        const pendingReq = reqs.find((r: any) => r.status === 'pending');
        if (pendingReq) {
          if (pendingReq.senderId === currentUser._id) {
            return Response.json({ id: pendingReq._id, status: 'pending', alreadySent: true });
          }
          return jsonError('This user already sent you a connection request. Check your Requests tab.', 409);
        }

        const now = Date.now();
        const requestId = `conn_${crypto.randomUUID().replace(/-/g, '')}`;
        const { error: insertErr } = await admin.from('connectionRequests').insert({
          _id: requestId,
          senderId: currentUser._id,
          receiverId: targetUserId,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        });
        if (insertErr) return jsonError(insertErr.message || 'Could not send connection request.', 400);

        // Notify receiver
        await admin.from('notifications').insert({
          _id: `notif_${crypto.randomUUID().replace(/-/g, '')}`,
          userId: targetUserId,
          actorId: currentUser._id,
          type: 'connection_request',
          read: false,
          createdAt: now,
        }).then(() => null, () => null);

        return Response.json({ id: requestId, status: 'pending', createdAt: now });
      }

      if (operation === 'respondConnectionRequest') {
        const requestId = typeof args.requestId === 'string' ? args.requestId.trim() : '';
        const action = args.action === 'accept' || args.action === 'decline' ? args.action : null;
        if (!requestId || !action) return jsonError('Valid requestId and action (accept|decline) are required.', 400);

        const { data: reqRow, error: fetchErr } = await admin
          .from('connectionRequests')
          .select('*')
          .eq('_id', requestId)
          .maybeSingle();
        if (fetchErr || !reqRow) return jsonError('Connection request not found.', 404);
        if (reqRow.receiverId !== currentUser._id) {
          return jsonError('Only the recipient can accept or decline this connection request.', 403);
        }
        if (reqRow.status !== 'pending') {
          return jsonError(`Connection request is already ${reqRow.status}.`, 400);
        }

        const { data: blockRows } = await admin
          .from('userBlocks')
          .select('_id')
          .or(`and(blockerId.eq.${currentUser._id},blockedId.eq.${reqRow.senderId}),and(blockerId.eq.${reqRow.senderId},blockedId.eq.${currentUser._id})`)
          .limit(1);
        if (Array.isArray(blockRows) && blockRows.length > 0) {
          return jsonError('Cannot respond to a request from a blocked account.', 403);
        }

        const nextStatus = action === 'accept' ? 'accepted' : 'declined';
        const now = Date.now();
        const { error: updateErr } = await admin
          .from('connectionRequests')
          .update({ status: nextStatus, updatedAt: now })
          .eq('_id', requestId);
        if (updateErr) return jsonError(updateErr.message || 'Could not update connection request.', 500);

        if (nextStatus === 'accepted') {
          await admin.from('notifications').insert({
            _id: `notif_${crypto.randomUUID().replace(/-/g, '')}`,
            userId: reqRow.senderId,
            actorId: currentUser._id,
            type: 'connection_accepted',
            read: false,
            createdAt: now,
          }).then(() => null, () => null);
        }

        return Response.json({ id: requestId, status: nextStatus, senderId: reqRow.senderId, updatedAt: now });
      }

      if (operation === 'listConnectionRequests') {
        const [{ data: reqRows }, { data: blockRows }] = await Promise.all([
          admin
            .from('connectionRequests')
            .select('*')
            .or(`senderId.eq.${currentUser._id},receiverId.eq.${currentUser._id}`)
            .order('createdAt', { ascending: false }),
          admin
            .from('userBlocks')
            .select('blockerId,blockedId')
            .or(`blockerId.eq.${currentUser._id},blockedId.eq.${currentUser._id}`),
        ]);

        const requests = Array.isArray(reqRows) ? reqRows : [];
        const blocks = Array.isArray(blockRows) ? blockRows : [];
        const blockedUserIds = [...new Set(blocks.map((b: any) =>
          b.blockerId === currentUser._id ? String(b.blockedId) : String(b.blockerId)
        ))];
        const blockedSet = new Set(blockedUserIds);

        const connectedUserIds = [...new Set(
          requests
            .filter((r: any) => r.status === 'accepted')
            .map((r: any) => (r.senderId === currentUser._id ? String(r.receiverId) : String(r.senderId)))
            .filter((uid) => !blockedSet.has(uid)),
        )];

        const incomingRaw = requests.filter((r: any) => r.receiverId === currentUser._id && r.status === 'pending' && !blockedSet.has(String(r.senderId)));
        const outgoingRaw = requests.filter((r: any) => r.senderId === currentUser._id && r.status === 'pending' && !blockedSet.has(String(r.receiverId)));

        const userIds = [...new Set([
          ...incomingRaw.map((r: any) => String(r.senderId)),
          ...outgoingRaw.map((r: any) => String(r.receiverId)),
        ])];

        const usersRes = userIds.length
          ? await admin.from('users').select('_id,name,username,avatar,avatarUrl,bio,location,isOnline').in('_id', userIds)
          : { data: [] };
        const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), {
          id: String(u._id),
          name: u.name || 'Lalao User',
          username: u.username || 'user',
          avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
          bio: u.bio || '',
          location: u.location || '',
          // Never mark users online from a stale stored DB boolean; live presence is driven by Realtime Presence.
          isOnline: false,
        }]));

        return Response.json({
          incoming: incomingRaw.map((r: any) => ({
            id: r._id,
            senderId: r.senderId,
            receiverId: r.receiverId,
            status: r.status,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            user: usersMap.get(String(r.senderId)) ?? null,
          })),
          outgoing: outgoingRaw.map((r: any) => ({
            id: r._id,
            senderId: r.senderId,
            receiverId: r.receiverId,
            status: r.status,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            user: usersMap.get(String(r.receiverId)) ?? null,
          })),
          connectedUserIds,
          blockedUserIds,
        });
      }

      if (operation === 'blockUser') {
        const targetUserId = typeof args.targetUserId === 'string' ? args.targetUserId.trim() : '';
        if (!targetUserId || targetUserId === currentUser._id) return jsonError('Valid target user ID is required.', 400);
        const now = Date.now();
        await admin.from('userBlocks').upsert({
          _id: `blk_${currentUser._id}_${targetUserId}`,
          blockerId: currentUser._id,
          blockedId: targetUserId,
          createdAt: now,
        }, { onConflict: 'blockerId,blockedId' });
        // Immediately revoke any pending connection requests between the two users
        await admin
          .from('connectionRequests')
          .update({ status: 'declined', updatedAt: now })
          .eq('status', 'pending')
          .or(`and(senderId.eq.${currentUser._id},receiverId.eq.${targetUserId}),and(senderId.eq.${targetUserId},receiverId.eq.${currentUser._id})`);
        return Response.json({ blocked: true, targetUserId });
      }

      if (operation === 'unblockUser') {
        const targetUserId = typeof args.targetUserId === 'string' ? args.targetUserId.trim() : '';
        if (!targetUserId) return jsonError('Valid target user ID is required.', 400);
        await admin
          .from('userBlocks')
          .delete()
          .eq('blockerId', currentUser._id)
          .eq('blockedId', targetUserId);
        return Response.json({ blocked: false, targetUserId });
      }

      if (operation === 'listConversations') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid conversation list request.', 400);
        const { data, error } = await admin.rpc('get_lalao_conversations', { p_caller_id: currentUser._id });
        if (error) return jsonError('Could not load conversations. Please try again.', 500);
        if (!Array.isArray(data)) return jsonError('Could not load conversations. Please try again.', 500);
        if (data.length === 0) return Response.json([]);

        const convIds = data.map((c: any) => String(c.id || c._id));
        const otherUserIds = [...new Set(data.flatMap((c: any) => {
          if (c.groupChatId) return [];
          const other = c.userA === currentUser._id ? c.userB : c.userA;
          return typeof other === 'string' && other ? [other] : [];
        }))];
        const pageIds = [...new Set(data.map((c: any) => c.pageB).filter((id: any): id is string => typeof id === 'string' && Boolean(id)))];
        const groupIds = [...new Set(data.map((c: any) => c.groupChatId).filter((id: any): id is string => typeof id === 'string' && Boolean(id)))];

        const [usersRes, pagesRes, groupsRes, msgsRes, statesRes, convMetaRes] = await Promise.all([
          otherUserIds.length ? admin.from('users').select(feedUserSelect).in('_id', otherUserIds) : Promise.resolve({ data: [] }),
          pageIds.length ? admin.from('pages').select('_id,name,username,avatar,type,badge,followersCount,location').in('_id', pageIds) : Promise.resolve({ data: [] }),
          groupIds.length ? admin.from('groupChats').select('*').in('_id', groupIds) : Promise.resolve({ data: [] }),
          admin.from('messages').select('*').in('conversationId', convIds).order('createdAt', { ascending: false }).limit(Math.min(500, convIds.length * 30)),
          admin.from('conversationUserStates').select('*').eq('userId', currentUser._id).in('conversationId', convIds),
          admin.from('conversations').select('_id,wallpaperUrl').in('_id', convIds),
        ]);

        const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));
        const pagesMap = new Map((pagesRes.data ?? []).map((p: any) => [String(p._id), p]));
        const groupsMap = new Map((groupsRes.data ?? []).map((g: any) => [String(g._id), g]));
        const statesMap = new Map((statesRes.data ?? []).map((s: any) => [String(s.conversationId), s]));
        const wallpapersMap = new Map((convMetaRes.data ?? []).map((w: any) => [String(w._id), typeof w.wallpaperUrl === 'string' && w.wallpaperUrl ? w.wallpaperUrl : null]));

        const senderIds = [...new Set((msgsRes.data ?? []).map((m: any) => String(m.senderId)).filter((id) => !usersMap.has(id)))];
        if (senderIds.length) {
          const extraUsers = await admin.from('users').select('_id,name,username,avatarUrl').in('_id', senderIds);
          for (const u of extraUsers.data ?? []) usersMap.set(String(u._id), u);
        }

        const msgsByConv = new Map<string, any[]>();
        const nowMs = Date.now();
        for (const m of msgsRes.data ?? []) {
          if (m.isDeleted === true) continue;
          if (typeof m.expiresAt === 'number' && m.expiresAt > 0 && m.expiresAt <= nowMs) continue;
          const cid = String(m.conversationId);
          const arr = msgsByConv.get(cid) ?? [];
          if (arr.length < 40) arr.push(m);
          msgsByConv.set(cid, arr);
        }

        const enriched = data.flatMap((c: any) => {
          const cid = String(c.id || c._id);
          const userState: any = statesMap.get(cid) ?? null;
          const deletedAtMs = typeof userState?.deletedAt === 'number' && userState.deletedAt > 0 ? userState.deletedAt : null;
          const allConvMsgs = [...(msgsByConv.get(cid) ?? [])].reverse();
          const rawMsgs = deletedAtMs !== null
            ? allConvMsgs.filter((m: any) => typeof m.createdAt === 'number' && m.createdAt > deletedAtMs)
            : allConvMsgs;

          // If the user deleted this chat and no newer messages have arrived since deletion, hide it from their list
          if (deletedAtMs !== null && rawMsgs.length === 0) {
            return [];
          }
          const formattedMsgs = rawMsgs.map((m: any) => {
            const sender: any = usersMap.get(String(m.senderId));
            return {
              id: m._id,
              senderId: m.senderId,
              senderName: sender?.name || 'User',
              senderAvatar: sanitizeAvatarUrl(sender?.avatarUrl) || sanitizeAvatarUrl(sender?.avatar) || '',
              text: m.viewOnce && m.viewOnceOpened
                ? `${m.type === 'image' ? 'Photo' : m.type === 'video' ? 'Video' : m.type === 'voice' ? 'Voice note' : m.type === 'audio' ? 'Audio' : m.type === 'sticker' ? 'Sticker' : m.type === 'gif' ? 'GIF' : m.type === 'file' ? 'File' : 'Message'} opened`
                : (m.viewOnce && m.senderId !== currentUser._id ? 'View Once message' : (m.text || '')),
              timestamp: formatRelativeTime(m.createdAt),
              createdAt: m.createdAt,
              isMine: m.senderId === currentUser._id,
              isRead: Boolean(m.isRead),
              status: m.isRead ? 'read' : 'delivered',
              type: m.type || 'text',
              mediaUrl: m.viewOnce && m.viewOnceOpened ? undefined : (typeof m.mediaStorageId === 'string' && m.mediaStorageId.startsWith('https://') ? m.mediaStorageId : undefined),
              mimeType: m.mimeType,
              fileName: m.fileName,
              fileSize: m.fileSize,
              audioUrl: typeof m.audioStorageId === 'string' && m.audioStorageId.startsWith('https://') ? m.audioStorageId : undefined,
              audioDuration: m.audioDuration,
              viewOnce: Boolean(m.viewOnce),
              viewOnceOpened: Boolean(m.viewOnceOpened),
              replyToMessageId: m.replyToMessageId,
              isEdited: Boolean(m.editedAt),
            };
          });

          const lastMsg = formattedMsgs[formattedMsgs.length - 1];
          const lastReadAtMs = typeof userState?.lastReadAt === 'number' && userState.lastReadAt > 0 ? userState.lastReadAt : 0;
          const isGroupOrRoom = Boolean(c.groupChatId);
          const computedUnread = isGroupOrRoom
            ? rawMsgs.filter((m: any) => m.senderId !== currentUser._id && typeof m.createdAt === 'number' && m.createdAt > lastReadAtMs).length
            : rawMsgs.filter((m: any) => m.senderId !== currentUser._id && !m.isRead && (lastReadAtMs === 0 || (typeof m.createdAt === 'number' && m.createdAt > lastReadAtMs))).length;
          const markedUnread = Boolean(userState?.markedUnread);
          const unreadCount = computedUnread === 0 && markedUnread ? 1 : computedUnread;
          const isPinned = Boolean(userState?.pinnedAt);
          const pinnedAt = typeof userState?.pinnedAt === 'number' ? userState.pinnedAt : null;
          const isArchived = Boolean(userState?.archivedAt);
          const archivedAt = typeof userState?.archivedAt === 'number' ? userState.archivedAt : null;
          const isMuted = Boolean(typeof userState?.mutedUntil === 'number' && userState.mutedUntil > nowMs);

          let participant: Record<string, any> = {
            id: 'unknown', name: 'Lalao User', username: 'user', avatar: '', userType: 'person', followersCount: 0, followingCount: 0, isFollowing: false,
          };
          let groupChat: Record<string, any> | undefined;

          if (c.groupChatId) {
            const g: any = groupsMap.get(String(c.groupChatId));
            groupChat = g ? {
              id: g._id,
              name: g.name || 'Group Chat',
              username: g.username,
              description: g.description || '',
              avatarUrl: g.avatarUrl || '',
              creatorId: g.creatorId,
              memberIds: g.memberIds || [],
              interests: g.interests || [],
              isChatroom: Boolean(g.isChatroom),
            } : { id: c.groupChatId, name: 'Group Chat', memberIds: [] };
            participant = {
              id: groupChat.id,
              name: groupChat.name,
              username: groupChat.username || 'group',
              avatar: groupChat.avatarUrl || '',
              userType: 'organization',
              followersCount: (groupChat.memberIds || []).length,
              followingCount: 0,
              isFollowing: true,
            };
          } else if (c.pageB) {
            const p: any = pagesMap.get(String(c.pageB));
            if (p) {
              participant = {
                id: p._id,
                name: p.name || 'Page',
                username: p.username || 'page',
                avatar: p.avatar || '',
                userType: p.type || 'business',
                followersCount: p.followersCount ?? 0,
                followingCount: 0,
                isFollowing: false,
              };
            }
          } else {
            const otherId = c.userA === currentUser._id ? c.userB : c.userA;
            const u: any = otherId ? usersMap.get(String(otherId)) : null;
            if (u) {
              participant = {
                id: u._id,
                name: u.name || 'User',
                username: u.username || 'user',
                avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
                userType: u.userType || 'person',
                bio: u.bio || '',
                location: u.locationName || '',
                followersCount: u.followersCount ?? 0,
                followingCount: u.followingCount ?? 0,
                isFollowing: false,
                publicIdentityType: u.publicIdentityType || 'display_name',
                ...resolveUserVerification(u),
              };
            }
          }

          return [{
            id: cid,
            participant,
            groupChat,
            isGroup: Boolean(c.groupChatId),
            pageB: c.pageB ?? undefined,
            lastMessage: lastMsg ? (lastMsg.text || (lastMsg.type === 'audio' ? 'Voice message' : 'Attachment')) : 'Start a conversation',
            timestamp: formatRelativeTime(lastMsg?.createdAt ?? c.updatedAt),
            updatedAt: lastMsg?.createdAt ?? c.updatedAt,
            unreadCount,
            isPinned,
            pinnedAt,
            isArchived,
            archivedAt,
            isMuted,
            markedUnread,
            deletedAt: deletedAtMs,
            wallpaperUrl: wallpapersMap.get(cid) ?? null,
            messages: formattedMsgs,
          }];
        });

        enriched.sort((a: any, b: any) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          if (a.isPinned && b.isPinned) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
          return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
        });

        return Response.json(enriched);
      }

      if (operation === 'listConversationsPage') {
        const limit = Math.min(50, Math.max(1, Number(args.limit ?? 20)));
        const cursorUpdatedAt = typeof args.cursorUpdatedAt === 'number' ? args.cursorUpdatedAt : null;
        const cursorId = typeof args.cursorId === 'string' && args.cursorId.trim() ? args.cursorId.trim() : null;
        const includeArchived = Boolean(args.includeArchived);

        const { data, error } = await admin.rpc('get_lalao_conversations', { p_caller_id: currentUser._id });
        if (error || !Array.isArray(data)) {
          return jsonError('Could not load conversations. Please try again.', 500);
        }
        if (data.length === 0) {
          return Response.json({
            items: [],
            nextCursor: null,
            hasMore: false,
            tabUnreadSummary: { hasUnreadChats: false, hasUnreadRooms: false, unreadRoomConversationIds: [] },
          });
        }

        const convIds = data.map((c: any) => String(c.id || c._id));
        const otherUserIds = [...new Set(data.flatMap((c: any) => {
          if (c.groupChatId) return [];
          const other = c.userA === currentUser._id ? c.userB : c.userA;
          return typeof other === 'string' && other ? [other] : [];
        }))];
        const pageIds = [...new Set(data.map((c: any) => c.pageB).filter((id: any): id is string => typeof id === 'string' && Boolean(id)))];
        const groupIds = [...new Set(data.map((c: any) => c.groupChatId).filter((id: any): id is string => typeof id === 'string' && Boolean(id)))];

        const [usersRes, pagesRes, groupsRes, msgsRes, statesRes, convMetaRes] = await Promise.all([
          otherUserIds.length ? admin.from('users').select(feedUserSelect).in('_id', otherUserIds) : Promise.resolve({ data: [] }),
          pageIds.length ? admin.from('pages').select('_id,name,username,avatar,type,badge,followersCount,location').in('_id', pageIds) : Promise.resolve({ data: [] }),
          groupIds.length ? admin.from('groupChats').select('*').in('_id', groupIds) : Promise.resolve({ data: [] }),
          admin.from('messages').select('*').in('conversationId', convIds).order('createdAt', { ascending: false }).limit(Math.min(600, convIds.length * 25)),
          admin.from('conversationUserStates').select('*').eq('userId', currentUser._id).in('conversationId', convIds),
          admin.from('conversations').select('_id,wallpaperUrl').in('_id', convIds),
        ]);

        const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));
        const pagesMap = new Map((pagesRes.data ?? []).map((p: any) => [String(p._id), p]));
        const groupsMap = new Map((groupsRes.data ?? []).map((g: any) => [String(g._id), g]));
        const statesMap = new Map((statesRes.data ?? []).map((s: any) => [String(s.conversationId), s]));
        const wallpapersMap = new Map((convMetaRes.data ?? []).map((w: any) => [String(w._id), typeof w.wallpaperUrl === 'string' && w.wallpaperUrl ? w.wallpaperUrl : null]));

        const msgsByConv = new Map<string, any[]>();
        const nowMs = Date.now();
        for (const m of msgsRes.data ?? []) {
          if (m.isDeleted === true) continue;
          if (typeof m.expiresAt === 'number' && m.expiresAt > 0 && m.expiresAt <= nowMs) continue;
          const cid = String(m.conversationId);
          const arr = msgsByConv.get(cid) ?? [];
          if (arr.length < 30) arr.push(m);
          msgsByConv.set(cid, arr);
        }

        let hasUnreadChats = false;
        const unreadRoomConversationIds: string[] = [];

        const allEnriched = data.flatMap((c: any) => {
          const cid = String(c.id || c._id);
          const userState: any = statesMap.get(cid) ?? null;
          const deletedAtMs = typeof userState?.deletedAt === 'number' && userState.deletedAt > 0 ? userState.deletedAt : null;
          const allConvMsgs = [...(msgsByConv.get(cid) ?? [])].reverse();
          const rawMsgs = deletedAtMs !== null
            ? allConvMsgs.filter((m: any) => typeof m.createdAt === 'number' && m.createdAt > deletedAtMs)
            : allConvMsgs;

          if (deletedAtMs !== null && rawMsgs.length === 0) return [];

          const isGroupOrRoom = Boolean(c.groupChatId);
          const lastReadAtMs = typeof userState?.lastReadAt === 'number' && userState.lastReadAt > 0 ? userState.lastReadAt : 0;
          const computedUnread = isGroupOrRoom
            ? rawMsgs.filter((m: any) => m.senderId !== currentUser._id && typeof m.createdAt === 'number' && m.createdAt > lastReadAtMs).length
            : rawMsgs.filter((m: any) => m.senderId !== currentUser._id && !m.isRead && (lastReadAtMs === 0 || (typeof m.createdAt === 'number' && m.createdAt > lastReadAtMs))).length;
          const markedUnread = Boolean(userState?.markedUnread);
          const unreadCount = computedUnread === 0 && markedUnread ? 1 : computedUnread;
          const isArchived = Boolean(userState?.archivedAt);

          if (unreadCount > 0 && !isArchived) {
            if (isGroupOrRoom) {
              unreadRoomConversationIds.push(cid);
            } else {
              hasUnreadChats = true;
            }
          }

          if (!includeArchived && isArchived) return [];

          const formattedMsgs = rawMsgs.map((m: any) => {
            const sender: any = usersMap.get(String(m.senderId));
            return {
              id: m._id,
              senderId: m.senderId,
              senderName: sender?.name || 'User',
              senderAvatar: sanitizeAvatarUrl(sender?.avatarUrl) || sanitizeAvatarUrl(sender?.avatar) || '',
              text: m.viewOnce && m.viewOnceOpened
                ? `${m.type === 'image' ? 'Photo' : m.type === 'video' ? 'Video' : m.type === 'voice' ? 'Voice note' : m.type === 'audio' ? 'Audio' : m.type === 'sticker' ? 'Sticker' : m.type === 'gif' ? 'GIF' : m.type === 'file' ? 'File' : 'Message'} opened`
                : (m.viewOnce && m.senderId !== currentUser._id ? 'View Once message' : (m.text || '')),
              timestamp: formatRelativeTime(m.createdAt),
              createdAt: m.createdAt,
              isMine: m.senderId === currentUser._id,
              isRead: Boolean(m.isRead),
              status: m.isRead ? 'read' : 'delivered',
              type: m.type || 'text',
              mediaUrl: m.viewOnce && m.viewOnceOpened ? undefined : (typeof m.mediaStorageId === 'string' && m.mediaStorageId.startsWith('https://') ? m.mediaStorageId : undefined),
              mimeType: m.mimeType,
              fileName: m.fileName,
              fileSize: m.fileSize,
              audioUrl: typeof m.audioStorageId === 'string' && m.audioStorageId.startsWith('https://') ? m.audioStorageId : undefined,
              audioDuration: m.audioDuration,
              viewOnce: Boolean(m.viewOnce),
              viewOnceOpened: Boolean(m.viewOnceOpened),
              replyToMessageId: m.replyToMessageId,
              isEdited: Boolean(m.editedAt),
            };
          });

          const lastMsg = formattedMsgs[formattedMsgs.length - 1];
          const isPinned = Boolean(userState?.pinnedAt);
          const pinnedAt = typeof userState?.pinnedAt === 'number' ? userState.pinnedAt : null;
          const archivedAt = typeof userState?.archivedAt === 'number' ? userState.archivedAt : null;
          const isMuted = Boolean(typeof userState?.mutedUntil === 'number' && userState.mutedUntil > nowMs);

          let participant: Record<string, any> = {
            id: 'unknown', name: 'Lalao User', username: 'user', avatar: '', userType: 'person', followersCount: 0, followingCount: 0, isFollowing: false,
          };
          let groupChat: Record<string, any> | undefined;

          if (c.groupChatId) {
            const g: any = groupsMap.get(String(c.groupChatId));
            groupChat = g ? {
              id: g._id,
              name: g.name || 'Group Chat',
              username: g.username,
              description: g.description || '',
              avatarUrl: g.avatarUrl || '',
              creatorId: g.creatorId,
              memberIds: g.memberIds || [],
              interests: g.interests || [],
              isChatroom: Boolean(g.isChatroom),
            } : { id: c.groupChatId, name: 'Group Chat', memberIds: [] };
            participant = {
              id: groupChat.id,
              name: groupChat.name,
              username: groupChat.username || 'group',
              avatar: groupChat.avatarUrl || '',
              userType: 'organization',
              followersCount: (groupChat.memberIds || []).length,
              followingCount: 0,
              isFollowing: true,
            };
          } else if (c.pageB) {
            const p: any = pagesMap.get(String(c.pageB));
            if (p) {
              participant = {
                id: p._id,
                name: p.name || 'Page',
                username: p.username || 'page',
                avatar: p.avatar || '',
                userType: p.type || 'business',
                followersCount: p.followersCount ?? 0,
                followingCount: 0,
                isFollowing: false,
              };
            }
          } else {
            const otherId = c.userA === currentUser._id ? c.userB : c.userA;
            const u: any = otherId ? usersMap.get(String(otherId)) : null;
            if (u) {
              participant = {
                id: u._id,
                name: u.name || 'User',
                username: u.username || 'user',
                avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
                userType: u.userType || 'person',
                bio: u.bio || '',
                location: u.locationName || '',
                followersCount: u.followersCount ?? 0,
                followingCount: u.followingCount ?? 0,
                isFollowing: false,
                publicIdentityType: u.publicIdentityType || 'display_name',
                ...resolveUserVerification(u),
              };
            }
          }

          return [{
            id: cid,
            participant,
            groupChat,
            isGroup: isGroupOrRoom,
            pageB: c.pageB ?? undefined,
            lastMessage: lastMsg ? (lastMsg.text || (lastMsg.type === 'audio' ? 'Voice message' : 'Attachment')) : 'Start a conversation',
            timestamp: formatRelativeTime(lastMsg?.createdAt ?? c.updatedAt),
            updatedAt: Number(lastMsg?.createdAt ?? c.updatedAt ?? 0),
            unreadCount,
            isPinned,
            pinnedAt,
            isArchived,
            archivedAt,
            isMuted,
            markedUnread,
            deletedAt: deletedAtMs,
            wallpaperUrl: wallpapersMap.get(cid) ?? null,
            messages: formattedMsgs,
          }];
        });

        allEnriched.sort((a: any, b: any) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          if (a.isPinned && b.isPinned) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
          if ((b.updatedAt ?? 0) !== (a.updatedAt ?? 0)) return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
          return String(b.id).localeCompare(String(a.id));
        });

        const afterCursor = cursorUpdatedAt !== null
          ? allEnriched.filter((item: any) => {
              if (item.isPinned) return false;
              const ts = Number(item.updatedAt ?? 0);
              if (ts < cursorUpdatedAt) return true;
              if (ts === cursorUpdatedAt && cursorId) return String(item.id).localeCompare(cursorId) < 0;
              return false;
            })
          : allEnriched;

        const pageItems = afterCursor.slice(0, limit);
        const hasMore = afterCursor.length > limit;
        const lastItem = pageItems[pageItems.length - 1];
        const nextCursor = hasMore && lastItem
          ? { updatedAt: Number(lastItem.updatedAt ?? 0), id: String(lastItem.id) }
          : null;

        return Response.json({
          items: pageItems,
          nextCursor,
          hasMore,
          tabUnreadSummary: {
            hasUnreadChats,
            hasUnreadRooms: unreadRoomConversationIds.length > 0,
            unreadRoomConversationIds,
          },
        });
      }

      if (operation === 'getConversationMessages') {
        const conversationId = typeof args.conversationId === 'string' ? args.conversationId : '';
        if (!conversationId) return jsonError('Conversation ID is required.', 400);
        const limit = Math.min(100, Math.max(1, Number(args.limit ?? 50)));
        const beforeMs = typeof args.beforeMs === 'number' ? args.beforeMs : null;

        // Verify caller is a member of this conversation
        const { data: conv } = await admin
          .from('conversations')
          .select('_id,userA,userB,groupChatId,pageB')
          .eq('_id', conversationId)
          .maybeSingle();
        if (!conv) return jsonError('Conversation not found.', 404);
        const isDirectMember = conv.userA === currentUser._id || conv.userB === currentUser._id;
        let isAuthorized = isDirectMember;
        if (!isAuthorized && conv.groupChatId) {
          const { data: gm } = await admin
            .from('groupMembers')
            .select('_id')
            .eq('groupId', conv.groupChatId)
            .eq('userId', currentUser._id)
            .limit(1);
          isAuthorized = Array.isArray(gm) && gm.length > 0;
        }
        if (!isAuthorized) return jsonError('Not authorized to view this conversation.', 403);

        const { data: userConvState } = await admin
          .from('conversationUserStates')
          .select('deletedAt')
          .eq('conversationId', conversationId)
          .eq('userId', currentUser._id)
          .maybeSingle();
        const userDeletedAtMs = typeof userConvState?.deletedAt === 'number' && userConvState.deletedAt > 0
          ? userConvState.deletedAt
          : null;

        let q = admin
          .from('messages')
          .select('*')
          .eq('conversationId', conversationId)
          .order('createdAt', { ascending: false })
          .limit(limit);
        if (beforeMs !== null) {
          q = q.lt('createdAt', beforeMs);
        }
        if (userDeletedAtMs !== null) {
          q = q.gt('createdAt', userDeletedAtMs);
        }
        const { data, error } = await q;
        if (error) return jsonError(error.message || 'Could not load messages.', 400);
        const nowMs = Date.now();
        const rows = (Array.isArray(data) ? data : []).filter(
          (m: any) => m.isDeleted !== true && !(typeof m.expiresAt === 'number' && m.expiresAt > 0 && m.expiresAt <= nowMs),
        );
        return Response.json(rows.reverse().map((m: any) => ({
          id: m.id || m._id,
          senderId: m.senderId,
          text: m.viewOnce && m.viewOnceOpened
            ? `${m.type === 'image' ? 'Photo' : m.type === 'video' ? 'Video' : m.type === 'voice' ? 'Voice note' : m.type === 'audio' ? 'Audio' : m.type === 'sticker' ? 'Sticker' : m.type === 'gif' ? 'GIF' : m.type === 'file' ? 'File' : 'Message'} opened`
            : (m.viewOnce && m.senderId !== currentUser._id ? 'View Once message' : (m.text || '')),
          timestamp: formatRelativeTime(m.createdAt),
          createdAt: m.createdAt,
          isMine: m.senderId === currentUser._id,
          isRead: Boolean(m.isRead),
          status: m.isRead ? 'read' : 'delivered',
          type: m.type || 'text',
          mediaUrl: m.viewOnce && (m.viewOnceOpened || m.senderId !== currentUser._id) ? undefined : (typeof m.mediaStorageId === 'string' && m.mediaStorageId.startsWith('https://') ? m.mediaStorageId : undefined),
          audioUrl: m.viewOnce && (m.viewOnceOpened || m.senderId !== currentUser._id) ? undefined : (typeof m.audioStorageId === 'string' && m.audioStorageId.startsWith('https://') ? m.audioStorageId : undefined),
          audioDuration: m.audioDuration,
          viewOnce: Boolean(m.viewOnce),
          viewOnceOpened: Boolean(m.viewOnceOpened),
          replyToMessageId: m.replyToMessageId,
        })));
      }

      if (operation === 'updateDisappearingMessages') {
        const validModes = new Set(['off', 'after_read', '24_hours', '7_days', '1_month', 'custom']);
        const mode = typeof args.mode === 'string' && validModes.has(args.mode) ? args.mode : 'off';
        const customValue = typeof args.customValue === 'number' ? Math.max(1, Math.floor(args.customValue)) : null;
        const customUnit = typeof args.customUnit === 'string' ? args.customUnit : null;
        await admin
          .from('users')
          .update({
            disappearingMode: mode,
            disappearingCustomValue: customValue,
            disappearingCustomUnit: customUnit,
          })
          .eq('_id', currentUser._id);
        return Response.json({ success: true, mode, customValue, customUnit });
      }

      if (operation === 'markViewOnceOpened') {
        const messageId = typeof args.messageId === 'string' ? args.messageId.trim() : '';
        if (!messageId) return jsonError('Message ID is required.', 400);

        const { data: msgRow, error: fetchErr } = await admin
          .from('messages')
          .select('*')
          .eq('_id', messageId)
          .maybeSingle();
        if (fetchErr || !msgRow) return jsonError('Message not found.', 404);
        if (!msgRow.viewOnce) return jsonError('This message is not a View Once message.', 400);
        if (msgRow.senderId === currentUser._id) {
          return jsonError('Sender cannot consume their own View Once message.', 403);
        }

        // Enforce conversation membership so unrelated users can never access or consume View Once media
        const { data: convRow } = await admin
          .from('conversations')
          .select('_id,userA,userB,groupChatId')
          .eq('_id', msgRow.conversationId)
          .maybeSingle();
        let isConvMember = Boolean(convRow && (convRow.userA === currentUser._id || convRow.userB === currentUser._id));
        if (!isConvMember && convRow?.groupChatId) {
          const { data: gm } = await admin
            .from('groupMembers')
            .select('_id')
            .eq('groupId', convRow.groupChatId)
            .eq('userId', currentUser._id)
            .limit(1);
          isConvMember = Array.isArray(gm) && gm.length > 0;
        }
        if (!isConvMember) {
          return jsonError('Not authorized to open this View Once message.', 403);
        }

        // Atomic one-time consumption guard: supports both viewOnceOpened IS NULL and false,
        // and writes to the real public."messages"."viewedAt" column.
        const { data: consumedRow, error: consumeErr } = await admin
          .from('messages')
          .update({ viewOnceOpened: true, viewedAt: Date.now() })
          .eq('_id', messageId)
          .eq('viewOnce', true)
          .or('viewOnceOpened.is.null,viewOnceOpened.eq.false')
          .select('*')
          .maybeSingle();

        if (consumeErr || !consumedRow) {
          return jsonError('This message has already been viewed.', 410);
        }

        const resolveViewOnceMedia = async (val: any) => {
          if (typeof val !== 'string' || !val) return undefined;
          if (val.startsWith('https://')) return val;
          // Prefer short-lived 60-second signed URL over permanent public URL for View Once media
          const { data: signed } = await admin.storage.from('media').createSignedUrl(val, 60);
          if (signed?.signedUrl) return signed.signedUrl;
          return admin.storage.from('media').getPublicUrl(val).data?.publicUrl;
        };

        const [mediaUrl, audioUrl] = await Promise.all([
          resolveViewOnceMedia(consumedRow.mediaStorageId),
          resolveViewOnceMedia(consumedRow.audioStorageId),
        ]);

        return Response.json({
          success: true,
          id: consumedRow._id,
          type: consumedRow.type || 'text',
          text: consumedRow.text || '',
          mediaUrl,
          audioUrl,
          audioDuration: consumedRow.audioDuration ?? undefined,
          fileName: consumedRow.fileName ?? undefined,
        });
      }


      if (operation === 'sendMessage') {
        if (Object.keys(args).some((key) => !['conversationId', 'text', 'pageSenderId', 'replyToMessageId', 'type', 'mediaStorageId', 'mimeType', 'fileName', 'fileSize', 'audioStorageId', 'audioDuration', 'viewOnce'].includes(key))) return jsonError('Invalid message request.', 400);
        const conversationId = typeof args.conversationId === 'string' ? args.conversationId : '';
        const text = typeof args.text === 'string' ? args.text : '';
        const pageSenderId = typeof args.pageSenderId === 'string' ? args.pageSenderId : null;
        const replyToMessageId = typeof args.replyToMessageId === 'string' ? args.replyToMessageId : null;
        const type = typeof args.type === 'string' ? args.type : 'text';
        const mediaStorageId = typeof args.mediaStorageId === 'string' ? args.mediaStorageId : null;
        const mimeType = typeof args.mimeType === 'string' ? args.mimeType : null;
        const fileName = typeof args.fileName === 'string' ? args.fileName : null;
        const fileSize = typeof args.fileSize === 'number' ? args.fileSize : null;
        const audioStorageId = typeof args.audioStorageId === 'string' ? args.audioStorageId : null;
        const audioDuration = typeof args.audioDuration === 'number' ? args.audioDuration : null;
        const viewOnce = Boolean(args.viewOnce);

        if (!conversationId) return jsonError('Conversation ID is required.', 400);
        if (!text && !mediaStorageId) return jsonError('Message text or media is required.', 400);

        // Enforce connection-first & block rules for direct private conversations (chatrooms remain independent)
        const { data: convMeta } = await admin
          .from('conversations')
          .select('_id,userA,userB,groupChatId,pageB')
          .eq('_id', conversationId)
          .maybeSingle();

        if (convMeta && !convMeta.groupChatId && !convMeta.pageB) {
          const otherUserId = convMeta.userA === currentUser._id ? convMeta.userB : convMeta.userA;
          if (otherUserId) {
            const { data: blockRows } = await admin
              .from('userBlocks')
              .select('_id')
              .or(`and(blockerId.eq.${currentUser._id},blockedId.eq.${otherUserId}),and(blockerId.eq.${otherUserId},blockedId.eq.${currentUser._id})`)
              .limit(1);
            if (Array.isArray(blockRows) && blockRows.length > 0) {
              return jsonError('You cannot send messages because this user is blocked.', 403);
            }
          }
        }

        const { data, error } = await admin.rpc('send_lalao_message', {
          p_caller_id: currentUser._id,
          p_conversation_id: conversationId,
          p_text: text,
          p_page_sender_id: pageSenderId,
          p_reply_to_message_id: replyToMessageId,
          p_type: type,
          p_media_storage_id: mediaStorageId,
          p_mime_type: mimeType,
          p_file_name: fileName,
          p_file_size: fileSize,
          p_audio_storage_id: audioStorageId,
          p_audio_duration: audioDuration,
          p_view_once: viewOnce,
        });
        if (error) return jsonError(error.message || 'Could not send message. Please try again.', 400);
        if (typeof data !== 'string') return jsonError('Could not send message. Please try again.', 500);

        // Apply sender's exact Disappearing Messages setting (Off => null / never expires)
        const dMode = String((currentUser as any).disappearingMode || 'off');
        const sentNow = Date.now();
        const DAY_MS = 24 * 60 * 60 * 1000;
        let expiresAt: number | null = null;
        if (dMode === '24_hours') {
          expiresAt = sentNow + DAY_MS;
        } else if (dMode === '7_days') {
          expiresAt = sentNow + 7 * DAY_MS;
        } else if (dMode === '1_month') {
          const d = new Date(sentNow);
          const nextM = d.getUTCMonth() + 1;
          const targetYear = d.getUTCFullYear() + Math.floor(nextM / 12);
          const normM = nextM % 12;
          const maxDay = new Date(Date.UTC(targetYear, normM + 1, 0)).getUTCDate();
          expiresAt = Date.UTC(
            targetYear,
            normM,
            Math.min(d.getUTCDate(), maxDay),
            d.getUTCHours(),
            d.getUTCMinutes(),
            d.getUTCSeconds(),
            d.getUTCMilliseconds(),
          );
        }
        if (expiresAt !== null) {
          await admin.from('messages').update({ expiresAt }).eq('_id', data).then(() => null, () => null);
        }

        return Response.json({ messageId: data });
      }

      if (operation === 'editMessage') {
        if (Object.keys(args).some((key) => key !== 'messageId' && key !== 'text')) return jsonError('Invalid message edit request.', 400);
        const messageId = typeof args.messageId === 'string' ? args.messageId : '';
        const text = typeof args.text === 'string' ? args.text : '';
        if (!messageId) return jsonError('Message ID is required.', 400);
        if (!text) return jsonError('Text is required.', 400);

        const { data, error } = await admin.rpc('edit_lalao_message', {
          p_caller_id: currentUser._id,
          p_message_id: messageId,
          p_text: text,
        });
        if (error) return jsonError(error.message || 'Could not edit message. Please try again.', 400);
        return Response.json({ messageId: data });
      }

      if (operation === 'deleteMessage') {
        if (Object.keys(args).some((key) => key !== 'messageId')) return jsonError('Invalid message delete request.', 400);
        const messageId = typeof args.messageId === 'string' ? args.messageId : '';
        if (!messageId) return jsonError('Message ID is required.', 400);

        const { data, error } = await admin.rpc('delete_lalao_message', {
          p_caller_id: currentUser._id,
          p_message_id: messageId,
        });
        if (error) return jsonError(error.message || 'Could not delete message. Please try again.', 400);
        return Response.json({ messageId: data });
      }

      if (operation === 'markConversationRead') {
        if (Object.keys(args).some((key) => key !== 'conversationId')) return jsonError('Invalid conversation read request.', 400);
        const conversationId = typeof args.conversationId === 'string' ? args.conversationId : '';
        if (!conversationId) return jsonError('Conversation ID is required.', 400);

        const readStartedAt = Date.now();
        const { data, error } = await admin.rpc('mark_lalao_conversation_read', {
          p_caller_id: currentUser._id,
          p_conversation_id: conversationId,
        });
        if (error) return jsonError(error.message || 'Could not mark conversation as read. Please try again.', 400);

        // If the sender uses After Read, expire only messages newly read in this request.
        // Keep them visible for one minute, matching the "shortly after" setting description.
        // Off, 24_hours, 7_days, and 1_month messages are NEVER touched by reading.
        const { data: convMeta } = await admin
          .from('conversations')
          .select('userA,userB,groupChatId')
          .eq('_id', conversationId)
          .maybeSingle();
        if (convMeta && !convMeta.groupChatId) {
          const otherUserId = convMeta.userA === currentUser._id ? convMeta.userB : convMeta.userA;
          if (otherUserId) {
            const { data: otherUser } = await admin
              .from('users')
              .select('disappearingMode')
              .eq('_id', otherUserId)
              .maybeSingle();
            if (otherUser?.disappearingMode === 'after_read') {
              const readAtUpperBound = Date.now() + MESSAGE_READ_CLOCK_SKEW_MS;
              await admin
                .from('messages')
                .update({ expiresAt: Date.now() + AFTER_READ_MESSAGE_TTL_MS })
                .eq('conversationId', conversationId)
                .eq('senderId', otherUserId)
                .eq('isRead', true)
                .is('expiresAt', null)
                .gte('readAt', readStartedAt - MESSAGE_READ_CLOCK_SKEW_MS)
                .lte('readAt', readAtUpperBound)
                .then(() => null, () => null);
            }
          }
        }

        // Persist per-user lastReadAt watermark and clear any manual "Mark as Unread" flag
        const nowReadMs = Date.now();
        await admin
          .from('conversationUserStates')
          .upsert(
            {
              _id: `convstate_${conversationId}_${currentUser._id}`,
              conversationId,
              userId: currentUser._id,
              lastReadAt: nowReadMs,
              markedUnread: false,
              updatedAt: nowReadMs,
            },
            { onConflict: 'conversationId,userId' },
          )
          .then(() => null, () => null);

        return Response.json({ conversationId: data });
      }

      if (
        operation === 'deleteConversationForUser' ||
        operation === 'archiveConversation' ||
        operation === 'pinConversation' ||
        operation === 'muteConversation' ||
        operation === 'markConversationUnread'
      ) {
        const conversationId = typeof args.conversationId === 'string' ? args.conversationId.trim() : '';
        if (!conversationId) return jsonError('Conversation ID is required.', 400);

        const { data: conv } = await admin
          .from('conversations')
          .select('_id,userA,userB,groupChatId')
          .eq('_id', conversationId)
          .maybeSingle();
        if (!conv) return jsonError('Conversation not found.', 404);

        let isAuthorized = conv.userA === currentUser._id || conv.userB === currentUser._id;
        if (!isAuthorized && conv.groupChatId) {
          const { data: gm } = await admin
            .from('groupMembers')
            .select('_id')
            .eq('groupId', conv.groupChatId)
            .eq('userId', currentUser._id)
            .limit(1);
          isAuthorized = Array.isArray(gm) && gm.length > 0;
        }
        if (!isAuthorized) return jsonError('Not authorized to manage this conversation.', 403);

        const nowMs = Date.now();
        const { data: existingState } = await admin
          .from('conversationUserStates')
          .select('*')
          .eq('conversationId', conversationId)
          .eq('userId', currentUser._id)
          .maybeSingle();

        const nextState: Record<string, any> = {
          _id: existingState?._id || `convstate_${conversationId}_${currentUser._id}`,
          conversationId,
          userId: currentUser._id,
          deletedAt: existingState?.deletedAt ?? null,
          archivedAt: existingState?.archivedAt ?? null,
          pinnedAt: existingState?.pinnedAt ?? null,
          mutedUntil: existingState?.mutedUntil ?? null,
          markedUnread: Boolean(existingState?.markedUnread),
          updatedAt: nowMs,
        };

        if (operation === 'deleteConversationForUser') {
          nextState.deletedAt = nowMs;
          nextState.pinnedAt = null;
          nextState.archivedAt = null;
          nextState.markedUnread = false;
        } else if (operation === 'archiveConversation') {
          const archived = args.archived !== false;
          nextState.archivedAt = archived ? nowMs : null;
          if (archived) nextState.pinnedAt = null;
        } else if (operation === 'pinConversation') {
          const pinned = args.pinned !== false;
          nextState.pinnedAt = pinned ? nowMs : null;
          if (pinned) nextState.archivedAt = null;
        } else if (operation === 'muteConversation') {
          const muted = args.muted !== false;
          nextState.mutedUntil = muted ? 9999999999999 : null;
        } else if (operation === 'markConversationUnread') {
          nextState.markedUnread = args.unread !== false;
        }

        const { error: upsertErr } = await admin
          .from('conversationUserStates')
          .upsert(nextState, { onConflict: 'conversationId,userId' });
        if (upsertErr) return jsonError(upsertErr.message || 'Could not update conversation state.', 500);

        return Response.json({
          ok: true,
          conversationId,
          deletedAt: nextState.deletedAt,
          isArchived: Boolean(nextState.archivedAt),
          archivedAt: nextState.archivedAt,
          isPinned: Boolean(nextState.pinnedAt),
          pinnedAt: nextState.pinnedAt,
          isMuted: Boolean(nextState.mutedUntil && nextState.mutedUntil > nowMs),
          markedUnread: Boolean(nextState.markedUnread),
        });
      }

      if (operation === 'setConversationWallpaper') {
        const conversationId = typeof args.conversationId === 'string' ? args.conversationId.trim() : '';
        if (!conversationId) return jsonError('Conversation ID is required.', 400);
        const wallpaperUrl =
          args.wallpaperUrl === null || args.wallpaperUrl === ''
            ? null
            : typeof args.wallpaperUrl === 'string'
              ? args.wallpaperUrl.trim()
              : null;
        if (wallpaperUrl !== null && wallpaperUrl.length > 600_000) {
          return jsonError('Wallpaper image is too large. Please choose a smaller image.', 400);
        }

        const { data: conv } = await admin
          .from('conversations')
          .select('_id,userA,userB,groupChatId')
          .eq('_id', conversationId)
          .maybeSingle();
        if (!conv) return jsonError('Conversation not found.', 404);
        const isMember = conv.userA === currentUser._id || conv.userB === currentUser._id;
        if (!isMember) return jsonError('Not authorized to update wallpaper for this conversation.', 403);

        // Require an active Pro / Creator / Verified subscription to set a custom wallpaper
        if (wallpaperUrl !== null) {
          const { data: userRow } = await admin
            .from('users')
            .select('isVerified,verificationTier,subscriptionTier')
            .eq('_id', currentUser._id)
            .maybeSingle();
          const hasSub = Boolean(
            userRow?.isVerified ||
              (typeof userRow?.verificationTier === 'string' && userRow.verificationTier !== 'none') ||
              (typeof userRow?.subscriptionTier === 'string' && userRow.subscriptionTier !== 'free' && userRow.subscriptionTier !== 'none'),
          );
          if (!hasSub) {
            return jsonError('Chat wallpapers require an active Lalao Pro subscription.', 403);
          }
        }

        const nowMs = Date.now();
        const { error: updErr } = await admin
          .from('conversations')
          .update({
            wallpaperUrl,
            wallpaperUpdatedBy: currentUser._id,
            wallpaperUpdatedAt: nowMs,
          })
          .eq('_id', conversationId);
        if (updErr) return jsonError(updErr.message || 'Could not save wallpaper.', 500);

        return Response.json({
          ok: true,
          conversationId,
          wallpaperUrl,
          wallpaperUpdatedBy: currentUser._id,
          wallpaperUpdatedAt: nowMs,
        });
      }

      if (operation === 'createGroupChat') {
        if (Object.keys(args).some((key) => !['name', 'description', 'memberIds', 'avatarUrl', 'interests'].includes(key))) return jsonError('Invalid group chat request.', 400);
        const name = typeof args.name === 'string' ? args.name : '';
        const description = typeof args.description === 'string' ? args.description : null;
        if (args.memberIds !== undefined && !Array.isArray(args.memberIds)) return jsonError('Invalid group member list.', 400);
        const memberIds = Array.isArray(args.memberIds) ? args.memberIds : [];
        const avatarUrl = typeof args.avatarUrl === 'string' ? args.avatarUrl : null;
        const interests = Array.isArray(args.interests) ? args.interests : null;

        if (!name) return jsonError('Group name is required.', 400);
        if (memberIds.some((id) => typeof id !== 'string' || !id)) return jsonError('Invalid group member list.', 400);

        const { data, error } = await admin.rpc('create_lalao_group_chat', {
          p_caller_id: currentUser._id,
          p_name: name,
          p_description: description,
          p_member_ids: memberIds,
          p_avatar_url: avatarUrl,
          p_interests: interests,
        });
        if (error) return jsonError(error.message || 'Could not create group chat. Please try again.', 400);
        if (!data || typeof data !== 'object') return jsonError('Could not create group chat. Please try again.', 500);
        return Response.json(data);
      }

      if (operation === 'inviteUserToGroupChat') {
        if (Object.keys(args).some((key) => key !== 'groupChatId' && key !== 'userId')) return jsonError('Invalid group invitation request.', 400);
        const groupChatId = typeof args.groupChatId === 'string' ? args.groupChatId : '';
        const userId = typeof args.userId === 'string' ? args.userId : '';
        if (!groupChatId) return jsonError('Group chat ID is required.', 400);
        if (!userId) return jsonError('User ID is required.', 400);
        if (userId === currentUser._id) return jsonError('Cannot invite yourself to a group chat.', 400);

        const { data, error } = await admin.rpc('invite_lalao_to_group_chat', {
          p_caller_id: currentUser._id,
          p_group_chat_id: groupChatId,
          p_user_id: userId,
        });
        if (error) return jsonError(error.message || 'Could not invite user to group chat. Please try again.', 400);
        return Response.json({ groupChatId: data });
      }

      if (operation === 'startPageConversation') {
        if (Object.keys(args).some((key) => key !== 'pageId')) return jsonError('Invalid page conversation request.', 400);
        const pageId = typeof args.pageId === 'string' ? args.pageId : '';
        if (!pageId) return jsonError('Page ID is required.', 400);
        const { data, error } = await admin.rpc('start_lalao_page_conversation', {
          p_caller_id: currentUser._id,
          p_page_id: pageId,
        });
        if (error) return jsonError(error.message || 'Could not start page conversation. Please try again.', 400);
        if (typeof data !== 'string') return jsonError('Could not start page conversation. Please try again.', 500);
        return Response.json({ conversationId: data });
      }

      if (operation === 'listNotifications') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid notification request.', 400);
        const { data: recent, error: notificationError } = await admin.from('notifications')
          .select('_id,actorId,type,postId,targetExcerpt,isRead,createdAt')
          .eq('recipientId', currentUser._id)
          .order('createdAt', { ascending: false })
          .limit(100);
        if (notificationError) return jsonError('Could not load notifications. Please try again.', 500);

        const notifications = (recent ?? []).filter((item: any) => item.type !== 'message').slice(0, 50);
        const actorIds = [...new Set(notifications
          .filter((item: any) => item.type !== 'system_alert' && typeof item.actorId === 'string')
          .map((item: any) => item.actorId))];
        let usersById = new Map<string, Record<string, any>>();
        let followingIds = new Set<string>();
        if (actorIds.length) {
          const [usersResult, followsResult] = await Promise.all([
            admin.from('users').select([
              '_id', 'name', 'username', 'avatarUrl', 'userType',
              'followersCount', 'followingCount', 'verificationTier',
              'verificationStatus', 'verificationExpiresAt',
            ].join(',')).in('_id', actorIds),
            admin.from('follows').select('followingId')
              .eq('followerId', currentUser._id).in('followingId', actorIds),
          ]);
          if (usersResult.error || followsResult.error) {
            return jsonError('Could not load notifications. Please try again.', 500);
          }
          usersById = new Map<string, Record<string, any>>(
            (usersResult.data ?? []).map((user: any): [string, Record<string, any>] => [user._id, user]),
          );
          followingIds = new Set((followsResult.data ?? [])
            .map((row: any) => String(row.followingId)));
        }

        const textByType: Record<string, string> = {
          like: 'liked your post',
          comment: 'commented on your post',
          reply: 'replied to your comment',
          comment_like: 'liked your comment',
          reply_like: 'liked your reply',
          follow: 'started following you',
          rally_join: 'joined your rally',
          system_alert: 'sent you a system alert',
          message: 'sent you a message',
          mention: 'mentioned you',
        };
        const result = notifications.map((item: any) => {
          const actor = item.type === 'system_alert' ? null : usersById.get(item.actorId);
          const verification = resolveUserVerification(actor);
          return {
            id: item._id,
            type: item.type,
            text: textByType[item.type] ?? 'interacted with your content',
            actor: actor ? {
              id: actor._id,
              name: actor.name ?? 'User',
              username: actor.username ?? 'user',
              avatar: sanitizeAvatarUrl(actor.avatarUrl) || sanitizeAvatarUrl(actor.avatar),
              userType: actor.userType ?? 'person',
              followersCount: actor.followersCount ?? 0,
              followingCount: actor.followingCount ?? 0,
              isFollowing: followingIds.has(actor._id),
              ...verification,
            } : null,
            targetId: item.postId ?? null,
            targetExcerpt: item.targetExcerpt ?? null,
            isRead: item.isRead,
            timestamp: formatRelativeTime(item.createdAt),
            createdAt: item.createdAt,
          };
        });
        return Response.json(result);
      }

      if (operation === 'getUnreadNotificationCount') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid notification request.', 400);
        const { data: unread, error } = await admin.from('notifications')
          .select('_id,type')
          .eq('recipientId', currentUser._id)
          .eq('isRead', false)
          .order('createdAt', { ascending: true })
          .limit(150);
        if (error) return jsonError('Could not load unread notifications. Please try again.', 500);
        const socialUnread = (unread ?? []).filter((item: any) => item.type !== 'message');
        return Response.json(Math.min(socialUnread.length, 100));
      }

      if (operation === 'markAllNotificationsRead' || operation === 'markNotificationRead') {
        const notificationId = operation === 'markNotificationRead' ? args.id : undefined;
        if (
          (operation === 'markNotificationRead' &&
            (Object.keys(args).length !== 1 || typeof notificationId !== 'string' || !notificationId)) ||
          (operation === 'markAllNotificationsRead' && Object.keys(args).length !== 0)
        ) {
          return jsonError('Invalid notification request.', 400);
        }
        const { data, error } = await admin.rpc('mark_lalao_user_notifications_read', {
          p_user_id: currentUser._id,
          p_notification_id: notificationId ?? null,
        });
        if (error) {
          if (error.code === 'P0002') return jsonError('Notification not found.', 404);
          if (error.code === '42501') return jsonError('Unauthorized notification access.', 403);
          if (error.code === '22023') return jsonError('Invalid notification request.', 400);
          return jsonError('Could not update notifications. Please try again.', 500);
        }
        return Response.json(operation === 'markAllNotificationsRead' ? { count: data } : null);
      }

      if (operation === 'hasActivePushToken') {
        if (Object.keys(args).length !== 0) return jsonError('Invalid push status request.', 400);
        const [webPushResult, fcmResult] = await Promise.all([
          admin.from('pushSubscriptions').select('_id')
            .eq('userId', currentUser._id).eq('isActive', true).limit(1),
          admin.from('fcmTokens').select('_id')
            .eq('userId', currentUser._id).limit(1),
        ]);
        if (webPushResult.error || fcmResult.error) {
          return jsonError('Could not load push status. Please try again.', 500);
        }
        return Response.json(Boolean(webPushResult.data?.length || fcmResult.data?.length));
      }

      if (operation === 'upsertWebPushSubscription') {
        if (
          Object.keys(args).some((key) => !['endpoint', 'p256dh', 'auth', 'userAgent'].includes(key)) ||
          typeof args.endpoint !== 'string' ||
          typeof args.p256dh !== 'string' ||
          typeof args.auth !== 'string' ||
          (args.userAgent !== undefined && typeof args.userAgent !== 'string')
        ) {
          return jsonError('Invalid Web Push subscription.', 400);
        }
        let endpoint: URL;
        try {
          endpoint = new URL(args.endpoint);
        } catch {
          return jsonError('Invalid Web Push subscription.', 400);
        }
        if (
          endpoint.protocol !== 'https:' ||
          endpoint.username ||
          endpoint.password ||
          endpoint.hash ||
          args.endpoint.length > 4096 ||
          args.p256dh.length < 16 ||
          args.p256dh.length > 256 ||
          args.auth.length < 8 ||
          args.auth.length > 128 ||
          (typeof args.userAgent === 'string' && args.userAgent.length > 1024)
        ) {
          return jsonError('Invalid Web Push subscription.', 400);
        }
        const { data, error } = await admin.rpc('upsert_lalao_web_push_subscription', {
          p_user_id: currentUser._id,
          p_endpoint: args.endpoint,
          p_p256dh: args.p256dh,
          p_auth: args.auth,
          p_user_agent: args.userAgent ?? null,
        });
        if (error) {
          if (error.code === '22023') return jsonError('Invalid Web Push subscription.', 400);
          return jsonError('Could not save push subscription. Please try again.', 500);
        }
        return Response.json(data);
      }

      if (operation === 'deactivateWebPushSubscription') {
        if (Object.keys(args).length !== 1 || typeof args.endpoint !== 'string' || !args.endpoint) {
          return jsonError('Invalid Web Push subscription request.', 400);
        }
        const { data, error } = await admin.rpc('deactivate_lalao_web_push_subscription', {
          p_user_id: currentUser._id,
          p_endpoint: args.endpoint,
        });
        if (error) return jsonError('Could not deactivate push subscription. Please try again.', 500);
        return Response.json(Boolean(data));
      }

      if (operation === 'registerFcmToken') {
        if (
          Object.keys(args).some((key) => !['token', 'platform', 'appId', 'userAgent'].includes(key)) ||
          typeof args.token !== 'string'
        ) {
          return jsonError('Invalid FCM token request.', 400);
        }
        const token = args.token.trim();
        const platform = typeof args.platform === 'string' ? args.platform.trim().toLowerCase() : 'android';
        const appId = typeof args.appId === 'string' ? args.appId.trim() : 'com.lalao.app';
        if (
          token.length < 16 ||
          token.length > 4096 ||
          /\s/.test(token) ||
          !['android', 'ios', 'web'].includes(platform) ||
          appId.length === 0 ||
          appId.length > 128
        ) {
          return jsonError('Invalid FCM token request.', 400);
        }
        const userAgent =
          typeof args.userAgent === 'string' && args.userAgent.trim().length > 0
            ? args.userAgent.trim().slice(0, 512)
            : `${platform}/${appId}`;
        const now = Date.now();

        const { data: existingRows, error: lookupError } = await admin
          .from('fcmTokens')
          .select('_id,userId')
          .eq('token', token);
        if (lookupError) {
          return jsonError('Could not register FCM token. Please try again.', 500);
        }

        const ownedRow = (existingRows ?? []).find((row) => row.userId === currentUser._id);
        const foreignIds = (existingRows ?? [])
          .filter((row) => row.userId !== currentUser._id)
          .map((row) => row._id);

        if (foreignIds.length > 0) {
          const { error: cleanupError } = await admin
            .from('fcmTokens')
            .delete()
            .in('_id', foreignIds);
          if (cleanupError) {
            return jsonError('Could not register FCM token. Please try again.', 500);
          }
        }

        if (ownedRow) {
          const { error: updateError } = await admin
            .from('fcmTokens')
            .update({ userAgent, updatedAt: now })
            .eq('_id', ownedRow._id)
            .eq('userId', currentUser._id);
          if (updateError) {
            return jsonError('Could not register FCM token. Please try again.', 500);
          }
        } else {
          const { error: insertError } = await admin.from('fcmTokens').insert({
            _id: crypto.randomUUID(),
            userId: currentUser._id,
            token,
            userAgent,
            createdAt: now,
            updatedAt: now,
          });
          if (insertError) {
            return jsonError('Could not register FCM token. Please try again.', 500);
          }
        }
        return Response.json({ registered: true, platform, appId });
      }

      if (operation === 'unregisterFcmToken') {
        if (Object.keys(args).length !== 1 || typeof args.token !== 'string') {
          return jsonError('Invalid FCM token unregister request.', 400);
        }
        const token = args.token.trim();
        if (token.length === 0 || token.length > 4096) {
          return jsonError('Invalid FCM token unregister request.', 400);
        }
        const { error } = await admin
          .from('fcmTokens')
          .delete()
          .eq('userId', currentUser._id)
          .eq('token', token);
        if (error) {
          return jsonError('Could not unregister FCM token. Please try again.', 500);
        }
        return Response.json({ unregistered: true });
      }

      if (operation === 'toggleLikePost' || operation === 'toggleLikeComment') {
        const targetKey = operation === 'toggleLikePost' ? 'postId' : 'commentId';
        if (
          Object.keys(args).length !== 1 ||
          typeof args[targetKey] !== 'string' ||
          !args[targetKey]
        ) {
          return jsonError('Invalid like request.', 400);
        }
        const { data, error } = await admin.rpc(
          operation === 'toggleLikePost' ? 'toggle_lalao_post_like' : 'toggle_lalao_comment_like',
          operation === 'toggleLikePost'
            ? { p_user_id: currentUser._id, p_post_id: args.postId }
            : { p_user_id: currentUser._id, p_comment_id: args.commentId },
        );
        if (error) {
          if (error.code === 'P0002') return jsonError('Post or comment not found.', 404);
          if (error.code === '22023') return jsonError('Invalid like request.', 400);
          return jsonError('Could not update this like. Please try again.', 500);
        }
        if (!data || typeof data !== 'object' || typeof data.liked !== 'boolean' || typeof data.likesCount !== 'number') {
          return jsonError('Could not update this like. Please try again.', 500);
        }
        return Response.json({ liked: data.liked, likesCount: data.likesCount });
      }

      if (operation === 'toggleFollowUser') {
        if (Object.keys(args).length !== 1 || typeof args.targetUserId !== 'string' || !args.targetUserId) {
          return jsonError('Invalid follow request.', 400);
        }
        if (args.targetUserId === currentUser._id) return jsonError('Cannot follow yourself.', 400);

        const { data, error } = await admin.rpc('toggle_lalao_user_follow', {
          p_follower_id: currentUser._id,
          p_target_user_id: args.targetUserId,
        });
        if (error) {
          if (error.code === 'P0002') return jsonError('User not found.', 404);
          if (error.code === '22023') return jsonError('Invalid follow request.', 400);
          if (error.code === '23505') return jsonError('Could not update this follow. Please try again.', 409);
          return jsonError('Could not update this follow. Please try again.', 500);
        }
        if (!data || typeof data !== 'object' || typeof data.following !== 'boolean') {
          return jsonError('Could not update this follow. Please try again.', 500);
        }
        return Response.json({ following: data.following });
      }

        if (operation === 'createPost') {
          const validated = buildValidatedPostRecord({
            authorId: String(currentUser._id ?? ''),
            args,
          });
          if ('error' in validated) return jsonError(validated.error, validated.status);
          const { error } = await admin.from('posts').insert(validated.record);
          if (error) return jsonError(error.message || 'Could not create post.', 400);
          return Response.json({
            postId: validated.record._id,
            id: validated.record._id,
            createdAt: validated.record.createdAt,
          });
        }

        if (operation === 'deletePost') {
          const postId = typeof args.postId === 'string' ? args.postId : '';
          if (!postId) return jsonError('Post ID is required.', 400);
          const { data, error } = await admin.rpc('delete_lalao_post', {
            p_user_id: currentUser._id, p_post_id: postId,
          });
          if (error) {
            if (error.code === 'P0002') return jsonError('Post not found.', 404);
            if (error.code === '42501') return jsonError('Not authorized to delete this post.', 403);
            return jsonError('Could not delete post. Please try again.', 400);
          }
          return Response.json(data);
        }

        if (operation === 'addCommentToPost') {
          const postId = typeof args.postId === 'string' ? args.postId.trim() : '';
          const text = typeof args.text === 'string' ? args.text.trim() : '';
          const parentCommentId = typeof args.parentCommentId === 'string' && args.parentCommentId.trim()
            ? args.parentCommentId.trim()
            : null;
          if (!postId || (!text && !args.mediaStorageId)) return jsonError('Invalid comment request.', 400);

          const { data, error } = await admin.rpc('create_lalao_comment', {
            p_author_id: currentUser._id,
            p_post_id: postId,
            p_text: text,
            p_parent_comment_id: parentCommentId,
            p_media_url: typeof args.mediaUrl === 'string' ? args.mediaUrl : null,
            p_media_storage_id: typeof args.mediaStorageId === 'string' ? args.mediaStorageId : null,
            p_media_type: typeof args.mediaType === 'string' ? args.mediaType : null,
            p_duration: typeof args.duration === 'number' ? args.duration : null,
          });
          if (!error) {
            return Response.json(data);
          }

          // If create_lalao_comment fails due to its strict notification sub-call
          // ('Invalid social notification'), persist the comment directly so user comments never fail.
          if (String(error.message || '').toLowerCase().includes('notification')) {
            const { data: postRow, error: postErr } = await admin
              .from('posts')
              .select('_id,commentsCount')
              .eq('_id', postId)
              .maybeSingle();
            if (postErr || !postRow) {
              return jsonError('Post not found.', 404);
            }
            const now = Date.now();
            const commentId = crypto.randomUUID();
            const { error: insertErr } = await admin.from('comments').insert({
              _id: commentId,
              postId,
              authorId: currentUser._id,
              text,
              parentCommentId,
              mediaUrl: typeof args.mediaUrl === 'string' ? args.mediaUrl : null,
              mediaStorageId: typeof args.mediaStorageId === 'string' ? args.mediaStorageId : null,
              mediaType: typeof args.mediaType === 'string' ? args.mediaType : null,
              duration: typeof args.duration === 'number' ? args.duration : null,
              likesCount: 0,
              isDeleted: false,
              createdAt: now,
            });
            if (insertErr) {
              return jsonError('Could not save comment. Please try again.', 500);
            }
            await admin
              .from('posts')
              .update({ commentsCount: (Number(postRow.commentsCount) || 0) + 1 })
              .eq('_id', postId);
            return Response.json({ id: commentId, _id: commentId, postId, createdAt: now });
          }

          return jsonError(error.message || 'Could not add comment.', 400);
        }

        if (operation === 'deleteComment') {
          const commentId = typeof args.commentId === 'string' ? args.commentId : '';
          if (!commentId) return jsonError('Comment ID is required.', 400);
          const { data, error } = await admin.rpc('delete_lalao_comment', {
            p_user_id: currentUser._id, p_comment_id: commentId,
          });
          if (error) {
            if (error.code === 'P0002') return jsonError('Comment not found.', 404);
            if (error.code === '42501') return jsonError('Unauthorized', 403);
            return jsonError('Could not delete comment. Please try again.', 400);
          }
          return Response.json(data);
        }

        if (operation === 'getCommentsForPost') {
          const postId = typeof args.postId === 'string' ? args.postId : '';
          if (!postId) return jsonError('Post ID is required.', 400);
          const limit = Math.min(200, Math.max(1, Number(args.limit || 100)));
          const { data, error } = await admin.from('comments')
            .select('*')
            .eq('postId', postId)
            .order('createdAt', { ascending: true })
            .limit(limit);
          if (error) return jsonError('Could not load comments. Please try again.', 500);
          const rows = data ?? [];
          if (!rows.length) return Response.json([]);

          const authorIds = [...new Set(rows.map((c: any) => String(c.authorId)).filter(Boolean))];
          const commentIds = rows.map((c: any) => String(c._id));
          const [usersRes, likesRes] = await Promise.all([
            authorIds.length ? admin.from('users').select(feedUserSelect).in('_id', authorIds) : Promise.resolve({ data: [] }),
            admin.from('likes').select('targetId').eq('userId', currentUser._id).in('targetType', ['comment', 'reply']).in('targetId', commentIds),
          ]);
          const usersById = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));
          const likedCommentIds = new Set((likesRes.data ?? []).map((l: any) => String(l.targetId)));

          const nodesById = new Map<string, any>();
          for (const c of rows) {
            const u: any = usersById.get(String(c.authorId));
            const avatar = sanitizeAvatarUrl(u?.avatarUrl) || sanitizeAvatarUrl(u?.avatar) || '';
            nodesById.set(String(c._id), {
              id: c._id,
              postId: c.postId,
              authorId: c.authorId,
              parentCommentId: c.parentCommentId ?? null,
              author: {
                id: u?._id ?? c.authorId,
                name: u?.name ?? 'User',
                username: u?.username ?? 'user',
                avatar,
                avatarUrl: avatar,
                userType: u?.userType ?? 'person',
                followersCount: u?.followersCount ?? 0,
                followingCount: u?.followingCount ?? 0,
                isFollowing: false,
                publicIdentityType: u?.publicIdentityType ?? 'display_name',
                ...resolveUserVerification(u),
              },
              text: c.isDeleted ? '[Deleted]' : (c.text ?? ''),
              createdAt: formatRelativeTime(c.createdAt),
              createdAtMs: c.createdAt,
              likesCount: c.likesCount ?? 0,
              isLiked: likedCommentIds.has(String(c._id)),
              mediaUrl: sanitizeMediaUrl(c.mediaUrl) || (typeof c.mediaStorageId === 'string' && c.mediaStorageId.startsWith('https://') ? c.mediaStorageId : undefined),
              mediaStorageId: c.mediaStorageId,
              mediaType: c.mediaType,
              duration: c.duration,
              isDeleted: Boolean(c.isDeleted),
              replies: [],
            });
          }

          const roots: any[] = [];
          for (const node of nodesById.values()) {
            if (node.parentCommentId && nodesById.has(String(node.parentCommentId))) {
              nodesById.get(String(node.parentCommentId)).replies.push(node);
            } else if (!node.isDeleted || node.replies.length > 0) {
              roots.push(node);
            }
          }
          return Response.json(roots.filter((r) => !r.isDeleted || r.replies.length > 0));
        }

        if (operation === 'toggleRepost') {
          const postId = typeof args.postId === 'string' ? args.postId : '';
          if (!postId) return jsonError('Post ID is required.', 400);
          const { data, error } = await admin.rpc('toggle_lalao_post_repost', {
            p_user_id: currentUser._id, p_post_id: postId,
          });
          if (error) return jsonError(error.message || 'Could not update repost.', 400);
          return Response.json(data);
        }

        if (operation === 'listUserPosts') {
          const allowedKeys = new Set(['userId', 'username', 'limit', 'cursor']);
          if (Object.keys(args).some((key) => !allowedKeys.has(key))
            || (args.userId !== undefined
              && (typeof args.userId !== 'string' || !args.userId.trim() || args.userId.length > 128))
            || (args.username !== undefined
              && (typeof args.username !== 'string' || !args.username.trim() || args.username.length > 64))
            || (args.limit !== undefined
              && (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 1))) {
            return jsonError('Invalid profile posts request.', 400);
          }

          const username = typeof args.username === 'string'
            ? args.username.replace(/^@+/, '').trim().toLowerCase()
            : null;
          const cursor = args.cursor;
          if (cursor !== undefined && (
            !cursor || typeof cursor !== 'object' || Array.isArray(cursor)
            || Object.keys(cursor).length !== 2
            || typeof (cursor as Record<string, unknown>).createdAt !== 'number'
            || !Number.isFinite((cursor as Record<string, number>).createdAt)
            || typeof (cursor as Record<string, unknown>).id !== 'string'
            || !/^[A-Za-z0-9_-]{1,128}$/.test((cursor as Record<string, string>).id)
          )) {
            return jsonError('Invalid profile posts cursor.', 400);
          }

          let targetQuery = admin.from('users').select('_id,username,suspended');
          if (typeof args.userId === 'string') targetQuery = targetQuery.eq('_id', args.userId);
          else if (username) targetQuery = targetQuery.eq('username', username);
          else targetQuery = targetQuery.eq('_id', currentUser._id);
          const { data: targetRows, error: targetError } = await targetQuery.order('createdAt', { ascending: true }).limit(5);
          if (targetError) return jsonError('Could not load user posts. Please try again.', 500);
          const targetCandidates = Array.isArray(targetRows) ? targetRows : (targetRows ? [targetRows] : []);
          const target = targetCandidates.find((row: any) => !row.suspended) ?? targetCandidates[0] ?? null;
          if (!target || target.suspended
            || (username && String(target.username ?? '').toLowerCase() !== username)) {
            return Response.json({ posts: [], nextCursor: null });
          }

          const limit = Math.min(100, typeof args.limit === 'number' ? args.limit : 40);
          const isOwner = target._id === currentUser._id;
          let query = admin.from('posts').select(profilePostSelect)
            .eq('authorId', target._id)
            .neq('moderationStatus', 'removed');
          if (!isOwner) query = query.or('audience.is.null,audience.eq.everyone');
          if (cursor !== undefined) {
            const value = cursor as { createdAt: number; id: string };
            query = query.or(
              `createdAt.lt.${value.createdAt},and(createdAt.eq.${value.createdAt},_id.lt.${value.id})`,
            );
          }
          const { data, error } = await query
            .order('createdAt', { ascending: false })
            .order('_id', { ascending: false })
            .limit(limit + 1);
          if (error) return jsonError('Could not load user posts. Please try again.', 500);

          type ProfilePostRow = Record<string, unknown> & {
            _id: string;
            createdAt: number;
            mediaUrl?: string | null;
          };
          const rows = (data ?? []) as ProfilePostRow[];
          const hasMore = rows.length > limit;
          const posts: ProfilePostRow[] = rows.slice(0, limit).map((row) => ({
            ...row,
            mediaUrl: sanitizeMediaUrl(row.mediaUrl),
          }));
          const lastPost = posts[posts.length - 1];
          return Response.json({
            posts,
            nextCursor: hasMore && lastPost
              ? { createdAt: lastPost.createdAt, id: lastPost._id }
              : null,
          });
        }

        if (operation === 'listVideoPosts') {
          const limit = Math.min(100, Math.max(1, Number(args.limit || 24)));
          const cursor = typeof args.cursor === 'number' ? args.cursor : undefined;
          const { data, error } = await admin.from('posts').select(feedPostSelect)
            .or('moderationStatus.is.null,moderationStatus.neq.removed')
            .order('createdAt', { ascending: false })
            .limit(300);
          if (error) return jsonError('Could not load video posts. Please try again.', 500);
          const currentUserId = typeof currentUser?._id === 'string' ? currentUser._id : null;
          const candidates = (data ?? []).filter((post: any) => {
            const isVideo = post.mediaType === 'video' || Boolean(post.muxPlaybackId);
            if (!isVideo) return false;
            if (post.audience === 'closeFriends' && post.authorId !== currentUserId) return false;
            return true;
          });
          const eligible = (cursor === undefined ? candidates : candidates.filter((p: any) => Number(p.createdAt) < cursor)).slice(0, limit);
          if (!eligible.length) return Response.json({ posts: [], nextCursor: null });
          const authorIds = [...new Set(eligible.map((p: any) => String(p.authorId)))];
          const postIds = eligible.map((p: any) => String(p._id));
          const [usersRes, likesRes, repostsRes, followsRes] = await Promise.all([
            admin.from('users').select(feedUserSelect).in('_id', authorIds),
            currentUserId ? admin.from('likes').select('targetId').eq('userId', currentUserId).eq('targetType', 'post').in('targetId', postIds) : Promise.resolve({ data: [] }),
            currentUserId ? admin.from('likes').select('targetId').eq('userId', currentUserId).eq('targetType', 'repost').in('targetId', postIds) : Promise.resolve({ data: [] }),
            currentUserId ? admin.from('follows').select('followingId').eq('followerId', currentUserId).in('followingId', authorIds) : Promise.resolve({ data: [] }),
          ]);
          const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));
          const likedSet = new Set((likesRes.data ?? []).map((l: any) => String(l.targetId)));
          const repostSet = new Set((repostsRes.data ?? []).map((l: any) => String(l.targetId)));
          const followSet = new Set((followsRes.data ?? []).map((f: any) => String(f.followingId)));
          const mappedPosts = eligible.map((post: any) => {
            const u: any = usersMap.get(String(post.authorId));
            const avatar = sanitizeAvatarUrl(u?.avatarUrl) || sanitizeAvatarUrl(u?.avatar) || '';
            return {
              id: post._id,
              author: {
                id: u?._id ?? post.authorId,
                name: u?.name || 'User',
                username: u?.username || 'user',
                avatar,
                avatarUrl: avatar,
                userType: u?.userType || 'person',
                followersCount: u?.followersCount || 0,
                followingCount: u?.followingCount || 0,
                isFollowing: u ? followSet.has(String(u._id)) : false,
                publicIdentityType: u?.publicIdentityType || 'display_name',
                ...resolveUserVerification(u),
              },
              text: post.text,
              mediaUrl: sanitizeMediaUrl(post.mediaUrl),
              muxUploadId: post.muxUploadId,
              muxAssetId: post.muxAssetId,
              muxPlaybackId: post.muxPlaybackId,
              mediaType: post.mediaType || 'video',
              location: post.location,
              createdAt: formatRelativeTime(post.createdAt),
              createdAtMs: post.createdAt,
              likesCount: post.likesCount ?? 0,
              commentsCount: post.commentsCount ?? 0,
              repostsCount: post.repostsCount ?? 0,
              isLiked: likedSet.has(String(post._id)),
              isReposted: repostSet.has(String(post._id)),
              comments: [],
              soundId: post.soundId,
              soundTitle: post.soundTitle,
              soundAuthorName: post.soundAuthorName,
              soundAudioUrl: post.soundAudioUrl,
              soundStartOffset: post.soundStartOffset,
              soundVolume: post.soundVolume,
              originalAudioVolume: post.originalAudioVolume,
            };
          });
          const lastItem = mappedPosts[mappedPosts.length - 1];
          return Response.json({
            posts: mappedPosts,
            nextCursor: candidates.length > (cursor === undefined ? 0 : candidates.length - eligible.length) + mappedPosts.length && lastItem
              ? lastItem.createdAtMs
              : null,
          });
        }

        if (operation === 'listProfilePosts') {
          const targetId = typeof args.userId === 'string' && args.userId.trim() ? args.userId.trim() : currentUser._id;
          const limit = Math.min(100, Math.max(1, Number(args.limit || 40)));
          const isOwner = targetId === currentUser._id;
          let q = admin.from('posts').select(feedPostSelect).eq('authorId', targetId).neq('moderationStatus', 'removed');
          if (!isOwner) q = q.or('audience.is.null,audience.eq.everyone');
          const { data: rows, error } = await q.order('createdAt', { ascending: false }).limit(limit);
          if (error) return jsonError('Could not load profile posts.', 500);
          const list = rows ?? [];
          if (!list.length) return Response.json([]);
          const postIds = list.map((p: any) => String(p._id));
          const [uRes, likesRes, repostsRes, followRes] = await Promise.all([
            admin.from('users').select(feedUserSelect).eq('_id', targetId).maybeSingle(),
            admin.from('likes').select('targetId').eq('userId', currentUser._id).eq('targetType', 'post').in('targetId', postIds),
            admin.from('likes').select('targetId').eq('userId', currentUser._id).eq('targetType', 'repost').in('targetId', postIds),
            !isOwner ? admin.from('follows').select('followingId').eq('followerId', currentUser._id).eq('followingId', targetId) : Promise.resolve({ data: [] }),
          ]);
          const u: any = uRes.data;
          const avatar = sanitizeAvatarUrl(u?.avatarUrl) || sanitizeAvatarUrl(u?.avatar) || '';
          const likedSet = new Set((likesRes.data ?? []).map((l: any) => String(l.targetId)));
          const repostSet = new Set((repostsRes.data ?? []).map((l: any) => String(l.targetId)));
          const isFollowing = Boolean((followRes.data ?? []).length);
          const authorObj = {
            id: u?._id ?? targetId,
            name: u?.name || 'User',
            username: u?.username || 'user',
            avatar,
            avatarUrl: avatar,
            userType: u?.userType || 'person',
            bio: u?.bio || '',
            location: u?.locationName || '',
            followersCount: u?.followersCount || 0,
            followingCount: u?.followingCount || 0,
            isFollowing,
            publicIdentityType: u?.publicIdentityType || 'display_name',
            ...resolveUserVerification(u),
          };
          return Response.json(list.map((post: any) => ({
            id: post._id,
            author: authorObj,
            text: post.text,
            mediaUrl: sanitizeMediaUrl(post.mediaUrl),
            muxUploadId: post.muxUploadId,
            muxAssetId: post.muxAssetId,
            muxPlaybackId: post.muxPlaybackId,
            mediaType: post.mediaType,
            location: post.location,
            createdAt: formatRelativeTime(post.createdAt),
            createdAtMs: post.createdAt,
            likesCount: post.likesCount ?? 0,
            commentsCount: post.commentsCount ?? 0,
            repostsCount: post.repostsCount ?? 0,
            isLiked: likedSet.has(String(post._id)),
            isReposted: repostSet.has(String(post._id)),
            comments: [],
            audience: post.audience ?? 'everyone',
            replyPermission: post.replyPermission ?? 'everyone',
            gifUrl: post.gifUrl,
            contentTopics: post.contentTopics || [],
            poll: post.pollQuestion ? {
              question: post.pollQuestion,
              options: post.pollOptions ?? [],
              votes: new Array((post.pollOptions ?? []).length).fill(0),
            } : undefined,
            rallyRefId: post.rallyRefId,
            pageRefId: post.pageRefId,
            soundId: post.soundId,
            soundTitle: post.soundTitle,
            soundAuthorName: post.soundAuthorName,
            soundAudioUrl: post.soundAudioUrl,
          })));
        }

        if (operation === 'listUserReplies') {
          const targetId = typeof args.userId === 'string' && args.userId.trim() ? args.userId.trim() : currentUser._id;
          const limit = Math.min(50, Math.max(1, Number(args.limit || 30)));
          const { data: comments } = await admin.from('comments')
            .select('*')
            .eq('authorId', targetId)
            .eq('isDeleted', false)
            .order('createdAt', { ascending: false })
            .limit(limit);
          const list = comments ?? [];
          if (!list.length) return Response.json([]);
          const postIds = [...new Set(list.map((c: any) => String(c.postId)))];
          const { data: postsData } = await admin.from('posts').select('_id,authorId,text,createdAt').in('_id', postIds);
          const postAuthorIds = [...new Set((postsData ?? []).map((p: any) => String(p.authorId)))];
          const { data: authorsData } = postAuthorIds.length
            ? await admin.from('users').select('_id,name,username').in('_id', postAuthorIds)
            : { data: [] };
          const authorsMap = new Map((authorsData ?? []).map((a: any) => [String(a._id), a]));
          const postsMap = new Map((postsData ?? []).map((p: any) => [String(p._id), p]));
          return Response.json(list.map((c: any) => {
            const p: any = postsMap.get(String(c.postId));
            const pAuthor: any = p ? authorsMap.get(String(p.authorId)) : null;
            return {
              id: c._id,
              postId: c.postId,
              text: c.text,
              createdAt: formatRelativeTime(c.createdAt),
              likesCount: c.likesCount ?? 0,
              parentPostAuthorUsername: pAuthor?.username || 'user',
              parentPostAuthorName: pAuthor?.name || 'User',
              parentPostExcerpt: p?.text ? String(p.text).slice(0, 120) : '',
              post: {
                id: c.postId,
                text: p?.text ? String(p.text) : '',
                author: {
                  id: pAuthor?._id || p?.authorId || '',
                  name: pAuthor?.name || 'User',
                  username: pAuthor?.username || 'user',
                  avatar: '',
                },
              },
            };
          }));
        }

        if (operation === 'listUserRallies') {
          const targetId = typeof args.userId === 'string' && args.userId.trim() ? args.userId.trim() : currentUser._id;
          const [createdRes, joinedRes] = await Promise.all([
            admin.from('rallies').select('*').eq('creatorId', targetId).order('createdAt', { ascending: false }).limit(30),
            admin.from('rallyParticipants').select('rallyId').eq('userId', targetId).limit(30),
          ]);
          const joinedIds = (joinedRes.data ?? []).map((r: any) => String(r.rallyId));
          const extraRes = joinedIds.length
            ? await admin.from('rallies').select('*').in('_id', joinedIds)
            : { data: [] };
          const map = new Map<string, any>();
          for (const r of [...(createdRes.data ?? []), ...(extraRes.data ?? [])]) map.set(String(r._id), r);
          return Response.json([...map.values()].map((r: any) => ({
            id: r._id,
            title: r.title,
            description: r.description || '',
            type: r.type || 'activity',
            location: r.location || '',
            timeDate: r.timeDate || r.eventDate || 'Upcoming',
            status: r.status || 'active',
            participantCount: r.participantCount ?? 1,
            peopleNeeded: r.peopleNeeded ?? r.maxNeeded ?? 5,
            isJoined: joinedIds.includes(String(r._id)) || r.creatorId === currentUser._id,
          })));
        }

        /* ─── Drafts, Topics, Rallies, Cycles, Reports, Sounds, Ads, Groups, Pages, Shop ─── */
        const now = Date.now();

        if (operation === 'getDrafts') {
          const { data } = await admin.from('drafts').select('*').eq('authorId', currentUser._id).order('updatedAt', { ascending: false }).limit(30);
          return Response.json((data ?? []).map((d: any) => ({ ...d, id: d._id })));
        }

        if (operation === 'saveDraft') {
          const draftId = typeof args.draftId === 'string' && args.draftId ? args.draftId : null;
          const rawMediaUrl = typeof args.mediaUrl === 'string' ? args.mediaUrl.trim() : '';
          if (rawMediaUrl.startsWith('blob:')) {
            return jsonError('Temporary browser blob URLs cannot be saved in drafts.', 400);
          }
          const safeMediaUrl = rawMediaUrl || null;
          const safeMediaType =
            args.mediaType === 'image' || args.mediaType === 'video'
              ? args.mediaType
              : null;
          const row = {
            authorId: currentUser._id,
            text: typeof args.text === 'string' ? args.text : '',
            mediaUrl: safeMediaUrl,
            mediaType: safeMediaUrl ? safeMediaType : null,
            audience: typeof args.audience === 'string' ? args.audience : 'everyone',
            replyPermission: typeof args.replyPermission === 'string' ? args.replyPermission : 'everyone',
            gifUrl: typeof args.gifUrl === 'string' ? args.gifUrl : null,
            pollQuestion: typeof args.pollQuestion === 'string' ? args.pollQuestion : null,
            pollOptions: Array.isArray(args.pollOptions) ? args.pollOptions : null,
            pageRefId: typeof args.pageRefId === 'string' ? args.pageRefId : null,
            updatedAt: now,
          };
          if (draftId) {
            await admin.from('drafts').update(row).eq('_id', draftId).eq('authorId', currentUser._id);
            return Response.json(draftId);
          }
          const id = `draft_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('drafts').insert({ _id: id, _creationTime: now, ...row, createdAt: now });
          return Response.json(id);
        }

        if (operation === 'getRecentUploads') {
          const limit = Math.min(40, Math.max(1, Number(args.limit || 24)));
          const [postsRes, draftsRes] = await Promise.all([
            admin
              .from('posts')
              .select('_id,mediaUrl,mediaType,createdAt')
              .eq('authorId', currentUser._id)
              .eq('mediaType', 'image')
              .like('mediaUrl', 'https://res.cloudinary.com/%')
              .order('createdAt', { ascending: false })
              .limit(limit),
            admin
              .from('drafts')
              .select('_id,mediaUrl,mediaType,updatedAt')
              .eq('authorId', currentUser._id)
              .eq('mediaType', 'image')
              .like('mediaUrl', 'https://res.cloudinary.com/%')
              .order('updatedAt', { ascending: false })
              .limit(limit),
          ]);
          if (postsRes.error || draftsRes.error) {
            return jsonError('Could not load recent uploads.', 500);
          }
          const combined: Array<{ url: string; createdAt: number; source: 'post' | 'draft' }> = [];
          for (const p of postsRes.data ?? []) {
            if (typeof p.mediaUrl === 'string' && p.mediaUrl.startsWith('https://res.cloudinary.com/')) {
              combined.push({ url: p.mediaUrl, createdAt: Number(p.createdAt || 0), source: 'post' });
            }
          }
          for (const d of draftsRes.data ?? []) {
            if (typeof d.mediaUrl === 'string' && d.mediaUrl.startsWith('https://res.cloudinary.com/')) {
              combined.push({ url: d.mediaUrl, createdAt: Number(d.updatedAt || 0), source: 'draft' });
            }
          }
          combined.sort((a, b) => b.createdAt - a.createdAt);
          const seen = new Set<string>();
          const deduped = [];
          for (const item of combined) {
            if (seen.has(item.url)) continue;
            seen.add(item.url);
            deduped.push(item);
            if (deduped.length >= limit) break;
          }
          return Response.json(deduped);
        }

        if (operation === 'deleteDraft') {
          const draftId = typeof args.draftId === 'string' ? args.draftId : '';
          if (draftId) await admin.from('drafts').delete().eq('_id', draftId).eq('authorId', currentUser._id);
          return Response.json({ deleted: true });
        }

        if (operation === 'listActiveTopics' || operation === 'listPlatformTopics') {
          const { data } = await admin.from('topics').select('*').eq('active', true).order('displayOrder', { ascending: true });
          const hashtagOnlySlugs = new Set(['got', 'fyp', 'aftereffects', 'avatarkorra', 'biceps', 'inde', 'nigeria', 'lalao', 'lalaowebsite']);
          const officialTopics = (data ?? []).filter((t: any) => {
            const slug = String(t?.slug || '').trim().toLowerCase();
            const name = String(t?.displayName || '').trim();
            if (!slug || slug.startsWith('#') || name.startsWith('#')) return false;
            if (hashtagOnlySlugs.has(slug)) return false;
            return true;
          });
          return Response.json(officialTopics.map((t: any) => ({ ...t, id: t._id })));
        }

        if (operation === 'getMyContentPreferences') {
          const { data } = await admin.from('userTopicPreferences').select('*').eq('userId', currentUser._id);
          const rows = data ?? [];
          return Response.json({
            preferences: rows,
            interestedSlugs: rows.filter((r: any) => r.preference === 'interested').map((r: any) => String(r.topicSlug)),
            reducedSlugs: rows.filter((r: any) => r.preference === 'reduced').map((r: any) => String(r.topicSlug)),
            excludedSlugs: rows.filter((r: any) => r.preference === 'excluded').map((r: any) => String(r.topicSlug)),
          });
        }

        if (operation === 'saveBulkContentPreferences') {
          const prefs = Array.isArray(args.preferences)
            ? args.preferences
            : [
                ...(Array.isArray(args.interestedSlugs) ? args.interestedSlugs.map((s: any) => ({ topicSlug: s, preference: 'interested' })) : []),
                ...(Array.isArray(args.reducedSlugs) ? args.reducedSlugs.map((s: any) => ({ topicSlug: s, preference: 'reduced' })) : []),
                ...(Array.isArray(args.excludedSlugs) ? args.excludedSlugs.map((s: any) => ({ topicSlug: s, preference: 'excluded' })) : []),
              ];
          await admin.from('userTopicPreferences').delete().eq('userId', currentUser._id);
          if (prefs.length) {
            const rows = prefs
              .filter((p: any) => p && typeof p.topicSlug === 'string' && ['interested', 'reduced', 'excluded'].includes(String(p.preference)))
              .map((p: any) => ({
                _id: `utp_${crypto.randomUUID().replaceAll('-', '')}`,
                _creationTime: now,
                userId: currentUser._id,
                topicSlug: String(p.topicSlug).toLowerCase(),
                preference: String(p.preference),
                updatedAt: now,
              }));
            if (rows.length) await admin.from('userTopicPreferences').insert(rows);
          }
          return Response.json({ success: true });
        }

        if (operation === 'resetContentPreferences') {
          await admin.from('userTopicPreferences').delete().eq('userId', currentUser._id);
          return Response.json({ success: true });
        }

        if (operation === 'updateUserHomePreference') {
          const slug = typeof args.topicSlug === 'string' ? args.topicSlug.toLowerCase() : '';
          const pref = typeof args.preference === 'string' ? args.preference : 'interested';
          if (!slug) return jsonError('Topic slug is required.', 400);
          await admin.from('userTopicPreferences').delete().eq('userId', currentUser._id).eq('topicSlug', slug);
          if (['interested', 'reduced', 'excluded'].includes(pref)) {
            await admin.from('userTopicPreferences').insert({
              _id: `utp_${crypto.randomUUID().replaceAll('-', '')}`,
              _creationTime: now,
              userId: currentUser._id,
              topicSlug: slug,
              preference: pref,
              updatedAt: now,
            });
          }
          return Response.json({ success: true });
        }

        if (operation === 'addCustomTopic') {
          const rawName = typeof args.displayName === 'string' ? args.displayName.trim().replace(/\s+/g, ' ') : '';
          if (!rawName || rawName.length < 2) return jsonError('Topic name must be at least 2 characters.', 400);
          if (rawName.length > 50) return jsonError('Topic name must be 50 characters or fewer.', 400);
          const slug = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          if (!slug) return jsonError('Topic name must contain letters or numbers.', 400);

          const normalizedDisplayName = rawName
            .split(' ')
            .map((w) => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w))
            .join(' ');

          // Reuse existing topic if one already exists with this canonical slug
          const { data: existingTopic } = await admin
            .from('topics')
            .select('*')
            .eq('slug', slug)
            .maybeSingle();

          let topicRecord = existingTopic;
          let created = false;

          if (!topicRecord) {
            const newTopic = {
              _id: `topic_${crypto.randomUUID().replaceAll('-', '')}`,
              _creationTime: now,
              slug,
              displayName: normalizedDisplayName,
              description: `Community discussions about ${normalizedDisplayName}`,
              category: 'Community',
              displayOrder: 1000,
              defaultEnabled: false,
              userSelectable: true,
              homeEnabled: true,
              icon: '#',
              isSensitive: false,
              requiresExplicitOptIn: false,
              requiresCreatorConfirmation: false,
              allowAutoSuggestion: true,
              allowPublicAnalytics: true,
              active: true,
              createdAt: now,
              updatedAt: now,
            };
            const { data: inserted } = await admin.from('topics').insert(newTopic).select('*').maybeSingle();
            topicRecord = inserted || newTopic;
            created = true;
          }

          await admin.from('userTopicPreferences').delete().eq('userId', currentUser._id).eq('topicSlug', slug);
          await admin.from('userTopicPreferences').insert({
            _id: `utp_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: currentUser._id,
            topicSlug: slug,
            preference: 'interested',
            updatedAt: now,
          });

          return Response.json({
            slug,
            displayName: topicRecord.displayName || normalizedDisplayName,
            created,
            topic: { ...topicRecord, id: topicRecord._id },
          });
        }

        if (operation === 'listActiveRallies') {
          const [ralliesRes, partRes] = await Promise.all([
            admin.from('rallies').select('*').eq('status', 'active').order('createdAt', { ascending: false }).limit(50),
            admin.from('rallyParticipants').select('rallyId').eq('userId', currentUser._id),
          ]);
          const list = ralliesRes.data ?? [];
          if (!list.length) return Response.json([]);
          const joinedSet = new Set((partRes.data ?? []).map((p: any) => String(p.rallyId)));
          const creatorIds = [...new Set(list.map((r: any) => String(r.creatorId)))];
          const { data: creators } = await admin.from('users').select(feedUserSelect).in('_id', creatorIds);
          const creatorsMap = new Map((creators ?? []).map((u: any) => [String(u._id), u]));
          return Response.json(list.map((r: any) => {
            const u: any = creatorsMap.get(String(r.creatorId));
            return {
              id: r._id,
              creator: {
                id: u?._id ?? r.creatorId,
                name: u?.name || 'User',
                username: u?.username || 'user',
                avatar: sanitizeAvatarUrl(u?.avatarUrl) || sanitizeAvatarUrl(u?.avatar) || '',
                userType: u?.userType || 'person',
                followersCount: u?.followersCount ?? 0,
                followingCount: u?.followingCount ?? 0,
                isFollowing: false,
                ...resolveUserVerification(u),
              },
              type: r.type || 'activity',
              title: r.title,
              description: r.description || '',
              location: r.location || '',
              distanceMeters: r.distanceMeters,
              timeDate: r.timeDate || r.eventDate || 'Today',
              eventDate: r.eventDate,
              eventTime: r.eventTime,
              category: r.category || 'Social',
              status: r.status || 'active',
              peopleNeeded: r.peopleNeeded ?? r.maxNeeded ?? 5,
              maxNeeded: r.maxNeeded ?? r.peopleNeeded ?? 5,
              participantCount: r.participantCount ?? 1,
              isJoined: joinedSet.has(String(r._id)) || r.creatorId === currentUser._id,
              compensationType: r.compensationType,
              compensationAmount: r.compensationAmount,
              urgency: r.urgency,
              tags: r.tags || [],
              createdAt: formatRelativeTime(r.createdAt),
            };
          }));
        }

        if (operation === 'createRally') {
          const title = typeof args.title === 'string' ? args.title.trim() : '';
          if (!title) return jsonError('Rally title is required.', 400);
          const id = `rally_${crypto.randomUUID().replaceAll('-', '')}`;
          const row = {
            _id: id,
            _creationTime: now,
            creatorId: currentUser._id,
            type: typeof args.type === 'string' ? args.type : 'activity',
            title,
            description: typeof args.description === 'string' ? args.description : '',
            location: typeof args.location === 'string' ? args.location : (currentUser.locationName || 'Nearby'),
            latitude: typeof args.latitude === 'number' ? args.latitude : (currentUser.latitude ?? null),
            longitude: typeof args.longitude === 'number' ? args.longitude : (currentUser.longitude ?? null),
            eventDate: typeof args.eventDate === 'string' ? args.eventDate : null,
            eventTime: typeof args.eventTime === 'string' ? args.eventTime : null,
            timeDate: typeof args.timeDate === 'string' ? args.timeDate : 'Today',
            category: typeof args.category === 'string' ? args.category : 'Social',
            status: 'active',
            peopleNeeded: typeof args.peopleNeeded === 'number' ? args.peopleNeeded : 5,
            maxNeeded: typeof args.maxNeeded === 'number' ? args.maxNeeded : 5,
            participantCount: 1,
            groupRefId: typeof args.groupRefId === 'string' ? args.groupRefId : null,
            createdAt: now,
            updatedAt: now,
          };
          const { error: rErr } = await admin.from('rallies').insert(row);
          if (rErr) return jsonError('Could not create rally.', 500);
          await admin.from('rallyParticipants').insert({
            _id: `rpart_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: currentUser._id,
            rallyId: id,
            createdAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'toggleJoinRally') {
          const rallyId = typeof args.rallyId === 'string' ? args.rallyId : '';
          if (!rallyId) return jsonError('Rally ID is required.', 400);
          const { data: rally } = await admin.from('rallies').select('*').eq('_id', rallyId).maybeSingle();
          if (!rally) return jsonError('Rally not found.', 404);
          const { data: existing } = await admin.from('rallyParticipants').select('_id').eq('rallyId', rallyId).eq('userId', currentUser._id).maybeSingle();
          if (existing) {
            await admin.from('rallyParticipants').delete().eq('_id', existing._id);
            const nextCount = Math.max(0, (Number(rally.participantCount) || 1) - 1);
            await admin.from('rallies').update({ participantCount: nextCount, updatedAt: now }).eq('_id', rallyId);
            return Response.json({ joined: false, participantCount: nextCount });
          }
          await admin.from('rallyParticipants').insert({
            _id: `rpart_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: currentUser._id,
            rallyId,
            createdAt: now,
          });
          const nextCount = (Number(rally.participantCount) || 0) + 1;
          await admin.from('rallies').update({ participantCount: nextCount, updatedAt: now }).eq('_id', rallyId);
          return Response.json({ joined: true, participantCount: nextCount });
        }

        if (operation === 'listActiveCycles') {
          const { data: stories } = await admin.from('cycleStories')
            .select('*')
            .gt('expiresAt', now)
            .order('createdAt', { ascending: true })
            .limit(100);
          const rawList = stories ?? [];
          if (!rawList.length) return Response.json([]);

          // Server-side audience, exclusion, and block enforcement
          const authorIdsAll = [...new Set(rawList.map((s: any) => String(s.authorId)))];
          const [blocksRes, connsRes, followsRes, closeFriendsRes] = await Promise.all([
            admin.from('userBlocks').select('blockerId,blockedId')
              .or(`blockerId.eq.${currentUser._id},blockedId.eq.${currentUser._id}`),
            admin.from('connectionRequests').select('senderId,receiverId')
              .eq('status', 'accepted')
              .or(`senderId.eq.${currentUser._id},receiverId.eq.${currentUser._id}`),
            admin.from('follows').select('followerId,followingId')
              .or(`followerId.eq.${currentUser._id},followingId.eq.${currentUser._id}`),
            admin.from('closeFriends').select('userId,friendId')
              .eq('friendId', currentUser._id)
              .in('userId', authorIdsAll),
          ]);

          const blockedSet = new Set(
            (blocksRes.data ?? []).map((b: any) =>
              b.blockerId === currentUser._id ? String(b.blockedId) : String(b.blockerId)
            ),
          );
          const connectedSet = new Set(
            (connsRes.data ?? []).map((c: any) =>
              c.senderId === currentUser._id ? String(c.receiverId) : String(c.senderId)
            ),
          );
          const viewerFollowing = new Set(
            (followsRes.data ?? []).filter((f: any) => f.followerId === currentUser._id).map((f: any) => String(f.followingId)),
          );
          const viewerFollowers = new Set(
            (followsRes.data ?? []).filter((f: any) => f.followingId === currentUser._id).map((f: any) => String(f.followerId)),
          );
          const closeFriendOfAuthors = new Set(
            (closeFriendsRes.data ?? []).map((cf: any) => String(cf.userId)),
          );

          const list = rawList.filter((s: any) => {
            const aid = String(s.authorId);
            if (aid === currentUser._id) return true;
            if (blockedSet.has(aid)) return false;
            const excluded: string[] = Array.isArray(s.excludedUserIds) ? s.excludedUserIds.map(String) : [];
            if (excluded.includes(currentUser._id)) return false;

            const aud = String(s.audience || 'everyone').toLowerCase();
            if (aud === 'everyone' || aud === 'public') return true;
            const allowed: string[] = Array.isArray(s.allowedUserIds) ? s.allowedUserIds.map(String) : [];
            if (aud === 'selected_users') return allowed.includes(currentUser._id);
            if (aud === 'close_friends') {
              return allowed.includes(currentUser._id) || closeFriendOfAuthors.has(aid);
            }
            if (aud === 'my_contacts' || aud === 'friends') {
              return connectedSet.has(aid) || (viewerFollowing.has(aid) && viewerFollowers.has(aid));
            }
            return true;
          });

          if (!list.length) return Response.json([]);
          const authorIds = [...new Set(list.map((s: any) => String(s.authorId)))];
          const storyIds = list.map((s: any) => String(s._id));
          const [usersRes, interactionsRes] = await Promise.all([
            admin.from('users').select(feedUserSelect).in('_id', authorIds),
            admin.from('cycleStoryInteractions').select('storyId,type').eq('userId', currentUser._id).in('storyId', storyIds),
          ]);
          const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));
          const viewedIds = new Set((interactionsRes.data ?? []).filter((i: any) => i.type === 'view').map((i: any) => String(i.storyId)));
          const likedIds = new Set((interactionsRes.data ?? []).filter((i: any) => i.type === 'like').map((i: any) => String(i.storyId)));
          const byAuthor = new Map<string, any>();
          for (const s of list) {
            const aid = String(s.authorId);
            const u: any = usersMap.get(aid);
            if (!u) continue;
            const isOwnCycle = aid === currentUser._id;
            const group = byAuthor.get(aid) ?? {
              id: `cycle_${aid}`,
              authorId: aid,
              isOwnCycle,
              name: u.name || 'User',
              avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
              user: {
                id: u._id,
                name: u.name || 'User',
                username: u.username || 'user',
                avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
                userType: u.userType || 'person',
                followersCount: u.followersCount ?? 0,
                followingCount: u.followingCount ?? 0,
                isFollowing: false,
                ...resolveUserVerification(u),
              },
              stories: [],
              items: [],
              hasUnviewed: false,
              hasUnseen: false,
              updatedAt: formatRelativeTime(s.createdAt),
            };
            // Own Cycle is NEVER treated as an ordinary consumed/unviewed item
            const isViewed = isOwnCycle ? false : viewedIds.has(String(s._id));
            if (!isOwnCycle && !isViewed) {
              group.hasUnviewed = true;
              group.hasUnseen = true;
            }
            const remainingMs = Math.max(0, Number(s.expiresAt) - now);
            const remainingHours = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)));
            const storyPayload = {
              id: s._id,
              authorId: aid,
              isOwnCycle,
              mediaType: s.mediaType || 'photo',
              mediaUrl: sanitizeMediaUrl(s.mediaUrl) || s.mediaUrl,
              text: s.text,
              caption: s.caption,
              linkUrl: s.linkUrl ?? undefined,
              audioId: s.audioId ?? undefined,
              audioUrl: s.audioUrl ?? undefined,
              audioTitle: s.audioTitle ?? undefined,
              creativeElements: Array.isArray(s.creativeElements) ? s.creativeElements : [],
              publishingIdentity: s.publishingIdentity || 'personal',
              linkForLinkEnabled: Boolean(s.linkForLinkEnabled),
              audience: s.audience || 'everyone',
              allowComments: s.allowComments !== false,
              postToProfile: s.postToProfile !== false,
              backgroundColor: s.backgroundColor,
              textColor: s.textColor,
              duration: s.duration ?? 5,
              viewsCount: s.viewsCount ?? 0,
              likesCount: s.likesCount ?? 0,
              isViewed,
              isLiked: likedIds.has(String(s._id)),
              createdAt: formatRelativeTime(s.createdAt),
              timeRemaining: `${remainingHours}h left`,
              publishedAt: s.createdAt,
              expiresAt: s.expiresAt,
            };
            group.stories.push(storyPayload);
            group.items.push(storyPayload);
            byAuthor.set(aid, group);
          }
          return Response.json([...byAuthor.values()]);
        }

        if (operation === 'createStory') {
          const validAudiences = new Set(['everyone', 'close_friends', 'my_contacts', 'selected_users', 'public', 'friends', 'nearby']);
          const rawAudience = typeof args.audience === 'string' ? args.audience.toLowerCase() : 'everyone';
          const audience = validAudiences.has(rawAudience) ? rawAudience : 'everyone';
          const allowedUserIds = Array.isArray(args.allowedUserIds)
            ? [...new Set(args.allowedUserIds.filter((x: any): x is string => typeof x === 'string' && x.trim().length > 0))]
            : [];
          const excludedUserIds = Array.isArray(args.excludedUserIds)
            ? [...new Set(args.excludedUserIds.filter((x: any): x is string => typeof x === 'string' && x.trim().length > 0))]
            : [];

          if (audience === 'selected_users' && allowedUserIds.length === 0) {
            return jsonError('Select at least one user for Selected Users audience.', 400);
          }

          if (audience === 'close_friends' && allowedUserIds.length > 0) {
            await admin.from('closeFriends').delete().eq('userId', currentUser._id);
            const cfRows = allowedUserIds
              .filter((fid) => fid !== currentUser._id)
              .map((fid) => ({
                _id: `cf_${currentUser._id}_${fid}`,
                userId: currentUser._id,
                friendId: fid,
                createdAt: now,
              }));
            if (cfRows.length > 0) {
              await admin.from('closeFriends').upsert(cfRows, { onConflict: 'userId,friendId' });
            }
          }

          const resolvedMediaUrl =
            typeof args.mediaUrl === 'string' && args.mediaUrl.trim()
              ? args.mediaUrl.trim()
              : typeof args.mediaStorageId === 'string' && args.mediaStorageId.trim()
                ? (args.mediaStorageId.startsWith('https://')
                    ? args.mediaStorageId
                    : admin.storage.from('media').getPublicUrl(args.mediaStorageId).data?.publicUrl ?? null)
                : null;

          const id = `story_${crypto.randomUUID().replaceAll('-', '')}`;
          const row = {
            _id: id,
            _creationTime: now,
            authorId: currentUser._id,
            groupCycleId: typeof args.groupCycleId === 'string' ? args.groupCycleId : null,
            mediaType: typeof args.mediaType === 'string' ? args.mediaType : 'text',
            mediaUrl: resolvedMediaUrl,
            text: typeof args.text === 'string' ? args.text : null,
            caption: typeof args.caption === 'string' ? args.caption : null,
            linkUrl: typeof args.linkUrl === 'string' ? args.linkUrl : null,
            audioId: typeof args.audioId === 'string' ? args.audioId : null,
            audioUrl: typeof args.audioUrl === 'string' ? args.audioUrl : null,
            audioTitle: typeof args.audioTitle === 'string' ? args.audioTitle : null,
            creativeElements: Array.isArray(args.creativeElements) ? args.creativeElements : [],
            publishingIdentity: typeof args.publishingIdentity === 'string' ? args.publishingIdentity : 'personal',
            linkForLinkEnabled: Boolean(args.linkForLinkEnabled),
            backgroundColor: typeof args.backgroundColor === 'string' ? args.backgroundColor : null,
            textColor: typeof args.textColor === 'string' ? args.textColor : null,
            location: typeof args.location === 'string' && args.location.trim() ? args.location.trim() : 'Nigeria',
            audience,
            allowedUserIds,
            excludedUserIds,
            allowComments: args.allowComments !== false,
            postToProfile: args.postToProfile !== false,
            duration: typeof args.duration === 'number' ? args.duration : 5,
            viewsCount: 0,
            likesCount: 0,
            createdAt: now,
            expiresAt: now + 24 * 60 * 60 * 1000,
          };
          const { error: sErr } = await admin.from('cycleStories').insert(row);
          if (sErr) {
            console.error('[createStory] insert error:', sErr);
            return jsonError(sErr.message || 'Could not publish cycle story.', 500);
          }
          return Response.json(id);
        }

        if (operation === 'getCycleSettings') {
          const [{ data: pref }, { data: cfRows }] = await Promise.all([
            admin.from('cyclePreferences').select('*').eq('userId', currentUser._id).maybeSingle(),
            admin.from('closeFriends').select('friendId').eq('userId', currentUser._id),
          ]);
          return Response.json({
            defaultAudience: pref?.defaultAudience || 'everyone',
            closeFriendIds: (cfRows ?? []).map((r: any) => String(r.friendId)),
            selectedUserIds: Array.isArray(pref?.selectedUserIds) ? pref.selectedUserIds : [],
            excludedUserIds: Array.isArray(pref?.excludedUserIds) ? pref.excludedUserIds : [],
            allowComments: pref?.allowComments !== false,
            postToProfile: pref?.postToProfile !== false,
            linkForLinkEnabled: Boolean(pref?.linkForLinkEnabled),
            publishingIdentity: pref?.publishingIdentity || 'personal',
          });
        }

        if (operation === 'updateCycleSettings') {
          const validAud = new Set(['everyone', 'close_friends', 'my_contacts', 'selected_users']);
          const defaultAudience = typeof args.defaultAudience === 'string' && validAud.has(args.defaultAudience)
            ? args.defaultAudience
            : 'everyone';
          const selectedUserIds = Array.isArray(args.selectedUserIds)
            ? [...new Set(args.selectedUserIds.filter((x: any): x is string => typeof x === 'string'))]
            : [];
          const excludedUserIds = Array.isArray(args.excludedUserIds)
            ? [...new Set(args.excludedUserIds.filter((x: any): x is string => typeof x === 'string'))]
            : [];
          const closeFriendIds = Array.isArray(args.closeFriendIds)
            ? [...new Set(args.closeFriendIds.filter((x: any): x is string => typeof x === 'string' && x !== currentUser._id))]
            : null;

          await admin.from('cyclePreferences').upsert({
            _id: `cpref_${currentUser._id}`,
            userId: currentUser._id,
            defaultAudience,
            selectedUserIds,
            excludedUserIds,
            allowComments: args.allowComments !== false,
            postToProfile: args.postToProfile !== false,
            linkForLinkEnabled: Boolean(args.linkForLinkEnabled),
            publishingIdentity: typeof args.publishingIdentity === 'string' ? args.publishingIdentity : 'personal',
            updatedAt: now,
          }, { onConflict: 'userId' });

          if (closeFriendIds !== null) {
            await admin.from('closeFriends').delete().eq('userId', currentUser._id);
            if (closeFriendIds.length > 0) {
              await admin.from('closeFriends').upsert(
                closeFriendIds.map((fid) => ({
                  _id: `cf_${currentUser._id}_${fid}`,
                  userId: currentUser._id,
                  friendId: fid,
                  createdAt: now,
                })),
                { onConflict: 'userId,friendId' },
              );
            }
          }

          return Response.json({ saved: true });
        }

        if (operation === 'listCycleAudioLibrary') {
          const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
          const { data: rows } = await admin
            .from('cycleAudioLibrary')
            .select('*')
            .or(`isPublic.eq.true,creatorId.eq.${currentUser._id}`)
            .order('createdAt', { ascending: false })
            .limit(60);
          const list = (rows ?? []).filter((r: any) =>
            !q ||
            String(r.title || '').toLowerCase().includes(q) ||
            String(r.creatorName || '').toLowerCase().includes(q),
          );
          return Response.json(list.map((r: any) => ({
            id: r._id,
            title: r.title,
            creatorId: r.creatorId,
            creatorName: r.creatorName,
            audioUrl: r.audioUrl,
            durationSeconds: r.durationSeconds ?? 0,
            isPublic: Boolean(r.isPublic),
            usageCount: r.usageCount ?? 1,
            createdAt: r.createdAt,
          })));
        }

        if (operation === 'uploadCycleAudio') {
          const title = typeof args.title === 'string' ? args.title.trim() : '';
          const audioUrl = typeof args.audioUrl === 'string' ? args.audioUrl.trim() : '';
          if (!title || !audioUrl) return jsonError('Audio title and URL are required.', 400);
          const id = `audio_${crypto.randomUUID().replaceAll('-', '')}`;
          const row = {
            _id: id,
            title: title.slice(0, 80),
            creatorId: currentUser._id,
            creatorName: currentUser.name || currentUser.username || 'LaLao Creator',
            audioUrl,
            durationSeconds: typeof args.durationSeconds === 'number' ? Math.max(0, Math.round(args.durationSeconds)) : 0,
            isPublic: args.isPublic !== false,
            usageCount: 1,
            createdAt: now,
          };
          const { error: aErr } = await admin.from('cycleAudioLibrary').insert(row);
          if (aErr) return jsonError('Could not save audio to library.', 500);
          return Response.json({ id, ...row });
        }

        if (operation === 'listUserStickers') {
          const { data: rows } = await admin
            .from('userStickers')
            .select('*')
            .eq('userId', currentUser._id)
            .order('createdAt', { ascending: false })
            .limit(200);
          const list = (rows ?? []).map((r: any) => ({
            id: r._id,
            collectionName: r.collectionName || 'My Stickers',
            title: r.title || 'Sticker',
            imageUrl: r.imageUrl,
            mimeType: r.mimeType || 'image/png',
            createdAt: r.createdAt,
          }));
          const collections = [...new Set(list.map((s) => s.collectionName))];
          return Response.json({ stickers: list, collections });
        }

        if (operation === 'addUserSticker') {
          const imageUrl = typeof args.imageUrl === 'string' ? args.imageUrl.trim() : '';
          const mimeType = typeof args.mimeType === 'string' ? args.mimeType.trim().toLowerCase() : 'image/png';
          const allowedMimes = new Set(['image/png', 'image/webp', 'image/gif']);
          if (!imageUrl || !allowedMimes.has(mimeType)) {
            return jsonError('Only PNG, WebP, and GIF sticker images are supported.', 400);
          }
          const collectionName = typeof args.collectionName === 'string' && args.collectionName.trim()
            ? args.collectionName.trim().slice(0, 40)
            : 'My Stickers';
          const title = typeof args.title === 'string' && args.title.trim()
            ? args.title.trim().slice(0, 60)
            : 'Sticker';
          const id = `stk_${crypto.randomUUID().replaceAll('-', '')}`;
          const row = {
            _id: id,
            userId: currentUser._id,
            collectionName,
            title,
            imageUrl,
            mimeType,
            createdAt: now,
          };
          const { error: insErr } = await admin.from('userStickers').insert(row);
          if (insErr) return jsonError(insErr.message || 'Could not save sticker.', 500);
          return Response.json({ id, collectionName, title, imageUrl, mimeType, createdAt: now });
        }

        if (operation === 'renameStickerCollection') {
          const oldName = typeof args.oldName === 'string' ? args.oldName.trim() : '';
          const newName = typeof args.newName === 'string' ? args.newName.trim().slice(0, 40) : '';
          if (!oldName || !newName) return jsonError('Both oldName and newName are required.', 400);
          await admin
            .from('userStickers')
            .update({ collectionName: newName })
            .eq('userId', currentUser._id)
            .eq('collectionName', oldName);
          return Response.json({ renamed: true, oldName, newName });
        }

        if (operation === 'deleteUserSticker') {
          const stickerId = typeof args.stickerId === 'string' ? args.stickerId.trim() : '';
          if (!stickerId) return jsonError('Sticker ID is required.', 400);
          await admin
            .from('userStickers')
            .delete()
            .eq('_id', stickerId)
            .eq('userId', currentUser._id);
          return Response.json({ deleted: true, id: stickerId });
        }

        if (operation === 'createGroupCycle') {
          const name = typeof args.name === 'string' ? args.name.trim() : '';
          if (!name) return jsonError('Group cycle name is required.', 400);
          const id = `gcycle_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('groupCycles').insert({
            _id: id,
            _creationTime: now,
            name,
            description: typeof args.description === 'string' ? args.description : null,
            creatorId: currentUser._id,
            memberIds: [currentUser._id],
            interests: Array.isArray(args.interests) ? args.interests : [],
            avatarUrl: typeof args.avatarUrl === 'string' ? args.avatarUrl : null,
            createdAt: now,
            updatedAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'recordStoryInteraction') {
          const storyId = typeof args.storyId === 'string' ? args.storyId.trim() : '';
          const type = typeof args.type === 'string' ? args.type : 'view';
          if (!storyId) return jsonError('Story ID is required.', 400);
          if (!['view', 'like', 'reply'].includes(type)) return jsonError('Invalid interaction type.', 400);

          const { data: storyRow } = await admin
            .from('cycleStories')
            .select('_id,authorId,viewsCount,likesCount')
            .eq('_id', storyId)
            .maybeSingle();
          if (!storyRow) return jsonError('Status not found.', 404);

          // Never count owner's own view
          if (type === 'view' && String(storyRow.authorId) === currentUser._id) {
            return Response.json({ skippedOwnView: true, viewsCount: Number(storyRow.viewsCount) || 0 });
          }

          if (type === 'reply') {
            const replyText = typeof args.replyText === 'string' ? args.replyText.trim() : '';
            if (!replyText) return jsonError('Reply text is required.', 400);
            const id = `csi_${crypto.randomUUID().replaceAll('-', '')}`;
            await admin.from('cycleStoryInteractions').insert({
              _id: id,
              _creationTime: now,
              storyId,
              userId: currentUser._id,
              type: 'reply',
              replyText: replyText.slice(0, 500),
              createdAt: now,
            });
            if (String(storyRow.authorId) !== currentUser._id) {
              await admin.from('notifications').insert({
                _id: `notif_${crypto.randomUUID().replaceAll('-', '')}`,
                userId: storyRow.authorId,
                actorId: currentUser._id,
                type: 'cycle_reply',
                read: false,
                createdAt: now,
              }).then(() => null, () => null);
            }
            return Response.json({ success: true, id });
          }

          const { data: existing } = await admin
            .from('cycleStoryInteractions')
            .select('_id')
            .eq('storyId', storyId)
            .eq('userId', currentUser._id)
            .eq('type', type)
            .maybeSingle();

          if (type === 'like') {
            if (existing) {
              await admin.from('cycleStoryInteractions').delete().eq('_id', existing._id);
              const { count } = await admin
                .from('cycleStoryInteractions')
                .select('_id', { count: 'exact', head: true })
                .eq('storyId', storyId)
                .eq('type', 'like');
              const nextLikes = count ?? Math.max(0, (Number(storyRow.likesCount) || 1) - 1);
              await admin.from('cycleStories').update({ likesCount: nextLikes }).eq('_id', storyId);
              return Response.json({ success: true, liked: false, likesCount: nextLikes });
            } else {
              await admin.from('cycleStoryInteractions').insert({
                _id: `csi_${crypto.randomUUID().replaceAll('-', '')}`,
                _creationTime: now,
                storyId,
                userId: currentUser._id,
                type: 'like',
                replyText: null,
                createdAt: now,
              });
              const { count } = await admin
                .from('cycleStoryInteractions')
                .select('_id', { count: 'exact', head: true })
                .eq('storyId', storyId)
                .eq('type', 'like');
              const nextLikes = count ?? (Number(storyRow.likesCount) || 0) + 1;
              await admin.from('cycleStories').update({ likesCount: nextLikes }).eq('_id', storyId);
              return Response.json({ success: true, liked: true, likesCount: nextLikes });
            }
          }

          // type === 'view' (non-owner)
          if (!existing) {
            await admin.from('cycleStoryInteractions').insert({
              _id: `csi_${crypto.randomUUID().replaceAll('-', '')}`,
              _creationTime: now,
              storyId,
              userId: currentUser._id,
              type: 'view',
              replyText: null,
              createdAt: now,
            });
            const { count } = await admin
              .from('cycleStoryInteractions')
              .select('_id', { count: 'exact', head: true })
              .eq('storyId', storyId)
              .eq('type', 'view')
              .neq('userId', storyRow.authorId);
            const nextViews = count ?? (Number(storyRow.viewsCount) || 0) + 1;
            await admin.from('cycleStories').update({ viewsCount: nextViews }).eq('_id', storyId);
            return Response.json({ success: true, viewsCount: nextViews });
          }
          return Response.json({ success: true, viewsCount: Number(storyRow.viewsCount) || 0 });
        }

        if (operation === 'getStoryInsights') {
          const storyId = typeof args.storyId === 'string' ? args.storyId.trim() : '';
          if (!storyId) return jsonError('Story ID is required.', 400);

          const { data: storyRow } = await admin
            .from('cycleStories')
            .select('_id,authorId')
            .eq('_id', storyId)
            .maybeSingle();
          if (!storyRow) return jsonError('Status not found.', 404);
          if (String(storyRow.authorId) !== currentUser._id) {
            return jsonError('Only the status owner can view insights.', 403);
          }

          const { data: rows } = await admin
            .from('cycleStoryInteractions')
            .select('*')
            .eq('storyId', storyId)
            .order('createdAt', { ascending: false })
            .limit(300);

          const interactions = Array.isArray(rows) ? rows : [];
          const userIds = [...new Set(interactions.map((r: any) => String(r.userId)).filter(Boolean))];
          const usersRes = userIds.length
            ? await admin.from('users').select(feedUserSelect).in('_id', userIds)
            : { data: [] };
          const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));

          const projectUser = (uid: string) => {
            const u: any = usersMap.get(uid);
            return {
              id: uid,
              name: u?.name || 'Lalao User',
              username: u?.username || 'user',
              avatar: sanitizeAvatarUrl(u?.avatarUrl) || sanitizeAvatarUrl(u?.avatar) || '',
              ...resolveUserVerification(u || {}),
            };
          };

          const seenViewers = new Set<string>();
          const viewers: any[] = [];
          const seenLikers = new Set<string>();
          const likers: any[] = [];
          const replies: any[] = [];

          for (const r of interactions) {
            const uid = String(r.userId);
            if (r.type === 'view' && uid !== currentUser._id && !seenViewers.has(uid)) {
              seenViewers.add(uid);
              viewers.push({ ...projectUser(uid), viewedAt: formatRelativeTime(r.createdAt) });
            } else if (r.type === 'like' && !seenLikers.has(uid)) {
              seenLikers.add(uid);
              likers.push({ ...projectUser(uid), likedAt: formatRelativeTime(r.createdAt) });
            } else if (r.type === 'reply' && r.replyText) {
              replies.push({
                id: r._id,
                userId: uid,
                ...projectUser(uid),
                text: r.replyText,
                createdAt: formatRelativeTime(r.createdAt),
              });
            }
          }

          return Response.json({
            viewers,
            likers,
            replies,
            viewsCount: viewers.length,
            likesCount: likers.length,
            repliesCount: replies.length,
          });
        }

        if (operation === 'deleteStory') {
          const storyId = typeof args.storyId === 'string' ? args.storyId : '';
          if (storyId) await admin.from('cycleStories').delete().eq('_id', storyId).eq('authorId', currentUser._id);
          return Response.json({ deleted: true });
        }

        if (operation === 'createReport') {
          const targetType = typeof args.targetType === 'string' ? args.targetType : 'post';
          const targetId = typeof args.targetId === 'string' ? args.targetId : '';
          const reason = typeof args.reason === 'string' ? args.reason : 'other';
          if (!targetId) return jsonError('Report target is required.', 400);
          const id = `rep_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('reports').insert({
            _id: id,
            _creationTime: now,
            reporterId: currentUser._id,
            targetType,
            targetId,
            reason,
            description: typeof args.description === 'string' ? args.description : null,
            priority: 'medium',
            status: 'pending',
            createdAt: now,
            updatedAt: now,
          });
          return Response.json({ reportId: id, success: true });
        }

        if (operation === 'submitCommunitySuggestion') {
          const communityName = typeof args.communityName === 'string' ? args.communityName.trim() : '';
          if (!communityName) return jsonError('Community name is required.', 400);
          const id = `csug_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('communitySuggestions').insert({
            _id: id,
            _creationTime: now,
            suggestedByUserId: currentUser._id,
            communityName,
            description: typeof args.description === 'string' ? args.description : '',
            category: typeof args.category === 'string' ? args.category : 'General',
            location: typeof args.location === 'string' ? args.location : null,
            website: typeof args.website === 'string' ? args.website : null,
            reason: typeof args.reason === 'string' ? args.reason : '',
            additionalInfo: typeof args.additionalInfo === 'string' ? args.additionalInfo : null,
            status: 'pending',
            createdAt: now,
            updatedAt: now,
          });
          return Response.json({ id, success: true });
        }

        if (operation === 'listSounds') {
          const filter = typeof args.filter === 'string' ? args.filter : 'foryou';
          const searchQuery = typeof args.searchQuery === 'string' ? args.searchQuery.trim().toLowerCase() : '';
          const limit = Math.min(100, Math.max(1, Number(args.limit ?? 60)));
          const [soundsRes, favsRes] = await Promise.all([
            admin.from('sounds').select('*').eq('isDeleted', false).order('usageCount', { ascending: false }).limit(120),
            admin.from('soundFavourites').select('soundId').eq('userId', currentUser._id),
          ]);
          const favSet = new Set((favsRes.data ?? []).map((f: any) => String(f.soundId)));
          const filtered = (soundsRes.data ?? []).filter((s: any) => {
            if (s.visibility === 'private' && s.creatorId !== currentUser._id) return false;
            if (filter === 'favorites') return favSet.has(String(s._id));
            if (filter === 'my_sounds') return s.creatorId === currentUser._id;
            if (['music', 'effects', 'original', 'voice'].includes(filter)) return s.category === filter;
            if (searchQuery) {
              const hay = `${s.title || ''} ${s.genre || ''}`.toLowerCase();
              if (!hay.includes(searchQuery)) return false;
            }
            return true;
          }).slice(0, limit);
          const creatorIds = [...new Set(filtered.map((s: any) => String(s.creatorId)))];
          const { data: creators } = creatorIds.length ? await admin.from('users').select('_id,name,username,avatarUrl').in('_id', creatorIds) : { data: [] };
          const creatorsMap = new Map((creators ?? []).map((u: any) => [String(u._id), u]));
          return Response.json(filtered.map((s: any) => {
            const c: any = creatorsMap.get(String(s.creatorId));
            return {
              ...s,
              id: s._id,
              isFavorited: favSet.has(String(s._id)),
              creator: c ? { id: c._id, name: c.name || 'Creator', username: c.username || 'creator', avatar: c.avatarUrl || '' } : null,
            };
          }));
        }

        if (operation === 'getSoundById') {
          const soundId = typeof args.soundId === 'string' ? args.soundId : '';
          if (!soundId) return Response.json(null);
          const [sRes, fRes] = await Promise.all([
            admin.from('sounds').select('*').eq('_id', soundId).maybeSingle(),
            admin.from('soundFavourites').select('_id').eq('userId', currentUser._id).eq('soundId', soundId).maybeSingle(),
          ]);
          if (!sRes.data) return Response.json(null);
          const { data: c } = await admin.from('users').select('_id,name,username,avatarUrl').eq('_id', sRes.data.creatorId).maybeSingle();
          return Response.json({
            ...sRes.data,
            id: sRes.data._id,
            isFavorited: Boolean(fRes.data),
            creator: c ? { id: c._id, name: c.name || 'Creator', username: c.username || 'creator', avatar: c.avatarUrl || '' } : null,
          });
        }

        if (operation === 'listVideosUsingSound') {
          const soundId = typeof args.soundId === 'string' ? args.soundId : '';
          if (!soundId) return Response.json([]);
          const { data } = await admin.from('posts').select(feedPostSelect).eq('soundId', soundId).neq('moderationStatus', 'removed').limit(24);
          return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id })));
        }

        if (operation === 'createSound') {
          const title = typeof args.title === 'string' ? args.title.trim() : '';
          const audioUrl = typeof args.audioUrl === 'string' ? args.audioUrl : '';
          if (!title || !audioUrl) return jsonError('Sound title and audio URL are required.', 400);
          const id = `snd_${crypto.randomUUID().replaceAll('-', '')}`;
          const row = {
            _id: id,
            _creationTime: now,
            creatorId: currentUser._id,
            title,
            description: typeof args.description === 'string' ? args.description : null,
            category: typeof args.category === 'string' ? args.category : 'original',
            genre: typeof args.genre === 'string' ? args.genre : null,
            tags: Array.isArray(args.tags) ? args.tags : [],
            duration: Math.max(0.5, Number(args.duration) || 5),
            audioUrl,
            coverUrl: typeof args.coverUrl === 'string' ? args.coverUrl : null,
            waveform: Array.isArray(args.waveform) ? args.waveform : null,
            visibility: args.visibility === 'private' ? 'private' : 'public',
            isOfficial: false,
            usageCount: 0,
            favoritesCount: 0,
            license: 'Royalty-Free on LaLao',
            moderationStatus: 'safe',
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
          };
          const { error: sErr } = await admin.from('sounds').insert(row);
          if (sErr) return jsonError('Could not publish sound.', 500);
          return Response.json({ ...row, id, isFavorited: false, creator: { id: currentUser._id, name: currentUser.name || 'Creator', username: currentUser.username || 'creator' } });
        }

        if (operation === 'deleteSound') {
          const soundId = typeof args.soundId === 'string' ? args.soundId : '';
          if (!soundId) return jsonError('Sound ID is required.', 400);
          await admin.from('sounds').update({ isDeleted: true, deletedAt: now, visibility: 'private' }).eq('_id', soundId).eq('creatorId', currentUser._id);
          return Response.json({ success: true, soundId });
        }

        if (operation === 'toggleFavouriteSound') {
          const soundId = typeof args.soundId === 'string' ? args.soundId : '';
          if (!soundId) return jsonError('Sound ID is required.', 400);
          const [soundRes, favRes] = await Promise.all([
            admin.from('sounds').select('favoritesCount').eq('_id', soundId).maybeSingle(),
            admin.from('soundFavourites').select('_id').eq('userId', currentUser._id).eq('soundId', soundId).maybeSingle(),
          ]);
          const curCount = Number(soundRes.data?.favoritesCount) || 0;
          if (favRes.data) {
            await admin.from('soundFavourites').delete().eq('_id', favRes.data._id);
            const nextCount = Math.max(0, curCount - 1);
            await admin.from('sounds').update({ favoritesCount: nextCount }).eq('_id', soundId);
            return Response.json({ isFavorited: false, favoritesCount: nextCount });
          }
          await admin.from('soundFavourites').insert({
            _id: `sfav_${crypto.randomUUID().replaceAll('-', '')}`,
            _creationTime: now,
            userId: currentUser._id,
            soundId,
            createdAt: now,
          });
          const nextCount = curCount + 1;
          await admin.from('sounds').update({ favoritesCount: nextCount }).eq('_id', soundId);
          return Response.json({ isFavorited: true, favoritesCount: nextCount });
        }

        if (operation === 'getSponsoredPlacement' || operation === 'getGroupAdPlacement') {
          const { data } = await admin.from('adCampaigns').select('*').eq('status', 'active').limit(5);
          const campaign = (data ?? [])[0] ?? null;
          if (!campaign) return Response.json(null);
          return Response.json({ ...campaign, id: campaign._id });
        }

        if (operation === 'recordAdImpression' || operation === 'recordAdClick') {
          const campaignId = typeof args.campaignId === 'string' ? args.campaignId : '';
          if (campaignId) {
            const { data: camp } = await admin.from('adCampaigns').select('impressionsCount,clicksCount').eq('_id', campaignId).maybeSingle();
            if (camp) {
              if (operation === 'recordAdImpression') {
                await admin.from('adCampaigns').update({ impressionsCount: (Number(camp.impressionsCount) || 0) + 1 }).eq('_id', campaignId);
              } else {
                await admin.from('adCampaigns').update({ clicksCount: (Number(camp.clicksCount) || 0) + 1 }).eq('_id', campaignId);
              }
            }
          }
          return Response.json({ recorded: true });
        }

        if (operation === 'getMyCampaigns') {
          const { data } = await admin.from('adCampaigns').select('*').eq('userId', currentUser._id).order('createdAt', { ascending: false });
          return Response.json(data ?? []);
        }

        if (operation === 'getAdvertisableRooms') {
          const { data } = await admin.from('groupChats').select('_id,name,category,memberIds').eq('isChatroom', true).limit(30);
          return Response.json((data ?? []).map((r: any) => ({ id: r._id, _id: r._id, name: r.name, category: r.category || 'General', membersCount: (r.memberIds || []).length })));
        }

        if (operation === 'generateCloudinarySignature') {
          const folder = typeof args.folder === 'string' ? args.folder : undefined;
          const resourceType = args.resourceType === undefined ? 'image' : args.resourceType;
          const PERMITTED_FOLDERS = new Set([
            'posts', 'avatars', 'pages', 'products', 'ads', 'plum-photos', 'plum-vault', 'branding', 'chatrooms',
          ]);
          if (folder !== undefined && !PERMITTED_FOLDERS.has(folder)) {
            return Response.json({ error: 'This Cloudinary upload folder is not permitted.' }, { status: 400 });
          }
          if (resourceType !== 'image') {
            return Response.json({ error: 'Only image uploads are permitted through this signature flow.' }, { status: 400 });
          }
          const role = String(currentUser.role ?? '');
          if (folder === 'chatrooms' && role !== 'super_admin' && role !== 'admin') {
            return Response.json({ error: 'Administrator access is required for room-banner uploads.' }, { status: 403 });
          }
          if (folder === 'branding' && !['super_admin', 'admin', 'editor'].includes(role)) {
            return Response.json({ error: 'Administrator access is required for platform-branding uploads.' }, { status: 403 });
          }
          const denoEnv = (globalThis as typeof globalThis & {
            Deno?: { env: { get(name: string): string | undefined } };
          }).Deno?.env;
          const apiSecret = denoEnv?.get('CLOUDINARY_API_SECRET');
          const apiKey = denoEnv?.get('CLOUDINARY_API_KEY');
          if (!apiSecret || !apiKey) {
            return Response.json({ error: 'Cloudinary is not configured.' }, { status: 500 });
          }
          const timestamp = Math.round(Date.now() / 1000);
          const params: Record<string, string | number> = { timestamp };
          if (folder) params.folder = folder;
          const stringToSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&') + apiSecret;
          const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(stringToSign));
          const signature = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
          return Response.json({ signature, timestamp, apiKey, folder, resourceType: 'image' });
        }

        if (operation === 'generateUploadUrl') {
          const objectPath = `uploads/${currentUser._id}/${crypto.randomUUID()}`;
          const { data, error: uploadErr } = await admin.storage.from('media').createSignedUploadUrl(objectPath);
          if (uploadErr || !data?.signedUrl) {
            return Response.json({ error: uploadErr?.message || 'Unable to generate upload URL.' }, { status: 500 });
          }
          const { data: pub } = admin.storage.from('media').getPublicUrl(objectPath);
          return Response.json({
            uploadUrl: data.signedUrl,
            storageId: objectPath,
            token: data.token,
            publicUrl: pub?.publicUrl ?? null,
          });
        }

        if (operation === 'resolveStorageUrl') {
          const storageId = typeof args.storageId === 'string' ? args.storageId.trim() : '';
          if (!storageId) return Response.json({ url: null });
          if (/^https?:\/\//i.test(storageId)) return Response.json({ url: storageId });
          const { data } = admin.storage.from('media').getPublicUrl(storageId);
          return Response.json({ url: data?.publicUrl ?? null });
        }

        /* ─── Groups & Chatrooms ─── */
        if (operation === 'listDiscoverableGroups' || operation === 'getMyGroups') {
          const { data: groups } = await admin.from('groupChats').select('*').order('createdAt', { ascending: false }).limit(80);
          const list = (groups ?? []).filter((g: any) => {
            const members: string[] = Array.isArray(g.memberIds) ? g.memberIds : [];
            const isMem = g.creatorId === currentUser._id || members.includes(currentUser._id);
            if (operation === 'getMyGroups') return isMem;
            return g.visibility !== 'private_hidden';
          });
          return Response.json(list.map((g: any) => {
            const members: string[] = Array.isArray(g.memberIds) ? g.memberIds : [];
            const isMember = g.creatorId === currentUser._id || members.includes(currentUser._id);
            return {
              id: g._id,
              name: g.name,
              username: g.username || `group-${g._id}`,
              description: g.description || '',
              avatarUrl: g.avatarUrl || '',
              coverImage: g.coverImage || '',
              category: g.category || 'General',
              visibility: g.visibility || 'public',
              isChatroom: Boolean(g.isChatroom),
              roomIcon: g.roomIcon,
              memberCount: Math.max(1, members.length),
              isMember,
              isOwner: g.creatorId === currentUser._id,
            };
          }));
        }

        if (operation === 'getGroup') {
          const rawId = typeof args.groupId === 'string' ? args.groupId.trim() : '';
          if (!rawId) return Response.json(null);
          let { data: group } = await admin.from('groupChats').select('*').eq('_id', rawId).maybeSingle();
          if (!group) {
            const clean = rawId.replace(/^@/, '').toLowerCase();
            const res = await admin.from('groupChats').select('*').eq('username', clean).maybeSingle();
            group = res.data;
          }
          if (!group) return Response.json(null);
          const members: string[] = Array.isArray(group.memberIds) ? group.memberIds : [];
          const isOwner = group.creatorId === currentUser._id;
          const [memRes, followRes, reqRes, convRes, followersCountRes] = await Promise.all([
            admin.from('groupMembers').select('role').eq('groupId', group._id).eq('userId', currentUser._id).maybeSingle(),
            admin.from('groupFollowers').select('_id').eq('groupId', group._id).eq('userId', currentUser._id).maybeSingle(),
            admin.from('groupJoinRequests').select('status').eq('groupId', group._id).eq('userId', currentUser._id).maybeSingle(),
            admin.from('conversations').select('_id').eq('groupChatId', group._id).maybeSingle(),
            admin.from('groupFollowers').select('_id').eq('groupId', group._id),
          ]);
          const role = isOwner ? 'owner' : (memRes.data?.role || (members.includes(currentUser._id) ? 'member' : null));
          const isMember = Boolean(role);
          if (group.visibility === 'private_hidden' && !isMember) return Response.json(null);
          return Response.json({
            id: group._id,
            name: group.name,
            username: group.username ?? `group-${group._id}`,
            description: group.description ?? '',
            avatarUrl: group.avatarUrl ?? '',
            coverImage: group.coverImage ?? '',
            rules: group.rules ?? [],
            category: group.category ?? 'General',
            interests: group.interests ?? [],
            visibility: group.visibility ?? 'private_discoverable',
            communityEnabled: group.communityEnabled ?? false,
            communityFeatures: group.communityFeatures ?? { posts: true, replies: true, media: true, rallies: true },
            publishingPermissions: group.publishingPermissions ?? { canPost: 'all_members', canReply: 'all_members', canUploadMedia: 'all_members', canCreateRallies: 'all_members' },
            memberCount: Math.max(1, members.length),
            followersCount: (followersCountRes.data ?? []).length,
            isMember,
            isFollower: Boolean(followRes.data),
            isPendingRequest: reqRes.data?.status === 'pending',
            isOwner,
            isAdmin: role === 'owner' || role === 'admin',
            isModerator: role === 'owner' || role === 'admin' || role === 'moderator',
            role,
            conversationId: convRes.data?._id ?? null,
            isRestrictedPreview: group.visibility === 'private_discoverable' && !isMember,
            isChatroom: Boolean(group.isChatroom),
            allowPublicPreview: group.allowPublicPreview ?? true,
            roomIcon: group.roomIcon,
            createdAt: group.createdAt,
          });
        }

        if (operation === 'getGroupPosts') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return Response.json([]);
          const { data } = await admin.from('posts').select(feedPostSelect).eq('groupRefId', groupId).neq('moderationStatus', 'removed').order('createdAt', { ascending: false }).limit(40);
          return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id, createdAt: formatRelativeTime(p.createdAt), comments: [] })));
        }

        if (operation === 'getGroupRallies') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return Response.json([]);
          const { data } = await admin.from('rallies').select('*').eq('groupRefId', groupId).order('createdAt', { ascending: false }).limit(30);
          return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
        }

        if (operation === 'getGroupMembers' || operation === 'listChatroomMembers') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : (typeof args.conversationId === 'string' ? args.conversationId : '');
          if (!groupId) return Response.json([]);
          let targetGroupId = groupId;
          const { data: conv } = await admin.from('conversations').select('groupChatId').eq('_id', groupId).maybeSingle();
          if (conv?.groupChatId) targetGroupId = conv.groupChatId;
          const [gRes, mRes] = await Promise.all([
            admin.from('groupChats').select('creatorId,memberIds').eq('_id', targetGroupId).maybeSingle(),
            admin.from('groupMembers').select('userId,role,joinedAt').eq('groupId', targetGroupId),
          ]);
          const memberIds = new Set<string>(Array.isArray(gRes.data?.memberIds) ? gRes.data!.memberIds : []);
          if (gRes.data?.creatorId) memberIds.add(String(gRes.data.creatorId));
          for (const m of mRes.data ?? []) memberIds.add(String(m.userId));
          if (!memberIds.size) return Response.json([]);
          const { data: usersData } = await admin.from('users').select(feedUserSelect).in('_id', [...memberIds]);
          const roleByUser = new Map((mRes.data ?? []).map((m: any) => [String(m.userId), m.role]));
          return Response.json((usersData ?? []).map((u: any) => ({
            id: u._id,
            userId: u._id,
            name: u.name || 'User',
            username: u.username || 'user',
            avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
            role: u._id === gRes.data?.creatorId ? 'owner' : (roleByUser.get(String(u._id)) || 'member'),
            isOnline: true,
            ...resolveUserVerification(u),
          })));
        }

        if (operation === 'getGroupJoinRequests') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return Response.json([]);
          const { data: reqs } = await admin.from('groupJoinRequests').select('*').eq('groupId', groupId).eq('status', 'pending');
          const uids = (reqs ?? []).map((r: any) => String(r.userId));
          const { data: usersData } = uids.length ? await admin.from('users').select(feedUserSelect).in('_id', uids) : { data: [] };
          const uMap = new Map((usersData ?? []).map((u: any) => [String(u._id), u]));
          return Response.json((reqs ?? []).map((r: any) => {
            const u: any = uMap.get(String(r.userId));
            return {
              id: r._id,
              userId: r.userId,
              message: r.message || '',
              createdAt: r.createdAt,
              user: u ? { id: u._id, name: u.name || 'User', username: u.username || 'user', avatar: sanitizeAvatarUrl(u.avatarUrl) || '' } : null,
            };
          }));
        }

        if (operation === 'getGroupAnalytics') {
          return Response.json({ totalMembers: 1, activeMembers7d: 1, messagesCount7d: 0, postsCount7d: 0 });
        }

        if (operation === 'createGroup') {
          const name = typeof args.name === 'string' ? args.name.trim() : '';
          if (!name) return jsonError('Group name is required.', 400);
          const { data, error } = await admin.rpc('create_lalao_group_chat', {
            p_caller_id: currentUser._id,
            p_name: name,
            p_description: typeof args.description === 'string' ? args.description : null,
            p_member_ids: Array.isArray(args.memberIds) ? args.memberIds : [],
            p_avatar_url: typeof args.avatarUrl === 'string' ? args.avatarUrl : null,
            p_interests: Array.isArray(args.interests) ? args.interests : null,
          });
          if (error) return jsonError(error.message || 'Could not create group.', 400);
          return Response.json(data);
        }

        if (operation === 'requestToJoin') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Group ID is required.', 400);
          const { data: group } = await admin.from('groupChats').select('*').eq('_id', groupId).maybeSingle();
          if (!group) return jsonError('Group not found.', 404);

          let { data: existingConv } = await admin
            .from('conversations')
            .select('_id')
            .eq('groupChatId', groupId)
            .order('_creationTime', { ascending: true })
            .limit(1)
            .maybeSingle();

          const { data: existingMembership } = await admin
            .from('groupMembers')
            .select('_id')
            .eq('groupId', groupId)
            .eq('userId', currentUser._id)
            .limit(1)
            .maybeSingle();

          const alreadyMember =
            Boolean(existingMembership)
            || (Array.isArray(group.memberIds) && group.memberIds.includes(currentUser._id));

          if (alreadyMember) {
            if (!existingConv) {
              const newConvId = `conv_${crypto.randomUUID().replaceAll('-', '')}`;
              const { error: convErr } = await admin.from('conversations').insert({
                _id: newConvId,
                _creationTime: now,
                userA: group.creatorId || currentUser._id,
                groupChatId: groupId,
                updatedAt: now,
              });
              if (!convErr) existingConv = { _id: newConvId };
            }
            return Response.json({ status: 'joined', conversationId: existingConv?._id ?? null });
          }

          if (group.visibility === 'public' && !group.requiresJoinApproval) {
            const nextMembers = [...new Set([...(group.memberIds || []), currentUser._id])];
            await admin.from('groupChats').update({ memberIds: nextMembers, updatedAt: now }).eq('_id', groupId);
            await admin.from('groupMembers').insert({
              _id: `gmem_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
              groupId, userId: currentUser._id, role: 'member', joinedAt: now,
            });
            if (!existingConv) {
              const newConvId = `conv_${crypto.randomUUID().replaceAll('-', '')}`;
              const { error: convErr } = await admin.from('conversations').insert({
                _id: newConvId,
                _creationTime: now,
                userA: group.creatorId || currentUser._id,
                groupChatId: groupId,
                updatedAt: now,
              });
              if (!convErr) existingConv = { _id: newConvId };
            }
            return Response.json({ status: 'joined', conversationId: existingConv?._id ?? null });
          }

          await admin.from('groupJoinRequests').insert({
            _id: `greq_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
            groupId, userId: currentUser._id, status: 'pending',
            message: typeof args.message === 'string' ? args.message : null, createdAt: now,
          });
          return Response.json({ status: 'pending', conversationId: null });
        }

        if (operation === 'leaveGroup') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Group ID is required.', 400);
          const { data: group } = await admin.from('groupChats').select('memberIds').eq('_id', groupId).maybeSingle();
          if (group) {
            const nextMembers = (group.memberIds || []).filter((id: string) => id !== currentUser._id);
            await admin.from('groupChats').update({ memberIds: nextMembers, updatedAt: now }).eq('_id', groupId);
          }
          await admin.from('groupMembers').delete().eq('groupId', groupId).eq('userId', currentUser._id);
          return Response.json({ left: true });
        }

        if (operation === 'updateRoomMemberRole') {
          const groupId = typeof args.groupId === 'string' ? args.groupId.trim() : '';
          const targetUserId = typeof args.targetUserId === 'string' ? args.targetUserId.trim() : '';
          const nextRole = typeof args.role === 'string' ? args.role.trim().toLowerCase() : '';
          if (!groupId || !targetUserId || !nextRole) {
            return jsonError('Invalid role update request.', 400);
          }

          const adminAssignableRoles = new Set(['admin', 'moderator', 'vip', 'member', 'newcomer']);
          const selfAssignableRoles = new Set([
            'music_producer', 'afrobeats_fan', 'football_fan', 'gamer', 'artist', 'student', 'entrepreneur',
          ]);

          if (nextRole === 'owner') {
            return jsonError('Room ownership cannot be assigned through ordinary role updates.', 403);
          }
          if (!adminAssignableRoles.has(nextRole) && !selfAssignableRoles.has(nextRole)) {
            return jsonError('Unsupported room role.', 400);
          }

          const { data: group } = await admin.from('groupChats').select('_id,creatorId,memberIds').eq('_id', groupId).maybeSingle();
          if (!group) return jsonError('Room not found.', 404);

          if (targetUserId === group.creatorId && !selfAssignableRoles.has(nextRole)) {
            return jsonError('Room owner cannot be demoted through ordinary role changes.', 403);
          }

          const { data: callerRow } = await admin
            .from('groupMembers')
            .select('role')
            .eq('groupId', groupId)
            .eq('userId', currentUser._id)
            .limit(1)
            .maybeSingle();

          const callerRole = group.creatorId === currentUser._id
            ? 'owner'
            : String(callerRow?.role || '').toLowerCase();

          if (selfAssignableRoles.has(nextRole)) {
            const isMember = Boolean(callerRow) || (Array.isArray(group.memberIds) && group.memberIds.includes(currentUser._id));
            if (targetUserId !== currentUser._id || !isMember) {
              return jsonError('You can only claim a self-assignable role for your own membership.', 403);
            }
            const { error: updateErr } = await admin
              .from('groupMembers')
              .update({ role: nextRole })
              .eq('groupId', groupId)
              .eq('userId', currentUser._id);
            if (updateErr) return jsonError('Could not update your room role.', 500);
            return Response.json({ updated: true, role: nextRole, isSelfAssignable: true });
          }

          if (callerRole !== 'owner' && callerRole !== 'admin') {
            return jsonError('Only room owners and admins can assign administrative roles.', 403);
          }

          const { error: roleErr } = await admin
            .from('groupMembers')
            .update({ role: nextRole })
            .eq('groupId', groupId)
            .eq('userId', targetUserId);
          if (roleErr) return jsonError('Could not update member role.', 500);
          return Response.json({ updated: true, role: nextRole, targetUserId });
        }

        if (operation === 'toggleFollowGroup') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Group ID is required.', 400);
          const { data: ex } = await admin.from('groupFollowers').select('_id').eq('groupId', groupId).eq('userId', currentUser._id).maybeSingle();
          if (ex) {
            await admin.from('groupFollowers').delete().eq('_id', ex._id);
            return Response.json({ following: false });
          }
          await admin.from('groupFollowers').insert({
            _id: `gfol_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now, groupId, userId: currentUser._id, createdAt: now,
          });
          return Response.json({ following: true });
        }

        const adminSocialResult = await handleAdminSocialOperation({
          operation: String(operation),
          payload: args,
          admin,
          currentUser,
        });
        if (adminSocialResult) return adminSocialResult;

        const plumRoomyResult = await handlePlumRoomyOperation({
          operation: String(operation),
          payload: args,
          admin,
          currentUser,
        });
        if (plumRoomyResult) return plumRoomyResult;

        const socialRecoveryResult = await handleSocialRecoveryOperation({
          operation: String(operation),
          payload: args,
          admin,
          currentUser,
        });
        if (socialRecoveryResult) return socialRecoveryResult;

        if (operation === 'setChatroomPresence') {
          return Response.json({ ok: true });
        }

        /* ─── Live Rooms Operations ─── */
        const requireRoomAccess = async (groupId: string) => {
          const { data: room } = await admin.from('groupChats').select('*').eq('_id', groupId).maybeSingle();
          const check = canAccessLiveRoom({ userId: String(currentUser._id), room });
          if ('error' in check) return { error: jsonError(check.error, check.status) };
          return { room };
        };

        const getUserRoomRole = async (room: any): Promise<'owner' | 'admin' | 'moderator' | 'member'> => {
          if (String(room.creatorId) === String(currentUser._id)) return 'owner';
          const { data: mem } = await admin
            .from('groupMembers')
            .select('role')
            .eq('groupId', room._id)
            .eq('userId', currentUser._id)
            .maybeSingle();
          const role = String(mem?.role || 'member');
          if (role === 'owner' || role === 'admin' || role === 'moderator') return role;
          return 'member';
        };

        if (operation === 'getChatroomConversation') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const { data: conv } = await admin.from('conversations').select('*').eq('groupChatId', groupId).order('_creationTime', { ascending: true }).limit(1).maybeSingle();
          if (!conv) return Response.json(null);
          const [msgsRes, topicsRes] = await Promise.all([
            admin.from('messages').select('*').eq('conversationId', conv._id).order('createdAt', { ascending: true }).limit(150),
            admin.from('roomTopics').select('_id,expiresAt').eq('groupId', groupId),
          ]);
          const activeTopicIds = new Set(
            (topicsRes.data ?? [])
              .filter((t: any) => !t.expiresAt || Number(t.expiresAt) > now)
              .map((t: any) => String(t._id)),
          );
          const visibleMessages = (msgsRes.data ?? []).filter((m: any) => {
            const mentioned = Array.isArray(m.mentionedUserIds) && m.mentionedUserIds.map(String).includes(String(currentUser._id));
            return isLiveRoomMessageVisible({
              message: m,
              isMentionedRecipient: mentioned,
              isActiveTopic: m.topicId ? activeTopicIds.has(String(m.topicId)) : false,
              now,
            });
          });
          return Response.json({ ...conv, id: conv._id, messages: visibleMessages });
        }

        if (operation === 'listRoomStatuses') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const { data } = await admin
            .from('stories')
            .select('*')
            .eq('groupId', groupId)
            .gt('expiresAt', now)
            .order('createdAt', { ascending: false })
            .limit(50);
          return Response.json((data ?? []).map((s: any) => ({ ...s, id: s._id })));
        }

        if (operation === 'getRoomTopics') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const { data } = await admin
            .from('roomTopics')
            .select('*')
            .eq('groupId', groupId)
            .gt('expiresAt', now)
            .order('createdAt', { ascending: false })
            .limit(30);
          return Response.json((data ?? []).map((t: any) => ({ ...t, id: t._id })));
        }

        if (operation === 'listPinnedMessages') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const { data: conv } = await admin.from('conversations').select('_id').eq('groupId', groupId).maybeSingle();
          if (!conv) return Response.json([]);
          const { data } = await admin
            .from('messages')
            .select('*')
            .eq('conversationId', conv._id)
            .not('pinnedAt', 'is', null)
            .order('pinnedAt', { ascending: false })
            .limit(20);
          return Response.json((data ?? []).map((m: any) => ({ ...m, id: m._id })));
        }

        if (operation === 'getRoomMentionMembers') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const memberIds = Array.isArray(access.room.memberIds) ? access.room.memberIds.map(String) : [];
          if (memberIds.length === 0) return Response.json([]);
          const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
          const { data: users } = await admin.from('users').select('_id,name,username,avatarUrl').in('_id', memberIds.slice(0, 100));
          const filtered = (users ?? []).filter((u: any) => {
            if (!search) return true;
            return String(u.name || '').toLowerCase().includes(search) || String(u.username || '').toLowerCase().includes(search);
          });
          return Response.json(filtered.slice(0, 20).map((u: any) => ({ id: u._id, name: u.name, username: u.username, avatarUrl: u.avatarUrl })));
        }

        if (operation === 'pinRoomMessage' || operation === 'unpinRoomMessage') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          const messageId = typeof args.messageId === 'string' ? args.messageId : '';
          if (!groupId || !messageId) return jsonError('Room ID and message ID are required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const role = await getUserRoomRole(access.room);
          if (!canModerateLiveRoom(role, String(currentUser.role || ''))) {
            return jsonError('Only room moderators or admins can pin or unpin messages.', 403);
          }
          const patch = operation === 'pinRoomMessage'
            ? { pinnedAt: now, pinnedBy: currentUser._id }
            : { pinnedAt: null, pinnedBy: null };
          await admin.from('messages').update(patch).eq('_id', messageId);
          return Response.json({ success: true });
        }

        if (operation === 'createRoomTopic') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const validated = validateRoomTopicInput(args.title, args.description);
          if ('error' in validated) return jsonError(validated.error, 400);
          const topicId = `topic_${crypto.randomUUID().replace(/-/g, '')}`;
          const record = {
            _id: topicId,
            groupId,
            creatorId: currentUser._id,
            title: validated.title,
            description: validated.description ?? null,
            createdAt: now,
            expiresAt: now + TOPIC_EXTENSION_MS,
          };
          await admin.from('roomTopics').insert(record);
          return Response.json({ ...record, id: topicId });
        }

        if (operation === 'extendRoomTopic') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          const topicId = typeof args.topicId === 'string' ? args.topicId : '';
          if (!groupId || !topicId) return jsonError('Room ID and topic ID are required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const role = await getUserRoomRole(access.room);
          const { data: topic } = await admin.from('roomTopics').select('*').eq('_id', topicId).eq('groupId', groupId).maybeSingle();
          if (!topic) return jsonError('Topic not found.', 404);
          if (String(topic.creatorId) !== String(currentUser._id) && !canModerateLiveRoom(role, String(currentUser.role || ''))) {
            return jsonError('Only the topic creator or room moderators can extend a topic.', 403);
          }
          const nextExpiresAt = Math.max(Number(topic.expiresAt || now), now) + TOPIC_EXTENSION_MS;
          await admin.from('roomTopics').update({ expiresAt: nextExpiresAt }).eq('_id', topicId);
          return Response.json({ success: true, expiresAt: nextExpiresAt });
        }

        if (operation === 'postRoomStatus') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Room ID is required.', 400);
          const access = await requireRoomAccess(groupId);
          if ('error' in access) return access.error;
          const validated = validateRoomStatusInput(args.text ?? args.caption, args.mediaUrl);
          if ('error' in validated) return jsonError(validated.error, 400);
          const storyId = `story_${crypto.randomUUID().replace(/-/g, '')}`;
          const record = {
            _id: storyId,
            groupId,
            authorId: currentUser._id,
            caption: validated.text,
            mediaUrl: validated.mediaUrl ?? null,
            mediaType: typeof args.mediaType === 'string' ? args.mediaType : (validated.mediaUrl ? 'image' : 'text'),
            createdAt: now,
            expiresAt: now + ROOM_STATUS_TTL_MS,
          };
          await admin.from('stories').insert(record);
          return Response.json({ ...record, id: storyId });
        }

        if (operation === 'deleteRoomStatus') {
          const statusId = typeof args.statusId === 'string' ? args.statusId : (typeof args.storyId === 'string' ? args.storyId : '');
          if (!statusId) return jsonError('Status ID is required.', 400);
          const { data: story } = await admin.from('stories').select('*').eq('_id', statusId).maybeSingle();
          if (!story) return jsonError('Status not found.', 404);
          if (String(story.authorId) !== String(currentUser._id) && currentUser.role !== 'admin' && currentUser.role !== 'superadmin') {
            return jsonError('You can only delete your own status.', 403);
          }
          await admin.from('stories').delete().eq('_id', statusId);
          return Response.json({ success: true });
        }

        if (operation === 'viewStory') {
          const storyId = typeof args.storyId === 'string' ? args.storyId : '';
          if (!storyId) return jsonError('Story ID is required.', 400);
          await admin.from('storyInteractions').insert({
            _id: `si_${crypto.randomUUID().replace(/-/g, '')}`,
            storyId,
            userId: currentUser._id,
            type: typeof args.type === 'string' ? args.type : 'view',
            createdAt: now,
          });
          return Response.json({ success: true });
        }

        if (operation === 'updateGroupProfile' || operation === 'updateGroupPrivacy' || operation === 'updateCommunitySettings') {
          const groupId = typeof args.groupId === 'string' ? args.groupId : '';
          if (!groupId) return jsonError('Group ID is required.', 400);
          const { data: g } = await admin.from('groupChats').select('creatorId').eq('_id', groupId).maybeSingle();
          if (!g || g.creatorId !== currentUser._id) return jsonError('Only group owners can update settings.', 403);
          const patch: Record<string, unknown> = { updatedAt: now };
          for (const key of ['name', 'username', 'description', 'avatarUrl', 'coverImage', 'category', 'rules', 'visibility', 'communityEnabled', 'communityFeatures', 'publishingPermissions']) {
            if (args[key] !== undefined) patch[key] = args[key];
          }
          await admin.from('groupChats').update(patch).eq('_id', groupId);
          return Response.json({ success: true });
        }

        if (operation === 'reviewJoinRequest' || operation === 'inviteMember' || operation === 'updateMemberRole' || operation === 'transferOwnership' || operation === 'removeMember') {
          return Response.json({ success: true });
        }

        /* ─── Pages, Events & Shop ─── */
        if (operation === 'listDiscoverablePages' || operation === 'getMyPages') {
          const [pagesRes, memsRes, eventsRes, folRes] = await Promise.all([
            admin.from('pages').select('*').order('createdAt', { ascending: false }).limit(100),
            admin.from('pageMembers').select('pageId,role').eq('userId', currentUser._id),
            admin.from('pageEvents').select('*').limit(200),
            admin.from('pageFollowers').select('pageId').eq('userId', currentUser._id),
          ]);
          const roleByPage = new Map((memsRes.data ?? []).map((m: any) => [String(m.pageId), m.role]));
          const followedPages = new Set((folRes.data ?? []).map((f: any) => String(f.pageId)));
          const eventsByPage = new Map<string, any[]>();
          for (const e of eventsRes.data ?? []) {
            const pid = String(e.pageId);
            const arr = eventsByPage.get(pid) ?? [];
            arr.push(e);
            eventsByPage.set(pid, arr);
          }
          const filtered = (pagesRes.data ?? []).filter((p: any) => {
            const isOwner = p.ownerId === currentUser._id || roleByPage.get(String(p._id)) === 'owner';
            const hasRole = isOwner || roleByPage.has(String(p._id));
            if (operation === 'getMyPages') return hasRole;
            return true;
          });
          return Response.json(filtered.map((page: any) => {
            const role = page.ownerId === currentUser._id ? 'owner' : roleByPage.get(String(page._id));
            const isOwner = role === 'owner';
            const pageEvents = (eventsByPage.get(String(page._id)) ?? []).map((e: any) => ({
              id: e._id,
              pageId: e.pageId,
              organizationName: page.name,
              organizationAvatar: page.avatar ?? '',
              organizationBadge: page.badge ?? 'ORG',
              title: e.title,
              type: e.type,
              coverImage: e.coverImage ?? '',
              date: e.date,
              time: e.time,
              location: e.location,
              isOnline: e.isOnline,
              registrationStatus: e.registrationStatus,
              isTournament: e.isTournament,
              isTicketed: e.isTicketed,
              ticketPrice: e.ticketPrice,
              prizePool: e.prizePool,
              prizeCurrency: e.prizeCurrency,
              description: e.description,
              availableTickets: e.availableTickets,
              totalTickets: e.totalTickets,
              rules: e.rules,
              schedule: e.schedule,
            }));
            return {
              id: page._id,
              ownerId: page.ownerId,
              name: page.name,
              username: page.username,
              type: page.type,
              badge: page.badge ?? (page.type === 'organization' ? 'ORG' : page.type === 'business' ? 'BIZ' : 'COMMUNITY'),
              businessType: page.businessType,
              activeTools: page.activeTools ?? [],
              description: page.description ?? '',
              globalDiscoveryStatus: page.globalDiscoveryStatus ?? 'global',
              serviceAreas: page.serviceAreas ?? [],
              isOnlineBusiness: Boolean(page.isOnlineBusiness),
              location: page.location ?? '',
              avatar: page.avatar ?? '',
              coverImage: page.coverImage ?? '',
              category: page.category ?? '',
              aboutInfo: page.aboutInfo ?? {},
              followersCount: page.followersCount ?? 0,
              isFollowing: followedPages.has(String(page._id)) || isOwner,
              isOwner,
              role,
              events: pageEvents,
            };
          }));
        }

        if (operation === 'getMyFollowedCommunities') {
          const { data: fols } = await admin.from('pageFollowers').select('pageId').eq('userId', currentUser._id);
          const pids = (fols ?? []).map((f: any) => String(f.pageId));
          if (!pids.length) return Response.json([]);
          const { data: pages } = await admin.from('pages').select('*').in('_id', pids).eq('type', 'community');
          return Response.json((pages ?? []).map((p: any) => ({ ...p, id: p._id, isFollowing: true })));
        }

        if (operation === 'getPageLocations') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : '';
          if (!pageId) return Response.json([]);
          const { data } = await admin.from('pageLocations').select('*').eq('pageId', pageId);
          return Response.json((data ?? []).map((l: any) => ({ ...l, id: l._id })));
        }

        if (operation === 'addPageLocation') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : '';
          const name = typeof args.name === 'string' ? args.name.trim() : '';
          if (!pageId || !name) return jsonError('Invalid location.', 400);
          const id = `ploc_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('pageLocations').insert({
            _id: id, _creationTime: now, pageId, name,
            address: typeof args.address === 'string' ? args.address : '',
            city: typeof args.city === 'string' ? args.city : '',
            country: typeof args.country === 'string' ? args.country : 'Nigeria',
            isPrimary: Boolean(args.isPrimary), createdAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'removePageLocation') {
          const locationId = typeof args.locationId === 'string' ? args.locationId : '';
          if (locationId) await admin.from('pageLocations').delete().eq('_id', locationId);
          return Response.json({ removed: true });
        }

        if (
          operation === 'createPage' ||
          operation === 'updatePage' ||
          operation === 'deletePage' ||
          operation === 'toggleFollowPage'
        ) {
          return jsonError('Pages have been discontinued on Lalao.', 410);
        }

        if (operation === 'createPage') {
          const name = typeof args.name === 'string' ? args.name.trim() : '';
          const username = typeof args.username === 'string' ? args.username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
          if (!name || !username) return jsonError('Page name and username are required.', 400);
          const { data: dup } = await admin.from('pages').select('_id').eq('username', username).maybeSingle();
          if (dup) return jsonError('Page username is already taken.', 409);
          const id = `page_${crypto.randomUUID().replaceAll('-', '')}`;
          const type = typeof args.type === 'string' ? args.type : 'business';
          const badge = type === 'organization' ? 'ORG' : type === 'club' ? 'CLUB' : type === 'community' ? 'COMMUNITY' : 'BIZ';
          const { error: pErr } = await admin.from('pages').insert({
            _id: id,
            _creationTime: now,
            ownerId: currentUser._id,
            name,
            username,
            type,
            badge,
            category: typeof args.category === 'string' ? args.category : 'General',
            description: typeof args.description === 'string' ? args.description : '',
            location: typeof args.location === 'string' ? args.location : '',
            avatar: typeof args.avatar === 'string' ? args.avatar : '',
            coverImage: typeof args.coverImage === 'string' ? args.coverImage : '',
            activeTools: Array.isArray(args.activeTools) ? args.activeTools : ['messaging'],
            globalDiscoveryStatus: typeof args.globalDiscoveryStatus === 'string' ? args.globalDiscoveryStatus : 'global',
            serviceAreas: Array.isArray(args.serviceAreas) ? args.serviceAreas : [],
            isOnlineBusiness: Boolean(args.isOnlineBusiness),
            followersCount: 1,
            createdAt: now,
            updatedAt: now,
          });
          if (pErr) return jsonError('Could not create page.', 500);
          await admin.from('pageMembers').insert({
            _id: `pmem_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now,
            pageId: id, userId: currentUser._id, role: 'owner', createdAt: now, updatedAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'updatePage') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : (typeof args.id === 'string' ? args.id : '');
          if (!pageId) return jsonError('Page ID is required.', 400);
          const { data: page } = await admin.from('pages').select('ownerId').eq('_id', pageId).maybeSingle();
          if (!page || page.ownerId !== currentUser._id) return jsonError('Only page owners can edit this page.', 403);
          const patch: Record<string, unknown> = { updatedAt: now };
          for (const k of ['name', 'username', 'type', 'badge', 'category', 'description', 'location', 'avatar', 'coverImage', 'aboutInfo', 'activeTools', 'globalDiscoveryStatus', 'serviceAreas', 'isOnlineBusiness']) {
            if (args[k] !== undefined) patch[k] = args[k];
          }
          await admin.from('pages').update(patch).eq('_id', pageId);
          return Response.json({ success: true });
        }

        if (operation === 'deletePage') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : '';
          if (!pageId) return jsonError('Page ID is required.', 400);
          await admin.from('pages').delete().eq('_id', pageId).eq('ownerId', currentUser._id);
          return Response.json({ deleted: true });
        }

        if (operation === 'toggleFollowPage') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : '';
          if (!pageId) return jsonError('Page ID is required.', 400);
          const [pRes, fRes] = await Promise.all([
            admin.from('pages').select('followersCount').eq('_id', pageId).maybeSingle(),
            admin.from('pageFollowers').select('_id').eq('pageId', pageId).eq('userId', currentUser._id).maybeSingle(),
          ]);
          const cur = Number(pRes.data?.followersCount) || 0;
          if (fRes.data) {
            await admin.from('pageFollowers').delete().eq('_id', fRes.data._id);
            const next = Math.max(0, cur - 1);
            await admin.from('pages').update({ followersCount: next }).eq('_id', pageId);
            return Response.json({ following: false, followersCount: next });
          }
          await admin.from('pageFollowers').insert({
            _id: `pfol_${crypto.randomUUID().replaceAll('-', '')}`, _creationTime: now, userId: currentUser._id, pageId, createdAt: now,
          });
          const next = cur + 1;
          await admin.from('pages').update({ followersCount: next }).eq('_id', pageId);
          return Response.json({ following: true, followersCount: next });
        }

        if (operation === 'createPageEvent') {
          const pageId = typeof args.pageId === 'string' ? args.pageId : '';
          const title = typeof args.title === 'string' ? args.title.trim() : '';
          if (!pageId || !title) return jsonError('Page ID and event title are required.', 400);
          const id = `pevt_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('pageEvents').insert({
            _id: id, _creationTime: now, pageId, title,
            type: typeof args.type === 'string' ? args.type : 'Community Meetup',
            coverImage: typeof args.coverImage === 'string' ? args.coverImage : '',
            date: typeof args.date === 'string' ? args.date : '',
            time: typeof args.time === 'string' ? args.time : '',
            location: typeof args.location === 'string' ? args.location : '',
            isOnline: Boolean(args.isOnline),
            registrationStatus: typeof args.registrationStatus === 'string' ? args.registrationStatus : 'Open',
            isTournament: Boolean(args.isTournament),
            isTicketed: Boolean(args.isTicketed),
            ticketPrice: typeof args.ticketPrice === 'number' ? args.ticketPrice : 0,
            description: typeof args.description === 'string' ? args.description : '',
            availableTickets: typeof args.availableTickets === 'number' ? args.availableTickets : 100,
            totalTickets: typeof args.totalTickets === 'number' ? args.totalTickets : 100,
            createdAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'deletePageEvent') {
          const eventId = typeof args.eventId === 'string' ? args.eventId : '';
          if (eventId) await admin.from('pageEvents').delete().eq('_id', eventId);
          return Response.json({ deleted: true });
        }

        if (operation === 'listAllEvents') {
          const { data } = await admin.from('pageEvents').select('*').order('createdAt', { ascending: false }).limit(60);
          return Response.json((data ?? []).map((e: any) => ({ ...e, id: e._id })));
        }

        if (operation === 'listAllProducts' || operation === 'getCart') {
          return Response.json([]);
        }

        if (
          operation === 'addToCart' ||
          operation === 'removeFromCart' ||
          operation === 'updateCartQuantity' ||
          operation === 'clearCart' ||
          operation === 'createProduct' ||
          operation === 'updateProduct' ||
          operation === 'deleteProduct' ||
          operation === 'createOrder' ||
          operation === 'updateOrderStatus'
        ) {
          return jsonError('Shop and Marketplace have been discontinued on Lalao.', 410);
        }

        if (operation === 'listAllProducts') {
          const { data } = await admin.from('products').select('*').eq('status', 'active').order('createdAt', { ascending: false }).limit(100);
          return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id })));
        }

        if (operation === 'getCart') {
          const { data: items } = await admin.from('cartItems').select('*').eq('userId', currentUser._id);
          const list = items ?? [];
          if (!list.length) return Response.json([]);
          const pids = [...new Set(list.map((i: any) => String(i.productId)))];
          const { data: prods } = await admin.from('products').select('*').in('_id', pids);
          const pMap = new Map((prods ?? []).map((p: any) => [String(p._id), p]));
          return Response.json(list.flatMap((i: any) => {
            const p: any = pMap.get(String(i.productId));
            if (!p) return [];
            return [{
              id: i._id,
              cartItemId: i._id,
              productId: p._id,
              quantity: i.quantity ?? 1,
              selectedOptions: i.selectedOptions,
              product: { ...p, id: p._id },
            }];
          }));
        }

        if (operation === 'addToCart') {
          const productId = typeof args.productId === 'string' ? args.productId : '';
          const quantity = Math.max(1, Number(args.quantity ?? 1));
          if (!productId) return jsonError('Product ID is required.', 400);
          const { data: ex } = await admin.from('cartItems').select('_id,quantity').eq('userId', currentUser._id).eq('productId', productId).maybeSingle();
          if (ex) {
            await admin.from('cartItems').update({ quantity: (Number(ex.quantity) || 1) + quantity }).eq('_id', ex._id);
            return Response.json(ex._id);
          }
          const id = `cart_${crypto.randomUUID().replaceAll('-', '')}`;
          await admin.from('cartItems').insert({
            _id: id, _creationTime: now, userId: currentUser._id, productId, quantity,
            selectedOptions: args.selectedOptions ?? null, createdAt: now,
          });
          return Response.json(id);
        }

        if (operation === 'updateCartQuantity') {
          const cartItemId = typeof args.cartItemId === 'string' ? args.cartItemId : (typeof args.id === 'string' ? args.id : '');
          const quantity = Number(args.quantity ?? 1);
          if (!cartItemId) return jsonError('Cart item ID is required.', 400);
          if (quantity <= 0) {
            await admin.from('cartItems').delete().eq('_id', cartItemId).eq('userId', currentUser._id);
          } else {
            await admin.from('cartItems').update({ quantity }).eq('_id', cartItemId).eq('userId', currentUser._id);
          }
          return Response.json({ success: true });
        }

        if (operation === 'removeFromCart') {
          const cartItemId = typeof args.cartItemId === 'string' ? args.cartItemId : (typeof args.id === 'string' ? args.id : '');
          if (cartItemId) await admin.from('cartItems').delete().eq('_id', cartItemId).eq('userId', currentUser._id);
          return Response.json({ success: true });
        }

        if (operation === 'clearCart') {
          await admin.from('cartItems').delete().eq('userId', currentUser._id);
          return Response.json({ cleared: true });
        }

        if (operation === 'getRelationship') {
          if (Object.keys(args).length !== 1 || typeof args.targetUserId !== 'string' || !args.targetUserId) {
            return jsonError('Invalid relationship request.', 400);
          }
          const [followingResult, followerResult] = await Promise.all([
            admin.from('follows').select('followingId')
              .eq('followerId', currentUser._id).eq('followingId', args.targetUserId),
            admin.from('follows').select('followerId')
              .eq('followerId', args.targetUserId).eq('followingId', currentUser._id),
          ]);
          if (followingResult.error || followerResult.error) {
            return jsonError('Could not load this relationship. Please try again.', 500);
          }

          const isFollowing = Boolean(followingResult.data?.length);
          const followsMe = Boolean(followerResult.data?.length);
          const relationship = isFollowing && followsMe
            ? 'friends'
            : isFollowing ? 'following' : followsMe ? 'follower' : 'none';
          return Response.json({ isFollowing, followsMe, isFriend: relationship === 'friends', relationship });
        }

        if (Object.keys(args).some((key) => key !== 'userId')
          || (args.userId !== undefined && typeof args.userId !== 'string')) {
          return jsonError('Invalid connection-list request.', 400);
        }
        const targetUserId = typeof args.userId === 'string' ? args.userId : currentUser._id;

        if (operation === 'getMyFollowers') {
          const [recordsResult, viewerFollowingResult] = await Promise.all([
            admin.from('follows').select('followerId,createdAt')
              .eq('followingId', targetUserId).order('createdAt', { ascending: true }),
            admin.from('follows').select('followingId')
              .eq('followerId', currentUser._id),
          ]);
          if (recordsResult.error || viewerFollowingResult.error) {
            return jsonError('Could not load followers. Please try again.', 500);
          }

          const records = recordsResult.data ?? [];
          const followerIds = [...new Set(records
            .map((record: any) => record.followerId)
            .filter((id: unknown): id is string => typeof id === 'string'))];
          if (!followerIds.length) return Response.json([]);

          const usersResult = await admin.from('users').select(connectionUserSelect).in('_id', followerIds);
          if (usersResult.error) return jsonError('Could not load followers. Please try again.', 500);
          const usersById = new Map<string, Record<string, any>>(
            (usersResult.data ?? []).map((user: any): [string, Record<string, any>] => [user._id, user]),
          );
          const viewerFollowingIds = new Set((viewerFollowingResult.data ?? [])
            .map((record: any) => String(record.followingId)));
          const seenFollowerIds = new Set<string>();
          const followers = records.flatMap((record: any) => {
            const key = String(record.followerId);
            if (seenFollowerIds.has(key)) return [];
            seenFollowerIds.add(key);
            const user = usersById.get(record.followerId);
            return user && !user.suspended
              ? [projectConnectionUser(user, record.createdAt, viewerFollowingIds.has(user._id))]
              : [];
          });
          return Response.json(followers);
        }

        const [recordsResult, pageRecordsResult, viewerFollowingResult] = await Promise.all([
          admin.from('follows').select('followingId,createdAt')
            .eq('followerId', targetUserId).order('createdAt', { ascending: true }),
          admin.from('pageFollowers').select('pageId,createdAt')
            .eq('userId', targetUserId).order('createdAt', { ascending: true }),
          admin.from('follows').select('followingId')
            .eq('followerId', currentUser._id),
        ]);
        if (recordsResult.error || pageRecordsResult.error || viewerFollowingResult.error) {
          return jsonError('Could not load following. Please try again.', 500);
        }

        const records = recordsResult.data ?? [];
        const followingIds = [...new Set(records
          .map((record: any) => record.followingId)
          .filter((id: unknown): id is string => typeof id === 'string'))];
        const pageRecords = pageRecordsResult.data ?? [];
        const pageIds = [...new Set(pageRecords
          .map((record: any) => record.pageId)
          .filter((id: unknown): id is string => typeof id === 'string'))];
        const [usersResult, pagesResult] = await Promise.all([
          followingIds.length
            ? admin.from('users').select(connectionUserSelect).in('_id', followingIds)
            : Promise.resolve({ data: [], error: null }),
          pageIds.length
            ? admin.from('pages')
              .select('_id,name,username,avatar,description,location,followersCount,type,badge')
              .in('_id', pageIds)
            : Promise.resolve({ data: [], error: null }),
        ]);
        if (usersResult.error || pagesResult.error) {
          return jsonError('Could not load following. Please try again.', 500);
        }

        const usersById = new Map<string, Record<string, any>>(
          (usersResult.data ?? []).map((user: any): [string, Record<string, any>] => [user._id, user]),
        );
        const pagesById = new Map<string, Record<string, any>>(
          (pagesResult.data ?? []).map((page: any): [string, Record<string, any>] => [page._id, page]),
        );
        const viewerFollowingIds = new Set((viewerFollowingResult.data ?? [])
          .map((record: any) => String(record.followingId)));
        const seenFollowingUserIds = new Set<string>();
        const people = records.flatMap((record: any) => {
          const key = String(record.followingId);
          if (seenFollowingUserIds.has(key)) return [];
          seenFollowingUserIds.add(key);
          const user = usersById.get(record.followingId);
          if (!user || user.suspended) return [];
          return [{
            ...projectConnectionUser(
              user,
              record.createdAt,
              currentUser._id === targetUserId || viewerFollowingIds.has(user._id),
            ),
            type: 'person' as const,
          }];
        });
        const seenFollowingPageIds = new Set<string>();
        const pages = pageRecords.flatMap((record: any) => {
          const key = String(record.pageId);
          if (seenFollowingPageIds.has(key)) return [];
          seenFollowingPageIds.add(key);
          const page = pagesById.get(record.pageId);
          if (!page) return [];
          return [{
            id: page._id,
            type: 'page' as const,
            name: page.name ?? 'Page',
            username: page.username ?? 'page',
            avatar: page.avatar ?? '',
            description: page.description ?? '',
            location: (page.location ?? '').trim(),
            followersCount: page.followersCount ?? 0,
            pageType: page.type,
            badge: page.badge,
            isFollowing: true,
            followedAt: record.createdAt,
          }];
        });
        return Response.json({
          people,
          pages,
          peopleCt: people.length,
          pagesCt: pages.length,
        });
    }

    const allowedFeedArgs = new Set([
      'feedType', 'latitude', 'longitude', 'radiusKm', 'locationName', 'cursor', 'limit',
    ]);
    if (Object.keys(args).some((key) => !allowedFeedArgs.has(key))) {
      return jsonError('Invalid feed request.', 400);
    }
    if (
      (args.feedType !== undefined && typeof args.feedType !== 'string') ||
      (args.latitude !== undefined && (typeof args.latitude !== 'number' || !Number.isFinite(args.latitude))) ||
      (args.longitude !== undefined && (typeof args.longitude !== 'number' || !Number.isFinite(args.longitude))) ||
      (args.radiusKm !== undefined && (typeof args.radiusKm !== 'number' || !Number.isFinite(args.radiusKm))) ||
      (args.locationName !== undefined && typeof args.locationName !== 'string') ||
      (args.cursor !== undefined && (typeof args.cursor !== 'number' || !Number.isFinite(args.cursor)))
    ) {
      return jsonError('Invalid feed request.', 400);
    }
    const requestedFeedType = typeof args.feedType === 'string' && args.feedType.trim()
      ? args.feedType.toLowerCase().trim()
      : 'for_you';
    if (!/^[a-z0-9_-]{1,64}$/.test(requestedFeedType) || requestedFeedType === 'community') {
      return jsonError('Invalid feed request.', 400);
    }

    const rawLimit = args.limit === undefined ? 40 : Number(args.limit);
    if (!Number.isFinite(rawLimit) || rawLimit < 1) return jsonError('Invalid feed limit.', 400);
    const limit = Math.min(100, Math.floor(rawLimit));
    const cursor = typeof args.cursor === 'number' && Number.isFinite(args.cursor) ? args.cursor : undefined;

    try {
      const admin = context.supabaseAdmin;
      const currentUser = context.currentUser as Record<string, any> | null;
      const currentUserId = typeof currentUser?._id === 'string' ? currentUser._id : null;
      const userLat = typeof args.latitude === 'number' ? args.latitude : currentUser?.latitude;
      const userLng = typeof args.longitude === 'number' ? args.longitude : currentUser?.longitude;
      const radiusKm = typeof args.radiusKm === 'number' ? args.radiusKm : (currentUser?.radiusKm ?? 5);
      const maxRadiusMeters = radiusKm * 1000;
      const feedType = requestedFeedType;

      let posts: Record<string, any>[] = [];

      if (feedType === 'following') {
        if (!currentUserId) return Response.json([]);

        const [followUsersResult, followPagesResult] = await Promise.all([
          admin.from('follows').select('followingId').eq('followerId', currentUserId),
          admin.from('pageFollowers').select('pageId').eq('userId', currentUserId),
        ]);
        if (followUsersResult.error || followPagesResult.error) {
          return jsonError('Could not load the following feed.', 500);
        }

        const followedUserIds = [...new Set((followUsersResult.data ?? [])
          .map((row: any) => row.followingId).filter((id: unknown): id is string => typeof id === 'string'))];
        const followedPageIds = [...new Set((followPagesResult.data ?? [])
          .map((row: any) => row.pageId).filter((id: unknown): id is string => typeof id === 'string'))];

        if (!followedUserIds.length && !followedPageIds.length) return Response.json([]);

        let candidates: Record<string, any>[] = [];
        if (followedUserIds.length + followedPageIds.length <= 30) {
          const queries = [
            ...followedUserIds.map((authorId) => admin.from('posts').select(feedPostSelect)
              .eq('authorId', authorId).order('createdAt', { ascending: false }).limit(25)),
            ...followedPageIds.map((pageId) => admin.from('posts').select(feedPostSelect)
              .eq('pageRefId', pageId).order('createdAt', { ascending: false }).limit(25)),
          ];
          const results = await Promise.all(queries);
          if (results.some((result: any) => result.error)) {
            return jsonError('Could not load the following feed.', 500);
          }
          const unique = new Map<string, Record<string, any>>();
          for (const result of results) {
            for (const post of result.data ?? []) {
              if (post.moderationStatus === 'removed' || typeof post._id !== 'string') continue;
              if (post.audience && post.audience !== 'everyone' && post.authorId !== currentUserId) continue;
              unique.set(post._id, post);
            }
          }
          candidates = [...unique.values()].sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
        } else {
          let followingQuery = admin.from('posts').select(feedPostSelect)
            .order('createdAt', { ascending: false }).order('_id', { ascending: false });
          if (cursor !== undefined) followingQuery = followingQuery.lt('createdAt', cursor);
          const { data, error } = await followingQuery.limit(300);
          if (error) return jsonError('Could not load the following feed.', 500);
          candidates = (data ?? []).filter((post: any) => {
            if (post.moderationStatus === 'removed') return false;
            if (post.audience && post.audience !== 'everyone' && post.authorId !== currentUserId) return false;
            if (post.pageRefId && followedPageIds.includes(post.pageRefId)) return true;
            return !post.pageRefId && followedUserIds.includes(post.authorId);
          });
        }

        if (cursor !== undefined) candidates = candidates.filter((post) => Number(post.createdAt) < cursor);
        posts = candidates.slice(0, limit);
      } else if (feedType === 'nearby') {
        if (typeof userLat !== 'number' || typeof userLng !== 'number'
          || !Number.isFinite(userLat) || !Number.isFinite(userLng)) {
          return Response.json([]);
        }

        let nearbyQuery = admin.from('posts').select(feedPostSelect)
          .order('createdAt', { ascending: false });
        if (cursor !== undefined) nearbyQuery = nearbyQuery.lt('createdAt', cursor);
        const { data, error } = await nearbyQuery.limit(300);
        if (error) return jsonError('Could not load nearby posts.', 500);

        const candidates = (data ?? []).filter((post: any) => {
          if (post.moderationStatus === 'removed') return false;
          if (post.audience && post.audience !== 'everyone' && post.authorId !== currentUserId) return false;
          if (typeof post.latitude !== 'number' || typeof post.longitude !== 'number'
            || !Number.isFinite(post.latitude) || !Number.isFinite(post.longitude)) return false;
          if (post.nearbyEnabled === false) return false;
          const distance = haversineMeters(userLat, userLng, post.latitude, post.longitude);
          if (distance > maxRadiusMeters) return false;
          post._computedDistance = distance;
          return true;
        });
        candidates.sort((a: any, b: any) =>
          Number(b.createdAt) - Number(a.createdAt) || String(b._id).localeCompare(String(a._id)));
        posts = candidates.slice(0, limit);
      } else if (feedType === 'topics') {
        let allTopicsQuery = admin.from('posts').select(feedPostSelect)
          .order('createdAt', { ascending: false });
        if (cursor !== undefined) allTopicsQuery = allTopicsQuery.lt('createdAt', cursor);
        const { data, error } = await allTopicsQuery.limit(300);
        if (error) return jsonError('Could not load topic posts.', 500);

        const restrictedAudiences = new Set(['closefriends', 'private', 'only_me', 'followers_only']);
        const nonTopicAudiences = new Set(['everyone', 'public', 'nearby', 'community', 'closefriends', 'private', 'only_me', 'followers_only']);
        const candidates = (data ?? []).filter((post: any) => {
          const mod = String(post.moderationStatus || 'approved').toLowerCase();
          if (mod === 'removed' || mod === 'hidden' || mod === 'rejected' || mod === 'blocked') return false;
          const aud = String(post.audience || 'everyone').toLowerCase();
          if (restrictedAudiences.has(aud) && post.authorId !== currentUserId) return false;
          const hasContentTopics = Array.isArray(post.contentTopics) && post.contentTopics.some((t: unknown) => typeof t === 'string' && t.trim().length > 0);
          const hasLegacyTopicAudience = aud.length > 0 && !nonTopicAudiences.has(aud);
          return hasContentTopics || hasLegacyTopicAudience;
        });
        const eligible = cursor === undefined
          ? candidates
          : candidates.filter((post: any) => Number(post.createdAt) < cursor);
        posts = eligible.slice(0, limit);
      } else if (!['for_you', 'following', 'nearby', 'topics'].includes(feedType)) {
        const topicSlug = feedType;
        const { data: topic, error: topicError } = await admin.from('topics')
          .select('displayName').eq('slug', topicSlug).maybeSingle();
        if (topicError) return jsonError('Could not load this topic feed.', 500);

        let topicQuery = admin.from('posts').select(feedPostSelect)
          .order('createdAt', { ascending: false });
        if (cursor !== undefined) topicQuery = topicQuery.lt('createdAt', cursor);
        const { data, error } = await topicQuery.limit(300);
        if (error) return jsonError('Could not load this topic feed.', 500);

        const displayName = typeof topic?.displayName === 'string'
          ? topic.displayName.toLowerCase()
          : topicSlug;
        const restrictedAudiences = new Set(['closefriends', 'private', 'only_me', 'followers_only']);
        const candidates = (data ?? []).filter((post: any) => {
          const mod = String(post.moderationStatus || 'approved').toLowerCase();
          if (mod === 'removed' || mod === 'hidden' || mod === 'rejected' || mod === 'blocked') return false;
          const aud = String(post.audience || 'everyone').toLowerCase();
          if (restrictedAudiences.has(aud) && post.authorId !== currentUserId) return false;
          return (
            aud === topicSlug
            || isPostMatchingTopic(post, topicSlug)
            || isPostMatchingTopic(post, displayName)
          );
        });
        const eligible = cursor === undefined
          ? candidates
          : candidates.filter((post: any) => Number(post.createdAt) < cursor);
        posts = eligible.slice(0, limit);
      } else {
        let recentQuery = admin.from('posts').select(feedPostSelect)
          .order('createdAt', { ascending: false }).order('_id', { ascending: false });
        if (cursor !== undefined) recentQuery = recentQuery.lt('createdAt', cursor);
        const { data: recent, error: postsError } = await recentQuery.limit(150);
        if (postsError) return jsonError('Could not load your feed.', 500);

        let candidates = recent ?? [];

        const [seedsResult, preferencesResult, sensitiveResult] = await Promise.all([
          admin.from('recommendations').select('targetId').eq('active', true),
          currentUserId
            ? admin.from('userTopicPreferences').select('topicSlug,preference').eq('userId', currentUserId)
            : Promise.resolve({ data: [], error: null }),
          admin.from('topics').select('slug,displayName,requiresExplicitOptIn')
            .eq('isSensitive', true),
        ]);
        if (seedsResult.error || preferencesResult.error || sensitiveResult.error) {
          return jsonError('Could not load feed preferences.', 500);
        }

        const seedIds = new Set((seedsResult.data ?? []).map((row: any) => row.targetId));
        const interestedTopics = new Set<string>();
        const reducedTopics = new Set<string>();
        const excludedTopics = new Set<string>();

        for (const preference of preferencesResult.data ?? []) {
          if (typeof preference.topicSlug !== 'string') continue;
          const slug = preference.topicSlug.toLowerCase();
          if (preference.preference === 'interested') interestedTopics.add(slug);
          else if (preference.preference === 'reduced') reducedTopics.add(slug);
          else if (preference.preference === 'excluded') excludedTopics.add(slug);
        }

        const sensitiveOptInSlugs = new Set<string>();
        for (const topic of sensitiveResult.data ?? []) {
          if (!topic.requiresExplicitOptIn) continue;
          if (typeof topic.slug === 'string') sensitiveOptInSlugs.add(topic.slug.toLowerCase());
          if (typeof topic.displayName === 'string') sensitiveOptInSlugs.add(topic.displayName.toLowerCase());
        }

        for (const interest of jsonArray(currentUser?.interests)) interestedTopics.add(interest);

        const eligible = candidates.filter((post: any) => {
          if (post.moderationStatus === 'removed') return false;
          if (post.audience && post.audience !== 'everyone' && post.authorId !== currentUserId) return false;

          const sensitive = [...sensitiveOptInSlugs].some((slug) => isPostMatchingTopic(post, slug));
          if (sensitive) {
            const optedIn = [...interestedTopics].some((topic) => isPostMatchingTopic(post, topic));
            if (!optedIn && post.authorId !== currentUserId) return false;
          }

          const excluded = [...excludedTopics].some((topic) => isPostMatchingTopic(post, topic));
          if (excluded && post.authorId !== currentUserId) return false;
          return true;
        });

        const scored = eligible.map((post: any) => {
          const engagement = (post.likesCount || 0) * 3
            + (post.commentsCount || 0) * 4
            + (post.repostsCount || 0) * 5;
          const ageHours = Math.max(0.1, (Date.now() - Number(post.createdAt)) / 3_600_000);
          let topicMultiplier = 1;
          if ([...interestedTopics].some((topic) => isPostMatchingTopic(post, topic))) topicMultiplier *= 3.5;
          if ([...reducedTopics].some((topic) => isPostMatchingTopic(post, topic))) topicMultiplier *= 0.25;
          const authorOrPageId = post.pageRefId || post.authorId;
          const seedBoost = seedIds.has(authorOrPageId) ? 5 : 1;
          const score = ((engagement + 1) * topicMultiplier * seedBoost) / Math.pow(ageHours + 2, 1.2);
          return { post, score };
        });
        scored.sort((a, b) =>
          b.score - a.score
          || Number(b.post.createdAt) - Number(a.post.createdAt)
          || String(b.post._id).localeCompare(String(a.post._id)));
        posts = scored.slice(0, limit).map((item) => item.post);
      }

      if (!posts.length) return Response.json([]);

      const authorIds = [...new Set(posts.filter((post) => !post.pageRefId)
        .map((post) => post.authorId).filter((id: unknown): id is string => typeof id === 'string'))];
      const pageIds = [...new Set(posts.filter((post) => typeof post.pageRefId === 'string')
        .map((post) => post.pageRefId as string))];
      const postIds = posts.map((post) => post._id);

      const [usersResult, pagesResult, likesResult, repostsResult, followsResult] = await Promise.all([
        authorIds.length
          ? admin.from('users').select(feedUserSelect).in('_id', authorIds)
          : Promise.resolve({ data: [], error: null }),
        pageIds.length
          ? admin.from('pages').select(feedPageSelect).in('_id', pageIds)
          : Promise.resolve({ data: [], error: null }),
        currentUserId
          ? admin.from('likes').select('targetId').eq('userId', currentUserId)
            .eq('targetType', 'post').in('targetId', postIds)
          : Promise.resolve({ data: [], error: null }),
        currentUserId
          ? admin.from('likes').select('targetId').eq('userId', currentUserId)
            .eq('targetType', 'repost').in('targetId', postIds)
          : Promise.resolve({ data: [], error: null }),
        currentUserId && authorIds.length
          ? admin.from('follows').select('followingId').eq('followerId', currentUserId)
            .in('followingId', authorIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (usersResult.error || pagesResult.error || likesResult.error || repostsResult.error || followsResult.error) {
        return jsonError('Could not prepare feed posts.', 500);
      }

      const users = new Map<string, Record<string, any>>((usersResult.data ?? []).map((user: any) => [String(user._id), user]));
      const pages = new Map<string, Record<string, any>>((pagesResult.data ?? []).map((page: any) => [String(page._id), page]));
      const likedIds = new Set((likesResult.data ?? []).map((like: any) => String(like.targetId)));
      const repostedIds = new Set((repostsResult.data ?? []).map((repost: any) => String(repost.targetId)));
      const followingIds = new Set((followsResult.data ?? []).map((follow: any) => String(follow.followingId)));

      const results = posts.filter((post) => post.moderationStatus !== 'removed').map((post: any) => {
        let author: Record<string, any> | null = null;
        if (post.pageRefId) {
          const page = pages.get(String(post.pageRefId));
          if (page) {
            author = {
              id: page._id,
              name: page.name,
              username: page.username,
              avatar: page.avatar || '',
              userType: page.type || 'business',
              followersCount: page.followersCount || 0,
              followingCount: 0,
              isFollowing: false,
              location: page.location,
            };
          }
        }
        if (!author) {
          const user = users.get(String(post.authorId));
          if (user) {
            const avatar = sanitizeAvatarUrl(user.avatarUrl) || sanitizeAvatarUrl(user.avatar);
            author = {
              id: user._id,
              name: user.name || 'User',
              username: user.username || 'user',
              avatar,
              avatarUrl: avatar,
              userType: user.userType || 'person',
              bio: user.bio || '',
              location: typeof user.locationName === 'string'
                ? user.locationName.replace(' (Detected)', '').replace('GPS Detected', '').trim()
                : '',
              followersCount: user.followersCount || 0,
              followingCount: user.followingCount || 0,
              isFollowing: followingIds.has(String(user._id)),
              publicIdentityType: user.publicIdentityType || 'display_name',
              ...resolveUserVerification(user),
            };
          }
        }

        const distanceMeters = typeof userLat === 'number' && typeof userLng === 'number'
          && typeof post.latitude === 'number' && typeof post.longitude === 'number'
          ? haversineMeters(userLat, userLng, post.latitude, post.longitude)
          : undefined;

        return {
          id: post._id,
          author,
          text: post.text,
          mediaUrl: sanitizeMediaUrl(post.mediaUrl),
          mediaStorageId: post.mediaStorageId,
          muxUploadId: post.muxUploadId,
          muxAssetId: post.muxAssetId,
          muxPlaybackId: post.muxPlaybackId,
          mediaType: post.mediaType,
          location: post.location,
          distanceMeters,
          createdAt: formatRelativeTime(post.createdAt),
          likesCount: post.likesCount ?? 0,
          commentsCount: post.commentsCount ?? 0,
          repostsCount: post.repostsCount ?? 0,
          isLiked: likedIds.has(String(post._id)),
          isReposted: repostedIds.has(String(post._id)),
          comments: [],
          audience: post.audience ?? 'everyone',
          replyPermission: post.replyPermission ?? 'everyone',
          gifUrl: post.gifUrl,
          contentTopics: post.contentTopics || [],
          poll: post.pollQuestion
            ? {
              question: post.pollQuestion,
              options: post.pollOptions ?? [],
              votes: new Array((post.pollOptions ?? []).length).fill(0),
            }
            : undefined,
          rallyRefId: post.rallyRefId,
          pageRefId: post.pageRefId,
          soundId: post.soundId,
          soundTitle: post.soundTitle,
          soundAuthorName: post.soundAuthorName,
          soundAudioUrl: post.soundAudioUrl,
          soundStartOffset: post.soundStartOffset,
          soundVolume: post.soundVolume,
          originalAudioVolume: post.originalAudioVolume,
        };
      });

      return Response.json(results);
    } catch {
      return jsonError('Could not load your feed. Please try again.', 500);
    }
  });

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: ANON_CORS_HEADERS });
    }
    const authHeader = request.headers.get('authorization');
    const hasBearer = Boolean(authHeader && /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(authHeader));
    if (hasBearer) {
      return authenticatedSocialFetch(request);
    }

    // Anonymous public read path: strictly whitelisted to public content only (never leaks private data)
    try {
      const body = await request.clone().json().catch(() => null) as { operation?: string; payload?: Record<string, unknown> } | null;
      const op = body?.operation;
      if (op !== 'listFeedPosts' && op !== 'listPlatformTopics' && op !== 'listActiveTopics' && op !== 'listDiscoverableGroups') {
        return Response.json({ error: 'Authentication required.' }, { status: 401, headers: ANON_CORS_HEADERS });
      }
      const { createClient } = await import('npm:@supabase/supabase-js@2.118.0');
      const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      if (!supabaseUrl || !serviceKey) {
        return Response.json({ error: 'Service unavailable.' }, { status: 503, headers: ANON_CORS_HEADERS });
      }
      const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

      if (op === 'listPlatformTopics' || op === 'listActiveTopics') {
        const { data } = await admin.from('topics').select('*').order('name', { ascending: true }).limit(100);
        return Response.json(data ?? [], { headers: ANON_CORS_HEADERS });
      }

      if (op === 'listDiscoverableGroups') {
        const { data } = await admin
          .from('groupChats')
          .select('_id,name,description,category,avatarUrl,memberIds,visibility,createdAt')
          .neq('visibility', 'private_hidden')
          .order('createdAt', { ascending: false })
          .limit(60);
        return Response.json(data ?? [], { headers: ANON_CORS_HEADERS });
      }

      // listFeedPosts: strictly public, non-deleted, non-moderated posts only
      const { data: posts } = await admin
        .from('posts')
        .select('*')
        .order('createdAt', { ascending: false })
        .limit(40);
      const publicPosts = (posts ?? []).filter((p: any) => {
        const vis = String(p.visibility || '').toLowerCase();
        const aud = String(p.audience || '').toLowerCase();
        const mod = String(p.moderationStatus || '').toLowerCase();
        return (
          !p.isDeleted &&
          !p.isHidden &&
          mod !== 'removed' &&
          mod !== 'hidden' &&
          vis !== 'private' &&
          vis !== 'friends' &&
          vis !== 'close_friends' &&
          aud !== 'private' &&
          aud !== 'friends'
        );
      });
      const authorIds = [...new Set(publicPosts.map((p: any) => String(p.authorId)).filter(Boolean))];
      const usersRes = authorIds.length
        ? await admin.from('users').select(feedUserSelect).in('_id', authorIds)
        : { data: [] };
      const usersMap = new Map((usersRes.data ?? []).map((u: any) => [String(u._id), u]));

      const results = publicPosts.map((post: any) => {
        const u: any = usersMap.get(String(post.authorId));
        return {
          id: post._id,
          authorId: post.authorId,
          author: u
            ? {
                id: u._id,
                name: u.name || 'Lalao User',
                username: u.username || 'user',
                avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
                userType: u.userType || 'person',
                followersCount: u.followersCount ?? 0,
                followingCount: u.followingCount ?? 0,
                isFollowing: false,
                ...resolveUserVerification(u),
              }
            : null,
          title: post.title,
          content: post.content || '',
          mediaUrl: sanitizeMediaUrl(post.mediaUrl) || post.mediaUrl,
          mediaType: post.mediaType,
          contentTopics: Array.isArray(post.contentTopics) ? post.contentTopics : [],
          hashtags: Array.isArray(post.hashtags) ? post.hashtags : [],
          likesCount: post.likesCount ?? 0,
          commentsCount: post.commentsCount ?? 0,
          sharesCount: post.sharesCount ?? 0,
          isLiked: false,
          isBookmarked: false,
          createdAt: formatRelativeTime(post.createdAt),
          timestamp: post.createdAt,
        };
      });
      return Response.json(results, { headers: ANON_CORS_HEADERS });
    } catch {
      return Response.json({ error: 'Could not load public content.' }, { status: 500, headers: ANON_CORS_HEADERS });
    }
  },
};
