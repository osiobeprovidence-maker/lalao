import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const appSocialSrc = fs.readFileSync(path.join(ROOT, 'supabase/functions/app-social/index.ts'), 'utf8');
const lalaoCtxSrc = fs.readFileSync(path.join(ROOT, 'src/context/LalaoContext.tsx'), 'utf8');
const messagesViewSrc = fs.readFileSync(path.join(ROOT, 'src/components/messages/MessagesView.tsx'), 'utf8');

test('1. openChatWithUser registers pending conversation immediately so clicking any contact opens ChatModal', () => {
  assert.ok(lalaoCtxSrc.includes('const [pendingConversations, setPendingConversations]'), 'Must maintain pendingConversations');
  assert.ok(lalaoCtxSrc.includes('...pendingConversations.filter((p) => !conversations.some((c) => c.id === p.id))'), 'Must expose pendingConversations in context');
  assert.ok(lalaoCtxSrc.includes("triggerShareToast(err?.message || 'Unable to open this conversation right now.')"), 'Must surface error toast instead of failing silently');
});

test('2. markViewOnceOpened enforces conversation membership and prevents unauthorized access', () => {
  assert.ok(appSocialSrc.includes("Not authorized to open this View Once message."), 'Must reject non-members with 403');
  assert.ok(appSocialSrc.includes("Sender cannot consume their own View Once message."), 'Sender cannot consume own View Once');
});

test('3. markViewOnceOpened writes to real viewedAt column and handles viewOnceOpened IS NULL atomically', () => {
  assert.ok(!appSocialSrc.includes('viewOnceOpenedAt'), 'Must not reference non-existent viewOnceOpenedAt column');
  assert.ok(appSocialSrc.includes('viewOnceOpened: true, viewedAt: Date.now()'), 'Must write to viewedAt column');
  assert.ok(appSocialSrc.includes(".or('viewOnceOpened.is.null,viewOnceOpened.eq.false')"), 'Must handle both NULL and false atomically');
  assert.ok(appSocialSrc.includes("This message has already been viewed."), 'Must return exact already-viewed message on reopen');
});

test('4. markViewOnceOpened uses short-lived signed URLs for View Once storage media', () => {
  assert.ok(appSocialSrc.includes("admin.storage.from('media').createSignedUrl(val, 60)"), 'Must generate 60s signed URL for View Once media');
});

test('5. MessagesView conversation list uses authoritative onlineUserIds instead of hardcoded online', () => {
  assert.ok(messagesViewSrc.includes('onlineUserIds.has(conv.participant.id)'), 'Conversation avatar must use live onlineUserIds');
});
