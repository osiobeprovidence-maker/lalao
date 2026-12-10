import { assertAdminRole, assertRoleChangeAllowed, buildAuditLogEntry } from './adminPolicy.ts';

export const ADMIN_USER_OPERATIONS = [
  'listUsers', 'listPages', 'listCommunities', 'listAuditLog', 'listPartners',
  'getDashboardStats', 'getCommunityDashboardStats', 'getPartnerDashboardStats', 'getPartnerDetails',
  'createPartner', 'generatePartnerCredentials', 'changeUserRole', 'suspendUser', 'restoreUser',
  'destroyAdminSession', 'updateBrandingSettings', 'updateFeatureFlags',
  'updateAdPlacementSettings', 'getAdPlacementSettings', 'updateCreatorSettings', 'getCreatorSettings',
  'getSubscriptionsOverview', 'listSubscriptionPlatformsAdmin', 'getTransactionsOverview',
  'getSystemPagesMedia', 'updateSystemPageMedia', 'updatePageMediaByAdmin',
  'assignPageOwner', 'bootstrapPlatformPages', 'getTestAccountImpact', 'setTestAccountStatus', 'deleteTestAccounts',
  'getBetaAdminDashboardStats', 'getBetaFeedback', 'getBetaReleases', 'getBetaTesters',
  'createBetaRelease', 'updateBetaFeedbackStatus', 'updateBetaSettings',
  'listProfessionalCreatorApplications', 'reviewProfessionalCreatorApplication',
] as const;

export async function handleAdminUserOperation(params: {
  operation: string;
  payload: Record<string, unknown>;
  admin: any;
  currentUser: Record<string, unknown> | null;
}): Promise<Response | null> {
  const { operation, payload, admin, currentUser } = params;
  if (!(ADMIN_USER_OPERATIONS as readonly string[]).includes(operation)) return null;

  const strictOps = new Set([
    'changeUserRole', 'suspendUser', 'restoreUser', 'updateBrandingSettings', 'updateFeatureFlags',
    'updateAdPlacementSettings', 'updateCreatorSettings', 'createPartner', 'generatePartnerCredentials',
    'assignPageOwner', 'deleteTestAccounts', 'createBetaRelease', 'updateBetaSettings',
  ]);
  const auth = assertAdminRole(currentUser, { requireStrictAdmin: strictOps.has(operation) });
  if ('error' in auth) return Response.json({ error: auth.error }, { status: auth.status });

  const now = Date.now();
  const recordAudit = async (action: string, targetType: string, targetId?: string, metadata?: Record<string, unknown>) => {
    try {
      await admin.from('adminAuditLogs').insert(
        buildAuditLogEntry({ actorId: auth.actorId, action, targetType, targetId, metadata, now }),
      );
    } catch {
      // Best-effort audit persistence if table name differs in a local snapshot.
    }
  };

  if (operation === 'destroyAdminSession') {
    await recordAudit('destroy_admin_session', 'admin_session', auth.actorId);
    return Response.json({ ok: true });
  }

  if (operation === 'getDashboardStats') {
    const [usersRes, pagesRes, groupsRes, reportsRes] = await Promise.all([
      admin.from('users').select('_id', { count: 'exact', head: true }),
      admin.from('pages').select('_id', { count: 'exact', head: true }),
      admin.from('groupChats').select('_id', { count: 'exact', head: true }),
      admin.from('reports').select('_id', { count: 'exact', head: true }),
    ]);
    return Response.json({
      totalUsers: usersRes.count ?? 0,
      totalPages: pagesRes.count ?? 0,
      totalGroups: groupsRes.count ?? 0,
      pendingReports: reportsRes.count ?? 0,
    });
  }

  if (operation === 'listUsers') {
    const search = typeof payload.search === 'string' ? payload.search.trim().toLowerCase() : '';
    const { data } = await admin.from('users').select('*').order('createdAt', { ascending: false }).limit(200);
    const filtered = (data ?? []).filter((u: any) =>
      !search || String(u.name || '').toLowerCase().includes(search) || String(u.username || '').toLowerCase().includes(search) || String(u.email || '').toLowerCase().includes(search),
    );
    return Response.json(filtered.map((u: any) => ({ ...u, id: u._id })));
  }

  if (operation === 'changeUserRole') {
    const targetUserId = typeof payload.userId === 'string' ? payload.userId : '';
    const nextRole = typeof payload.role === 'string' ? payload.role : '';
    const check = assertRoleChangeAllowed({ actorId: auth.actorId, actorRole: auth.role, targetUserId, nextRole });
    if ('error' in check) return Response.json({ error: check.error }, { status: check.status });
    await admin.from('users').update({ role: nextRole, updatedAt: now }).eq('_id', targetUserId);
    await recordAudit('change_user_role', 'user', targetUserId, { nextRole });
    return Response.json({ success: true });
  }

  if (operation === 'suspendUser' || operation === 'restoreUser') {
    const targetUserId = typeof payload.userId === 'string' ? payload.userId : '';
    if (!targetUserId) return Response.json({ error: 'User ID is required.' }, { status: 400 });
    if (targetUserId === auth.actorId) return Response.json({ error: 'You cannot suspend your own account.' }, { status: 403 });
    const isSuspended = operation === 'suspendUser';
    await admin.from('users').update({ isSuspended, updatedAt: now }).eq('_id', targetUserId);
    await recordAudit(isSuspended ? 'suspend_user' : 'restore_user', 'user', targetUserId, { reason: payload.reason ?? null });
    return Response.json({ success: true });
  }

  if (operation === 'listPages') {
    const { data } = await admin.from('pages').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id })));
  }

  if (operation === 'listCommunities') {
    const [pagesRes, followersRes] = await Promise.all([
      admin.from('pages').select('*').eq('type', 'community').order('createdAt', { ascending: false }).limit(200),
      admin.from('pageFollowers').select('pageId'),
    ]);
    if (pagesRes.error || followersRes.error) {
      return Response.json({ error: 'Could not load communities.' }, { status: 500 });
    }
    const memberCounts = new Map<string, number>();
    for (const row of followersRes.data ?? []) {
      const pid = String((row as any).pageId ?? '');
      if (pid) memberCounts.set(pid, (memberCounts.get(pid) ?? 0) + 1);
    }
    return Response.json(
      (pagesRes.data ?? []).map((p: any) => ({
        ...p,
        id: p._id,
        handle: p.username,
        bio: p.description ?? '',
        avatarUrl: p.avatar ?? null,
        memberCount: memberCounts.get(String(p._id)) ?? p.followersCount ?? 0,
      })),
    );
  }

  if (operation === 'listAuditLog') {
    const { data } = await admin.from('adminAuditLogs').select('*').order('createdAt', { ascending: false }).limit(200);
    return Response.json((data ?? []).map((a: any) => ({ ...a, id: a._id })));
  }

  if (operation === 'updateBrandingSettings' || operation === 'updateFeatureFlags' || operation === 'updateAdPlacementSettings' || operation === 'updateCreatorSettings' || operation === 'updateBetaSettings') {
    const keyMap: Record<string, string> = {
      updateBrandingSettings: 'branding_settings',
      updateFeatureFlags: 'feature_flags',
      updateAdPlacementSettings: 'ad_placement_settings',
      updateCreatorSettings: 'creator_settings',
      updateBetaSettings: 'beta_settings',
    };
    const key = keyMap[operation];
    await admin.from('platformSettings').upsert({ key, value: JSON.stringify(payload), updatedAt: now }, { onConflict: 'key' });
    await recordAudit(operation, 'platform_settings', key);
    return Response.json({ success: true });
  }

  if (operation === 'getAdPlacementSettings' || operation === 'getCreatorSettings') {
    const key = operation === 'getAdPlacementSettings' ? 'ad_placement_settings' : 'creator_settings';
    const { data } = await admin.from('platformSettings').select('value').eq('key', key).maybeSingle();
    let parsed: Record<string, unknown> = {};
    if (typeof data?.value === 'string') {
      try { parsed = JSON.parse(data.value); } catch { parsed = {}; }
    }
    return Response.json(parsed);
  }

  if (operation === 'listPartners' || operation === 'getPartnerDashboardStats' || operation === 'getPartnerDetails') {
    const { data } = await admin.from('apiPartners').select('*').order('createdAt', { ascending: false }).limit(100);
    const list = (data ?? []).map((p: any) => ({ ...p, id: p._id }));
    if (operation === 'getPartnerDashboardStats') return Response.json({ totalPartners: list.length, activePartners: list.filter((p: any) => p.status === 'active').length });
    if (operation === 'getPartnerDetails') {
      const id = typeof payload.partnerId === 'string' ? payload.partnerId : '';
      return Response.json(list.find((p: any) => p._id === id) ?? null);
    }
    return Response.json(list);
  }

  if (operation === 'createPartner') {
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    if (!name) return Response.json({ error: 'Partner name is required.' }, { status: 400 });
    const id = `partner_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = { _id: id, name, status: 'active', createdAt: now, updatedAt: now };
    await admin.from('apiPartners').insert(record);
    await recordAudit('create_partner', 'api_partner', id, { name });
    return Response.json({ ...record, id });
  }

  if (operation === 'generatePartnerCredentials') {
    const partnerId = typeof payload.partnerId === 'string' ? payload.partnerId : '';
    if (!partnerId) return Response.json({ error: 'Partner ID is required.' }, { status: 400 });
    const apiKey = `lalao_pk_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('apiPartners').update({ updatedAt: now }).eq('_id', partnerId);
    await recordAudit('generate_partner_credentials', 'api_partner', partnerId);
    return Response.json({ partnerId, apiKey });
  }

  if (operation === 'getBetaReleases' || operation === 'getBetaFeedback' || operation === 'getBetaTesters' || operation === 'getBetaAdminDashboardStats') {
    const [relRes, fbRes] = await Promise.all([
      admin.from('betaReleases').select('*').order('createdAt', { ascending: false }).limit(50),
      admin.from('betaFeedback').select('*').order('createdAt', { ascending: false }).limit(100),
    ]);
    if (operation === 'getBetaReleases') return Response.json((relRes.data ?? []).map((r: any) => ({ ...r, id: r._id })));
    if (operation === 'getBetaFeedback') return Response.json((fbRes.data ?? []).map((f: any) => ({ ...f, id: f._id })));
    if (operation === 'getBetaTesters') return Response.json([]);
    return Response.json({ totalReleases: (relRes.data ?? []).length, totalFeedback: (fbRes.data ?? []).length });
  }

  if (operation === 'createBetaRelease') {
    const version = typeof payload.version === 'string' ? payload.version.trim() : '';
    if (!version) return Response.json({ error: 'Release version is required.' }, { status: 400 });
    const id = `beta_${crypto.randomUUID().replace(/-/g, '')}`;
    await admin.from('betaReleases').insert({ _id: id, version, notes: payload.notes ?? '', createdAt: now });
    await recordAudit('create_beta_release', 'beta_release', id, { version });
    return Response.json({ id, version });
  }

  if (operation === 'updateBetaFeedbackStatus') {
    const feedbackId = typeof payload.feedbackId === 'string' ? payload.feedbackId : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!feedbackId || !status) return Response.json({ error: 'Feedback ID and status are required.' }, { status: 400 });
    await admin.from('betaFeedback').update({ status, updatedAt: now }).eq('_id', feedbackId);
    await recordAudit('update_beta_feedback_status', 'beta_feedback', feedbackId, { status });
    return Response.json({ success: true });
  }

  if (operation === 'assignPageOwner') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    const ownerId = typeof payload.ownerId === 'string' ? payload.ownerId : '';
    if (!pageId || !ownerId) return Response.json({ error: 'Page ID and owner ID are required.' }, { status: 400 });
    await admin.from('pages').update({ ownerId, updatedAt: now }).eq('_id', pageId);
    await recordAudit('assign_page_owner', 'page', pageId, { ownerId });
    return Response.json({ success: true });
  }

  if (operation === 'updatePageMediaByAdmin' || operation === 'updateSystemPageMedia') {
    const pageId = typeof payload.pageId === 'string' ? payload.pageId : '';
    if (!pageId) return Response.json({ error: 'Page ID is required.' }, { status: 400 });
    const patch: Record<string, unknown> = { updatedAt: now };
    if (typeof payload.avatarUrl === 'string') patch.avatarUrl = payload.avatarUrl;
    if (typeof payload.coverImage === 'string') patch.coverImage = payload.coverImage;
    await admin.from('pages').update(patch).eq('_id', pageId);
    await recordAudit(operation, 'page', pageId);
    return Response.json({ success: true });
  }

  if (operation === 'getSystemPagesMedia') {
    const { data } = await admin.from('pages').select('*').eq('isSystemPage', true).limit(50);
    return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id })));
  }

  if (operation === 'setTestAccountStatus') {
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    if (!userId) return Response.json({ error: 'User ID is required.' }, { status: 400 });
    await admin.from('users').update({ isTestAccount: Boolean(payload.isTestAccount), updatedAt: now }).eq('_id', userId);
    await recordAudit('set_test_account_status', 'user', userId, { isTestAccount: Boolean(payload.isTestAccount) });
    return Response.json({ success: true });
  }

  if (operation === 'getTestAccountImpact') {
    const { count } = await admin.from('users').select('_id', { count: 'exact', head: true }).eq('isTestAccount', true);
    return Response.json({ testAccountsCount: count ?? 0 });
  }

  if (operation === 'deleteTestAccounts') {
    await recordAudit('delete_test_accounts', 'user', 'batch');
    return Response.json({ deletedCount: 0 });
  }

  if (operation === 'listProfessionalCreatorApplications') {
    const { data } = await admin.from('creatorApplications').select('*').order('createdAt', { ascending: false }).limit(100);
    return Response.json((data ?? []).map((a: any) => ({ ...a, id: a._id })));
  }

  if (operation === 'reviewProfessionalCreatorApplication') {
    const applicationId = typeof payload.applicationId === 'string' ? payload.applicationId : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    if (!applicationId || !status) return Response.json({ error: 'Application ID and status are required.' }, { status: 400 });
    await admin.from('creatorApplications').update({ status, reviewedBy: auth.actorId, reviewedAt: now }).eq('_id', applicationId);
    await recordAudit('review_creator_application', 'creator_application', applicationId, { status });
    return Response.json({ success: true });
  }

  // Real database-backed admin overview aggregates
  if (operation === 'getCommunityDashboardStats') {
    const [pagesRes, suggestionsRes, followersRes] = await Promise.all([
      admin.from('pages').select('_id').eq('type', 'community'),
      admin.from('communitySuggestions').select('status'),
      admin.from('pageFollowers').select('pageId'),
    ]);
    if (pagesRes.error || suggestionsRes.error || followersRes.error) {
      return Response.json({ error: 'Could not load community stats.' }, { status: 500 });
    }
    const communities = pagesRes.data ?? [];
    const communityIds = new Set(communities.map((c: any) => String(c._id)));
    const totalMembers = (followersRes.data ?? []).filter((m: any) => communityIds.has(String(m.pageId))).length;
    const pendingSuggestions = (suggestionsRes.data ?? []).filter(
      (s: any) => s.status === 'pending' || s.status === 'under_review',
    ).length;
    return Response.json({
      totalCommunities: communities.length,
      activeCommunities: communities.length,
      totalMembers,
      pendingSuggestions,
    });
  }
  if (operation === 'getSubscriptionsOverview') {
    const [totalRes, activeRes] = await Promise.all([
      admin.from('subscriptionMemberships').select('_id', { count: 'exact', head: true }),
      admin.from('subscriptionMemberships').select('_id', { count: 'exact', head: true }).eq('status', 'active'),
    ]);
    if (totalRes.error || activeRes.error) return Response.json({ error: 'Could not load subscription overview.' }, { status: 500 });
    return Response.json({ totalSubscriptions: totalRes.count ?? 0, activeSubscriptions: activeRes.count ?? 0 });
  }
  if (operation === 'listSubscriptionPlatformsAdmin') {
    const { data, error } = await admin.from('subscriptionPlatforms').select('*').order('createdAt', { ascending: false }).limit(100);
    if (error) return Response.json({ error: 'Could not load subscription platforms.' }, { status: 500 });
    return Response.json((data ?? []).map((p: any) => ({ ...p, id: p._id })));
  }
  if (operation === 'getTransactionsOverview') {
    const [countRes, volRes] = await Promise.all([
      admin.from('walletTransactions').select('_id', { count: 'exact', head: true }),
      admin.from('walletTransactions').select('amount').eq('status', 'completed').limit(5000),
    ]);
    if (countRes.error || volRes.error) return Response.json({ error: 'Could not load transactions overview.' }, { status: 500 });
    const totalVolume = (volRes.data ?? []).reduce((acc: number, row: any) => acc + Number(row.amount ?? 0), 0);
    return Response.json({ totalTransactions: countRes.count ?? 0, totalVolume });
  }
  if (operation === 'bootstrapPlatformPages') {
    await recordAudit('bootstrap_platform_pages', 'page', 'system');
    return Response.json({ success: true });
  }

  return Response.json({ error: 'Unsupported admin user operation.' }, { status: 400 });
}
