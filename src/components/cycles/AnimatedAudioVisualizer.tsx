import React from 'react';
import { Music } from 'lucide-react';
import type { AudioVisualizerStyle } from '../../utils/cycleAudioExperience';

interface AnimatedAudioVisualizerProps {
  styleType: AudioVisualizerStyle;
  isPlaying: boolean;
  showSoundInfo?: boolean;
  title?: string;
  artist?: string;
  showVisualizer?: boolean;
}

const BAR_HEIGHTS: Record<AudioVisualizerStyle, number[]> = {
  classic_equalizer: [38, 72, 95, 55, 88, 62, 100, 48, 82, 40],
  minimal_waveform: [22, 42, 68, 85, 100, 85, 68, 42, 22],
  music_bars: [50, 90, 65, 100, 75, 95, 55],
};

export const AnimatedAudioVisualizer: React.FC<AnimatedAudioVisualizerProps> = ({
  styleType,
  isPlaying,
  showSoundInfo = true,
  title,
  artist,
  showVisualizer = true,
}) => {
  if (!showVisualizer && !showSoundInfo) return null;

  const bars = BAR_HEIGHTS[styleType] ?? BAR_HEIGHTS.classic_equalizer;

  return (
    <div className="inline-flex flex-col items-center gap-1.5 rounded-2xl bg-black/55 backdrop-blur-md border border-white/15 px-3.5 py-2.5 shadow-xl select-none">
      {showVisualizer && (
        <div
          className="flex items-end justify-center gap-1 h-8 px-1"
          aria-label={`Audio visualizer (${styleType})`}
        >
          {bars.map((pct, idx) => (
            <span
              key={idx}
              className={`rounded-full transition-all duration-300 ${
                styleType === 'minimal_waveform'
                  ? 'w-1 bg-white/90'
                  : styleType === 'music_bars'
                    ? 'w-2 bg-[#3B82F6]'
                    : 'w-1.5 bg-gradient-to-t from-[#2563EB] to-[#60A5FA]'
              } ${isPlaying ? 'animate-pulse' : ''}`}
              style={{
                height: isPlaying ? `${pct}%` : `${Math.max(18, Math.round(pct * 0.35))}%`,
                animationDelay: `${idx * 90}ms`,
                animationDuration: `${450 + (idx % 4) * 140}ms`,
              }}
            />
          ))}
        </div>
      )}

      {showSoundInfo && title && (
        <div className="flex items-center gap-1.5 max-w-[200px]">
          <Music className="w-3 h-3 text-[#60A5FA] shrink-0" />
          <span className="text-[11px] font-bold text-white truncate">
            {title}
            {artist ? <span className="font-normal text-white/70"> · {artist}</span> : null}
          </span>
        </div>
      )}
    </div>
  );
};
