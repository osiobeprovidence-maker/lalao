import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import '../../theme/app_theme.dart';
import '../../services/auth_session_service.dart';
import '../../services/backend_service.dart';
import '../../services/fcm_token_service.dart';
import '../main/main_navigation_screen.dart';

class LoginScreen extends StatefulWidget {
  final AuthSessionService? authService;
  final BackendService? backendService;

  const LoginScreen({
    super.key,
    this.authService,
    this.backendService,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final AuthSessionService _auth;
  late final BackendService _backend;

  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _tokenController = TextEditingController();

  LalaoAuthProvider _selectedProvider = LalaoAuthProvider.firebase;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _backend = widget.backendService ?? BackendService();
    _auth = widget.authService ?? AuthSessionService(_backend);
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _signInWithSessionToken() async {
    final rawToken = _tokenController.text.trim();
    final email = _emailController.text.trim();
    final password = _passwordController.text;

    if (rawToken.isEmpty &&
        (_selectedProvider != LalaoAuthProvider.firebase || email.isEmpty || password.isEmpty)) {
      setState(() {
        _error = _selectedProvider == LalaoAuthProvider.firebase
            ? 'Enter your email and password (or a valid Firebase ID token) to sign in.'
            : 'Enter a valid Playsole token to establish an authenticated session.';
      });
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final session = rawToken.isNotEmpty
          ? await _auth.establishSession(
              token: rawToken,
              provider: _selectedProvider,
            )
          : await _auth.signInWithFirebaseEmailPassword(
              email: email,
              password: password,
            );
      if (session == null) {
        if (!mounted) return;
        setState(() {
          _submitting = false;
          _error = 'Invalid or expired authentication credentials.';
        });
        return;
      }

      final user = await _backend.getCurrentUser();
      if (user == null) {
        await _auth.signOut();
        if (!mounted) return;
        setState(() {
          _submitting = false;
          _error = 'Supabase rejected this session token. Please sign in with a valid account.';
        });
        return;
      }

      await FcmTokenService(_backend).initializeMessaging();

      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(builder: (_) => const MainNavigationScreen()),
      );
    } catch (e) {
      await _auth.signOut();
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = 'Authentication failed: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 16),
              Center(
                child: Container(
                  width: 68,
                  height: 68,
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [AppTheme.primaryBrand, AppTheme.secondaryBrand],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: const Icon(LucideIcons.flame, size: 36, color: Colors.white),
                ),
              ),
              const SizedBox(height: 20),
              Text(
                'Welcome to Lalao',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w900),
              ),
              const SizedBox(height: 6),
              const Text(
                'Sign in with your Firebase or Playsole account.',
                textAlign: TextAlign.center,
                style: TextStyle(color: AppTheme.textSecondaryLight),
              ),
              const SizedBox(height: 24),
              SegmentedButton<LalaoAuthProvider>(
                segments: const [
                  ButtonSegment(
                    value: LalaoAuthProvider.firebase,
                    label: Text('Firebase'),
                    icon: Icon(LucideIcons.shield_check, size: 16),
                  ),
                  ButtonSegment(
                    value: LalaoAuthProvider.playsole,
                    label: Text('Playsole'),
                    icon: Icon(LucideIcons.key_round, size: 16),
                  ),
                ],
                selected: {_selectedProvider},
                onSelectionChanged: (selection) {
                  setState(() {
                    _selectedProvider = selection.first;
                    _error = null;
                  });
                },
              ),
              const SizedBox(height: 20),
              if (_selectedProvider == LalaoAuthProvider.firebase) ...[
                TextField(
                  controller: _emailController,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(
                    labelText: 'Email',
                    prefixIcon: Icon(LucideIcons.mail, size: 20),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _passwordController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: 'Password',
                    prefixIcon: Icon(LucideIcons.lock, size: 20),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              TextField(
                controller: _tokenController,
                decoration: InputDecoration(
                  labelText: _selectedProvider == LalaoAuthProvider.firebase
                      ? 'Firebase ID Token (JWT)'
                      : 'Playsole Token (JWT)',
                  prefixIcon: const Icon(LucideIcons.key_round, size: 20),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(
                  _error!,
                  style: const TextStyle(color: AppTheme.errorColor, fontSize: 13),
                ),
              ],
              const SizedBox(height: 20),
              ElevatedButton(
                onPressed: _submitting ? null : _signInWithSessionToken,
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppTheme.primaryBrand,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                child: _submitting
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : Text(
                        _selectedProvider == LalaoAuthProvider.firebase
                            ? 'Sign in with Firebase'
                            : 'Sign in with Playsole',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
