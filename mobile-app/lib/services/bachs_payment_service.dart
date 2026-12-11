import 'backend_service.dart';

class BachsFundingInitResult {
  final String authorizationUrl;
  final String reference;

  const BachsFundingInitResult({
    required this.authorizationUrl,
    required this.reference,
  });

  factory BachsFundingInitResult.fromJson(Map<String, dynamic> json) {
    return BachsFundingInitResult(
      authorizationUrl: (json['authorizationUrl'] ?? json['checkoutUrl'] ?? '').toString(),
      reference: (json['reference'] ?? '').toString(),
    );
  }
}

/// Safe BACHS wallet funding client for `com.lalao.app`.
/// Enforces server-side balance authority and never modifies wallet balance client-side.
class BachsPaymentService {
  static const int minFundingNgn = 100;
  static const int maxFundingNgn = 500000;

  final BackendService _backend;

  BachsPaymentService([BackendService? backend])
      : _backend = backend ?? BackendService();

  static String? validateAmountNgn(int amountNgn) {
    if (amountNgn < minFundingNgn) {
      return 'Minimum wallet funding amount is ₦$minFundingNgn.';
    }
    if (amountNgn > maxFundingNgn) {
      return 'Maximum wallet funding amount is ₦$maxFundingNgn.';
    }
    return null;
  }

  Future<BachsFundingInitResult?> initializeFunding(int amountNgn) async {
    final err = validateAmountNgn(amountNgn);
    if (err != null) throw ArgumentError(err);

    final res = await _backend.invokeFunction('app-wallet', 'initializeFunding', {
      'amountNgn': amountNgn,
      'provider': 'bachs',
    });
    if (res is! Map<String, dynamic>) return null;
    final parsed = BachsFundingInitResult.fromJson(res);
    if (parsed.authorizationUrl.isEmpty || parsed.reference.isEmpty) return null;
    return parsed;
  }
}
