import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart' as fb_auth;
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'backend_service.dart';
import 'fcm_token_service.dart';

enum LalaoAuthProvider { firebase, playsole }

class AuthSession {
  final String token;
  final LalaoAuthProvider provider;
  final DateTime? expiresAt;

  const AuthSession({
    required this.token,
    required this.provider,
    this.expiresAt,
  });

  bool get isExpired {
    if (expiresAt == null) return false;
    return DateTime.now().isAfter(expiresAt!.subtract(const Duration(seconds: 30)));
  }
}

/// Manages Firebase & Playsole authentication sessions for `com.lalao.app`.
/// Preserves issuer/audience enforcement on Supabase Edge Functions (never bypasses backend auth).
class AuthSessionService {
  static const _kProviderKey = 'lalao_auth_provider';
  final BackendService _backend;

  AuthSessionService([BackendService? backend])
      : _backend = backend ?? BackendService();

  /// Extracts JWT `exp` claim safely without verifying signature client-side
  /// (cryptographic verification is always enforced server-side by Supabase Edge Functions).
  static DateTime? parseJwtExpiry(String token) {
    final parts = token.split('.');
    if (parts.length != 3) return null;
    try {
      final normalized = base64Url.normalize(parts[1]);
      final decoded = utf8.decode(base64Url.decode(normalized));
      final payload = jsonDecode(decoded);
      if (payload is Map<String, dynamic> && payload['exp'] is num) {
        return DateTime.fromMillisecondsSinceEpoch(
          (payload['exp'] as num).toInt() * 1000,
          isUtc: true,
        );
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  Future<AuthSession?> establishSession({
    required String token,
    required LalaoAuthProvider provider,
  }) async {
    final trimmed = token.trim();
    if (trimmed.isEmpty) return null;
    final exp = parseJwtExpiry(trimmed);
    final session = AuthSession(token: trimmed, provider: provider, expiresAt: exp);
    if (session.isExpired) return null;

    await _backend.setAuthToken(trimmed);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kProviderKey, provider.name);
    return session;
  }

  Future<AuthSession?> restoreSession() async {
    await _backend.restoreSession();
    final token = _backend.authToken;
    if (token == null || token.isEmpty) {
      // Recover live Firebase session if SharedPreferences token was cleared or not yet cached.
      try {
        final fbUser = fb_auth.FirebaseAuth.instance.currentUser;
        if (fbUser != null) {
          final refreshed = await fbUser.getIdToken(true);
          if (refreshed != null && refreshed.isNotEmpty) {
            return establishSession(token: refreshed, provider: LalaoAuthProvider.firebase);
          }
        }
      } catch (_) {
        // Safe fallback in non-native test environments where Firebase isn't initialized.
      }
      return null;
    }
    final exp = parseJwtExpiry(token);
    final prefs = await SharedPreferences.getInstance();
    final rawProv = prefs.getString(_kProviderKey);
    final provider = rawProv == LalaoAuthProvider.playsole.name
        ? LalaoAuthProvider.playsole
        : LalaoAuthProvider.firebase;
    final session = AuthSession(token: token, provider: provider, expiresAt: exp);
    if (session.isExpired) {
      if (provider == LalaoAuthProvider.firebase) {
        try {
          final refreshed = await fb_auth.FirebaseAuth.instance.currentUser?.getIdToken(true);
          if (refreshed != null && refreshed.isNotEmpty) {
            return establishSession(token: refreshed, provider: LalaoAuthProvider.firebase);
          }
        } catch (_) {
          // Fall through to clean sign-out when native Firebase is unavailable or revoked.
        }
      }
      await signOut();
      return null;
    }
    return session;
  }

  static bool isValidEmail(String email) {
    final trimmed = email.trim();
    return RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(trimmed);
  }

  static bool isValidOtp(String otp) {
    return RegExp(r'^\d{6}$').hasMatch(otp.trim());
  }

  Future<AuthSession?> switchAccount({
    required String token,
    required LalaoAuthProvider provider,
    String? previousFcmToken,
  }) async {
    final trimmed = token.trim();
    if (trimmed.isEmpty) return null;
    final exp = parseJwtExpiry(trimmed);
    final candidate = AuthSession(token: trimmed, provider: provider, expiresAt: exp);
    if (candidate.isExpired) return null;

    await FcmTokenService(_backend).unregisterOnLogout();
    await signOut(fcmToken: previousFcmToken);
    return establishSession(token: trimmed, provider: provider);
  }

  static Uri buildPlaysoleAuthUri() {
    return Uri.parse('https://www.lalao.website/login?provider=playsole&source=android');
  }

  Future<AuthSession?> signInWithGoogle() async {
    final googleSignIn = GoogleSignIn(scopes: const ['email', 'profile']);
    final account = await googleSignIn.signIn();
    if (account == null) {
      return null; // User cancelled Google Sign-In
    }
    final googleAuth = await account.authentication;
    final credential = fb_auth.GoogleAuthProvider.credential(
      accessToken: googleAuth.accessToken,
      idToken: googleAuth.idToken,
    );
    final userCred = await fb_auth.FirebaseAuth.instance.signInWithCredential(credential);
    final idToken = await userCred.user?.getIdToken(true);
    if (idToken == null || idToken.isEmpty) return null;
    return establishSession(token: idToken, provider: LalaoAuthProvider.firebase);
  }

  Future<AuthSession?> registerWithFirebaseEmailPassword({
    required String name,
    required String email,
    required String password,
  }) async {
    final cred = await fb_auth.FirebaseAuth.instance.createUserWithEmailAndPassword(
      email: email.trim(),
      password: password,
    );
    if (name.trim().isNotEmpty) {
      await cred.user?.updateDisplayName(name.trim());
    }
    final idToken = await cred.user?.getIdToken(true);
    if (idToken == null || idToken.isEmpty) return null;
    return establishSession(token: idToken, provider: LalaoAuthProvider.firebase);
  }

  Future<void> sendPasswordResetEmail(String email) async {
    await fb_auth.FirebaseAuth.instance.sendPasswordResetEmail(email: email.trim());
  }

  Future<AuthSession?> signInWithFirebaseEmailPassword({
    required String email,
    required String password,
  }) async {
    final cred = await fb_auth.FirebaseAuth.instance.signInWithEmailAndPassword(
      email: email.trim(),
      password: password,
    );
    final idToken = await cred.user?.getIdToken(true);
    if (idToken == null || idToken.isEmpty) return null;
    return establishSession(token: idToken, provider: LalaoAuthProvider.firebase);
  }

  Future<void> signOut({String? fcmToken}) async {
    if (fcmToken != null && fcmToken.isNotEmpty) {
      await _backend.invokeFunction('app-social', 'unregisterFcmToken', {
        'token': fcmToken,
      });
    }
    try {
      await fb_auth.FirebaseAuth.instance.signOut();
    } catch (_) {
      // Safe no-op when Firebase is not initialized (e.g. unit tests or Playsole-only sessions).
    }
    try {
      await GoogleSignIn().signOut();
    } catch (_) {
      // Safe no-op in non-native test environments.
    }
    await _backend.setAuthToken(null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_kProviderKey);
  }
}
