import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import 'feed_screen.dart';

class SavedPostsScreen extends StatefulWidget {
  final LalaoRepository? repository;
  const SavedPostsScreen({super.key, this.repository});

  @override
  State<SavedPostsScreen> createState() => _SavedPostsScreenState();
}

class _SavedPostsScreenState extends State<SavedPostsScreen> {
  late final LalaoRepository _repo;
  bool _loading = true;
  List<LivePost> _posts = const [];

  @override
  void initState() {
    super.initState();
    _repo = widget.repository ?? LalaoRepository();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final rows = await _repo.fetchFeed(feedTab: 'saved');
    if (!mounted) return;
    setState(() {
      _posts = rows;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Saved Posts', style: TextStyle(fontWeight: FontWeight.w800))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _posts.isEmpty
              ? const Center(child: Text('No saved posts yet.'))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView.separated(
                    itemCount: _posts.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (_, i) {
                      final p = _posts[i];
                      return ListTile(
                        leading: const Icon(LucideIcons.bookmark),
                        title: Text(p.author.name, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(p.text, maxLines: 2, overflow: TextOverflow.ellipsis),
                        onTap: () => Navigator.push(
                          context,
                          MaterialPageRoute(builder: (_) => LivePostDetailScreen(post: p, repository: _repo)),
                        ),
                      );
                    },
                  ),
                ),
    );
  }
}
