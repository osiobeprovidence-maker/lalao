import { getFcmServiceAccount, mintFcmAccessToken, sendFcmV1Message } from './fcmPush.ts';

export const SOCIAL_RECOVERY_OPERATIONS = [
  'getActiveCall',
  'initiateCall',
  'acceptCall',
  'declineCall',
  'cancelCall',
  'endCall',
  'checkCallTimeout',
  'generateRtcToken',
  'getCampaignById',
  'togglePauseCampaign',
  'getPageMembers',
  'leavePageManagement',
  'updatePageBusinessSettings',
  'sendTestNotification',
] as const;

export async function handleSocialRecoveryOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(SOCIAL_RECOVERY_OPERATIONS as readonly string[]).includes(operation)) return null;
  if (!currentUser || typeof currentUser._id !== 'string') {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const userId = currentUser._id;
  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
  const now = Date.now();

  if (operation === 'getActiveCall') {
    const activeStatuses = ['calling', 'ringing', 'connected'];
    const [{ data: outgoing, error: outErr }, { data: incoming, error: inErr }] = await Promise.all([
      admin
        .from('calls')
        .select('_id,callerId,recipientId,conversationId,type,status,channelName,callerUid,recipientUid,startedAt,connectedAt')
        .eq('callerId', userId)
        .in('status', activeStatuses)
        .order('startedAt', { ascending: false })
        .limit(1),
      admin
        .from('calls')
        .select('_id,callerId,recipientId,conversationId,type,status,channelName,callerUid,recipientUid,startedAt,connectedAt')
        .eq('recipientId', userId)
        .in('status', activeStatuses)
        .order('startedAt', { ascending: false })
        .limit(1),
    ]);
    if (outErr || inErr) {
      return Response.json({ error: 'Could not load active call.' }, { status: 500 });
    }
    const candidates = [...(outgoing ?? []), ...(incoming ?? [])]
      .sort((a: any, b: any) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0));
    const call = candidates[0];
    if (!call) return Response.json(null);

    const isCaller = String(call.callerId) === userId;
    const otherUserId = isCaller ? String(call.recipientId) : String(call.callerId);
    const { data: otherUserRow } = await admin
      .from('users')
      .select('_id,name,username,avatarUrl')
      .eq('_id', otherUserId)
      .maybeSingle();

    return Response.json({
      ...call,
      id: call._id,
      isCaller,
      myUid: isCaller ? call.callerUid : call.recipientUid,
      otherUser: otherUserRow
        ? {
            id: otherUserRow._id,
            name: otherUserRow.name ?? 'User',
            username: otherUserRow.username ?? 'user',
            avatar: otherUserRow.avatarUrl ?? '',
          }
        : null,
    });
  }

  if (operation === 'initiateCall') {
    const recipientId = typeof payload.recipientId === 'string' ? payload.recipientId.trim() : '';
    const callType = payload.type === 'video' ? 'video' : 'voice';
    const conversationId = typeof payload.conversationId === 'string' && payload.conversationId.trim()
      ? payload.conversationId.trim()
      : null;
    if (!recipientId || recipientId === userId) {
      return Response.json({ success: false, reason: 'Invalid call recipient.' }, { status: 400 });
    }
    const activeStatuses = ['calling', 'ringing', 'connected'];
    const { data: busyCalls } = await admin
      .from('calls')
      .select('_id')
      .in('status', activeStatuses)
      .or(`callerId.eq.${userId},recipientId.eq.${userId},callerId.eq.${recipientId},recipientId.eq.${recipientId}`)
      .limit(1);
    if (Array.isArray(busyCalls) && busyCalls.length > 0) {
      return Response.json({ success: false, reason: 'User is currently on another call.' });
    }
    const callId = `call_${crypto.randomUUID().replaceAll('-', '')}`;
    const channelName = `lalao_call_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const callerUid = Math.floor(100000 + Math.random() * 899999);
    const recipientUid = Math.floor(100000 + Math.random() * 899999);
    const { error: insertErr } = await admin.from('calls').insert({
      _id: callId,
      _creationTime: now,
      callerId: userId,
      recipientId,
      conversationId,
      type: callType,
      status: 'ringing',
      channelName,
      callerUid,
      recipientUid,
      startedAt: now,
    });
    if (insertErr) {
      return Response.json({ success: false, reason: 'Could not start call.' }, { status: 500 });
    }
    return Response.json({ success: true, callId, channelName });
  }

  if (operation === 'acceptCall' || operation === 'declineCall' || operation === 'cancelCall' || operation === 'endCall' || operation === 'checkCallTimeout' || operation === 'generateRtcToken') {
    const callId = typeof payload.callId === 'string' ? payload.callId.trim() : '';
    if (!callId) return Response.json({ error: 'Call ID is required.' }, { status: 400 });
    const { data: call } = await admin
      .from('calls')
      .select('*')
      .eq('_id', callId)
      .maybeSingle();
    if (!call) return Response.json({ error: 'Call not found.' }, { status: 404 });

    const isCaller = String(call.callerId) === userId;
    const isRecipient = String(call.recipientId) === userId;
    if (!isCaller && !isRecipient) {
      return Response.json({ error: 'Not authorized to access this call.' }, { status: 403 });
    }

    if (operation === 'acceptCall') {
      if (!isRecipient) return Response.json({ error: 'Only the recipient can accept a call.' }, { status: 403 });
      await admin.from('calls').update({ status: 'connected', connectedAt: now }).eq('_id', callId);
      return Response.json({ ok: true, status: 'connected' });
    }

    if (operation === 'declineCall') {
      if (!isRecipient) return Response.json({ error: 'Only the recipient can decline a call.' }, { status: 403 });
      await admin.from('calls').update({ status: 'declined', endedAt: now, endReason: 'declined' }).eq('_id', callId);
      return Response.json({ ok: true, status: 'declined' });
    }

    if (operation === 'cancelCall') {
      if (!isCaller) return Response.json({ error: 'Only the caller can cancel a call.' }, { status: 403 });
      await admin.from('calls').update({ status: 'canceled', endedAt: now, endReason: 'canceled' }).eq('_id', callId);
      return Response.json({ ok: true, status: 'canceled' });
    }

    if (operation === 'endCall') {
      const duration = call.connectedAt ? Math.max(0, Math.floor((now - Number(call.connectedAt)) / 1000)) : 0;
      await admin.from('calls').update({ status: 'completed', endedAt: now, duration, endReason: 'ended' }).eq('_id', callId);
      return Response.json({ ok: true, status: 'completed', duration });
    }

    if (operation === 'checkCallTimeout') {
      const isRinging = call.status === 'calling' || call.status === 'ringing';
      if (isRinging && now - Number(call.startedAt || 0) >= 45_000) {
        await admin.from('calls').update({ status: 'missed', endedAt: now, endReason: 'timeout' }).eq('_id', callId);
        return Response.json({ timedOut: true, status: 'missed' });
      }
      return Response.json({ timedOut: false, status: call.status });
    }

    if (operation === 'generateRtcToken') {
      const runtimeEnv = (globalThis as { Deno?: { env?: { get(k: string): string | undefined } } }).Deno?.env;
      const appId = (runtimeEnv?.get('AGORA_APP_ID') || '').trim();
      const expectedUid = isCaller ? Number(call.callerUid) : Number(call.recipientUid);
      return Response.json({
        appId,
        channelName: call.channelName,
        uid: expectedUid,
        token: null,
      });
    }
  }

  if (operation === 'getCampaignById') {
    const campaignId = typeof payload.campaignId === 'string' ? payload.campaignId : '';
    if (!campaignId) return Response.json({ error: 'Campaign ID is required.' }, { status: 400 });
    const { data: camp } = await admin.from('adCampaigns').select('*').eq('_id', campaignId).maybeSingle();
    if (!camp) return Response.json(null);
    if (String(camp.advertiserId) !== userId && !isAdmin) {
      return Response.json({ error: 'Unauthorized to view this campaign.' }, { status: 403 });
    }
    return Response.json({ ...camp, id: camp._id });
  }

  if (operation === 'togglePauseCampaign') {
    const campaignId = typeof payload.campaignId === 'string' ? payload.campaignId : '';
    if (!campaignId) return Response.json({ error: 'Campaign ID is required.' }, { status: 400 });
    const { data: camp } = await admin.from('adCampaigns').select('advertiserId,status').eq('_id', campaignId).maybeSingle();
    if (!camp) return Response.json({ error: 'Campaign not found.' }, { status: 404 });
    if (String(camp.advertiserId) !== userId && !isAdmin) {
      return Response.json({ error: 'Unauthorized to modify this campaign.' }, { status: 403 });
    }
    const nextStatus = camp.status === 'paused' ? 'active' : 'paused';
    const { error: pauseErr } = await admin.from('adCampaigns').update({ status: nextStatus, updatedAt: now }).eq('_id', campaignId);
    if (pauseErr) return Response.json({ error: 'Could not update campaign status.' }, { status: 500 });
    return Response.json({ success: true, status: nextStatus });
  }

  if (operation === 'getPageMembers') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data } = await admin.from('pageMembers').select('*').eq('pageId', pageId).limit(200);
    return Response.json((data ?? []).map((m: any) => ({ ...m, id: m._id })));
  }

  if (operation === 'leavePageManagement') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data: page } = await admin.from('pages').select('ownerId').eq('_id', pageId).maybeSingle();
    if (page && String(page.ownerId) === userId) {
      return Response.json({ error: 'Page owner cannot leave management without transferring ownership.' }, { status: 400 });
    }
    const { error: leaveErr } = await admin.from('pageMembers').delete().eq('pageId', pageId).eq('userId', userId);
    if (leaveErr) return Response.json({ error: 'Could not leave page management.' }, { status: 500 });
    return Response.json({ success: true });
  }

  if (operation === 'updatePageBusinessSettings') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const { data: page } = await admin.from('pages').select('ownerId').eq('_id', pageId).maybeSingle();
    if (!page || (String(page.ownerId) !== userId && !isAdmin)) {
      return Response.json({ error: 'Only the page owner can update business settings.' }, { status: 403 });
    }
    const allowed: Record<string, unknown> = { updatedAt: now };
    for (const key of ['businessCategory', 'businessHours', 'contactEmail', 'contactPhone', 'website', 'address', 'whatsappNumber']) {
      if (payload[key] !== undefined) allowed[key] = payload[key];
    }
    const { error: bizErr } = await admin.from('pages').update(allowed).eq('_id', pageId);
    if (bizErr) return Response.json({ error: 'Could not update page business settings.' }, { status: 500 });
    return Response.json({ success: true });
  }

  if (operation === 'sendTestNotification') {
    const { data: tokenRows } = await admin.from('fcmTokens').select('_id,token').eq('userId', userId).limit(10);
    const tokens = (tokenRows ?? []).filter((r: any) => typeof r.token === 'string' && r.token.trim().length > 0);
    const notifId = `notif_${crypto.randomUUID().replace(/-/g, '')}`;
    const { error: notifErr } = await admin.from('notifications').insert({
      _id: notifId,
      userId,
      type: 'system',
      title: 'Lalao Test Notification',
      body: 'Your Lalao notification test was triggered.',
      isRead: false,
      createdAt: now,
    });
    if (notifErr) return Response.json({ error: 'Could not create in-app test notification.' }, { status: 500 });

    if (tokens.length === 0) {
      return Response.json({
        inAppCreated: true,
        notificationId: notifId,
        pushDispatched: false,
        deliveredCount: 0,
        failedCount: 0,
        invalidTokensRemoved: 0,
        pushStatus: 'no_eligible_token',
        message: 'In-app notification created, but no registered FCM device token was found.',
      });
    }

    const sa = getFcmServiceAccount();
    if (!sa) {
      return Response.json({
        inAppCreated: true,
        notificationId: notifId,
        pushDispatched: false,
        deliveredCount: 0,
        failedCount: tokens.length,
        invalidTokensRemoved: 0,
        pushStatus: 'provider_not_configured',
        message: 'In-app notification created, but Firebase Cloud Messaging server credentials are not configured.',
      });
    }

    const oauth = await mintFcmAccessToken(sa);
    if ('reason' in oauth) {
      return Response.json({
        inAppCreated: true,
        notificationId: notifId,
        pushDispatched: false,
        deliveredCount: 0,
        failedCount: tokens.length,
        invalidTokensRemoved: 0,
        pushStatus: oauth.status,
        message: 'In-app notification created, but FCM authentication failed.',
      });
    }

    let deliveredCount = 0;
    let failedCount = 0;
    let invalidTokensRemoved = 0;
    for (const row of tokens) {
      const outcome = await sendFcmV1Message({
        projectId: sa.projectId,
        accessToken: oauth.accessToken,
        deviceToken: row.token,
        title: 'Lalao Test Notification',
        body: 'Remote Firebase push notifications are working on this device.',
        url: 'https://www.lalao.website/app',
      });
      if (outcome.status === 'delivered') {
        deliveredCount++;
      } else {
        failedCount++;
        if (outcome.status === 'invalid_token') {
          await admin.from('fcmTokens').delete().eq('_id', row._id).eq('userId', userId);
          invalidTokensRemoved++;
        }
      }
    }

    return Response.json({
      inAppCreated: true,
      notificationId: notifId,
      pushDispatched: deliveredCount > 0,
      deliveredCount,
      failedCount,
      invalidTokensRemoved,
      pushStatus: deliveredCount > 0 ? 'delivered' : 'delivery_failed',
      message:
        deliveredCount > 0
          ? `In-app notification created and remote push dispatched to ${deliveredCount} device(s).`
          : 'In-app notification created, but remote push delivery failed.',
    });
  }

  return Response.json({ error: 'Unsupported social recovery operation.' }, { status: 400 });
}
