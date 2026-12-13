import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEW_ONCE_SUPPORTED_TYPES,
  getViewOnceLabel,
  canConsumeViewOnce,
  redactViewOnceMessage,
} from '../viewOnceMessaging';

test('1. All 8 View Once message types are supported with distinct unopened and consumed labels', () => {
  assert.equal(VIEW_ONCE_SUPPORTED_TYPES.length, 8);
  for (const t of VIEW_ONCE_SUPPORTED_TYPES) {
    const unopened = getViewOnceLabel(t, false);
    const opened = getViewOnceLabel(t, true);
    assert.ok(unopened.startsWith('View Once'));
    assert.ok(opened.endsWith('opened'));
    assert.notEqual(unopened, opened);
  }
});

test('2. Sender cannot consume their own View Once message; recipient can consume exactly once', () => {
  assert.equal(
    canConsumeViewOnce({ viewOnce: true, viewOnceOpened: false, senderId: 'u1', viewerId: 'u1' }).allowed,
    false,
  );
  assert.equal(
    canConsumeViewOnce({ viewOnce: true, viewOnceOpened: false, senderId: 'u1', viewerId: 'u2' }).allowed,
    true,
  );
  assert.equal(
    canConsumeViewOnce({ viewOnce: true, viewOnceOpened: true, senderId: 'u1', viewerId: 'u2' }).allowed,
    false,
  );
});

test('3. Redaction strips text, mediaUrl, and audioUrl when unopened for recipient and when consumed for all', () => {
  const voiceMsg = {
    type: 'voice',
    text: 'Secret voice note',
    mediaUrl: 'https://cdn.example/secret.jpg',
    audioUrl: 'https://cdn.example/secret.webm',
    viewOnce: true,
    viewOnceOpened: false,
    senderId: 'u1',
  };

  // Unopened recipient preview must NOT leak text, mediaUrl, or audioUrl
  const recipientPreview = redactViewOnceMessage(voiceMsg, 'u2');
  assert.equal(recipientPreview.text, 'View Once voice note');
  assert.equal(recipientPreview.mediaUrl, undefined);
  assert.equal(recipientPreview.audioUrl, undefined);

  // Consumed message must redact ALL fields even for sender
  const consumed = redactViewOnceMessage({ ...voiceMsg, viewOnceOpened: true }, 'u1');
  assert.equal(consumed.text, 'Voice note opened');
  assert.equal(consumed.mediaUrl, undefined);
  assert.equal(consumed.audioUrl, undefined);
});
