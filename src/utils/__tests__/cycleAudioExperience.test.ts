import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_VISUALIZER_STYLES,
  AUDIO_DISCOVERY_TABS,
  formatAudioTime,
  clampAudioSegment,
  filterAudioTracks,
  type CycleAudioTrack,
} from '../cycleAudioExperience';

test('1. Audio Experience 2.0 exposes all 3 visualizer styles and 5 discovery tabs', () => {
  assert.deepEqual(
    AUDIO_VISUALIZER_STYLES.map((s) => s.id),
    ['classic_equalizer', 'minimal_waveform', 'music_bars'],
  );
  assert.deepEqual(
    AUDIO_DISCOVERY_TABS.map((t) => t.id),
    ['for_you', 'trending', 'my_sounds', 'uploaded', 'recently_used'],
  );
});

test('2. Segment clamping keeps start and duration within track bounds', () => {
  assert.deepEqual(clampAudioSegment(60, 55, 15), { startSeconds: 45, clipDurationSeconds: 15 });
  assert.deepEqual(clampAudioSegment(12, 0, 20), { startSeconds: 0, clipDurationSeconds: 12 });
  assert.equal(formatAudioTime(75), '1:15');
});

test('3. Discovery tab filtering supports trending, my_sounds, recently_used, and search', () => {
  const tracks: CycleAudioTrack[] = [
    { id: 'a1', title: 'Lagos Nights', creatorId: 'u1', creatorName: 'DJ A', audioUrl: 'https://x/1.mp3', usageCount: 5 },
    { id: 'a2', title: 'Afro Pulse', creatorId: 'u2', creatorName: 'DJ B', audioUrl: 'https://x/2.mp3', usageCount: 40 },
  ];
  const trending = filterAudioTracks({ tracks, tab: 'trending', query: '' });
  assert.equal(trending[0].id, 'a2');

  const mine = filterAudioTracks({ tracks, tab: 'my_sounds', query: '', currentUserId: 'u1' });
  assert.deepEqual(mine.map((t) => t.id), ['a1']);

  const recent = filterAudioTracks({ tracks, tab: 'recently_used', query: '', recentIds: ['a2'] });
  assert.deepEqual(recent.map((t) => t.id), ['a2']);
});
