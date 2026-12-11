import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';

class MessagesScreen extends StatefulWidget {
  final LalaoRepository? repository;

  const MessagesScreen({super.key, this.repository});

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  late final LalaoRepository _repo;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _conversations = const [];

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await _repo.fetchConversations();
      if (!mounted) return;
      setState(() {
        _conversations = rows;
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Messages', style: TextStyle(fontWeight: FontWeight.w800)),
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
              : _conversations.isEmpty
                  ? RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        children: const [
                          SizedBox(height: 120),
                          Icon(LucideIcons.message_square, size: 40, color: Colors.grey),
                          SizedBox(height: 12),
                          Center(child: Text('No conversations yet.')),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        itemCount: _conversations.length,
                        separatorBuilder: (_, __) => const Divider(height: 1),
                        itemBuilder: (_, i) {
                          final conv = _conversations[i];
                          final id = (conv['id'] ?? conv['_id'] ?? '').toString();
                          final title = (conv['name'] ?? conv['participantName'] ?? 'Conversation').toString();
                          final lastMsg = (conv['lastMessage'] ?? conv['preview'] ?? '').toString();
                          final avatar = (conv['avatar'] ?? conv['participantAvatar'] ?? '').toString();
                          return ListTile(
                            leading: CircleAvatar(
                              backgroundImage: avatar.isNotEmpty ? NetworkImage(avatar) : null,
                              child: avatar.isEmpty ? Text(title.isNotEmpty ? title[0] : '?') : null,
                            ),
                            title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: lastMsg.isNotEmpty
                                ? Text(lastMsg, maxLines: 1, overflow: TextOverflow.ellipsis)
                                : null,
                            onTap: () {
                              Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => LiveChatThreadScreen(
                                    conversationId: id,
                                    title: title,
                                    repository: _repo,
                                  ),
                                ),
                              ).then((_) => _load());
                            },
                          );
                        },
                      ),
                    ),
    );
  }
}

class LiveChatThreadScreen extends StatefulWidget {
  final String conversationId;
  final String title;
  final LalaoRepository repository;

  const LiveChatThreadScreen({
    super.key,
    required this.conversationId,
    required this.title,
    required this.repository,
  });

  @override
  State<LiveChatThreadScreen> createState() => _LiveChatThreadScreenState();
}

class _LiveChatThreadScreenState extends State<LiveChatThreadScreen> {
  final _msgCtrl = TextEditingController();
  bool _loading = true;
  bool _sending = false;
  String? _error;
  List<Map<String, dynamic>> _messages = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await widget.repository.fetchMessages(widget.conversationId);
      if (!mounted) return;
      setState(() {
        _messages = rows;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load messages.';
        _loading = false;
      });
    }
  }

  Future<void> _send() async {
    final text = _msgCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final ok = await widget.repository.sendMessage(widget.conversationId, text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (ok) {
      _msgCtrl.clear();
      _load();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not send message. Please sign in and retry.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: Column(
        children: [
          Expanded(
            child: _loading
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
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: _messages.isEmpty
                            ? ListView(
                                children: const [
                                  SizedBox(height: 100),
                                  Center(child: Text('No messages yet.')),
                                ],
                              )
                            : ListView.builder(
                                padding: const EdgeInsets.all(14),
                                itemCount: _messages.length,
                                itemBuilder: (_, i) {
                                  final m = _messages[i];
                                  final sender = (m['senderName'] ?? 'User').toString();
                                  final body = (m['text'] ?? m['content'] ?? '').toString();
                                  return Padding(
                                    padding: const EdgeInsets.only(bottom: 10),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(sender, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Colors.grey)),
                                        const SizedBox(height: 2),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                          decoration: BoxDecoration(
                                            color: AppTheme.primaryBrand.withValues(alpha: 0.08),
                                            borderRadius: BorderRadius.circular(14),
                                          ),
                                          child: Text(body, style: const TextStyle(fontSize: 14)),
                                        ),
                                      ],
                                    ),
                                  );
                                },
                              ),
                      ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _msgCtrl,
                      decoration: const InputDecoration(
                        hintText: 'Message...',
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
                    onPressed: _send,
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
