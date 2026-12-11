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

class BachsFundingStatus {
  final String reference;
  final String status;
  final bool confirmed;

  const BachsFundingStatus({
    required this.reference,
    required this.status,
    required this.confirmed,
  });

  factory BachsFundingStatus.fromJson(Map<String, dynamic> json) {
    final rawStatus = (json['status'] ?? 'pending').toString().toLowerCase();
    return BachsFundingStatus(
      reference: (json['reference'] ?? '').toString(),
      status: rawStatus,
      confirmed: rawStatus == 'success' || rawStatus == 'completed' || json['confirmed'] == true,
    );
  }
}

/// Safe BACHS wallet funding client for `com.lalao.app`.
/// Enforces server-side balance authority, duplicate-submission protection,
/// and never modifies wallet balance client-side.
class BachsPaymentService {
  static const int minFundingNgn = 100;
  static const int maxFundingNgn = 500000;

  final BackendService _backend;
  bool _inFlight = false;

  BachsPaymentService([BackendService? backend])
      : _backend = backend ?? BackendService();

  bool get isInFlight => _inFlight;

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
    if (_inFlight) {
      throw StateError('A wallet funding request is already in progress.');
    }

    _inFlight = true;
    try {
      final res = await _backend.invokeFunction('app-wallet', 'initializeFunding', {
        'amountNgn': amountNgn,
        'provider': 'bachs',
      });
      if (res is! Map<String, dynamic>) return null;
      final parsed = BachsFundingInitResult.fromJson(res);
      if (parsed.authorizationUrl.isEmpty || parsed.reference.isEmpty) return null;
      return parsed;
    } finally {
      _inFlight = false;
    }
  }

  Future<BachsFundingStatus?> verifyFundingStatus(String reference) async {
    final trimmed = reference.trim();
    if (trimmed.isEmpty) return null;
    final res = await _backend.invokeFunction('app-wallet', 'verifyFunding', {
      'reference': trimmed,
      'provider': 'bachs',
    });
    if (res is! Map<String, dynamic>) return null;
    return BachsFundingStatus.fromJson(res);
  }
}
