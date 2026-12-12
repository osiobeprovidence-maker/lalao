import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';

class NotificationsScreen extends StatefulWidget {
  final VoidCallback? onOpenDrawer;
  final LalaoRepository? repository;

  const NotificationsScreen({super.key, this.onOpenDrawer, this.repository});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  late final LalaoRepository _repo;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = const [];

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
      final rows = await _repo.fetchNotifications();
      if (!mounted) return;
      setState(() {
        _items = rows;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load notifications.';
        _loading = false;
      });
    }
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
        title: const Text('Notifications', style: TextStyle(fontWeight: FontWeight.w800)),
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
              : _items.isEmpty
                  ? RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        children: const [
                          SizedBox(height: 120),
                          Icon(LucideIcons.bell, size: 40, color: Colors.grey),
                          SizedBox(height: 12),
                          Center(child: Text('No notifications yet.')),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        itemCount: _items.length,
                        separatorBuilder: (_, __) => const Divider(height: 1),
                        itemBuilder: (_, i) {
                          final item = _items[i];
                          final title = (item['title'] ?? item['actorName'] ?? 'Lalao').toString();
                          final body = (item['message'] ?? item['body'] ?? '').toString();
                          final isRead = item['read'] == true || item['isRead'] == true;
                          return ListTile(
                            leading: Icon(
                              LucideIcons.bell,
                              color: isRead ? Colors.grey : AppTheme.primaryBrand,
                            ),
                            title: Text(
                              title,
                              style: TextStyle(
                                fontWeight: isRead ? FontWeight.w500 : FontWeight.w800,
                              ),
                            ),
                            subtitle: body.isNotEmpty ? Text(body) : null,
                          );
                        },
                      ),
                    ),
    );
  }
}
