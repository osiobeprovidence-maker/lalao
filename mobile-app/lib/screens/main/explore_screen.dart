import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';
import 'feed_screen.dart';

class ExploreScreen extends StatefulWidget {
  final VoidCallback? onOpenDrawer;
  final LalaoRepository? repository;

  const ExploreScreen({super.key, this.onOpenDrawer, this.repository});

  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> {
  late final LalaoRepository _repo;
  final _searchCtrl = TextEditingController();
  Timer? _debounce;

  String _query = '';
  bool _loading = false;
  String? _error;
  LiveSearchResult _result = const LiveSearchResult(isEmpty: true);

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _onQueryChanged(String value) {
    setState(() => _query = value.trim());
    _debounce?.cancel();
    if (_query.isEmpty) {
      setState(() {
        _loading = false;
        _error = null;
        _result = const LiveSearchResult(isEmpty: true);
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 300), _runSearch);
  }

  Future<void> _runSearch() async {
    final q = _query;
    if (q.isEmpty) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _repo.search(q);
      if (!mounted || q != _query) return;
      setState(() {
        _result = res;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Search failed. Please try again.';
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
        title: TextField(
          controller: _searchCtrl,
          onChanged: _onQueryChanged,
          decoration: InputDecoration(
            hintText: 'Search people, posts, topics, locations...',
            border: InputBorder.none,
            prefixIcon: const Icon(LucideIcons.search, size: 18),
            suffixIcon: _query.isNotEmpty
                ? IconButton(
                    icon: const Icon(LucideIcons.x, size: 16),
                    onPressed: () {
                      _searchCtrl.clear();
                      _onQueryChanged('');
                    },
                  )
                : null,
          ),
        ),
      ),
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    if (_query.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(LucideIcons.search, size: 40, color: AppTheme.primaryBrand),
              SizedBox(height: 12),
              Text(
                'Universal Search',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
              ),
              SizedBox(height: 6),
              Text(
                'Search people, posts, videos, topics, communities, events, and locations.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey, fontSize: 13),
              ),
            ],
          ),
        ),
      );
    }

    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!),
            const SizedBox(height: 8),
            ElevatedButton(onPressed: _runSearch, child: const Text('Retry')),
          ],
        ),
      );
    }

    if (_result.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text('No results found for "$_query".'),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (_result.people.isNotEmpty) ...[
          const Text('People', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 8),
          ..._result.people.map(
            (u) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: CircleAvatar(
                backgroundImage: u.avatar.isNotEmpty ? NetworkImage(u.avatar) : null,
                child: u.avatar.isEmpty ? Text(u.name.isNotEmpty ? u.name[0] : '?') : null,
              ),
              title: Text(u.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text('@${u.username}'),
            ),
          ),
          const Divider(height: 24),
        ],
        if (_result.topics.isNotEmpty) ...[
          const Text('Topics', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: _result.topics
                .map(
                  (t) => ActionChip(
                    label: Text('#${t['displayName'] ?? t['slug'] ?? ''}'),
                    onPressed: () {
                      final label = (t['displayName'] ?? t['slug'] ?? '').toString();
                      _searchCtrl.text = label;
                      _onQueryChanged(label);
                    },
                  ),
                )
                .toList(),
          ),
          const Divider(height: 24),
        ],
        if (_result.locations.isNotEmpty) ...[
          const Text('Locations', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: _result.locations
                .map((l) => Chip(label: Text('${l['name']} (${l['count']})')))
                .toList(),
          ),
          const Divider(height: 24),
        ],
        if (_result.content.isNotEmpty) ...[
          const Text('Posts', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          const SizedBox(height: 8),
          ..._result.content.map(
            (p) => ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(p.author.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
              subtitle: Text(p.text, maxLines: 3, overflow: TextOverflow.ellipsis),
              onTap: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => LivePostDetailScreen(post: p, repository: _repo),
                  ),
                );
              },
            ),
          ),
        ],
      ],
    );
  }
}
