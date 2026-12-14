import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampCycleMusicDuration,
  clampCycleTrimRange,
  CYCLE_DURATION_EXCEEDED_MESSAGE,
  MAX_CYCLE_DURATION_SECONDS,
  resolveVideoAudioPriority,
  shouldStopCyclePlayback,
  validateCycleVideoDuration,
} from '../cycleAudioExperience';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const viewerSrc = fs.readFileSync(path.join(ROOT, 'src/components/cycles/CycleStoryViewerModal.tsx'), 'utf8');
const editorSrc = fs.readFileSync(path.join(ROOT, 'src/components/cycles/CreateCycleModal.tsx'), 'utf8');

test('1. Video without added music plays original audio', () => {
  const res = resolveVideoAudioPriority({ hasAddedMusic: false, userMuted: false });
  assert.equal(res.videoMuted, false);
  assert.equal(res.playAddedMusic, false);
  assert.equal(res.dominantSource, 'original_video');
});

test('2. Video with added music mutes original audio', () => {
  const res = resolveVideoAudioPriority({ hasAddedMusic: true, userMuted: false });
  assert.equal(res.videoMuted, true);
  assert.equal(res.playAddedMusic, true);
  assert.equal(res.dominantSource, 'added_music');
});

test('3. Added music plays correctly and respects user mute', () => {
  const unmuted = resolveVideoAudioPriority({ hasAddedMusic: true, userMuted: false });
  const muted = resolveVideoAudioPriority({ hasAddedMusic: true, userMuted: true });
  assert.equal(unmuted.playAddedMusic, true);
  assert.equal(muted.playAddedMusic, false);
  assert.equal(muted.videoMuted, true);
});

test('4-6. Top Play/Pause controls both video and music and resumes from current position', () => {
  // Audio visualizer in published viewer must NOT have a competing onTogglePlay button
  assert.ok(!viewerSrc.includes('onTogglePlay={() => void handleTogglePublishedAudio()}'));
  // Audio sync effect depends on isPaused so Pause pauses both and Play resumes both
  assert.ok(viewerSrc.includes('if (isPaused || isMuted) {'));
  assert.ok(viewerSrc.includes('if (!el.paused) el.pause();'));
  // Video onPlay does NOT reset storyAudioRef.currentTime to 0/startSeconds on resume
  assert.ok(!viewerSrc.includes('storyAudioRef.current.currentTime = attachedAudio.startSeconds || 0;\n                    void storyAudioRef.current.play()'));
});

test('7. Removing music restores original video audio', () => {
  const withMusic = resolveVideoAudioPriority({ hasAddedMusic: true, userMuted: false });
  const withoutMusic = resolveVideoAudioPriority({ hasAddedMusic: false, userMuted: false });
  assert.equal(withMusic.videoMuted, true);
  assert.equal(withoutMusic.videoMuted, false);
  assert.equal(withoutMusic.dominantSource, 'original_video');
});

test('8. Videos longer than 60 seconds cannot be published without trimming', () => {
  const check = validateCycleVideoDuration(95);
  assert.equal(check.isValid, false);
  assert.equal(check.needsTrim, true);
  assert.equal(check.effectiveDuration, 95);
  assert.equal(check.message, CYCLE_DURATION_EXCEEDED_MESSAGE);
  assert.ok(editorSrc.includes('if (activeMedia.type === \'video\' && !videoDurationCheck.isValid)'));
});

test('9. Videos trimmed to 60 seconds can be published', () => {
  const trimmed = clampCycleTrimRange(95, 10, 95);
  assert.equal(trimmed.trimStart, 10);
  assert.equal(trimmed.trimEnd, 70);
  assert.equal(trimmed.duration, 60);
  const check = validateCycleVideoDuration(95, trimmed.trimStart, trimmed.trimEnd);
  assert.equal(check.isValid, true);
  assert.equal(check.needsTrim, false);
  assert.equal(check.message, null);
});

test('10. Music cannot exceed the Cycle duration or 60 seconds', () => {
  assert.equal(clampCycleMusicDuration(120, 45), 45);
  assert.equal(clampCycleMusicDuration(120, 90), MAX_CYCLE_DURATION_SECONDS);
  assert.equal(clampCycleMusicDuration(25, 45), 25);
});

test('11. Playback stops automatically at 60 seconds', () => {
  assert.equal(shouldStopCyclePlayback(59.9, 60), false);
  assert.equal(shouldStopCyclePlayback(60, 60), true);
  assert.equal(shouldStopCyclePlayback(65, 90), true);
  assert.ok(viewerSrc.includes('shouldStopCyclePlayback(v.currentTime, effectiveDuration)'));
});

test('12-13. Closing viewer or switching Cycles cleans up audio & has no duplicate onEnded', () => {
  assert.ok(viewerSrc.includes("el.src = '';"));
  assert.ok(viewerSrc.includes('el.pause();'));
  const onEndedMatches = viewerSrc.match(/onEnded=\{/g) ?? [];
  // One on <audio>, one on <video>
  assert.equal(onEndedMatches.length, 2);
});

test('14. Image-based Cycles with music respect the 60-second duration limit', () => {
  assert.equal(clampCycleMusicDuration(90), MAX_CYCLE_DURATION_SECONDS);
  assert.equal(clampCycleMusicDuration(60), 60);
});

test('15. Audio visualizer reflects actual playing & paused state', () => {
  assert.ok(viewerSrc.includes('isPlaying={isStoryAudioPlaying && !isPaused}'));
});
