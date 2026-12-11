import 'package:flutter/material.dart';
import 'theme/app_theme.dart';
import 'screens/main/main_navigation_screen.dart';
import 'services/auth_session_service.dart';

final GlobalKey<NavigatorState> lalaoNavigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await AuthSessionService().restoreSession();
  } catch (_) {
    // Graceful startup: missing native config or offline state never crashes launch.
  }
  runApp(const LalaoApp());
}

class LalaoApp extends StatelessWidget {
  const LalaoApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: lalaoNavigatorKey,
      title: 'Lalao',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: ThemeMode.system,
      home: const MainNavigationScreen(),
    );
  }
}
