import 'backend_service.dart';

/// Typed models & live Supabase repository for Lalao Mobile (`com.lalao.app`).
/// Every method maps 1:1 to a verified deployed Supabase Edge Function operation.
/// Never returns fabricated mock data when a backend request fails.

class LiveAuthor {
  final String id;
  final String name;
  final String username;
  final String avatar;
  final bool isFollowing;
  final bool isVerified;

  const LiveAuthor({
    required this.id,
    required this.name,
    required this.username,
    required this.avatar,
    this.isFollowing = false,
    this.isVerified = false,
  });

  factory LiveAuthor.fromJson(Map<String, dynamic> json) {
    return LiveAuthor(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      name: (json['name'] ?? 'Unknown').toString(),
      username: (json['username'] ?? 'unknown').toString(),
      avatar: (json['avatar'] ?? json['avatarUrl'] ?? '').toString(),
      isFollowing: json['isFollowing'] == true,
      isVerified: json['isVerified'] == true || json['verificationStatus'] == 'verified',
    );
  }
}

class LivePost {
  final String id;
  final String text;
  final String? mediaUrl;
  final String? mediaType;
  final String? muxPlaybackId;
  final String? gifUrl;
  final String? location;
  final List<String> contentTopics;
  final String createdAt;
  final int likesCount;
  final int commentsCount;
  final int repostsCount;
  final bool isLiked;
  final LiveAuthor author;

  const LivePost({
    required this.id,
    required this.text,
    this.mediaUrl,
    this.mediaType,
    this.muxPlaybackId,
    this.gifUrl,
    this.location,
    this.contentTopics = const [],
    required this.createdAt,
    this.likesCount = 0,
    this.commentsCount = 0,
    this.repostsCount = 0,
    this.isLiked = false,
    required this.author,
  });

  bool get isTopicPost => contentTopics.isNotEmpty;

  factory LivePost.fromJson(Map<String, dynamic> json) {
    final rawTopics = json['contentTopics'];
    final topics = rawTopics is List
        ? rawTopics.map((e) => e.toString()).where((s) => s.isNotEmpty).toList()
        : <String>[];
    final authorJson = json['author'] is Map<String, dynamic>
        ? json['author'] as Map<String, dynamic>
        : <String, dynamic>{};

    return LivePost(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      text: (json['text'] ?? '').toString(),
      mediaUrl: json['mediaUrl']?.toString(),
      mediaType: json['mediaType']?.toString(),
      muxPlaybackId: json['muxPlaybackId']?.toString(),
      gifUrl: json['gifUrl']?.toString(),
      location: json['location']?.toString(),
      contentTopics: topics,
      createdAt: (json['createdAt'] ?? '').toString(),
      likesCount: (json['likesCount'] is num) ? (json['likesCount'] as num).toInt() : 0,
      commentsCount: (json['commentsCount'] is num) ? (json['commentsCount'] as num).toInt() : 0,
      repostsCount: (json['repostsCount'] is num) ? (json['repostsCount'] as num).toInt() : 0,
      isLiked: json['isLiked'] == true,
      author: LiveAuthor.fromJson(authorJson),
    );
  }
}

class LiveSearchResult {
  final List<LiveAuthor> people;
  final List<LivePost> content;
  final List<LivePost> videos;
  final List<Map<String, dynamic>> topics;
  final List<Map<String, dynamic>> communities;
  final List<Map<String, dynamic>> events;
  final List<Map<String, dynamic>> locations;
  final bool isEmpty;

  const LiveSearchResult({
    this.people = const [],
    this.content = const [],
    this.videos = const [],
    this.topics = const [],
    this.communities = const [],
    this.events = const [],
    this.locations = const [],
    this.isEmpty = true,
  });

  factory LiveSearchResult.fromJson(Map<String, dynamic> json) {
    final people = (json['people'] is List ? json['people'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .map(LiveAuthor.fromJson)
        .toList();
    final content = (json['content'] is List ? json['content'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .map(LivePost.fromJson)
        .toList();
    final videos = (json['videos'] is List ? json['videos'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .map(LivePost.fromJson)
        .toList();
    final topics = (json['topics'] is List ? json['topics'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final communities = (json['communities'] is List ? json['communities'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final events = (json['events'] is List ? json['events'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .toList();
    final locations = (json['locations'] is List ? json['locations'] as List : const [])
        .whereType<Map<String, dynamic>>()
        .toList();

    return LiveSearchResult(
      people: people,
      content: content,
      videos: videos,
      topics: topics,
      communities: communities,
      events: events,
      locations: locations,
      isEmpty: json['isEmpty'] == true ||
          (people.isEmpty &&
              content.isEmpty &&
              videos.isEmpty &&
              topics.isEmpty &&
              communities.isEmpty &&
              events.isEmpty &&
              locations.isEmpty),
    );
  }
}

class LiveWallet {
  final double balanceCredits;
  final bool hasPin;

  const LiveWallet({
    this.balanceCredits = 0,
    this.hasPin = false,
  });

  factory LiveWallet.fromJson(Map<String, dynamic> json) {
    final rawBal = json['balance'] ?? json['credits'] ?? 0;
    return LiveWallet(
      balanceCredits: rawBal is num ? rawBal.toDouble() : 0,
      hasPin: json['hasPin'] == true,
    );
  }
}

class LalaoRepository {
  final BackendService _backend;

  LalaoRepository([BackendService? backend]) : _backend = backend ?? BackendService();

  // 1. Feed & Post Details
  Future<List<LivePost>> fetchFeed({
    String feedTab = 'for_you',
    double? latitude,
    double? longitude,
    int? radiusKm,
  }) async {
    final raw = await _backend.listFeedPosts(
      feedTab: feedTab,
      latitude: latitude,
      longitude: longitude,
      radiusKm: radiusKm,
    );
    return raw.whereType<Map<String, dynamic>>().map(LivePost.fromJson).toList();
  }

  Future<List<Map<String, dynamic>>> fetchComments(String postId) async {
    final res = await _backend.invokeFunction('app-social', 'getCommentsForPost', {
      'postId': postId,
    });
    if (res is List) {
      return res.whereType<Map<String, dynamic>>().toList();
    }
    return const [];
  }

  Future<bool> addComment(String postId, String text) async {
    final res = await _backend.invokeFunction('app-social', 'addComment', {
      'postId': postId,
      'text': text,
    });
    return res != null;
  }

  Future<bool> toggleVotePost(String postId) async {
    final res = await _backend.toggleVotePost(postId);
    return res != null;
  }

  // 2. Universal Search
  Future<LiveSearchResult> search(String query) async {
    final q = query.trim();
    if (q.isEmpty) return const LiveSearchResult(isEmpty: true);
    final res = await _backend.globalSearch(q);
    if (res == null) return const LiveSearchResult(isEmpty: true);
    return LiveSearchResult.fromJson(res);
  }

  // 3. Messages & Chat
  Future<List<Map<String, dynamic>>> fetchConversations() async {
    final res = await _backend.invokeFunction('app-social', 'getConversations', const {});
    return res is List ? res.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<List<Map<String, dynamic>>> fetchMessages(String conversationId) async {
    final res = await _backend.invokeFunction('app-social', 'getMessages', {
      'conversationId': conversationId,
    });
    return res is List ? res.whereType<Map<String, dynamic>>().toList() : const [];
  }

  Future<bool> sendMessage(String conversationId, String text) async {
    final res = await _backend.invokeFunction('app-social', 'sendMessage', {
      'conversationId': conversationId,
      'text': text,
    });
    return res != null;
  }

  // 4. Notifications
  Future<List<Map<String, dynamic>>> fetchNotifications() async {
    final res = await _backend.invokeFunction('app-social', 'getNotifications', const {});
    return res is List ? res.whereType<Map<String, dynamic>>().toList() : const [];
  }

  // 5. Profile & Follow
  Future<Map<String, dynamic>?> fetchCurrentUser() => _backend.getCurrentUser();

  Future<bool> toggleFollowUser(String targetUserId) async {
    final res = await _backend.invokeFunction('app-social', 'toggleFollowUser', {
      'targetUserId': targetUserId,
    });
    return res != null;
  }

  // 6. Wallet & Transactions
  Future<LiveWallet?> fetchWallet() async {
    final res = await _backend.getWallet();
    return res != null ? LiveWallet.fromJson(res) : null;
  }

  Future<List<Map<String, dynamic>>> fetchTransactions() async {
    final res = await _backend.invokeFunction('app-wallet', 'getTransactions', const {});
    return res is List ? res.whereType<Map<String, dynamic>>().toList() : const [];
  }
}
