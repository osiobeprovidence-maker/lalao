import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/backend_service.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';

class MessagesScreen extends StatefulWidget {
  final LalaoRepository? repository;

  const MessagesScreen({super.key, this.repository});

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> with SingleTickerProviderStateMixin {
  late final LalaoRepository _repo;
  late final BackendService _backend;
  late final TabController _tabController;

  bool _loading = true;
  String? _error;
  bool _showArchived = false;
  List<Map<String, dynamic>> _conversations = const [];
  List<Map<String, dynamic>> _rooms = const [];
  List<Map<String, dynamic>> _incomingRequests = const [];
  List<Map<String, dynamic>> _outgoingRequests = const [];

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
    _backend = BackendService();
    _tabController = TabController(length: 4, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final convsFuture = _repo.fetchConversations();
      final roomsFuture = _backend
          .invokeFunction('app-social', 'listDiscoverableGroups', {'limit': 30})
          .catchError((_) => <dynamic>[]);
      final reqsFuture = _backend
          .invokeFunction('app-social', 'listConnectionRequests', {})
          .catchError((_) => <String, dynamic>{});

      final results = await Future.wait([convsFuture, roomsFuture, reqsFuture]);
      if (!mounted) return;

      final convs = results[0] as List<Map<String, dynamic>>;
      final rawRooms = results[1];
      final rawReqs = results[2];

      setState(() {
        _conversations = convs;
        _rooms = rawRooms is List
            ? rawRooms.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
            : const [];
        if (rawReqs is Map) {
          final inc = rawReqs['incoming'];
          final out = rawReqs['outgoing'];
          _incomingRequests = inc is List
              ? inc.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
              : const [];
          _outgoingRequests = out is List
              ? out.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
              : const [];
        }
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load conversations. Pull to refresh.';
        _loading = false;
      });
    }
  }

  bool get _hasUnreadChats => _conversations.any(
        (c) => c['isArchived'] != true && c['isGroup'] != true && ((c['unreadCount'] as num?) ?? 0) > 0,
      );

  bool get _hasUnreadRooms => _conversations.any(
        (c) => c['isArchived'] != true && c['isGroup'] == true && ((c['unreadCount'] as num?) ?? 0) > 0,
      );

  bool get _hasUnreadRequests => _incomingRequests.isNotEmpty;

  Future<void> _confirmDeleteChat(String conversationId, String title) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete this conversation?'),
        content: const Text(
          'This will permanently delete your copy of this conversation and remove its messages from your chat history. The other person will still have their conversation and messages. You can still contact each other.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red.shade600),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete Chat'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await _backend.invokeFunction('app-social', 'deleteConversationForUser', {
        'conversationId': conversationId,
      });
      if (!mounted) return;
      setState(() {
        _conversations = _conversations.where((c) => (c['id'] ?? c['_id']).toString() != conversationId).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('You deleted this conversation')),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not delete conversation')),
      );
    }
  }

  Future<void> _handleChatAction(String action, Map<String, dynamic> conv) async {
    final id = (conv['id'] ?? conv['_id'] ?? '').toString();
    final title = (conv['name'] ?? conv['participant']?['name'] ?? conv['participantName'] ?? 'Conversation').toString();
    if (id.isEmpty) return;

    if (action == 'delete') {
      await _confirmDeleteChat(id, title);
      return;
    }

    try {
      if (action == 'pin') {
        final next = conv['isPinned'] != true;
        await _backend.invokeFunction('app-social', 'pinConversation', {'conversationId': id, 'pinned': next});
      } else if (action == 'mute') {
        final next = conv['isMuted'] != true;
        await _backend.invokeFunction('app-social', 'muteConversation', {'conversationId': id, 'muted': next});
      } else if (action == 'archive') {
        final next = conv['isArchived'] != true;
        await _backend.invokeFunction('app-social', 'archiveConversation', {'conversationId': id, 'archived': next});
      } else if (action == 'unread') {
        await _backend.invokeFunction('app-social', 'markConversationUnread', {'conversationId': id, 'unread': true});
      }
      await _load();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not update chat settings')),
      );
    }
  }

  Future<void> _joinOrEnterRoom(Map<String, dynamic> room, bool isMember) async {
    final roomId = (room['id'] ?? room['_id'] ?? '').toString();
    final title = (room['name'] ?? 'Room').toString();
    String? convId = room['conversationId']?.toString();

    try {
      if (!isMember) {
        await _backend.invokeFunction('app-social', 'joinGroup', {'groupId': roomId});
      }
      if (convId == null || convId.isEmpty) {
        final res = await _backend.invokeFunction('app-social', 'getChatroomConversation', {'groupId': roomId});
        if (res is String) convId = res;
        if (res is Map && res['conversationId'] != null) convId = res['conversationId'].toString();
      }
      if (!mounted || convId == null || convId.isEmpty) return;
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => LiveChatThreadScreen(
            conversationId: convId!,
            title: title,
            repository: _repo,
          ),
        ),
      ).then((_) => _load());
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not open room right now')),
      );
    }
  }

  Widget _buildTabLabel(String label, bool hasDot) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
        if (hasDot) ...[
          const SizedBox(width: 5),
          Container(
            width: 7,
            height: 7,
            decoration: const BoxDecoration(color: Colors.lightBlueAccent, shape: BoxShape.circle),
          ),
        ],
      ],
    );
  }

  Widget _buildChatsTab() {
    final directConvs = _conversations.where((c) {
      if (c['isGroup'] == true) return false;
      final archived = c['isArchived'] == true;
      return _showArchived ? archived : !archived;
    }).toList();
    final archivedCount = _conversations.where((c) => c['isGroup'] != true && c['isArchived'] == true).length;

    if (directConvs.isEmpty && archivedCount == 0) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: const [
            SizedBox(height: 120),
            Icon(LucideIcons.message_square, size: 40, color: Colors.grey),
            SizedBox(height: 12),
            Center(child: Text('No conversations yet.')),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        itemCount: directConvs.length + (archivedCount > 0 || _showArchived ? 1 : 0),
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (_, index) {
          if ((archivedCount > 0 || _showArchived) && index == 0) {
            return ListTile(
              dense: true,
              leading: const Icon(Icons.archive_outlined, size: 18, color: AppTheme.primaryBrand),
              title: Text(
                _showArchived ? 'Back to Active Chats' : 'Archived Chats ($archivedCount)',
                style: const TextStyle(fontWeight: FontWeight.w700, color: AppTheme.primaryBrand),
              ),
              onTap: () => setState(() => _showArchived = !_showArchived),
            );
          }
          final conv = directConvs[(archivedCount > 0 || _showArchived) ? index - 1 : index];
          final id = (conv['id'] ?? conv['_id'] ?? '').toString();
          final participant = conv['participant'] is Map ? conv['participant'] as Map : const {};
          final title = (conv['name'] ?? participant['name'] ?? conv['participantName'] ?? 'Conversation').toString();
          final lastMsg = (conv['lastMessage'] ?? conv['preview'] ?? '').toString();
          final avatar = (conv['avatar'] ?? participant['avatar'] ?? conv['participantAvatar'] ?? '').toString();
          final unread = ((conv['unreadCount'] as num?) ?? 0).toInt();
          final isPinned = conv['isPinned'] == true;
          final isMuted = conv['isMuted'] == true;
          final isArchived = conv['isArchived'] == true;

          return ListTile(
            leading: CircleAvatar(
              backgroundImage: avatar.isNotEmpty ? NetworkImage(avatar) : null,
              child: avatar.isEmpty ? Text(title.isNotEmpty ? title[0].toUpperCase() : '?') : null,
            ),
            title: Row(
              children: [
                Flexible(
                  child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
                if (isPinned) ...[
                  const SizedBox(width: 4),
                  const Icon(Icons.push_pin_rounded, size: 12, color: AppTheme.primaryBrand),
                ],
                if (isMuted) ...[
                  const SizedBox(width: 4),
                  const Icon(Icons.notifications_off_outlined, size: 12, color: Colors.grey),
                ],
              ],
            ),
            subtitle: lastMsg.isNotEmpty
                ? Text(lastMsg, maxLines: 1, overflow: TextOverflow.ellipsis)
                : null,
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (unread > 0)
                  Container(
                    width: 8,
                    height: 8,
                    margin: const EdgeInsets.only(right: 4),
                    decoration: const BoxDecoration(color: AppTheme.primaryBrand, shape: BoxShape.circle),
                  ),
                PopupMenuButton<String>(
                  icon: const Icon(Icons.more_vert, size: 18),
                  onSelected: (action) => _handleChatAction(action, conv),
                  itemBuilder: (_) => [
                    PopupMenuItem(value: 'pin', child: Text(isPinned ? 'Unpin Chat' : 'Pin Chat')),
                    PopupMenuItem(value: 'mute', child: Text(isMuted ? 'Unmute Notifications' : 'Mute Notifications')),
                    const PopupMenuItem(value: 'unread', child: Text('Mark as Unread')),
                    PopupMenuItem(value: 'archive', child: Text(isArchived ? 'Unarchive Chat' : 'Archive Chat')),
                    const PopupMenuDivider(),
                    const PopupMenuItem(
                      value: 'delete',
                      child: Text('Delete Chat', style: TextStyle(color: Colors.redAccent, fontWeight: FontWeight.w700)),
                    ),
                  ],
                ),
              ],
            ),
            onTap: () {
              Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => LiveChatThreadScreen(
                    conversationId: id,
                    title: title,
                    wallpaperUrl: conv['wallpaperUrl']?.toString(),
                    repository: _repo,
                  ),
                ),
              ).then((_) => _load());
            },
          );
        },
      ),
    );
  }

  Widget _buildRoomsTab() {
    if (_rooms.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: const [
            SizedBox(height: 120),
            Icon(LucideIcons.users, size: 40, color: Colors.grey),
            SizedBox(height: 12),
            Center(child: Text('No community rooms available yet.')),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        itemCount: _rooms.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (_, i) {
          final room = _rooms[i];
          final name = (room['name'] ?? 'Room').toString();
          final desc = (room['description'] ?? '').toString();
          final members = ((room['memberCount'] as num?) ?? 0).toInt();
          final isMember = room['isMember'] == true;
          final avatar = (room['avatarUrl'] ?? '').toString();

          return ListTile(
            leading: CircleAvatar(
              backgroundImage: avatar.isNotEmpty ? NetworkImage(avatar) : null,
              child: avatar.isEmpty ? Text(name.isNotEmpty ? name[0].toUpperCase() : 'R') : null,
            ),
            title: Text(name, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(
              desc.isNotEmpty ? '$desc · $members members' : '$members members',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: isMember
                ? Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.green.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: const Text(
                      'JOINED',
                      style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.green),
                    ),
                  )
                : FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: AppTheme.primaryBrand,
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      minimumSize: Size.zero,
                    ),
                    onPressed: () => _joinOrEnterRoom(room, false),
                    child: const Text('JOIN', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                  ),
            onTap: () => _joinOrEnterRoom(room, isMember),
          );
        },
      ),
    );
  }

  Widget _buildRequestsTab(bool incoming) {
    final list = incoming ? _incomingRequests : _outgoingRequests;
    if (list.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          children: [
            const SizedBox(height: 120),
            const Icon(LucideIcons.user_plus, size: 40, color: Colors.grey),
            const SizedBox(height: 12),
            Center(child: Text(incoming ? 'No incoming requests.' : 'No sent requests.')),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        itemCount: list.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (_, i) {
          final req = list[i];
          final user = req['user'] is Map ? req['user'] as Map : const {};
          final name = (user['name'] ?? 'Lalao User').toString();
          final username = (user['username'] ?? 'user').toString();
          return ListTile(
            leading: CircleAvatar(child: Text(name.isNotEmpty ? name[0].toUpperCase() : 'U')),
            title: Text(name, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text('@$username'),
            trailing: incoming
                ? FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: AppTheme.primaryBrand),
                    onPressed: () async {
                      await _backend.invokeFunction('app-social', 'respondConnectionRequest', {
                        'requestId': req['id'],
                        'action': 'accept',
                      });
                      await _load();
                    },
                    child: const Text('Accept', style: TextStyle(fontSize: 12)),
                  )
                : const Text('Pending', style: TextStyle(fontSize: 12, color: Colors.grey)),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Messages', style: TextStyle(fontWeight: FontWeight.w800)),
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: AppTheme.primaryBrand,
          tabs: [
            Tab(child: _buildTabLabel('Chats', _hasUnreadChats)),
            Tab(child: _buildTabLabel('Rooms', _hasUnreadRooms)),
            Tab(child: _buildTabLabel('Requests', _hasUnreadRequests)),
            Tab(child: _buildTabLabel('Sent', false)),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!),
                      const SizedBox(height: 8),
                      ElevatedButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : TabBarView(
                  controller: _tabController,
                  children: [
                    _buildChatsTab(),
                    _buildRoomsTab(),
                    _buildRequestsTab(true),
                    _buildRequestsTab(false),
                  ],
                ),
    );
  }
}

class LiveChatThreadScreen extends StatefulWidget {
  final String conversationId;
  final String title;
  final String? wallpaperUrl;
  final LalaoRepository repository;

  const LiveChatThreadScreen({
    super.key,
    required this.conversationId,
    required this.title,
    this.wallpaperUrl,
    required this.repository,
  });

  @override
  State<LiveChatThreadScreen> createState() => _LiveChatThreadScreenState();
}

class _LiveChatThreadScreenState extends State<LiveChatThreadScreen> {
  final _composer = TextEditingController();
  bool _loading = true;
  bool _sending = false;
  List<Map<String, dynamic>> _messages = const [];

  @override
  void initState() {
    super.initState();
    _loadMessages();
  }

  @override
  void dispose() {
    _composer.dispose();
    super.dispose();
  }

  Future<void> _loadMessages() async {
    setState(() => _loading = true);
    try {
      final rows = await widget.repository.fetchMessages(widget.conversationId);
      if (!mounted) return;
      setState(() {
        _messages = rows;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final text = _composer.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await widget.repository.sendMessage(widget.conversationId, text);
      _composer.clear();
      await _loadMessages();
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasWallpaper = widget.wallpaperUrl != null && widget.wallpaperUrl!.startsWith('http');
    return Scaffold(
      appBar: AppBar(title: Text(widget.title, style: const TextStyle(fontWeight: FontWeight.w800))),
      body: Container(
        decoration: hasWallpaper
            ? BoxDecoration(
                image: DecorationImage(
                  image: NetworkImage(widget.wallpaperUrl!),
                  fit: BoxFit.cover,
                  colorFilter: ColorFilter.mode(Colors.black.withValues(alpha: 0.42), BlendMode.darken),
                ),
              )
            : null,
        child: Column(
          children: [
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _messages.isEmpty
                      ? const Center(child: Text('Start the conversation.'))
                      : ListView.builder(
                          padding: const EdgeInsets.all(12),
                          itemCount: _messages.length,
                          itemBuilder: (_, i) {
                            final msg = _messages[i];
                            final text = (msg['text'] ?? msg['body'] ?? '').toString();
                            final isMine = msg['isMine'] == true;
                            return Align(
                              alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
                              child: Container(
                                margin: const EdgeInsets.symmetric(vertical: 4),
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                decoration: BoxDecoration(
                                  color: isMine ? AppTheme.primaryBrand : Theme.of(context).cardColor,
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: Text(
                                  text,
                                  style: TextStyle(color: isMine ? Colors.white : null),
                                ),
                              ),
                            );
                          },
                        ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _composer,
                        decoration: InputDecoration(
                          hintText: 'Write a message…',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                        ),
                        onSubmitted: (_) => _send(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      style: IconButton.styleFrom(backgroundColor: AppTheme.primaryBrand),
                      onPressed: _sending ? null : _send,
                      icon: const Icon(LucideIcons.send, size: 18, color: Colors.white),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
