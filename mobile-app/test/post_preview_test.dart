import 'package:flutter_test/flutter_test.dart';
import 'package:lalao_mobile/utils/post_preview.dart';

void main() {
  test('short posts remain untruncated', () {
    final res = buildPostPreview('Hello Lalao community from Lagos!');
    expect(res.isTruncated, isFalse);
    expect(res.totalWords, 5);
    expect(res.previewText, 'Hello Lalao community from Lagos!');
  });

  test('long posts truncate cleanly to 40 words with ellipsis', () {
    final text = List.generate(60, (i) => 'word${i + 1}').join(' ');
    final res = buildPostPreview(text);
    expect(res.isTruncated, isTrue);
    expect(res.totalWords, 60);
    expect(res.previewText.endsWith('…'), isTrue);
    expect(countPostWords(res.previewText.replaceAll('…', '')), 40);
  });
}
