import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/backend_service.dart';
import '../../theme/app_theme.dart';

class CreatePostScreen extends StatefulWidget {
  final VoidCallback? onPostSuccess;
  final BackendService? backend;

  const CreatePostScreen({super.key, this.onPostSuccess, this.backend});

  @override
  State<CreatePostScreen> createState() => _CreatePostScreenState();
}

class _CreatePostScreenState extends State<CreatePostScreen> {
  late final BackendService _backend;
  final _titleCtrl = TextEditingController();
  final _bodyCtrl = TextEditingController();
  final _topicSearchCtrl = TextEditingController();

  bool _submitting = false;
  final List<String> _selectedTopics = [];
  List<String> _availableTopics = const [];

  bool get _isTopicPost => _selectedTopics.isNotEmpty;

  @override
  void initState() {
    super.initState();
    _backend = widget.backend ?? BackendService();
    _loadTopics();
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _bodyCtrl.dispose();
    _topicSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadTopics() async {
    final rows = await _backend.listActiveTopics();
    if (!mounted) return;
    setState(() {
      _availableTopics = rows
          .whereType<Map<String, dynamic>>()
          .map((t) => (t['slug'] ?? t['displayName'] ?? '').toString())
          .where((s) => s.isNotEmpty)
          .toList();
    });
  }

  Future<void> _publish() async {
    final title = _titleCtrl.text.trim();
    final body = _bodyCtrl.text.trim();

    if (_isTopicPost && title.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter a topic title.')),
      );
      return;
    }
    if (!_isTopicPost && body.isEmpty) return;

    final composedText = _isTopicPost
        ? (body.isNotEmpty ? '$title\n\n$body' : title)
        : body;

    setState(() => _submitting = true);
    final created = await _backend.createPost(
      text: composedText,
      contentTopics: _selectedTopics.isNotEmpty ? _selectedTopics : null,
    );
    if (!mounted) return;
    setState(() => _submitting = false);

    if (created != null) {
      widget.onPostSuccess?.call();
      Navigator.pop(context, true);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not publish post. Please sign in and retry.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Create Post', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: ElevatedButton(
              onPressed: _submitting ? null : _publish,
              style: ElevatedButton.styleFrom(
                backgroundColor: AppTheme.primaryBrand,
                foregroundColor: Colors.white,
                shape: const StadiumBorder(),
              ),
              child: _submitting
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Text('Post'),
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_isTopicPost) ...[
            TextField(
              controller: _titleCtrl,
              decoration: const InputDecoration(
                hintText: 'Topic title or question (required)...',
                border: OutlineInputBorder(),
              ),
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
            ),
            const SizedBox(height: 12),
          ],
          TextField(
            controller: _bodyCtrl,
            maxLines: 6,
            decoration: InputDecoration(
              hintText: _isTopicPost
                  ? 'Share your thoughts or details (optional)...'
                  : "What's on your mind?",
              border: InputBorder.none,
            ),
            style: const TextStyle(fontSize: 16),
          ),
          const Divider(height: 24),
          const Text('Topics (Optional)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: _availableTopics.map((slug) {
              final selected = _selectedTopics.contains(slug);
              return FilterChip(
                label: Text('#$slug'),
                selected: selected,
                onSelected: (val) {
                  setState(() {
                    if (val) {
                      if (_selectedTopics.length < 4) _selectedTopics.add(slug);
                    } else {
                      _selectedTopics.remove(slug);
                    }
                  });
                },
              );
            }).toList(),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _topicSearchCtrl,
                  decoration: const InputDecoration(
                    hintText: 'Create a new topic...',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              IconButton(
                icon: const Icon(LucideIcons.plus_circle, color: AppTheme.primaryBrand),
                onPressed: () async {
                  final name = _topicSearchCtrl.text.trim();
                  if (name.length < 2) return;
                  final res = await _backend.addCustomTopic(name);
                  if (!mounted) return;
                  final slug = (res?['slug'] ?? name.toLowerCase().replaceAll(' ', '-')).toString();
                  setState(() {
                    if (!_availableTopics.contains(slug)) {
                      _availableTopics = [..._availableTopics, slug];
                    }
                    if (!_selectedTopics.contains(slug) && _selectedTopics.length < 4) {
                      _selectedTopics.add(slug);
                    }
                    _topicSearchCtrl.clear();
                  });
                },
              ),
            ],
          ),
        ],
      ),
    );
  }
}
