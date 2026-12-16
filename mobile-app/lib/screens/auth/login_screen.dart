import 'package:flutter/material.dart';
import 'package:flutter_lucide/flutter_lucide.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../theme/app_theme.dart';
import '../../services/auth_session_service.dart';
import '../../services/backend_service.dart';
import '../../services/fcm_token_service.dart';
import '../main/main_navigation_screen.dart';

class LoginScreen extends StatefulWidget {
  final AuthSessionService? authService;
  final BackendService? backendService;
  final VoidCallback? onAuthenticated;

  const LoginScreen({
    super.key,
    this.authService,
    this.backendService,
    this.onAuthenticated,
  });

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final AuthSessionService _auth;
  late final BackendService _backend;

  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _isSignUp = false;
  bool _obscurePassword = true;
  bool _submitting = false;
  String? _error;
  String? _info;

  @override
  void initState() {
    super.initState();
    _backend = widget.backendService ?? BackendService();
    _auth = widget.authService ?? AuthSessionService(_backend);
  }

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _finalizeAuthenticatedSession(AuthSession? session) async {
    if (session == null) {
      if (!mounted) return;
      setState(() => _submitting = false);
      return;
    }

    Map<String, dynamic>? user;
    try {
      user = await _backend.getCurrentUser();
    } catch (_) {
      user = null;
    }

    if (user == null) {
      // Do NOT destroy a valid Firebase session on transient backend/network failure;
      // let the user retry without losing their authenticated session.
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = 'Signed in, but could not load your Lalao profile. Check your connection and tap Sign In again to retry.';
      });
      return;
    }

    // Push registration must never block entering the authenticated app shell.
    try {
      await FcmTokenService(_backend).initializeMessaging();
    } catch (_) {
      // Non-fatal: continue into the app.
    }

    if (!mounted) return;
    setState(() => _submitting = false);

    if (widget.onAuthenticated != null) {
      widget.onAuthenticated!();
      return;
    }
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => const MainNavigationScreen()),
      (route) => false,
    );
  }

  Future<void> _handleGoogleSignIn() async {
    setState(() {
      _submitting = true;
      _error = null;
      _info = null;
    });
    try {
      final session = await _auth.signInWithGoogle();
      if (session == null) {
        if (!mounted) return;
        setState(() => _submitting = false);
        return; // User cancelled
      }
      await _finalizeAuthenticatedSession(session);
    } catch (e) {
      await _auth.signOut();
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = 'Google sign-in failed. Please check Google Play Services and try again.';
      });
    }
  }

  Future<void> _handleEmailPasswordSubmit() async {
    final name = _nameController.text.trim();
    final email = _emailController.text.trim();
    final password = _passwordController.text;

    if (_isSignUp && name.isEmpty) {
      setState(() => _error = 'Please enter your full name.');
      return;
    }
    if (!AuthSessionService.isValidEmail(email)) {
      setState(() => _error = 'Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setState(() => _error = 'Password must be at least 6 characters.');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
      _info = null;
    });

    try {
      final session = _isSignUp
          ? await _auth.registerWithFirebaseEmailPassword(
              name: name,
              email: email,
              password: password,
            )
          : await _auth.signInWithFirebaseEmailPassword(
              email: email,
              password: password,
            );
      await _finalizeAuthenticatedSession(session);
    } catch (e) {
      await _auth.signOut();
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = _isSignUp
            ? 'Could not create account. Please check your details and try again.'
            : 'Invalid email or password. Please try again.';
      });
    }
  }

  Future<void> _handleForgotPassword() async {
    final email = _emailController.text.trim();
    if (!AuthSessionService.isValidEmail(email)) {
      setState(() => _error = 'Enter your email address first to reset your password.');
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
      _info = null;
    });
    try {
      await _auth.sendPasswordResetEmail(email);
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _info = 'Password reset link sent to $email.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = 'Could not send password reset email. Please try again.';
      });
    }
  }

  Future<void> _handlePlaysoleSignIn() async {
    setState(() {
      _error = null;
      _info = null;
    });
    final uri = AuthSessionService.buildPlaysoleAuthUri();
    final launched = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!launched && mounted) {
      setState(() {
        _error = 'Could not open Playsole sign-in in your browser.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF1148EB), Color(0xFF0F45EB), Color(0xFF0C2BD7)],
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                      ),
                      borderRadius: BorderRadius.circular(24),
                      boxShadow: [
                        BoxShadow(
                          color: const Color(0xFF1148EB).withValues(alpha: 0.28),
                          blurRadius: 20,
                          offset: const Offset(0, 10),
                        ),
                      ],
                    ),
                    child: Column(
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Container(
                              width: 40,
                              height: 40,
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.18),
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: const Icon(LucideIcons.flame, size: 22, color: Colors.white),
                            ),
                            const SizedBox(width: 10),
                            const Text(
                              'lalao',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 26,
                                fontWeight: FontWeight.w900,
                                letterSpacing: 0.5,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Your community, closer than ever.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Connect with people around you, join rooms, and grow together.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white.withValues(alpha: 0.85),
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 22),
                  Text(
                    _isSignUp ? 'Create your Lalao account' : 'Welcome back to Lalao',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w900),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _isSignUp
                        ? 'Join your local community, discussions, and wallet.'
                        : 'Sign in to continue to your Lalao account.',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: AppTheme.textSecondaryLight, fontSize: 13),
                  ),
                  const SizedBox(height: 24),

                  // Native Continue with Google
                  OutlinedButton.icon(
                    onPressed: _submitting ? null : _handleGoogleSignIn,
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      side: BorderSide(color: Colors.grey.shade300),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    icon: const Icon(Icons.g_mobiledata, size: 26, color: Color(0xFF4285F4)),
                    label: const Text(
                      'Continue with Google',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                    ),
                  ),
                  const SizedBox(height: 10),

                  // Sign in with Playsole (external OAuth flow — no raw JWT input)
                  OutlinedButton.icon(
                    onPressed: _submitting ? null : _handlePlaysoleSignIn,
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      side: BorderSide(color: AppTheme.primaryBrand.withOpacity(0.4)),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    icon: const Icon(LucideIcons.sparkles, size: 18, color: AppTheme.primaryBrand),
                    label: const Text(
                      'Sign in with Playsole',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                        color: AppTheme.primaryBrand,
                      ),
                    ),
                  ),

                  const SizedBox(height: 20),
                  Row(
                    children: [
                      const Expanded(child: Divider()),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        child: Text(
                          'or with email',
                          style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
                        ),
                      ),
                      const Expanded(child: Divider()),
                    ],
                  ),
                  const SizedBox(height: 18),

                  if (_isSignUp) ...[
                    TextField(
                      controller: _nameController,
                      textCapitalization: TextCapitalization.words,
                      decoration: const InputDecoration(
                        labelText: 'Full Name',
                        prefixIcon: Icon(LucideIcons.user, size: 20),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],

                  TextField(
                    controller: _emailController,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(
                      labelText: 'Email Address',
                      prefixIcon: Icon(LucideIcons.mail, size: 20),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _passwordController,
                    obscureText: _obscurePassword,
                    decoration: InputDecoration(
                      labelText: 'Password',
                      prefixIcon: const Icon(LucideIcons.lock, size: 20),
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscurePassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                          size: 18,
                        ),
                        onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                      ),
                    ),
                  ),

                  if (!_isSignUp)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: _submitting ? null : _handleForgotPassword,
                        child: const Text('Forgot password?', style: TextStyle(fontSize: 12)),
                      ),
                    ),

                  if (_error != null) ...[
                    const SizedBox(height: 6),
                    Text(_error!, style: const TextStyle(color: AppTheme.errorColor, fontSize: 13)),
                  ],
                  if (_info != null) ...[
                    const SizedBox(height: 6),
                    Text(_info!, style: const TextStyle(color: AppTheme.primaryBrand, fontSize: 13)),
                  ],

                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: _submitting ? null : _handleEmailPasswordSubmit,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppTheme.primaryBrand,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    ),
                    child: _submitting
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : Text(
                            _isSignUp ? 'Create Account' : 'Sign In',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                          ),
                  ),

                  const SizedBox(height: 14),
                  Wrap(
                    alignment: WrapAlignment.center,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        _isSignUp ? 'Already have an account?' : "Don't have an account?",
                        style: const TextStyle(fontSize: 13),
                      ),
                      TextButton(
                        onPressed: _submitting
                            ? null
                            : () => setState(() {
                                  _isSignUp = !_isSignUp;
                                  _error = null;
                                  _info = null;
                                }),
                        child: Text(
                          _isSignUp ? 'Sign In' : 'Create Account',
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
