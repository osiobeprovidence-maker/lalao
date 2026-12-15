import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getRoomAvailability, MESSAGES_ROOM_CATEGORIES } from '../../components/messages/MessagesRoomsTab';

const ROOT = path.resolve(import.meta.dirname, '../../..');

test('1. Rooms tab is removed from Explore while keeping Ranking, Events, and Videos', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/discover/DiscoverView.tsx'), 'utf8');
  assert.ok(src.includes("['ranking', 'events', 'videos'].map"), 'Explore filter pills must be ranking, events, videos only');
  assert.ok(!src.includes("['ranking', 'events', 'videos', 'rooms']"), 'Explore must not include rooms tab');
});

test('2. Messages has four tabs in exact order: Chats, Rooms, Requests, Sent', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/messages/MessagesView.tsx'), 'utf8');
  const chatsIdx = src.indexOf("{ id: 'chats', label: 'Chats'");
  const roomsIdx = src.indexOf("{ id: 'rooms', label: 'Rooms'");
  const reqIdx = src.indexOf("{ id: 'requests', label: 'Requests'");
  const sentIdx = src.indexOf("{ id: 'sent', label: 'Sent'");
  assert.ok(chatsIdx > 0 && roomsIdx > chatsIdx && reqIdx > roomsIdx && sentIdx > reqIdx, 'Messages tabs must be in exact order: Chats, Rooms, Requests, Sent');
  assert.ok(src.includes('<MessagesRoomsTab searchQuery={searchQuery} />'), 'Rooms tab must render MessagesRoomsTab');
});

test('3. Room availability accurately classifies Open, Full, and Closed rooms', () => {
  assert.equal(getRoomAvailability({ chatroomStatus: 'active', memberCount: 10, maxMembers: 50 }), 'open');
  assert.equal(getRoomAvailability({ chatroomStatus: 'active', memberCount: 50, maxMembers: 50 }), 'full');
  assert.equal(getRoomAvailability({ chatroomStatus: 'inactive', memberCount: 5, maxMembers: 50 }), 'closed');
  assert.equal(getRoomAvailability({ isClosed: true, memberCount: 5 }), 'closed');
});

test('4. MessagesRoomsTab includes required categories and Room Details preview actions', () => {
  for (const cat of ['All', 'General', 'Social', 'Entertainment', 'Discussion', 'Nigeria']) {
    assert.ok((MESSAGES_ROOM_CATEGORIES as readonly string[]).includes(cat), `Category ${cat} must be present`);
  }
  const src = fs.readFileSync(path.join(ROOT, 'src/components/messages/MessagesRoomsTab.tsx'), 'utf8');
  assert.ok(src.includes('Room Details'), 'Must show Room Details preview before entering');
  assert.ok(src.includes('Join Room'), 'Must show Join Room for non-members');
  assert.ok(src.includes('Enter Room'), 'Must show Enter Room for members');
  assert.ok(src.includes('Room Full'), 'Must show disabled Room Full state');
  assert.ok(src.includes('Room Closed'), 'Must show disabled Room Closed state');
});
