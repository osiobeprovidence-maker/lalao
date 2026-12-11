import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:lalao_mobile/services/auth_session_service.dart';
import 'package:lalao_mobile/services/bachs_payment_service.dart';
import 'package:lalao_mobile/services/media_upload_service.dart';

String _makeJwtWithExp(int expSeconds) {
  final header = base64Url.encode(utf8.encode(jsonEncode({'alg': 'RS256'})));
  final payload = base64Url.encode(utf8.encode(jsonEncode({'exp': expSeconds})));
  return '$header.$payload.sig';
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('AuthSessionService parses JWT expiry and rejects expired tokens', () async {
    final svc = AuthSessionService();
    final pastExp = (DateTime.now().millisecondsSinceEpoch ~/ 1000) - 3600;
    final futureExp = (DateTime.now().millisecondsSinceEpoch ~/ 1000) + 3600;

    final expired = await svc.establishSession(
      token: _makeJwtWithExp(pastExp),
      provider: LalaoAuthProvider.firebase,
    );
    expect(expired, isNull);

    final valid = await svc.establishSession(
      token: _makeJwtWithExp(futureExp),
      provider: LalaoAuthProvider.playsole,
    );
    expect(valid, isNotNull);
    expect(valid!.provider, LalaoAuthProvider.playsole);
    expect(valid.isExpired, isFalse);

    final restored = await svc.restoreSession();
    expect(restored, isNotNull);
    expect(restored!.provider, LalaoAuthProvider.playsole);
  });

  test('MediaUploadService validates image and video extensions and size limits', () {
    expect(MediaUploadService.validateImageFile('photo.jpg', 1024), isNull);
    expect(MediaUploadService.validateImageFile('virus.exe', 1024), isNotNull);
    expect(MediaUploadService.validateImageFile('huge.png', 20 * 1024 * 1024), isNotNull);

    expect(MediaUploadService.validateVideoFile('clip.mp4', 5 * 1024 * 1024), isNull);
    expect(MediaUploadService.validateVideoFile('doc.pdf', 1024), isNotNull);
  });

  test('BachsPaymentService enforces ₦100..₦500,000 bounds and parses init payload', () {
    expect(BachsPaymentService.validateAmountNgn(50), isNotNull);
    expect(BachsPaymentService.validateAmountNgn(100), isNull);
    expect(BachsPaymentService.validateAmountNgn(500000), isNull);
    expect(BachsPaymentService.validateAmountNgn(600000), isNotNull);

    final parsed = BachsFundingInitResult.fromJson({
      'authorizationUrl': 'https://checkout.bachs.ng/pay/ref_123',
      'reference': 'ref_123',
    });
    expect(parsed.authorizationUrl, 'https://checkout.bachs.ng/pay/ref_123');
    expect(parsed.reference, 'ref_123');
  });
}
