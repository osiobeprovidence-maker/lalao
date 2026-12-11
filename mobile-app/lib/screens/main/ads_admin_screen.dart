import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/backend_service.dart';

class AdvertiserDashboardScreen extends StatelessWidget {
  const AdvertiserDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Lalao Ads Manager', style: TextStyle(fontWeight: FontWeight.w800))),
      body: const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text('Sign in with an authorized advertiser account to manage campaigns.'),
        ),
      ),
    );
  }
}

class AdminDashboardScreen extends StatefulWidget {
  final BackendService? backend;
  const AdminDashboardScreen({super.key, this.backend});

  @override
  State<AdminDashboardScreen> createState() => _AdminDashboardScreenState();
}

class _AdminDashboardScreenState extends State<AdminDashboardScreen> {
  late final BackendService _backend;
  bool _loading = true;
  bool _isAdmin = false;

  @override
  void initState() {
    super.initState();
    _backend = widget.backend ?? BackendService();
    _checkAdmin();
  }

  Future<void> _checkAdmin() async {
    final user = await _backend.getCurrentUser();
    if (!mounted) return;
    setState(() {
      _isAdmin = user != null && (user['isAdmin'] == true || user['role'] == 'admin');
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Admin Dashboard', style: TextStyle(fontWeight: FontWeight.w800))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : !_isAdmin
              ? const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(LucideIcons.shield_alert, size: 42, color: Colors.redAccent),
                        SizedBox(height: 12),
                        Text('Administrator authorization required.', style: TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                )
              : const Center(child: Text('Admin session verified via Supabase.')),
    );
  }
}
