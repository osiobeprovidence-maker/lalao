import 'package:shared_preferences/shared_preferences.dart';
import 'backend_service.dart';

/// Manages Android FCM device token registration, refresh deduplication,
/// and logout invalidation against Lalao's Supabase `app-social` backend.
class FcmTokenService {
  static const _kRegisteredTokenKey = 'lalao_registered_fcm_token';
  final BackendService _backend;

  FcmTokenService([BackendService? backend])
      : _backend = backend ?? BackendService();

  Future<bool> registerDeviceToken(String fcmToken) async {
    final trimmed = fcmToken.trim();
    if (trimmed.isEmpty) return false;

    final prefs = await SharedPreferences.getInstance();
    final previous = prefs.getString(_kRegisteredTokenKey);
    if (previous == trimmed) {
      return true; // Already registered; avoid redundant backend call
    }

    final res = await _backend.invokeFunction('app-social', 'registerFcmToken', {
      'token': trimmed,
      'platform': 'android',
      'appId': 'com.lalao.app',
    });

    if (res != null) {
      await prefs.setString(_kRegisteredTokenKey, trimmed);
      return true;
    }
    return false;
  }

  Future<void> unregisterOnLogout() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_kRegisteredTokenKey);
    if (saved != null && saved.isNotEmpty) {
      await _backend.invokeFunction('app-social', 'deactivateWebPushSubscription', {
        'token': saved,
      });
      await prefs.remove(_kRegisteredTokenKey);
    }
  }
}
