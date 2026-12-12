import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:lalao_mobile/main.dart';
import 'package:lalao_mobile/screens/auth/login_screen.dart';
import 'package:lalao_mobile/services/auth_session_service.dart';

String _makeJwt(String sub, int expSeconds) {
  final header = base64Url.encode(utf8.encode(jsonEncode({'alg': 'RS256', 'typ': 'JWT'})));
  final payload = base64Url.encode(utf8.encode(jsonEncode({'sub': sub, 'exp': expSeconds})));
  return '$header.$payload.sig';
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets('LalaoApp routes unauthenticated cold start to LoginScreen (no bypass)', (tester) async {
    await tester.pumpWidget(const LalaoApp(isAuthenticated: false));
    await tester.pump();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(find.text('Welcome back to Lalao'), findsOneWidget);
  });

  test('AuthSessionService.switchAccount cleanly replaces provider & token and rejects expired tokens', () async {
    final futureExp = DateTime.now().toUtc().add(const Duration(hours: 1)).millisecondsSinceEpoch ~/ 1000;
    final pastExp = DateTime.now().toUtc().subtract(const Duration(minutes: 5)).millisecondsSinceEpoch ~/ 1000;

    final auth = AuthSessionService();
    final t1 = _makeJwt('user_a', futureExp);
    final t2 = _makeJwt('user_b', futureExp);
    final expired = _makeJwt('user_c', pastExp);

    await auth.establishSession(token: t1, provider: LalaoAuthProvider.firebase);
    final rejected = await auth.switchAccount(token: expired, provider: LalaoAuthProvider.playsole);
    expect(rejected, isNull);

    final switched = await auth.switchAccount(token: t2, provider: LalaoAuthProvider.playsole);
    expect(switched, isNotNull);
    expect(switched!.token, t2);
    expect(switched.provider, LalaoAuthProvider.playsole);

    final restored = await auth.restoreSession();
    expect(restored?.token, t2);
    expect(restored?.provider, LalaoAuthProvider.playsole);
  });

  test('AuthSessionService validates email and 6-digit OTP formats', () {
    expect(AuthSessionService.isValidEmail('user@lalao.website'), isTrue);
    expect(AuthSessionService.isValidEmail('not-an-email'), isFalse);
    expect(AuthSessionService.isValidOtp('123456'), isTrue);
    expect(AuthSessionService.isValidOtp('12345'), isFalse);
    expect(AuthSessionService.isValidOtp('abcdef'), isFalse);
  });
}
