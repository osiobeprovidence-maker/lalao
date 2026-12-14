import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ROOMS_2_CATEGORIES,
  filterActiveNowRooms,
  filterDiscoverRooms,
  filterMyRooms,
  rankRoomsByActivity,
} from '../roomsDiscovery';

const now = Date.now();
const sampleRooms = [
  {
    id: 'mega_dead',
    name: 'Old Mega Room',
    description: 'Thousands of members, nobody chatting',
    category: 'General',
    memberCount: 50000,
    onlineMemberCount: 0,
    recentMessageCount: 0,
    isMember: false,
    chatroomStatus: 'active',
    visibility: 'public',
  },
  {
    id: 'active_football',
    name: 'Super Eagles Matchday',
    description: 'Live football banter',
    category: 'Football',
    memberCount: 120,
    onlineMemberCount: 18,
    recentMessageCount: 65,
    lastMessageAt: now - 120_000,
    isMember: true,
    chatroomStatus: 'active',
    visibility: 'public',
  },
  {
    id: 'private_vip',
    name: 'Private Invite Room',
    description: 'Invite only',
    category: 'Business',
    memberCount: 25,
    onlineMemberCount: 5,
    isMember: false,
    ownerId: 'u_me',
    chatroomStatus: 'active',
    visibility: 'private',
  },
  {
    id: 'archived_room',
    name: 'Closed Room',
    category: 'Music',
    memberCount: 400,
    onlineMemberCount: 3,
    isArchived: true,
    chatroomStatus: 'inactive',
    visibility: 'public',
  },
];

test('1. Active Now strictly excludes rooms with 0 active participants and archived rooms', () => {
  const active = filterActiveNowRooms(sampleRooms);
  assert.ok(active.some((r) => r.id === 'active_football'));
  assert.ok(!active.some((r) => r.id === 'mega_dead'));
  assert.ok(!active.some((r) => r.id === 'archived_room'));
});

test('2. Activity-based ranking ranks active smaller room above inactive mega-room', () => {
  const ranked = rankRoomsByActivity(sampleRooms, ['Football']);
  assert.equal(ranked[0].id, 'active_football');
});

test('3. My Rooms includes joined, owned, and recently visited rooms without duplicates', () => {
  const myRooms = filterMyRooms(sampleRooms, 'u_me', ['mega_dead', 'active_football']);
  const ids = myRooms.map((r) => r.id);
  assert.ok(ids.includes('active_football'));
  assert.ok(ids.includes('private_vip'));
  assert.ok(ids.includes('mega_dead'));
  assert.equal(new Set(ids).size, ids.length);
});

test('4. Discover filters by category and excludes private & archived rooms', () => {
  const football = filterDiscoverRooms(sampleRooms, { category: 'Football' });
  assert.deepEqual(
    football.map((r) => r.id),
    ['active_football'],
  );
  const all = filterDiscoverRooms(sampleRooms);
  assert.ok(!all.some((r) => r.id === 'private_vip'));
  assert.ok(!all.some((r) => r.id === 'archived_room'));
  assert.ok(ROOMS_2_CATEGORIES.includes('Nigerian Discussions'));
});
