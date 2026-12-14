import test from 'node:test';
import assert from 'node:assert/strict';

interface Interaction {
  id: string;
  storyId: string;
  userId: string;
  type: 'view' | 'like' | 'reply';
  replyText?: string;
}

function summarizeInsights(authorId: string, rows: Interaction[]) {
  const viewerIds = new Set<string>();
  const likerIds = new Set<string>();
  const replies: Interaction[] = [];

  for (const r of rows) {
    if (r.type === 'view' && r.userId !== authorId) viewerIds.add(r.userId);
    if (r.type === 'like') likerIds.add(r.userId);
    if (r.type === 'reply' && r.replyText?.trim()) replies.push(r);
  }
  return {
    viewsCount: viewerIds.size,
    likesCount: likerIds.size,
    repliesCount: replies.length,
    viewerIds: [...viewerIds],
    likerIds: [...likerIds],
    replies,
  };
}

test('1. View tracking excludes owner and prevents duplicate unique views', () => {
  const res = summarizeInsights('owner1', [
    { id: '1', storyId: 's1', userId: 'owner1', type: 'view' },
    { id: '2', storyId: 's1', userId: 'u2', type: 'view' },
    { id: '3', storyId: 's1', userId: 'u2', type: 'view' },
    { id: '4', storyId: 's1', userId: 'u3', type: 'view' },
  ]);
  assert.equal(res.viewsCount, 2);
  assert.deepEqual(res.viewerIds, ['u2', 'u3']);
});

test('2. Likes and replies are tracked independently from viewers', () => {
  const res = summarizeInsights('owner1', [
    { id: '1', storyId: 's1', userId: 'u2', type: 'view' },
    { id: '2', storyId: 's1', userId: 'u3', type: 'like' },
    { id: '3', storyId: 's1', userId: 'u2', type: 'reply', replyText: 'Nice!' },
    { id: '4', storyId: 's1', userId: 'u2', type: 'reply', replyText: 'Love this' },
  ]);
  assert.equal(res.viewsCount, 1);
  assert.equal(res.likesCount, 1);
  assert.deepEqual(res.likerIds, ['u3']);
  assert.equal(res.repliesCount, 2);
});
