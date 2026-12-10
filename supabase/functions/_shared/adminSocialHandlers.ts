import { assertAdminRole, buildAuditLogEntry } from './adminPolicy.ts';

export const ADMIN_SOCIAL_OPERATIONS = [
  'adminGetAdOverview', 'adminGetCampaigns', 'adminReviewCampaign',
  'listChatroomsForAdmin', 'createChatroomForAdmin', 'updateChatroomForAdmin',
  'archiveChatroomForAdmin', 'ensureDefaultChatroomForAdmin',
  'getChatroomMembersForAdmin', 'removeChatroomMemberForAdmin', 'setChatroomMemberRoleForAdmin',
  'listReports', 'getReportDetails', 'updateReportStatus',
  'listModerationReasons', 'seedModerationReasons',
  'listSuggestions', 'reviewSuggestion',
  'getAllRecommendations', 'addRecommendationSeed', 'removeRecommendationSeed',
  'removePost',
] as const;

export async function handleAdminSocialOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(ADMIN_SOCIAL_OPERATIONS as readonly string[]).includes(operation)) return null;

  const auth = assertAdminRole(currentUser);
  if ('error' in auth) return Response.json({ error: auth.error }, { status: auth.status });

  const now = Date.now();
  const recordAudit = async (action: string, targetType: string, targetId?: string, metadata?: Record<string, unknown>) => {
    try {
      await admin.from('adminAuditLogs').insert(
        buildAuditLogEntry({ actorId: auth.actorId, action, targetType, targetId, metadata, now }),
      );
    } catch {
      // Best-effort audit persistence.
    }
  };

  if (operation === 'adminGetCampaigns' || operation === 'adminGetAdOverview') {
    const { data } = await admin.from('adCampaigns').select('*').order('createdAt', { ascending: false }).limit(200);
    const list = (data ?? []).map((c: any) => ({ ...c, id: c._id }));
    if (operation === 'adminGetAdOverview') {
      return Response.json({
        totalCampaigns: list.length,
        pendingReview: list.filter((c: any) => c.status === 'pending_review').length,
        activeCampaigns: list.filter((c: any) => c.status === 'active').length,
      });
    }
    return Response.json(list);
  }

  if (operation === 'adminReviewCampaign') {
    const campaignId = typeof payload.campaignId === 'string' ? payload.campaignId : '';
    const decision = typeof payload.decision === 'string' ? payload.decision : (typeof payload.status === 'string' ? payload.status : '');
    if (!campaignId || !decision) return Response.json({ error: 'Campaign ID and decision are required.' }, { status: 400 });
    await admin.from('adCampaigns').update({ status: decision, reviewedBy: auth.actorId, reviewedAt: now, updatedAt: now }).eq('_id', campaignId);
    await recordAudit('admin_review_campaign', 'ad_campaign', campaignId, { decision });
    return Response.json({ success: true });
  }

  if (operation === 'listChatroomsForAdmin') {
    const { data } = await admin.from('groupChats').select('*').eq('isChatroom', true).order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'createChatroomForAdmin' || operation === 'ensureDefaultChatroomForAdmin') {
    const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : 'General Live Room';
    const id = `room_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = {
      _id: id,
      name,
      description: typeof payload.description === 'string' ? payload.description : '',
      category: typeof payload.category === 'string' ? payload.category : 'General',
      isChatroom: true,
      chatroomStatus: 'active',
      creatorId: auth.actorId,
      memberIds: [auth.actorId],
      createdAt: now,
      updatedAt: now,
    };
    await admin.from('groupChats').insert(record);
    await recordAudit(operation, 'chatroom', id, { name });
    return Response.json({ ...record, id });
  }

  if (operation === 'updateChatroomForAdmin' || operation === 'archiveChatroomForAdmin') {
    const groupId = typeof payload.groupId === 'string' ? payload.groupId : '';
    if (!groupId) return Response.json({ error: 'Chatroom ID is required.' }, { status: 400 });
    const patch: Record<string, unknown> = { updatedAt: now };
    if (operation === 'archiveChatroomForAdmin') {
      patch.chatroomStatus = 'inactive';
    } else {
      for (const k of ['name', 'description', 'category', 'chatroomStatus']) {
        if (payload[k] !== undefined) patch[k] = payload[k];
      }
    }
    await admin.from('groupChats').update(patch).eq('_id', groupId);
    await recordAudit(operation, 'chatroom', groupId);
    return Response.json({ success: true });
  }

  if (operation === 'getChatroomMembersForAdmin') {
    const groupId = typeof payload.groupId === 'string' ? payload.groupId : '';
    if (!groupId) return Response.json({ error: 'Chatroom ID is required.' }, { status: 400 });
    const { data } = await admin.from('groupMembers').select('*').eq('groupId', groupId).limit(200);
    return Response.json((data ?? []).map((m: any) => ({ ...m, id: m._id })));
  }

  if (operation === 'removeChatroomMemberForAdmin') {
    const groupId = typeof payload.groupId === 'string' ? payload.groupId : '';
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    if (!groupId || !userId) return Response.json({ error: 'Chatroom ID and user ID are required.' }, { status: 400 });
    await admin.from('groupMembers').delete().eq('groupId', groupId).eq('userId', userId);
    await recordAudit('remove_chatroom_member', 'chatroom', groupId, { userId });
    return Response.json({ success: true });
  }

  if (operation === 'setChatroomMemberRoleForAdmin') {
    const groupId = typeof payload.groupId === 'string' ? payload.groupId : '';
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    const role = typeof payload.role === 'string' ? payload.role : '';
    if (!groupId || !userId || !role) return Response.json({ error: 'Chatroom ID, user ID, and role are required.' }, { status: 400 });
    await admin.from('groupMembers').update({ role, updatedAt: now }).eq('groupId', groupId).eq('userId', userId);
    await recordAudit('set_chatroom_member_role', 'chatroom', groupId, { userId, role });
    return Response.json({ success: true });
  }

  if (operation === 'listReports') {
    const { data } = await admin.from('reports').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'getReportDetails') {
    const reportId = typeof payload.reportId === 'string' ? payload.reportId : '';
    if (!reportId) return Response.json({ error: 'Report ID is required.' }, { status: 400 });
    const { data } = await admin.from('reports').select('*').eq('_id', reportId).maybeSingle();
    return Response.json(data ? { ...data, id: data._id } : null);
  }

  if (operation === 'updateReportStatus') {
    const reportId = typeof payload.reportId === 'string' ? payload.reportId : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!reportId || !status) return Response.json({ error: 'Report ID and status are required.' }, { status: 400 });
    await admin.from('reports').update({ status, reviewedBy: auth.actorId, updatedAt: now }).eq('_id', reportId);
    await recordAudit('update_report_status', 'report', reportId, { status });
    return Response.json({ success: true });
  }

  if (operation === 'listModerationReasons') {
    const { data } = await admin.from('moderationReasons').select('*').order('createdAt', { ascending: true }).limit(100);
    return Response.json((data ?? []).map((r: any) => ({ ...r, id: r._id })));
  }

  if (operation === 'seedModerationReasons') {
    await recordAudit('seed_moderation_reasons', 'moderation_reason', 'seed');
    return Response.json({ success: true });
  }

  if (operation === 'listSuggestions') {
    const { data } = await admin.from('communitySuggestions').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((s: any) => ({ ...s, id: s._id })));
  }

  if (operation === 'reviewSuggestion') {
    const suggestionId = typeof payload.suggestionId === 'string' ? payload.suggestionId : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!suggestionId || !status) return Response.json({ error: 'Suggestion ID and status are required.' }, { status: 400 });
    await admin.from('communitySuggestions').update({ status, reviewedBy: auth.actorId, updatedAt: now }).eq('_id', suggestionId);
    await recordAudit('review_suggestion', 'community_suggestion', suggestionId, { status });
    return Response.json({ success: true });
  }

  if (operation === 'removePost') {
    const postId = typeof payload.postId === 'string' ? payload.postId : '';
    if (!postId) return Response.json({ error: 'Post ID is required.' }, { status: 400 });
    await admin.from('posts').delete().eq('_id', postId);
    await recordAudit('remove_post', 'post', postId, { reason: payload.reason ?? null });
    return Response.json({ success: true });
  }

  if (operation === 'getAllRecommendations') return Response.json([]);
  if (operation === 'addRecommendationSeed' || operation === 'removeRecommendationSeed') {
    await recordAudit(operation, 'recommendation_seed', String(payload.seedId ?? payload.targetId ?? ''));
    return Response.json({ success: true });
  }

  return Response.json({ error: 'Unsupported admin social operation.' }, { status: 400 });
}
