import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:lalao_mobile/services/bachs_payment_service.dart';
import 'package:lalao_mobile/services/backend_service.dart';

class _SlowFakeBackend implements BackendService {
  final Completer<dynamic> completer = Completer<dynamic>();

  @override
  Future<dynamic> invokeFunction(
    String functionName,
    String operation, [
    Map<String, dynamic> payload = const {},
  ]) {
    if (operation == 'initializeFunding') {
      return completer.future;
    }
    if (operation == 'verifyFunding') {
      return Future.value({
        'reference': payload['reference'],
        'status': 'success',
        'confirmed': true,
      });
    }
    return Future.value(null);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  test('BachsPaymentService blocks duplicate concurrent funding initializations', () async {
    final backend = _SlowFakeBackend();
    final service = BachsPaymentService(backend);

    final firstFuture = service.initializeFunding(5000);
    expect(service.isInFlight, isTrue);
    expect(
      () => service.initializeFunding(5000),
      throwsA(isA<StateError>()),
    );

    backend.completer.complete({
      'authorizationUrl': 'https://checkout.bachs.test/tx_1',
      'reference': 'bachs_ref_001',
    });
    final res = await firstFuture;
    expect(res?.reference, 'bachs_ref_001');
    expect(service.isInFlight, isFalse);

    final status = await service.verifyFundingStatus('bachs_ref_001');
    expect(status?.confirmed, isTrue);
    expect(status?.status, 'success');
  });
}
