export type AudioVisualizerStyle = 'classic_equalizer' | 'minimal_waveform' | 'music_bars';
export type AudioDiscoveryTab = 'for_you' | 'trending' | 'my_sounds' | 'uploaded' | 'recently_used';

export interface CycleAudioTrack {
  id: string;
  title: string;
  creatorId?: string;
  creatorName: string;
  audioUrl: string;
  artworkUrl?: string;
  durationSeconds?: number;
  usageCount?: number;
  createdAt?: number;
}

export interface CycleAudioConfig {
  id: string;
  title: string;
  creatorName: string;
  audioUrl: string;
  durationSeconds: number;
  startSeconds: number;
  clipDurationSeconds: number;
  showVisualizer: boolean;
  visualizerStyle: AudioVisualizerStyle;
  visualizerX: number; // normalized 0..1
  visualizerY: number; // normalized 0..1
  visualizerScale?: number; // clamped 0.7..1.6
  showSoundInfo: boolean;
}

export const AUDIO_VISUALIZER_STYLES: Array<{ id: AudioVisualizerStyle; label: string }> = [
  { id: 'classic_equalizer', label: 'Classic Equalizer' },
  { id: 'minimal_waveform', label: 'Minimal Waveform' },
  { id: 'music_bars', label: 'Music Bars' },
];

export const AUDIO_DISCOVERY_TABS: Array<{ id: AudioDiscoveryTab; label: string }> = [
  { id: 'for_you', label: 'For You' },
  { id: 'trending', label: 'Trending' },
  { id: 'my_sounds', label: 'My Sounds' },
  { id: 'uploaded', label: 'Uploaded' },
  { id: 'recently_used', label: 'Recent' },
];

export const MAX_CYCLE_DURATION_SECONDS = 60;
export const CYCLE_DURATION_EXCEEDED_MESSAGE =
  'Your Cycle video cannot be longer than 60 seconds. Please trim your video to continue.';

export function validateCycleVideoDuration(
  videoDurationSeconds: number,
  trimStartSeconds = 0,
  trimEndSeconds?: number,
): {
  effectiveDuration: number;
  isValid: boolean;
  needsTrim: boolean;
  message: string | null;
} {
  const safeDuration = Math.max(0, Number.isFinite(videoDurationSeconds) ? videoDurationSeconds : 0);
  const start = Math.max(0, Math.min(safeDuration, trimStartSeconds || 0));
  const end =
    typeof trimEndSeconds === 'number' && Number.isFinite(trimEndSeconds)
      ? Math.max(start, Math.min(safeDuration, trimEndSeconds))
      : safeDuration;
  const effectiveDuration = Math.max(0, end - start);
  const needsTrim = effectiveDuration > MAX_CYCLE_DURATION_SECONDS;
  return {
    effectiveDuration,
    isValid: !needsTrim,
    needsTrim,
    message: needsTrim ? CYCLE_DURATION_EXCEEDED_MESSAGE : null,
  };
}

export function clampCycleTrimRange(
  videoDurationSeconds: number,
  trimStartSeconds: number,
  trimEndSeconds: number,
): { trimStart: number; trimEnd: number; duration: number } {
  const safeTotal = Math.max(0, Number.isFinite(videoDurationSeconds) ? videoDurationSeconds : 0);
  const trimStart = Math.max(0, Math.min(safeTotal, trimStartSeconds || 0));
  const rawEnd = Math.max(trimStart, Math.min(safeTotal, trimEndSeconds || safeTotal));
  const trimEnd = Math.min(rawEnd, trimStart + MAX_CYCLE_DURATION_SECONDS);
  return {
    trimStart,
    trimEnd,
    duration: Math.max(0, trimEnd - trimStart),
  };
}

export function clampCycleMusicDuration(
  clipDurationSeconds: number,
  cycleDurationSeconds?: number,
): number {
  const maxAllowed =
    typeof cycleDurationSeconds === 'number' && Number.isFinite(cycleDurationSeconds) && cycleDurationSeconds > 0
      ? Math.min(MAX_CYCLE_DURATION_SECONDS, cycleDurationSeconds)
      : MAX_CYCLE_DURATION_SECONDS;
  const requested = Number.isFinite(clipDurationSeconds) && clipDurationSeconds > 0 ? clipDurationSeconds : maxAllowed;
  return Math.max(1, Math.min(maxAllowed, requested));
}

export function shouldStopCyclePlayback(
  elapsedSeconds: number,
  maxDurationSeconds = MAX_CYCLE_DURATION_SECONDS,
): boolean {
  const cap = Math.min(MAX_CYCLE_DURATION_SECONDS, Math.max(1, maxDurationSeconds || MAX_CYCLE_DURATION_SECONDS));
  return Number.isFinite(elapsedSeconds) && elapsedSeconds >= cap;
}

export function clampVisualizerScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.max(0.7, Math.min(1.6, Math.round(scale * 100) / 100));
}

/**
 * Centralized audio priority controller for Cycles.
 * - When added music is attached, original video audio MUST be completely muted (videoMuted = true).
 * - When added music is removed, original video audio is restored (videoMuted = userMuted).
 */
export function resolveVideoAudioPriority(params: {
  hasAddedMusic: boolean;
  userMuted: boolean;
}): {
  videoMuted: boolean;
  playAddedMusic: boolean;
  dominantSource: 'added_music' | 'original_video' | 'muted';
} {
  if (params.hasAddedMusic) {
    return {
      videoMuted: true,
      playAddedMusic: !params.userMuted,
      dominantSource: params.userMuted ? 'muted' : 'added_music',
    };
  }
  return {
    videoMuted: params.userMuted,
    playAddedMusic: false,
    dominantSource: params.userMuted ? 'muted' : 'original_video',
  };
}

export function createFreshCycleDraftSession() {
  return {
    sessionId: `cycle_draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    selectedAudio: null as CycleAudioConfig | null,
    caption: '',
    cycleLink: '',
    isPhotoAudioPlaying: false,
  };
}

export function formatAudioTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function clampAudioSegment(
  totalDuration: number,
  startSeconds: number,
  clipDurationSeconds: number,
): { startSeconds: number; clipDurationSeconds: number } {
  const safeTotal = Math.max(1, Math.floor(totalDuration || 30));
  const safeClip = Math.max(5, Math.min(30, Math.min(safeTotal, Math.floor(clipDurationSeconds || 15))));
  const maxStart = Math.max(0, safeTotal - safeClip);
  const safeStart = Math.max(0, Math.min(maxStart, Math.floor(startSeconds || 0)));
  return { startSeconds: safeStart, clipDurationSeconds: safeClip };
}

export function filterAudioTracks(params: {
  tracks: CycleAudioTrack[];
  tab: AudioDiscoveryTab;
  query: string;
  currentUserId?: string;
  recentIds?: string[];
}): CycleAudioTrack[] {
  const { tracks, tab, query, currentUserId, recentIds = [] } = params;
  const q = query.trim().toLowerCase();
  let list = tracks.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.creatorName.toLowerCase().includes(q),
  );

  if (tab === 'trending') {
    list = [...list].sort((a, b) => (b.usageCount ?? 0) - (a.usageCount ?? 0));
  } else if (tab === 'my_sounds' || tab === 'uploaded') {
    list = currentUserId ? list.filter((t) => t.creatorId === currentUserId) : list;
  } else if (tab === 'recently_used') {
    const recentSet = new Set(recentIds);
    list = list.filter((t) => recentSet.has(t.id));
  }

  return list;
}
