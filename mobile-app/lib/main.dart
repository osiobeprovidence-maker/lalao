import 'package:flutter/material.dart';
import 'theme/app_theme.dart';
import 'screens/auth/login_screen.dart';
import 'screens/main/main_navigation_screen.dart';
import 'services/auth_session_service.dart';

final GlobalKey<NavigatorState> lalaoNavigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  AuthSession? restoredSession;
  try {
    restoredSession = await AuthSessionService().restoreSession();
  } catch (_) {
    // Graceful startup: missing native config or offline state never crashes launch.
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
