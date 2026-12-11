import { withLalaoAuth } from '../_shared/withLalaoAuth.ts';
import { sanitizeAvatarUrl } from '../_shared/mediaUrl.ts';

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

function verification(user: Record<string, unknown>) {
  const rawTier = user.verificationTier;
  const tier = rawTier === 'creator_premium' ? 'creator' : rawTier;
  const status = user.verificationStatus;
  const expiresAt = typeof user.verificationExpiresAt === 'number' ? user.verificationExpiresAt : undefined;
  const verified = Boolean(
    typeof tier === 'string' && tier !== '' && tier !== 'none'
    && (!status || status === 'active')
    && (expiresAt === undefined || expiresAt === 0 || expiresAt > Date.now()),
  );
  return {
    isVerified: verified,
    verificationTier: verified ? tier : 'none',
  };
}

export default {
  fetch: withLalaoAuth(async (request, context) => {
    if (request.method !== 'POST') return jsonError('Method not allowed.', 405);
    let body: unknown;
    try { body = await request.json(); }
    catch { return jsonError('Invalid request.', 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('Invalid request.', 400);

    const input = body as { operation?: unknown; payload?: unknown };
    const operation = String(input.operation ?? '');
    const supportedSearchOps = [
      'getRecentSearches', 'recordRecentSearch', 'removeRecentSearch', 'clearAllRecentSearches',
      'globalSearch', 'listUsersForExplore',
      'getOnboardingRecommendations', 'getCommunityRecommendations', 'getSuggestedForYou',
      'dismissRecommendation', 'trackInteraction',
      'getPageDiscoveryPreference', 'setPageDiscoveryPreference',
    ];
    if (!supportedSearchOps.includes(operation)) {
      return jsonError('Unsupported search operation.', 400);
    }

    try {
      const admin = context.supabaseAdmin;
      const currentUser = context.currentUser;
      if (!currentUser || typeof currentUser._id !== 'string') return jsonError('Lalao profile not found.', 404);
      const userId = currentUser._id;
      const payload = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload)
        ? (input.payload as Record<string, unknown>)
        : {};

      const formatRelative = (ms: unknown): string => {
        const n = Number(ms);
        if (!Number.isFinite(n) || n <= 0) return 'Just now';
        const diff = Date.now() - n;
        const mins = Math.floor(diff / 60_000);
        const hrs = Math.floor(diff / 3_600_000);
        const days = Math.floor(diff / 86_400_000);
        if (mins < 1) return 'Just now';
        if (mins < 60) return `${mins}m ago`;
        if (hrs < 24) return `${hrs}h ago`;
        if (days === 1) return 'Yesterday';
        return new Date(n).toLocaleDateString();
      };

      if (operation === 'globalSearch') {
        const q = typeof payload.query === 'string' ? payload.query.trim() : '';
        if (!q) {
          return Response.json({
            people: [],
            content: [],
            videos: [],
            topics: [],
            communities: [],
            events: [],
            locations: [],
            pages: [],
            products: [],
            isEmpty: true,
          });
        }
        const qLower = q.toLowerCase();
        const safeLike = `%${q.replace(/[%_,()]/g, ' ').trim()}%`;

        const [
          followsRes,
          usersRes,
          postsRes,
          topicsRes,
          groupsRes,
          eventsRes,
        ] = await Promise.all([
          admin.from('follows').select('followingId').eq('followerId', userId),
          admin
            .from('users')
            .select('_id,name,username,avatarUrl,userType,locationName,latitude,longitude,bio,followersCount,followingCount,publicIdentityType,verificationTier,verificationStatus,verificationExpiresAt,suspended')
            .or(`name.ilike.${safeLike},username.ilike.${safeLike},bio.ilike.${safeLike},locationName.ilike.${safeLike}`)
            .limit(30),
          admin
            .from('posts')
            .select('_id,authorId,text,mediaUrl,mediaType,muxPlaybackId,location,locationCity,locationState,contentTopics,createdAt,likesCount,commentsCount,repostsCount,audience,replyPermission,gifUrl,pollQuestion,pollOptions,rallyRefId,pageRefId,moderationStatus')
            .or(`text.ilike.${safeLike},location.ilike.${safeLike},locationCity.ilike.${safeLike},locationState.ilike.${safeLike}`)
            .or('moderationStatus.is.null,moderationStatus.neq.removed')
            .order('createdAt', { ascending: false })
            .limit(40),
          admin
            .from('topics')
            .select('_id,slug,displayName,description,category,icon,active')
            .eq('active', true)
            .or(`displayName.ilike.${safeLike},slug.ilike.${safeLike},description.ilike.${safeLike}`)
            .limit(12),
          admin
            .from('groups')
            .select('_id,name,username,description,category,avatar,coverImage,membersCount,privacy,isChatroom')
            .or(`name.ilike.${safeLike},username.ilike.${safeLike},description.ilike.${safeLike},category.ilike.${safeLike}`)
            .limit(15),
          admin
            .from('pageEvents')
            .select('*')
            .or(`title.ilike.${safeLike},description.ilike.${safeLike},location.ilike.${safeLike}`)
            .limit(15),
        ]);

        const followingIds = new Set((followsRes.data ?? []).map((f: any) => String(f.followingId)));

        // 1. People (ranked: exact username/name > prefix > partial > bio/location)
        const peopleResults = (usersRes.data ?? [])
          .filter((u: any) => !u.suspended && !String(u.username || '').includes('_merged_'))
          .map((u: any) => {
            const uname = String(u.username || '').toLowerCase();
            const dname = String(u.name || '').toLowerCase();
            let score = 0;
            if (uname === qLower || dname === qLower) score += 100;
            else if (uname.startsWith(qLower) || dname.startsWith(qLower)) score += 60;
            else if (uname.includes(qLower) || dname.includes(qLower)) score += 35;
            else score += 15;
            score += Math.min(10, Math.log1p(u.followersCount ?? 0) * 2);
            return {
              score,
              item: {
                id: u._id,
                name: u.name || 'Unknown',
                username: u.username || 'unknown',
                ...verification(u),
                avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
                userType: u.userType || 'person',
                location: u.locationName || '',
                latitude: u.latitude,
                longitude: u.longitude,
                bio: u.bio || '',
                followersCount: u.followersCount ?? 0,
                followingCount: u.followingCount ?? 0,
                isFollowing: u._id !== userId && followingIds.has(String(u._id)),
                publicIdentityType: u.publicIdentityType || 'display_name',
              },
            };
          })
          .sort((a: any, b: any) => b.score - a.score)
          .slice(0, 20)
          .map((x: any) => x.item);

        // 2. Posts & Videos (respecting privacy and NULL-safe moderation)
        const filteredPosts = (postsRes.data ?? []).filter((p: any) => {
          if (p.moderationStatus === 'removed') return false;
          if ((p.audience === 'closeFriends' || p.audience === 'community') && p.authorId !== userId) return false;
          return true;
        });

        const authorIds = [...new Set(filteredPosts.map((p: any) => String(p.authorId)))];
        const postIds = filteredPosts.map((p: any) => String(p._id));
        const [authorsRes, likesRes] = await Promise.all([
          authorIds.length
            ? admin
                .from('users')
                .select('_id,name,username,avatarUrl,userType,followersCount,followingCount,verificationTier,verificationStatus,verificationExpiresAt')
                .in('_id', authorIds)
            : Promise.resolve({ data: [] }),
          postIds.length
            ? admin.from('likes').select('targetId').eq('userId', userId).eq('targetType', 'post').in('targetId', postIds)
            : Promise.resolve({ data: [] }),
        ]);

        const authorsMap = new Map<string, Record<string, any>>(
          (authorsRes.data ?? []).map((a: any) => [String(a._id), a]),
        );
        const likedIds = new Set((likesRes.data ?? []).map((l: any) => String(l.targetId)));

        const allMatchedContent = filteredPosts.flatMap((p: any) => {
          const author = authorsMap.get(String(p.authorId));
          if (!author) return [];
          return [{
            id: p._id,
            text: p.text,
            mediaUrl: p.mediaUrl || undefined,
            mediaType: p.mediaType,
            muxPlaybackId: p.muxPlaybackId,
            location: p.location,
            contentTopics: p.contentTopics || [],
            createdAt: formatRelative(p.createdAt),
            likesCount: p.likesCount ?? 0,
            commentsCount: p.commentsCount ?? 0,
            repostsCount: p.repostsCount ?? 0,
            isLiked: likedIds.has(String(p._id)),
            isReposted: false,
            audience: p.audience ?? 'everyone',
            replyPermission: p.replyPermission ?? 'everyone',
            gifUrl: p.gifUrl,
            poll: p.pollQuestion ? { question: p.pollQuestion, options: p.pollOptions || [] } : undefined,
            rallyRefId: p.rallyRefId,
            pageRefId: p.pageRefId,
            author: {
              id: author._id,
              name: author.name || 'Unknown',
              username: author.username || 'unknown',
              ...verification(author),
              avatar: sanitizeAvatarUrl(author.avatarUrl) || sanitizeAvatarUrl(author.avatar) || '',
              userType: author.userType || 'person',
              followersCount: author.followersCount ?? 0,
              followingCount: author.followingCount ?? 0,
              isFollowing: author._id !== userId && followingIds.has(String(author._id)),
            },
            comments: [],
          }];
        });

        const videoResults = allMatchedContent.filter(
          (p: any) => p.mediaType === 'video' || Boolean(p.muxPlaybackId),
        );
        const contentResults = allMatchedContent;

        // 3. Topics
        const topicResults = (topicsRes.data ?? []).map((t: any) => ({
          id: t._id,
          slug: t.slug,
          displayName: t.displayName || t.slug,
          description: t.description || '',
          icon: t.icon || '#',
          category: t.category || 'Community',
        }));

        // 4. Communities / Rooms (exclude secret rooms)
        const communityResults = (groupsRes.data ?? [])
          .filter((g: any) => g.privacy !== 'secret')
          .map((g: any) => ({
            id: g._id,
            name: g.name,
            username: g.username || '',
            description: g.description || '',
            category: g.category || 'Community',
            avatar: g.avatar || g.coverImage || '',
            membersCount: g.membersCount ?? 0,
            isChatroom: Boolean(g.isChatroom),
          }));

        // 5. Events
        const eventResults = (eventsRes.data ?? []).map((e: any) => ({
          id: e._id,
          pageId: e.pageId,
          title: e.title,
          type: e.type,
          coverImage: e.coverImage || '',
          date: e.date,
          time: e.time,
          location: e.location,
          isOnline: Boolean(e.isOnline),
          registrationStatus: e.registrationStatus,
          isTicketed: Boolean(e.isTicketed),
          ticketPrice: e.ticketPrice,
          description: e.description || '',
        }));

        // 6. Locations (derived strictly from real matched user/post/event locations)
        const locationCounts = new Map<string, number>();
        const addLoc = (loc: unknown) => {
          if (typeof loc !== 'string') return;
          const clean = loc.trim();
          if (!clean || !clean.toLowerCase().includes(qLower)) return;
          locationCounts.set(clean, (locationCounts.get(clean) || 0) + 1);
        };
        for (const u of peopleResults) addLoc(u.location);
        for (const p of contentResults) addLoc(p.location);
        for (const e of eventResults) addLoc(e.location);
        const locationResults = Array.from(locationCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([name, count]) => ({ name, count }));

        return Response.json({
          people: peopleResults,
          content: contentResults,
          videos: videoResults,
          topics: topicResults,
          communities: communityResults,
          events: eventResults,
          locations: locationResults,
          pages: [],
          products: [],
          isEmpty:
            !peopleResults.length &&
            !contentResults.length &&
            !topicResults.length &&
            !communityResults.length &&
            !eventResults.length &&
            !locationResults.length,
        });
      }

      if (operation === 'listUsersForExplore') {
        const limit = Math.min(100, Math.max(1, Number(payload.limit ?? 50)));
        const [usersRes, followsRes] = await Promise.all([
          admin.from('users')
            .select('_id,name,username,avatarUrl,userType,bio,locationName,latitude,longitude,followersCount,followingCount,publicIdentityType,verificationTier,verificationStatus,verificationExpiresAt,suspended')
            .eq('onboardingStep', 'complete')
            .order('followersCount', { ascending: false })
            .limit(limit),
          admin.from('follows').select('followingId').eq('followerId', userId),
        ]);
        if (usersRes.error) return jsonError('Could not load explore users.', 500);
        const followingIds = new Set((followsRes.data ?? []).map((f: any) => String(f.followingId)));
        const items = (usersRes.data ?? [])
          .filter((u: any) => !u.suspended && u._id !== userId)
          .map((u: any) => ({
            id: u._id,
            name: u.name || 'User',
            username: u.username || 'user',
            avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
            userType: u.userType || 'person',
            bio: u.bio || '',
            location: u.locationName || '',
            latitude: u.latitude,
            longitude: u.longitude,
            followersCount: u.followersCount ?? 0,
            followingCount: u.followingCount ?? 0,
            isFollowing: followingIds.has(String(u._id)),
            publicIdentityType: u.publicIdentityType || 'display_name',
            ...verification(u),
          }));
        return Response.json(items);
      }

      if (operation === 'getOnboardingRecommendations' || operation === 'getCommunityRecommendations' || operation === 'getSuggestedForYou') {
        const limit = Math.min(30, Math.max(1, Number(payload.limit ?? 12)));
        const [dismissedRes, followsRes, pageFollowsRes, recsRes] = await Promise.all([
          admin.from('recommendationDismissals').select('targetId').eq('userId', userId),
          admin.from('follows').select('followingId').eq('followerId', userId),
          admin.from('pageFollowers').select('pageId').eq('userId', userId),
          admin.from('recommendations').select('*').eq('active', true).order('priority', { ascending: false }).limit(50),
        ]);
        const dismissedIds = new Set((dismissedRes.data ?? []).map((d: any) => String(d.targetId)));
        const followingIds = new Set((followsRes.data ?? []).map((f: any) => String(f.followingId)));
        const followedPageIds = new Set((pageFollowsRes.data ?? []).map((p: any) => String(p.pageId)));

        const curated = recsRes.data ?? [];
        const curatedUserIds = curated.filter((r: any) => r.targetType === 'user').map((r: any) => String(r.targetId));
        const curatedPageIds = curated.filter((r: any) => r.targetType === 'page' || r.targetType === 'community').map((r: any) => String(r.targetId));

        const [usersRes, pagesRes] = await Promise.all([
          admin.from('users')
            .select('_id,name,username,avatarUrl,bio,locationName,followersCount,followingCount,verificationTier,verificationStatus,verificationExpiresAt,suspended')
            .eq('onboardingStep', 'complete')
            .neq('_id', userId)
            .order('followersCount', { ascending: false })
            .limit(40),
          admin.from('pages')
            .select('_id,ownerId,name,username,type,badge,avatar,coverImage,description,category,location,followersCount')
            .order('followersCount', { ascending: false })
            .limit(30),
        ]);

        const peopleCandidates = (usersRes.data ?? [])
          .filter((u: any) => !u.suspended && !followingIds.has(String(u._id)) && !dismissedIds.has(String(u._id)))
          .sort((a: any, b: any) => (curatedUserIds.includes(String(b._id)) ? 1 : 0) - (curatedUserIds.includes(String(a._id)) ? 1 : 0))
          .slice(0, limit)
          .map((u: any) => ({
            id: u._id,
            _id: u._id,
            targetType: 'user',
            name: u.name || 'User',
            username: u.username || 'user',
            avatar: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
            avatarUrl: sanitizeAvatarUrl(u.avatarUrl) || sanitizeAvatarUrl(u.avatar) || '',
            bio: u.bio || '',
            location: u.locationName || '',
            followersCount: u.followersCount ?? 0,
            followingCount: u.followingCount ?? 0,
            isFollowing: false,
            ...verification(u),
          }));

        const pageCandidates = (pagesRes.data ?? [])
          .filter((p: any) => p.ownerId !== userId && !followedPageIds.has(String(p._id)) && !dismissedIds.has(String(p._id)))
          .sort((a: any, b: any) => (curatedPageIds.includes(String(b._id)) ? 1 : 0) - (curatedPageIds.includes(String(a._id)) ? 1 : 0))
          .slice(0, limit)
          .map((p: any) => ({
            id: p._id,
            _id: p._id,
            targetType: 'page',
            name: p.name,
            username: p.username,
            type: p.type,
            badge: p.badge || (p.type === 'organization' ? 'ORG' : 'BIZ'),
            avatar: p.avatar || '',
            coverImage: p.coverImage || '',
            description: p.description || '',
            category: p.category || '',
            location: p.location || '',
            followersCount: p.followersCount ?? 0,
            isFollowing: false,
          }));

        if (operation === 'getCommunityRecommendations') {
          return Response.json(pageCandidates);
        }
        if (operation === 'getOnboardingRecommendations') {
          return Response.json({ people: peopleCandidates, pages: pageCandidates, communities: pageCandidates });
        }
        return Response.json({ people: peopleCandidates, pages: pageCandidates, items: [...peopleCandidates, ...pageCandidates].slice(0, limit) });
      }

      if (operation === 'dismissRecommendation') {
        const targetId = typeof payload.targetId === 'string' ? payload.targetId.trim() : '';
        if (!targetId) return jsonError('Invalid recommendation target.', 400);
        const now = Date.now();
        await admin.from('recommendationDismissals').insert({
          _id: `recdism_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          userId,
          targetId,
          createdAt: now,
        });
        return Response.json({ dismissed: true });
      }

      if (operation === 'trackInteraction') {
        const targetId = typeof payload.targetId === 'string' ? payload.targetId.trim() : '';
        const recommendationType = typeof payload.recommendationType === 'string' ? payload.recommendationType : 'user';
        const action = typeof payload.action === 'string' ? payload.action : 'view';
        if (!targetId) return Response.json({ tracked: false });
        const now = Date.now();
        await admin.from('recommendationInteractions').insert({
          _id: `recint_${crypto.randomUUID().replaceAll('-', '')}`,
          _creationTime: now,
          userId,
          recommendationType,
          targetId,
          action,
          createdAt: now,
        });
        return Response.json({ tracked: true });
      }

      if (operation === 'getPageDiscoveryPreference') {
        return Response.json({ mode: 'smart', showGlobalPages: true });
      }

      if (operation === 'setPageDiscoveryPreference') {
        return Response.json({ success: true });
      }

      if (operation === 'getRecentSearches') {
        const rawLimit = (input.payload as { limit?: unknown } | null)?.limit;
        const parsedLimit = rawLimit === undefined ? 30 : Number(rawLimit);
        if (!Number.isFinite(parsedLimit)) return jsonError('Invalid search limit.', 400);
        const limit = Math.max(0, Math.min(50, Math.floor(parsedLimit)));
        const { data, error } = await admin.from('recentSearches').select('*')
          .eq('userId', userId).order('timestamp', { ascending: false }).limit(limit);
        if (error) return jsonError('Could not load recent searches. Please try again.', 500);
        const searches = data ?? [];
        const personIds = [...new Set(searches.filter((item) => item.type === 'person' && typeof item.entityId === 'string').map((item) => item.entityId as string))];
        const pageIds = [...new Set(searches.filter((item) => (item.type === 'page' || item.type === 'shop') && typeof item.entityId === 'string' && item.entityId !== 'plum').map((item) => item.entityId as string))];
        const [usersResult, pagesResult] = await Promise.all([
          personIds.length ? admin.from('users').select('_id,name,username,avatarUrl,verificationTier,verificationStatus,verificationExpiresAt').in('_id', personIds) : Promise.resolve({ data: [], error: null }),
          pageIds.length ? admin.from('pages').select('_id,name,category,avatar').in('_id', pageIds) : Promise.resolve({ data: [], error: null }),
        ]);
        if (usersResult.error || pagesResult.error) return jsonError('Could not load recent searches. Please try again.', 500);
        const users = new Map<string, Record<string, unknown>>((usersResult.data ?? []).map((user) => [String(user._id), user]));
        const pages = new Map<string, Record<string, unknown>>((pagesResult.data ?? []).map((page) => [String(page._id), page]));
        const enriched = searches.map((item) => {
          const entityId = typeof item.entityId === 'string' ? item.entityId : '';
          if (item.type === 'person') {
            const user = entityId ? users.get(entityId) : undefined;
            if (user) return {
              ...item,
              title: user.name || item.title || 'User',
              subtitle: user.username ? `@${user.username}` : item.subtitle,
              avatarUrl: sanitizeAvatarUrl(user.avatarUrl) || sanitizeAvatarUrl(item.avatarUrl) || undefined,
              ...verification(user),
            };
            return { ...item, isVerified: false, verificationTier: 'none' };
          } else if ((item.type === 'page' || item.type === 'shop') && entityId) {
            const page = pages.get(entityId);
            if (page) return {
              ...item,
              title: page.name || item.title,
              subtitle: page.category || item.subtitle,
              avatarUrl: page.avatar || item.avatarUrl,
            };
          }
          return item;
        });
        return Response.json(enriched);
      }

      if (operation === 'recordRecentSearch') {
        if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) return jsonError('Invalid recent search.', 400);
        const safeSearch = { ...(input.payload as Record<string, unknown>) };
        delete safeSearch.isVerified;
        delete safeSearch.verificationTier;
        const { data, error } = await admin.rpc('upsert_lalao_recent_search', {
          p_user_id: userId,
          p_search: safeSearch,
        });
        if (error) {
          if (error.code === '22023') return jsonError('Invalid recent search.', 400);
          return jsonError('Could not save this search. Please try again.', 500);
        }
        return Response.json(data);
      }

      if (operation === 'removeRecentSearch') {
        const searchId = (input.payload as { id?: unknown } | null)?.id;
        if (typeof searchId !== 'string' || !searchId) return jsonError('Invalid recent search ID.', 400);
        const { error } = await admin.rpc('remove_lalao_recent_search', { p_user_id: userId, p_search_id: searchId });
        if (error?.code === '42501') return jsonError('Unauthorized to remove this search item.', 403);
        if (error) return jsonError('Could not remove this search. Please try again.', 500);
        return Response.json({ success: true });
      }

      const { data: count, error } = await admin.rpc('clear_lalao_recent_searches', { p_user_id: userId });
      if (error) return jsonError('Could not clear recent searches. Please try again.', 500);
      return Response.json({ count: typeof count === 'number' ? count : 0 });
    } catch {
      return jsonError('Could not complete the search request. Please try again.', 500);
    }
  }),
};
