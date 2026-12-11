import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'backend_service.dart';

enum FcmRouteTarget { post, message, wallet, profile, notifications }

class FcmNotificationRoute {
  final FcmRouteTarget target;
  final String? entityId;

  const FcmNotificationRoute({required this.target, this.entityId});
}

/// Manages Android FCM device token registration, refresh deduplication,
/// notification-tap routing, and logout invalidation against Lalao's Supabase `app-social` backend.
class FcmTokenService {
  static const _kRegisteredTokenKey = 'lalao_registered_fcm_token';
  final BackendService _backend;

  FcmTokenService([BackendService? backend])
      : _backend = backend ?? BackendService();

  /// Parses foreground, background, or terminated-state FCM data payloads
  /// into a typed in-app navigation destination.
  static FcmNotificationRoute parseNotificationRoute(Map<String, dynamic> data) {
    final type = (data['type'] ?? data['route'] ?? '').toString().toLowerCase().trim();
    final postId = (data['postId'] ?? data['post_id'] ?? '').toString().trim();
    final conversationId = (data['conversationId'] ?? data['conversation_id'] ?? '').toString().trim();
    final userId = (data['userId'] ?? data['user_id'] ?? '').toString().trim();

    if (postId.isNotEmpty || type == 'post' || type == 'comment' || type == 'like') {
      return FcmNotificationRoute(
        target: FcmRouteTarget.post,
        entityId: postId.isNotEmpty ? postId : null,
      );
    }
    if (conversationId.isNotEmpty || type == 'message' || type == 'chat') {
      return FcmNotificationRoute(
        target: FcmRouteTarget.message,
        entityId: conversationId.isNotEmpty ? conversationId : null,
      );
    }
    if (type == 'wallet' || type == 'payment' || type == 'bachs') {
      return const FcmNotificationRoute(target: FcmRouteTarget.wallet);
    }
    if (userId.isNotEmpty || type == 'follow' || type == 'profile') {
      return FcmNotificationRoute(
        target: FcmRouteTarget.profile,
        entityId: userId.isNotEmpty ? userId : null,
      );
    }
    return const FcmNotificationRoute(target: FcmRouteTarget.notifications);
  }

  Future<bool> registerDeviceToken(String fcmToken) async {
    final trimmed = fcmToken.trim();
    if (trimmed.isEmpty) return false;

    final prefs = await SharedPreferences.getInstance();
    final previous = prefs.getString(_kRegisteredTokenKey);
    if (previous == trimmed) {
      return true; // Already registered; avoid duplicate registration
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

  Future<void> initializeMessaging({
    void Function(FcmNotificationRoute route)? onNotificationTap,
    void Function(RemoteMessage message, FcmNotificationRoute route)? onForegroundMessage,
  }) async {
    try {
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );

      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await registerDeviceToken(token);
      }

      messaging.onTokenRefresh.listen((newToken) {
        handleTokenRefresh(newToken);
      });

      FirebaseMessaging.onMessage.listen((message) {
        if (onForegroundMessage != null) {
          onForegroundMessage(message, parseNotificationRoute(message.data));
        }
      });

      final initialMessage = await messaging.getInitialMessage();
      if (initialMessage != null && onNotificationTap != null) {
        onNotificationTap(parseNotificationRoute(initialMessage.data));
      }

      FirebaseMessaging.onMessageOpenedApp.listen((message) {
        if (onNotificationTap != null) {
          onNotificationTap(parseNotificationRoute(message.data));
        }
      });
    } catch (_) {
      // Safe no-op in non-native test environments.
    }
  }

  Future<bool> handleTokenRefresh(String newToken) => registerDeviceToken(newToken);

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
