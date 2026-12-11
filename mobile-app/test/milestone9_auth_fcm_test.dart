import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:lalao_mobile/services/auth_session_service.dart';
import 'package:lalao_mobile/services/fcm_token_service.dart';

String _makeJwt(int expSeconds) {
  final header = base64Url.encode(utf8.encode(jsonEncode({'alg': 'RS256', 'typ': 'JWT'})));
  final payload = base64Url.encode(utf8.encode(jsonEncode({'sub': 'user_123', 'exp': expSeconds})));
  return '$header.$payload.sig';
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('AuthSessionService establishes, restores, and clears Playsole & Firebase sessions', () async {
    final futureExp = DateTime.now().toUtc().add(const Duration(hours: 1)).millisecondsSinceEpoch ~/ 1000;
    final token = _makeJwt(futureExp);
    final auth = AuthSessionService();

    final created = await auth.establishSession(
      token: token,
      provider: LalaoAuthProvider.playsole,
    );
    expect(created, isNotNull);
    expect(created!.provider, LalaoAuthProvider.playsole);
    expect(created.isExpired, isFalse);

    final restored = await auth.restoreSession();
    expect(restored, isNotNull);
    expect(restored!.token, token);
    expect(restored.provider, LalaoAuthProvider.playsole);

    await auth.signOut();
    final afterSignOut = await auth.restoreSession();
    expect(afterSignOut, isNull);
  });

  test('FcmTokenService parses foreground/background/terminated notification routes', () {
    expect(
      FcmTokenService.parseNotificationRoute({'type': 'post', 'postId': 'p_42'}).target,
      FcmRouteTarget.post,
    );
    expect(
      FcmTokenService.parseNotificationRoute({'conversationId': 'c_9'}).target,
      FcmRouteTarget.message,
    );
    expect(
      FcmTokenService.parseNotificationRoute({'type': 'bachs'}).target,
      FcmRouteTarget.wallet,
    );
    expect(
      FcmTokenService.parseNotificationRoute({'type': 'follow', 'userId': 'u_7'}).target,
      FcmRouteTarget.profile,
    );
    expect(
      FcmTokenService.parseNotificationRoute({}).target,
      FcmRouteTarget.notifications,
    );
  });
}
