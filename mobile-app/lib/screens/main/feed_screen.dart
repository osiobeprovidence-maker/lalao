import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import 'package:share_plus/share_plus.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';
import '../../utils/post_preview.dart';
import 'create_post_screen.dart';

class FeedScreen extends StatefulWidget {
  final VoidCallback? onOpenDrawer;
  final LalaoRepository? repository;

  const FeedScreen({super.key, this.onOpenDrawer, this.repository});

  @override
  State<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends State<FeedScreen>
    with SingleTickerProviderStateMixin {
  late final LalaoRepository _repo;
  late final TabController _tabController;

  static const _tabs = [
    ('for_you', 'For You'),
    ('following', 'Following'),
    ('nearby', 'Nearby'),
  ];

  bool _loading = true;
  String? _error;
  List<LivePost> _posts = const [];
  final Map<String, int> _localVoteDelta = {};

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
    _tabController = TabController(length: _tabs.length, vsync: this);
    _tabController.addListener(() {
      if (!_tabController.indexIsChanging) {
        _loadFeed();
      }
    });
    _loadFeed();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  String get _currentFeedTab => _tabs[_tabController.index].$1;

  Future<void> _loadFeed() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final fetched = await _repo.fetchFeed(feedTab: _currentFeedTab);
      if (!mounted) return;
      setState(() {
        _posts = fetched;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load feed. Pull to refresh or retry.';
        _loading = false;
      });
    }
  }

  Future<void> _handleVote(LivePost post, int direction) async {
    final prev = _localVoteDelta[post.id] ?? (post.isLiked ? 1 : 0);
    final next = prev == direction ? 0 : direction;
    setState(() {
      _localVoteDelta[post.id] = next;
    });
    if (direction == 1 || prev == 1) {
      final ok = await _repo.toggleVotePost(post.id);
      if (!ok && mounted) {
        setState(() => _localVoteDelta[post.id] = prev);
      }
    }
  }

  void _openPostDetail(LivePost post) {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => LivePostDetailScreen(post: post, repository: _repo),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        leading: widget.onOpenDrawer != null
            ? IconButton(
                icon: const Icon(LucideIcons.menu),
                onPressed: widget.onOpenDrawer,
              )
            : null,
        title: const Text(
          'Lalao',
          style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: -0.5),
        ),
        actions: [
          IconButton(
            icon: const Icon(LucideIcons.plus_circle),
            tooltip: 'Create Post',
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const CreatePostScreen()),
              ).then((_) => _loadFeed());
            },
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: AppTheme.primaryBrand,
          labelColor: AppTheme.primaryBrand,
          tabs: _tabs.map((t) => Tab(text: t.$2)).toList(),
        ),
      ),
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.wifi_off, size: 36, color: Colors.grey),
              const SizedBox(height: 12),
              Text(_error!, textAlign: TextAlign.center),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: _loadFeed,
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }
    if (_posts.isEmpty) {
      final emptyMsg = _currentFeedTab == 'following'
          ? 'No posts yet. Follow people to see their updates here.'
          : _currentFeedTab == 'nearby'
              ? 'Enable your device location to discover posts around you.'
              : 'No posts available right now. Pull to refresh.';
      return RefreshIndicator(
        onRefresh: _loadFeed,
        child: ListView(
          children: [
            const SizedBox(height: 120),
            const Icon(LucideIcons.compass, size: 40, color: Colors.grey),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 32),
              child: Text(
                emptyMsg,
                textAlign: TextAlign.center,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadFeed,
      child: ListView.separated(
        padding: const EdgeInsets.symmetric(vertical: 8),
        itemCount: _posts.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (context, index) => _buildPostCard(_posts[index]),
      ),
    );
  }

  Widget _buildPostCard(LivePost post) {
    final preview = buildPostPreview(post.text);
    final voteState = _localVoteDelta[post.id] ?? (post.isLiked ? 1 : 0);
    final baseScore = post.likesCount - (post.isLiked ? 1 : 0);
    final netScore = baseScore + voteState;

    return InkWell(
      onTap: () => _openPostDetail(post),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 18,
                  backgroundImage: post.author.avatar.isNotEmpty
                      ? NetworkImage(post.author.avatar)
                      : null,
                  child: post.author.avatar.isEmpty
                      ? Text(post.author.name.isNotEmpty ? post.author.name[0] : '?')
                      : null,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        post.author.name,
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                      ),
                      Text(
                        '@${post.author.username}${post.createdAt.isNotEmpty ? ' · ${post.createdAt}' : ''}',
                        style: const TextStyle(color: Colors.grey, fontSize: 12),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (post.contentTopics.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                children: post.contentTopics
                    .map(
                      (slug) => Chip(
                        label: Text('#$slug', style: const TextStyle(fontSize: 11)),
                        visualDensity: VisualDensity.compact,
                      ),
                    )
                    .toList(),
              ),
            ],
            if (preview.previewText.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                preview.previewText,
                style: const TextStyle(fontSize: 15, height: 1.4),
              ),
              if (preview.isTruncated)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'Read more · ${preview.totalWords} words',
                    style: const TextStyle(
                      color: AppTheme.primaryBrand,
                      fontWeight: FontWeight.w700,
                      fontSize: 12,
                    ),
                  ),
                ),
            ],
            if (post.mediaUrl != null && post.mediaUrl!.isNotEmpty && post.mediaType != 'video') ...[
              const SizedBox(height: 10),
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Image.network(
                  post.mediaUrl!,
                  fit: BoxFit.cover,
                  width: double.infinity,
                  errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                ),
              ),
            ],
            const SizedBox(height: 12),
            Row(
              children: [
                // Universal Upvote / Downvote pill (Blue upvote, Amber downvote)
                Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: Colors.grey.shade300),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        icon: Icon(
                          Icons.arrow_upward_rounded,
                          size: 18,
                          color: voteState == 1 ? Colors.blue.shade600 : Colors.grey,
                        ),
                        onPressed: () => _handleVote(post, 1),
                        constraints: const BoxConstraints(minWidth: 34, minHeight: 32),
                        padding: EdgeInsets.zero,
                      ),
                      Text(
                        '$netScore',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 12,
                          color: voteState == 1
                              ? Colors.blue.shade600
                              : voteState == -1
                                  ? Colors.amber.shade700
                                  : Colors.grey.shade700,
                        ),
                      ),
                      IconButton(
                        icon: Icon(
                          Icons.arrow_downward_rounded,
                          size: 18,
                          color: voteState == -1 ? Colors.amber.shade700 : Colors.grey,
                        ),
                        onPressed: () => _handleVote(post, -1),
                        constraints: const BoxConstraints(minWidth: 34, minHeight: 32),
                        padding: EdgeInsets.zero,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                TextButton.icon(
                  onPressed: () => _openPostDetail(post),
                  icon: const Icon(LucideIcons.message_circle, size: 16),
                  label: Text('${post.commentsCount}'),
                ),
                const Spacer(),
                IconButton(
                  icon: const Icon(LucideIcons.share_2, size: 18),
                  onPressed: () => Share.share(post.text),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class LivePostDetailScreen extends StatefulWidget {
  final LivePost post;
  final LalaoRepository repository;

  const LivePostDetailScreen({
    super.key,
    required this.post,
    required this.repository,
  });

  @override
  State<LivePostDetailScreen> createState() => _LivePostDetailScreenState();
}

class _LivePostDetailScreenState extends State<LivePostDetailScreen> {
  final _commentCtrl = TextEditingController();
  bool _loadingComments = true;
  bool _sending = false;
  List<Map<String, dynamic>> _comments = const [];

  @override
  void initState() {
    super.initState();
    _loadComments();
  }

  @override
  void dispose() {
    _commentCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadComments() async {
    setState(() => _loadingComments = true);
    final rows = await widget.repository.fetchComments(widget.post.id);
    if (!mounted) return;
    setState(() {
      _comments = rows;
      _loadingComments = false;
    });
  }

  Future<void> _submitComment() async {
    final text = _commentCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final ok = await widget.repository.addComment(widget.post.id, text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (ok) {
      _commentCtrl.clear();
      _loadComments();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Sign in required to post a comment.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final post = widget.post;
    return Scaffold(
      appBar: AppBar(title: const Text('Post')),
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  post.author.name,
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                ),
                Text(
                  '@${post.author.username} · ${post.createdAt}',
                  style: const TextStyle(color: Colors.grey, fontSize: 12),
                ),
                const SizedBox(height: 12),
                Text(
                  post.text,
                  style: const TextStyle(fontSize: 16, height: 1.5),
                ),
                const Divider(height: 28),
                const Text(
                  'Comments',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                ),
                const SizedBox(height: 10),
                if (_loadingComments)
                  const Center(child: Padding(padding: EdgeInsets.all(16), child: CircularProgressIndicator()))
                else if (_comments.isEmpty)
                  const Text('No comments yet.', style: TextStyle(color: Colors.grey))
                else
                  ..._comments.map((c) {
                    final author = c['author'] is Map ? c['author'] as Map : const {};
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text((author['name'] ?? 'User').toString(), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      subtitle: Text((c['text'] ?? '').toString()),
                    );
                  }),
              ],
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _commentCtrl,
                      decoration: const InputDecoration(
                        hintText: 'Write a reply...',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton(
                    icon: _sending
                        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(LucideIcons.send, color: AppTheme.primaryBrand),
                    onPressed: _submitComment,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
