import 'dart:convert';
import 'dart:typed_data';
import 'package:http/http.dart' as http;
import 'backend_service.dart';

class UploadedImageResult {
  final String secureUrl;
  final String publicId;
  final int? width;
  final int? height;

  const UploadedImageResult({
    required this.secureUrl,
    required this.publicId,
    this.width,
    this.height,
  });
}

class UploadedVideoResult {
  final String publicUrl;
  final String objectKey;

  const UploadedVideoResult({
    required this.publicUrl,
    required this.objectKey,
  });
}

/// Authenticated native media upload service for `com.lalao.app`.
/// - Images -> Cloudinary signed upload (signature minted by `app-user`).
/// - Videos -> Cloudflare R2 presigned PUT (URL minted by `app-user`).
/// Zero API secrets or R2 private keys are stored in the Flutter app.
class MediaUploadService {
  static const int maxImageBytes = 10 * 1024 * 1024; // 10 MB
  static const int maxVideoBytes = 100 * 1024 * 1024; // 100 MB
  static const Set<String> allowedImageExts = {'jpg', 'jpeg', 'png', 'webp', 'gif'};
  static const Set<String> allowedVideoExts = {'mp4', 'mov', 'webm'};

  final BackendService _backend;

  MediaUploadService([BackendService? backend])
      : _backend = backend ?? BackendService();

  static String? validateImageFile(String fileName, int byteLength) {
    final ext = fileName.split('.').last.toLowerCase();
    if (!allowedImageExts.contains(ext)) {
      return 'Unsupported image format (.$ext).';
    }
    if (byteLength <= 0 || byteLength > maxImageBytes) {
      return 'Image must be between 1 byte and 10 MB.';
    }
    return null;
  }

  static String? validateVideoFile(String fileName, int byteLength) {
    final ext = fileName.split('.').last.toLowerCase();
    if (!allowedVideoExts.contains(ext)) {
      return 'Unsupported video format (.$ext).';
    }
    if (byteLength <= 0 || byteLength > maxVideoBytes) {
      return 'Video must be between 1 byte and 100 MB.';
    }
    return null;
  }

  Future<UploadedImageResult?> uploadPostImage({
    required String fileName,
    required Uint8List bytes,
    String folder = 'posts',
    void Function(double progress)? onProgress,
  }) async {
    final validationError = validateImageFile(fileName, bytes.length);
    if (validationError != null) {
      throw ArgumentError(validationError);
    }
    onProgress?.call(0.05);

    final sigRes = await _backend.invokeFunction(
      'app-user',
      'generateCloudinarySignature',
      {'folder': folder},
    );
    if (sigRes is! Map<String, dynamic>) return null;
    onProgress?.call(0.25);

    final cloudName = (sigRes['cloudName'] ?? '').toString();
    final apiKey = (sigRes['apiKey'] ?? '').toString();
    final signature = (sigRes['signature'] ?? '').toString();
    final timestamp = (sigRes['timestamp'] ?? '').toString();
    if (cloudName.isEmpty || apiKey.isEmpty || signature.isEmpty) return null;

    final uri = Uri.parse('https://api.cloudinary.com/v1_1/$cloudName/image/upload');
    final request = http.MultipartRequest('POST', uri)
      ..fields['api_key'] = apiKey
      ..fields['timestamp'] = timestamp
      ..fields['signature'] = signature
      ..fields['folder'] = folder
      ..files.add(http.MultipartFile.fromBytes('file', bytes, filename: fileName));

    final streamed = await request.send();
    final response = await http.Response.fromStream(streamed);
    if (response.statusCode < 200 || response.statusCode >= 300) return null;

    final decoded = jsonDecode(response.body);
    if (decoded is! Map<String, dynamic>) return null;
    final secureUrl = (decoded['secure_url'] ?? '').toString();
    final publicId = (decoded['public_id'] ?? '').toString();
    if (secureUrl.isEmpty) return null;
    onProgress?.call(1.0);

    return UploadedImageResult(
      secureUrl: secureUrl,
      publicId: publicId,
      width: decoded['width'] is num ? (decoded['width'] as num).toInt() : null,
      height: decoded['height'] is num ? (decoded['height'] as num).toInt() : null,
    );
  }

  Future<UploadedVideoResult?> uploadPostVideoToR2({
    required String fileName,
    required Uint8List bytes,
    String contentType = 'video/mp4',
    void Function(double progress)? onProgress,
  }) async {
    final validationError = validateVideoFile(fileName, bytes.length);
    if (validationError != null) {
      throw ArgumentError(validationError);
    }
    onProgress?.call(0.05);

    final uploadInit = await _backend.invokeFunction('app-user', 'createR2VideoUpload', {
      'fileName': fileName,
      'contentType': contentType,
      'fileSize': bytes.length,
    });
    if (uploadInit is! Map<String, dynamic>) return null;
    onProgress?.call(0.25);

    final uploadUrl = (uploadInit['uploadUrl'] ?? '').toString();
    final publicUrl = (uploadInit['publicUrl'] ?? '').toString();
    final objectKey = (uploadInit['objectKey'] ?? '').toString();
    if (uploadUrl.isEmpty || publicUrl.isEmpty) return null;

    final putRes = await http.put(
      Uri.parse(uploadUrl),
      headers: {'Content-Type': contentType},
      body: bytes,
    );
    if (putRes.statusCode < 200 || putRes.statusCode >= 300) return null;
    onProgress?.call(1.0);

    return UploadedVideoResult(publicUrl: publicUrl, objectKey: objectKey);
  }
}
