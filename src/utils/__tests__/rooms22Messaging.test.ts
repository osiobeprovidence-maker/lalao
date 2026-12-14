import test from 'node:test';
import assert from 'node:assert/strict';

interface Msg {
  id: string;
  text: string;
  isMine: boolean;
  createdAt: number;
}

function mergeOptimisticMessages(serverMsgs: Msg[], optimistic: Msg[]): Msg[] {
  const merged = [...serverMsgs];
  for (const opt of optimistic) {
    const alreadyPersisted = merged.some(
      (m) =>
        m.id === opt.id ||
        (m.isMine && m.text === opt.text && Math.abs(m.createdAt - opt.createdAt) < 15_000),
    );
    if (!alreadyPersisted) merged.push(opt);
  }
  return merged.sort((a, b) => a.createdAt - b.createdAt);
}

test('1. Optimistic message appears immediately and deduplicates once server persists it', () => {
  const opt: Msg = { id: 'opt_1', text: 'Hello everyone', isMine: true, createdAt: 1000 };
  const beforeSync = mergeOptimisticMessages([], [opt]);
  assert.equal(beforeSync.length, 1);
  assert.equal(beforeSync[0].text, 'Hello everyone');

  const server: Msg[] = [{ id: 'msg_db_1', text: 'Hello everyone', isMine: true, createdAt: 1200 }];
  const afterSync = mergeOptimisticMessages(server, [opt]);
  assert.equal(afterSync.length, 1);
  assert.equal(afterSync[0].id, 'msg_db_1');
});

test('2. Chronological ordering is preserved across multiple senders', () => {
  const msgs = mergeOptimisticMessages(
    [
      { id: 'm2', text: 'Reply from B', isMine: false, createdAt: 2000 },
      { id: 'm1', text: 'Hello from A', isMine: true, createdAt: 1000 },
    ],
    [{ id: 'opt_3', text: 'Follow-up from A', isMine: true, createdAt: 3000 }],
  );
  assert.deepEqual(
    msgs.map((m) => m.text),
    ['Hello from A', 'Reply from B', 'Follow-up from A'],
  );
});
