import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:lalao_mobile/services/auth_session_service.dart';
import 'package:lalao_mobile/services/backend_service.dart';

String _makeJwt(String sub, int expSeconds) {
  final header = base64Url.encode(utf8.encode(jsonEncode({'alg': 'RS256', 'typ': 'JWT'})));
  final payload = base64Url.encode(utf8.encode(jsonEncode({'sub': sub, 'exp': expSeconds})));
  return '$header.$payload.sig';
}

class _RecordingBackend implements BackendService {
  String? _token;
  final List<String> calls = [];

  @override
  String? get authToken => _token;

  @override
  Future<void> setAuthToken(String? token) async {
    _token = token;
  }

  @override
  Future<void> restoreSession() async {}

  @override
  Future<dynamic> invokeFunction(
    String functionName,
    String operation, [
    Map<String, dynamic> payload = const {},
  ]) async {
    calls.add('$functionName:$operation');
    return {'ok': true};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  test('switchAccount clears previous user cached FCM token before establishing new session', () async {
    SharedPreferences.setMockInitialValues({
      'lalao_registered_fcm_token': 'old_device_fcm_token',
    });
    final futureExp = DateTime.now().toUtc().add(const Duration(hours: 1)).millisecondsSinceEpoch ~/ 1000;
    final backend = _RecordingBackend();
    final auth = AuthSessionService(backend);

    await auth.establishSession(
      token: _makeJwt('user_1', futureExp),
      provider: LalaoAuthProvider.firebase,
    );

    final switched = await auth.switchAccount(
      token: _makeJwt('user_2', futureExp),
      provider: LalaoAuthProvider.playsole,
    );

    expect(switched, isNotNull);
    expect(switched!.provider, LalaoAuthProvider.playsole);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('lalao_registered_fcm_token'), isNull);
    expect(backend.calls, contains('app-social:deactivateWebPushSubscription'));
  });
}
