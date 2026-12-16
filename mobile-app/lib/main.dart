import 'dart:async';
import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart' as fb_auth;
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'theme/app_theme.dart';
import 'screens/auth/login_screen.dart';
import 'screens/main/main_navigation_screen.dart';
import 'services/auth_session_service.dart';
import 'services/backend_service.dart';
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

  runApp(const LalaoApp());
}

class LalaoApp extends StatelessWidget {
  final bool? isAuthenticated;
  final AuthSessionService? authService;
  final BackendService? backendService;

  const LalaoApp({
    super.key,
    this.isAuthenticated,
    this.authService,
    this.backendService,
  });

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: lalaoNavigatorKey,
      title: 'Lalao',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: ThemeMode.system,
      home: isAuthenticated != null
          ? (isAuthenticated! ? const MainNavigationScreen() : LoginScreen(authService: authService, backendService: backendService))
          : AuthGate(
              authService: authService,
              backendService: backendService,
            ),
    );
  }
}

enum _AuthGateStatus { loading, authenticated, unauthenticated, error }

class AuthGate extends StatefulWidget {
  final AuthSessionService? authService;
  final BackendService? backendService;

  const AuthGate({
    super.key,
    this.authService,
    this.backendService,
  });

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  late final BackendService _backend;
  late final AuthSessionService _auth;
  StreamSubscription<fb_auth.User?>? _authSub;

  _AuthGateStatus _status = _AuthGateStatus.loading;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _backend = widget.backendService ?? BackendService();
    _auth = widget.authService ?? AuthSessionService(_backend);
    _resolveSession();

    try {
      _authSub = fb_auth.FirebaseAuth.instance.authStateChanges().listen((fbUser) {
        if (!mounted) return;
        if (fbUser != null && _status == _AuthGateStatus.unauthenticated) {
          _resolveSession();
        }
      });
    } catch (_) {
      // Safe no-op in widget tests where Firebase is not initialized.
    }
  }

  @override
  void dispose() {
    _authSub?.cancel();
    super.dispose();
  }

  Future<void> _resolveSession() async {
    if (!mounted) return;
    setState(() {
      _status = _AuthGateStatus.loading;
      _errorMessage = null;
    });

    try {
      final session = await _auth.restoreSession();
      if (session == null) {
        if (!mounted) return;
        setState(() => _status = _AuthGateStatus.unauthenticated);
        return;
      }

      final user = await _backend.getCurrentUser();
      if (user == null) {
        if (!mounted) return;
        setState(() {
          _status = _AuthGateStatus.error;
          _errorMessage = 'Could not load your Lalao profile. Please check your connection and try again.';
        });
        return;
      }

      // Non-blocking push initialization
      unawaited(
        FcmTokenService(_backend).initializeMessaging().catchError((_) {}),
      );

      if (!mounted) return;
      setState(() => _status = _AuthGateStatus.authenticated);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _status = _AuthGateStatus.error;
        _errorMessage = 'Temporary connection error while restoring your session.';
      });
    }
  }

  Future<void> _handleSignOut() async {
    await _auth.signOut();
    if (!mounted) return;
    setState(() {
      _status = _AuthGateStatus.unauthenticated;
      _errorMessage = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    switch (_status) {
      case _AuthGateStatus.loading:
        return const Scaffold(
          body: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                CircularProgressIndicator(),
                SizedBox(height: 16),
                Text('Loading Lalao...'),
              ],
            ),
          ),
        );
      case _AuthGateStatus.authenticated:
        return const MainNavigationScreen();
      case _AuthGateStatus.unauthenticated:
        return LoginScreen(
          authService: _auth,
          backendService: _backend,
          onAuthenticated: () {
            if (!mounted) return;
            setState(() => _status = _AuthGateStatus.authenticated);
          },
        );
      case _AuthGateStatus.error:
        return Scaffold(
          body: SafeArea(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.wifi_off_rounded, size: 48),
                    const SizedBox(height: 12),
                    Text(
                      _errorMessage ?? 'Something went wrong.',
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _resolveSession,
                      child: const Text('Retry'),
                    ),
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: _handleSignOut,
                      child: const Text('Sign Out'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
    }
  }
}
