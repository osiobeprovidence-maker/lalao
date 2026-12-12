import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/lalao_repository.dart';
import '../../theme/app_theme.dart';
import 'settings_hub_screen.dart';
import 'wallet_screen.dart';

class ProfileScreen extends StatefulWidget {
  final VoidCallback? onOpenDrawer;
  final LalaoRepository? repository;

  const ProfileScreen({super.key, this.onOpenDrawer, this.repository});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  late final LalaoRepository _repo;
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _user;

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
      final profile = await _repo.fetchCurrentUser();
      if (!mounted) return;
      setState(() {
        _user = profile;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load profile.';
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
        title: const Text('Profile', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            icon: const Icon(LucideIcons.wallet),
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const WalletScreen()),
              );
            },
          ),
          IconButton(
            icon: const Icon(LucideIcons.settings),
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const SettingsHubScreen()),
              );
            },
          ),
        ],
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
              : _user == null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(LucideIcons.user, size: 42, color: Colors.grey),
                            const SizedBox(height: 12),
                            const Text(
                              'Sign in to view your Lalao profile.',
                              style: TextStyle(fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 10),
                            ElevatedButton(onPressed: _load, child: const Text('Refresh')),
                          ],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.all(20),
                        children: [
                          Row(
                            children: [
                              CircleAvatar(
                                radius: 34,
                                backgroundImage: (_user!['avatar'] ?? _user!['avatarUrl'] ?? '').toString().isNotEmpty
                                    ? NetworkImage((_user!['avatar'] ?? _user!['avatarUrl']).toString())
                                    : null,
                                child: (_user!['avatar'] ?? _user!['avatarUrl'] ?? '').toString().isEmpty
                                    ? Text((_user!['name'] ?? '?').toString().substring(0, 1))
                                    : null,
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      (_user!['name'] ?? 'Lalao User').toString(),
                                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                                    ),
                                    Text(
                                      '@${(_user!['username'] ?? '').toString()}',
                                      style: const TextStyle(color: Colors.grey, fontSize: 13),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          if ((_user!['bio'] ?? '').toString().isNotEmpty) ...[
                            const SizedBox(height: 14),
                            Text((_user!['bio']).toString(), style: const TextStyle(fontSize: 14)),
                          ],
                          const SizedBox(height: 16),
                          Row(
                            children: [
                              _statPill('Followers', '${_user!['followersCount'] ?? 0}'),
                              const SizedBox(width: 12),
                              _statPill('Following', '${_user!['followingCount'] ?? 0}'),
                            ],
                          ),
                        ],
                      ),
                    ),
    );
  }

  Widget _statPill(String label, String value) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      decoration: BoxDecoration(
        color: AppTheme.primaryBrand.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(value, style: const TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(width: 6),
          Text(label, style: const TextStyle(color: Colors.grey, fontSize: 12)),
        ],
      ),
    );
  }
}
