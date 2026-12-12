import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'theme/app_theme.dart';
import 'screens/auth/login_screen.dart';
import 'screens/main/main_navigation_screen.dart';
import 'services/auth_session_service.dart';
import 'services/fcm_token_service.dart';

final GlobalKey<NavigatorState> lalaoNavigatorKey = GlobalKey<NavigatorState>();

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {}
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
  } catch (_) {
    // Graceful fallback in non-native test environments.
  }

  AuthSession? restoredSession;
  try {
    restoredSession = await AuthSessionService().restoreSession();
    if (restoredSession != null) {
      await FcmTokenService().initializeMessaging();
    }
  } catch (_) {
    restoredSession = null;
  }
  runApp(LalaoApp(isAuthenticated: restoredSession != null));
}

class LalaoApp extends StatelessWidget {
  final bool isAuthenticated;

  const LalaoApp({super.key, this.isAuthenticated = false});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: lalaoNavigatorKey,
      title: 'Lalao',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: ThemeMode.system,
      home: isAuthenticated ? const MainNavigationScreen() : const LoginScreen(),
    );
  }
}
