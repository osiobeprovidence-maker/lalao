import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('1. Cleanup migration removes the 4 seeded dummy rooms while preserving Naija Connect and unique membership index', () => {
  const migrationPath = path.join(
    ROOT,
    'supabase/migrations/20261216000003_rooms_cleanup_and_scale_indexes.sql',
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /'room-meet-connect'/);
  assert.match(sql, /'room-general-chat'/);
  assert.match(sql, /'room-ideas-trending'/);
  assert.match(sql, /'room-entertainment-zone'/);
  // Must NOT delete the preserved first test room
  assert.doesNotMatch(sql, /'room-naija-connect'/);
  // Scale foundation: unique membership + member lookup indexes
  assert.match(sql, /idx_group_members_unique_group_user/);
  assert.match(sql, /idx_group_members_user_id/);
  assert.match(sql, /idx_group_members_group_id/);
});

test('2. MessagesRoomsTab displays Join for non-members and Joined for members (never Open for joined members)', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'src/components/messages/MessagesRoomsTab.tsx'),
    'utf8',
  );
  assert.match(src, /isMember \? \(\s*<span[\s\S]*?Joined/);
  assert.match(src, /availability === 'open' \? \(\s*<button[\s\S]*?Join/);
  assert.match(src, /if \(isMember\) \{\s*void handleEnterRoom\(room\);/);
});
