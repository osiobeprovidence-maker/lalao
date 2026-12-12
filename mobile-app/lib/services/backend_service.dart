import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Production Supabase Edge Function client for Lalao Mobile (`com.lalao.app`).
/// Replaces the legacy Convex client and speaks directly to Lalao's deployed
/// Supabase Edge Functions (`app-user`, `app-social`, `app-search`, `app-wallet`).
class BackendService {
  static final BackendService _instance = BackendService._internal();
  factory BackendService() => _instance;
  BackendService._internal();

  static const String _tokenStorageKey = 'lalao_auth_token';

  final String supabaseUrl = const String.fromEnvironment(
    'SUPABASE_URL',
    defaultValue: 'https://cibolblxaayqmpxdfvnw.supabase.co',
  );

  final String supabaseAnonKey = const String.fromEnvironment(
    'SUPABASE_ANON_KEY',
    defaultValue: '',
  );

  String? authToken;

  bool get isConfigured => supabaseUrl.isNotEmpty;

  Future<void> restoreSession() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_tokenStorageKey);
      if (saved != null && saved.isNotEmpty) {
        authToken = saved;
      }
    } catch (e) {
      debugPrint('[BackendService] restoreSession error: $e');
    }
  }

  Future<void> setAuthToken(String? token) async {
    authToken = token;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (token == null || token.isEmpty) {
        await prefs.remove(_tokenStorageKey);
      } else {
        await prefs.setString(_tokenStorageKey, token);
      }
    } catch (e) {
      debugPrint('[BackendService] setAuthToken error: $e');
    }
  }

  /// Invokes a Supabase Edge Function using Lalao's standard `{ operation, payload }` contract.
  Future<dynamic> invokeFunction(
    String functionName,
    String operation, [
    Map<String, dynamic> payload = const {},
  ]) async {
    if (!isConfigured) return null;
    final uri = Uri.parse('$supabaseUrl/functions/v1/$functionName');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (supabaseAnonKey.isNotEmpty) 'apikey': supabaseAnonKey,
      if (authToken != null && authToken!.isNotEmpty)
        'Authorization': 'Bearer $authToken',
    };

    try {
      final response = await http
          .post(
            uri,
            headers: headers,
            body: jsonEncode({
              'operation': operation,
              'payload': payload,
            }),
          )
          .timeout(const Duration(seconds: 12));

      if (response.statusCode >= 200 && response.statusCode < 300) {
        if (response.body.isEmpty) return null;
        return jsonDecode(response.body);
      }
      debugPrint(
        '[BackendService] $functionName/$operation failed (${response.statusCode})',
      );
      return null;
    } catch (e) {
      debugPrint('[BackendService] $functionName/$operation error: $e');
      return null;
    }
  }

  // ── Core Social Operations (`app-social`) ───────────────────────────────────

  Future<List<dynamic>> listFeedPosts({
    String feedTab = 'for_you',
    double? latitude,
    double? longitude,
    int? radiusKm,
  }) async {
    final res = await invokeFunction('app-social', 'listFeedPosts', {
      'feedTab': feedTab,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (radiusKm != null) 'radiusKm': radiusKm,
    });
    return res is List ? res : const [];
  }

  Future<Map<String, dynamic>?> createPost({
    required String text,
    String? mediaUrl,
    String? mediaType,
    List<String>? contentTopics,
    String audience = 'everyone',
    String replyPermission = 'everyone',
    double? latitude,
    double? longitude,
    String? location,
  }) async {
    final res = await invokeFunction('app-social', 'createPost', {
      'text': text,
      if (mediaUrl != null) 'mediaUrl': mediaUrl,
      if (mediaType != null) 'mediaType': mediaType,
      if (contentTopics != null && contentTopics.isNotEmpty)
        'contentTopics': contentTopics,
      'audience': audience,
      'replyPermission': replyPermission,
      if (latitude != null) 'latitude': latitude,
      if (longitude != null) 'longitude': longitude,
      if (location != null) 'location': location,
    });
    return res is Map<String, dynamic> ? res : null;
  }

  Future<Map<String, dynamic>?> toggleVotePost(String postId) async {
    final res = await invokeFunction('app-social', 'toggleLikePost', {
      'postId': postId,
    });
    return res is Map<String, dynamic> ? res : null;
  }

  Future<List<dynamic>> listActiveTopics() async {
    final res = await invokeFunction('app-social', 'listActiveTopics', const {});
    return res is List ? res : const [];
  }

  Future<Map<String, dynamic>?> addCustomTopic(String displayName) async {
    final res = await invokeFunction('app-social', 'addCustomTopic', {
      'displayName': displayName,
    });
    return res is Map<String, dynamic> ? res : null;
  }

  // ── Universal Search (`app-search`) ─────────────────────────────────────────

  Future<Map<String, dynamic>?> globalSearch(String query) async {
    final res = await invokeFunction('app-search', 'globalSearch', {
      'query': query,
      'filter': 'all',
    });
    return res is Map<String, dynamic> ? res : null;
  }

  // ── User & Wallet (`app-user`, `app-wallet`) ────────────────────────────────

  Future<Map<String, dynamic>?> getCurrentUser() async {
    final res = await invokeFunction('app-user', 'getCurrentUser', const {});
    return res is Map<String, dynamic> ? res : null;
  }

  Future<Map<String, dynamic>?> getWallet() async {
    final res = await invokeFunction('app-wallet', 'getWallet', const {});
    return res is Map<String, dynamic> ? res : null;
  }

  Future<Map<String, dynamic>?> getCustomerServiceSettings() async {
    final res = await invokeFunction(
      'app-wallet',
      'getCustomerServiceSettings',
      const {},
    );
    return res is Map<String, dynamic> ? res : null;
  }

  // ── Supabase Operation Router (replaces legacy Convex query/mutation/action) ─

  String _resolveEdgeFunction(String modulePrefix) {
    switch (modulePrefix.toLowerCase()) {
      case 'wallet':
      case 'payments':
      case 'clubkonnect':
      case 'bachs':
        return 'app-wallet';
      case 'search':
      case 'discover':
        return 'app-search';
      case 'users':
      case 'auth':
      case 'mux':
        return 'app-user';
      default:
        return 'app-social';
    }
  }

  Future<Map<String, dynamic>?> _routeLegacyCall(
    String functionPath,
    Map<String, dynamic> args,
  ) async {
    final parts = functionPath.split(':');
    final modulePrefix = parts.length > 1 ? parts.first : 'social';
    final operation = parts.length > 1 ? parts.last : functionPath;
    final fn = _resolveEdgeFunction(modulePrefix);
    final res = await invokeFunction(fn, operation, args);
    if (res is Map<String, dynamic>) return res;
    if (res != null) return {'data': res};
    return null;
  }

  Future<Map<String, dynamic>?> query(
    String functionPath, [
    Map<String, dynamic> args = const {},
  ]) =>
      _routeLegacyCall(functionPath, args);

  Future<Map<String, dynamic>?> mutation(
    String functionPath, [
    Map<String, dynamic> args = const {},
  ]) =>
      _routeLegacyCall(functionPath, args);

  Future<Map<String, dynamic>?> action(
    String functionPath, [
    Map<String, dynamic> args = const {},
  ]) =>
      _routeLegacyCall(functionPath, args);
}
