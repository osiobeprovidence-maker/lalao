import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSearchableKeywords, scoreSearchMatch } from '../utils/keywordExtractor.ts';

test('extractSearchableKeywords extracts meaningful multi-word phrases and ignores stop words', () => {
  const text = 'Why are African social media platforms struggling to compete globally in technology and startups?';
  const keywords = extractSearchableKeywords(text, 3);
  assert.ok(keywords.length >= 1 && keywords.length <= 3);
  assert.ok(
    keywords.some((k) => k.toLowerCase().includes('african social media') || k.toLowerCase().includes('social media')),
    `Expected African social media phrase, got: ${JSON.stringify(keywords)}`,
  );
  for (const kw of keywords) {
    assert.notEqual(kw.toLowerCase(), 'the');
    assert.notEqual(kw.toLowerCase(), 'and');
    assert.notEqual(kw.toLowerCase(), 'why');
    assert.notEqual(kw.toLowerCase(), 'are');
  }
});

test('extractSearchableKeywords returns empty array for very short or empty text', () => {
  assert.deepEqual(extractSearchableKeywords(''), []);
  assert.deepEqual(extractSearchableKeywords('hi there'), []);
});

test('scoreSearchMatch prioritizes keyword/title relevance over raw engagement', () => {
  const relevantPost = scoreSearchMatch('Nigerian music', {
    title: 'The rise of Nigerian music globally',
    text: 'Afrobeats artists are selling out arenas.',
    engagement: 5,
  });
  const irrelevantPopularPost = scoreSearchMatch('Nigerian music', {
    title: 'Weekend football match',
    text: 'Great game today.',
    engagement: 10000,
  });

  assert.ok(relevantPost > 0);
  assert.equal(irrelevantPopularPost, 0);
});
