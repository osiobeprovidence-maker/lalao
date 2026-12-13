import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeEligibleSearchablePhrases,
  segmentTextWithSearchablePhrases,
  countVisibleReplies,
} from '../keywordExtractor';

test('1 & 3. Meaningful multi-word title (Breaking Bad) becomes searchable and highlights ONLY Breaking Bad', () => {
  const eligible = computeEligibleSearchablePhrases([
    { text: 'Breaking Bad or Game of Thrones?', authorId: 'u1' },
    { text: 'Which one is Breaking Bad?', authorId: 'u2' },
  ]);

  assert.ok(eligible.includes('Breaking Bad'));
  assert.ok(eligible.includes('Game of Thrones'));

  const segments = segmentTextWithSearchablePhrases('Which one is Breaking Bad?', eligible);
  const highlighted = segments.filter((s) => s.isSearchable).map((s) => s.text);
  assert.deepEqual(highlighted, ['Breaking Bad']);
  assert.equal(segments.map((s) => s.text).join(''), 'Which one is Breaking Bad?');
});

test('2. Ordinary stop-words (the, is, which, one, this, that) never become searchable', () => {
  const eligible = computeEligibleSearchablePhrases([
    { text: 'the is and what which one this that are was', authorId: 'u1' },
    { text: 'the is and what which one this that are was', authorId: 'u2' },
  ]);
  assert.equal(eligible.length, 0);
});

test('4. Single user repeating a phrase 10 times does NOT make it searchable', () => {
  const spamCorpus = Array.from({ length: 10 }, () => ({
    text: 'Check out my random crypto pump group right now!',
    authorId: 'spammer_1',
  }));
  const eligible = computeEligibleSearchablePhrases(spamCorpus);
  assert.ok(!eligible.some((p) => p.toLowerCase().includes('crypto pump')));
});

test('5. Private and moderated content is excluded from searchable phrase eligibility', () => {
  const eligible = computeEligibleSearchablePhrases([
    { text: 'Secret Quantum Project launch', authorId: 'u1', audience: 'private' },
    { text: 'Secret Quantum Project launch', authorId: 'u2', moderationStatus: 'hidden' },
  ]);
  assert.ok(!eligible.some((p) => p.toLowerCase().includes('quantum')));
});

test('6. countVisibleReplies counts nested replies accurately and ignores deleted/moderated replies', () => {
  const replies = [
    { isDeleted: false, replies: [{ isDeleted: false }, { isDeleted: true }] },
    { isDeleted: false, moderationStatus: 'approved' },
    { isDeleted: false, moderationStatus: 'hidden' },
    { isDeleted: false, replies: [{ isDeleted: false }] },
  ];
  assert.equal(countVisibleReplies(replies), 5);
});
