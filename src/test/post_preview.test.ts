import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEED_PREVIEW_WORD_LIMIT,
  countWords,
  buildPostPreview,
  splitTopicPostText,
} from '../utils/postPreview.ts';

test('countWords strips HTML tags and counts words accurately', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('   '), 0);
  assert.equal(countWords('<p>Hello <strong>world</strong> &nbsp; from Lalao</p>'), 4);
});

test('buildPostPreview keeps short posts (<= 40 words) fully visible without truncation', () => {
  const shortText = 'This is a short post with just ten words total.';
  const res = buildPostPreview(shortText);
  assert.equal(res.isTruncated, false);
  assert.equal(res.totalWords, 10);
  assert.equal(res.previewText, shortText);
});

test('buildPostPreview truncates long posts to FEED_PREVIEW_WORD_LIMIT with ellipsis and total word count', () => {
  const words = Array.from({ length: 65 }, (_, i) => `word${i + 1}`);
  const longText = `${words.slice(0, 25).join(' ')}\n\n${words.slice(25).join(' ')}`;
  const res = buildPostPreview(longText);
  assert.equal(FEED_PREVIEW_WORD_LIMIT, 40);
  assert.equal(res.isTruncated, true);
  assert.equal(res.totalWords, 65);
  assert.ok(res.previewText.endsWith('…'));
  assert.equal(countWords(res.previewText.replace(/…$/, '')), 40);
  assert.ok(res.previewText.includes('\n\n'), 'preserves paragraph break');
});

test('splitTopicPostText separates bold title and discussion body cleanly', () => {
  const res = splitTopicPostText('Why do local communities thrive?\n\nBecause trust matters.\n\nSecond paragraph.');
  assert.equal(res.title, 'Why do local communities thrive?');
  assert.equal(res.body, 'Because trust matters.\n\nSecond paragraph.');
});
