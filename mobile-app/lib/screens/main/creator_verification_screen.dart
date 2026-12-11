import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/backend_service.dart';
import '../../theme/app_theme.dart';

class CreatorHubScreen extends StatefulWidget {
  final BackendService? backend;
  const CreatorHubScreen({super.key, this.backend});

  @override
  State<CreatorHubScreen> createState() => _CreatorHubScreenState();
}

class _CreatorHubScreenState extends State<CreatorHubScreen> {
  late final BackendService _backend;
  bool _loading = true;
  Map<String, dynamic>? _user;

  @override
  void initState() {
    super.initState();
    _backend = widget.backend ?? BackendService();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final u = await _backend.getCurrentUser();
    if (!mounted) return;
    setState(() {
      _user = u;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Creator Hub', style: TextStyle(fontWeight: FontWeight.w800))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _user == null
              ? const Center(child: Text('Sign in to access Creator Hub.'))
              : ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(LucideIcons.sparkles, color: AppTheme.primaryBrand),
                      title: Text((_user!['name'] ?? 'Creator').toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text('Verification: ${(_user!['verificationStatus'] ?? 'unverified').toString()}'),
                    ),
                  ],
                ),
    );
  }
}

class VerificationScreen extends StatelessWidget {
  const VerificationScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Verification', style: TextStyle(fontWeight: FontWeight.w800))),
      body: const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Verification status is managed server-side on Lalao. Sign in to view or submit your verification.'),
        ),
      ),
    );
  }
}

class SoundsLibraryScreen extends StatelessWidget {
  const SoundsLibraryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Sounds', style: TextStyle(fontWeight: FontWeight.w800))),
      body: const Center(child: Text('Sounds library is unavailable in this release.')),
    );
  }
}

class BetaTesterScreen extends StatelessWidget {
  const BetaTesterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Beta Tester Lab', style: TextStyle(fontWeight: FontWeight.w800))),
      body: const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Lalao Android (com.lalao.app) · Connected to Supabase Production.'),
        ),
      ),
    );
  }
}
