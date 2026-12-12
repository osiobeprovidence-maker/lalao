/// Shared 40-word feed post preview utility for Lalao Mobile (`com.lalao.app`).
/// Mirrors `src/utils/postPreview.ts` on the web platform.
const int kFeedPreviewWordLimit = 40;

class PostPreview {
  final String previewText;
  final bool isTruncated;
  final int totalWords;

  const PostPreview({
    required this.previewText,
    required this.isTruncated,
    required this.totalWords,
  });
}

int countPostWords(String text) {
  final cleaned = text.replaceAll(RegExp(r'<[^>]*>'), ' ').trim();
  if (cleaned.isEmpty) return 0;
  return cleaned.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).length;
}

PostPreview buildPostPreview(
  String text, {
  int limit = kFeedPreviewWordLimit,
}) {
  final raw = text.trim();
  final total = countPostWords(raw);
  if (raw.isEmpty || total <= limit) {
    return PostPreview(previewText: raw, isTruncated: false, totalWords: total);
  }
  final words = raw.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  final truncated = words.take(limit).join(' ').replaceAll(RegExp(r'[.,;:!?\s]+$'), '');
  return PostPreview(
    previewText: '$truncated…',
    isTruncated: true,
    totalWords: total,
  );
}
