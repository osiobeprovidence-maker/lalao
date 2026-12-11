import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../services/auth_session_service.dart';
import '../../services/fcm_token_service.dart';
import '../../theme/app_theme.dart';
import '../auth/login_screen.dart';

class SettingsHubScreen extends StatelessWidget {
  const SettingsHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Settings', style: TextStyle(fontWeight: FontWeight.w800))),
      body: ListView(
        children: [
          const ListTile(
            leading: Icon(LucideIcons.shield_check, color: AppTheme.primaryBrand),
            title: Text('Application ID'),
            subtitle: Text('com.lalao.app'),
          ),
          const Divider(height: 1),
          ListTile(
            leading: const Icon(LucideIcons.log_out, color: Colors.redAccent),
            title: const Text('Sign Out', style: TextStyle(color: Colors.redAccent, fontWeight: FontWeight.w700)),
            onTap: () async {
              await FcmTokenService().unregisterOnLogout();
              await AuthSessionService().signOut();
              if (!context.mounted) return;
              Navigator.pushAndRemoveUntil(
                context,
                MaterialPageRoute(builder: (_) => const LoginScreen()),
                (_) => false,
              );
            },
          ),
        ],
      ),
    );
  }
}
