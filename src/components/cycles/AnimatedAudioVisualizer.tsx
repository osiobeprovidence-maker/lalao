import React from 'react';
import { Music, Play, Pause, Minus, Plus } from 'lucide-react';
import type { AudioVisualizerStyle } from '../../utils/cycleAudioExperience';

interface AnimatedAudioVisualizerProps {
  styleType: AudioVisualizerStyle;
  isPlaying: boolean;
  showSoundInfo?: boolean;
  title?: string;
  artist?: string;
  showVisualizer?: boolean;
  onTogglePlay?: () => void;
  scale?: number;
  onResize?: (delta: number) => void;
  interactive?: boolean;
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
  onTogglePlay,
  onResize,
  interactive = false,
}) => {
  if (!showVisualizer && !showSoundInfo && !onTogglePlay) return null;

  const bars = BAR_HEIGHTS[styleType] ?? BAR_HEIGHTS.classic_equalizer;

  return (
    <div className="relative group inline-flex items-center gap-2.5 rounded-2xl bg-black/65 backdrop-blur-md border border-white/15 px-3 py-2 shadow-xl select-none">
      {/* Dedicated Touch-Friendly Play / Pause Control */}
      {onTogglePlay && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePlay();
          }}
          aria-label={isPlaying ? 'Pause music' : 'Play music'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow cursor-pointer transition-transform active:scale-95"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>
      )}

      <div className="flex flex-col items-start gap-1 min-w-0">
        {showVisualizer && (
          <div
            className="flex items-end gap-1 h-6 px-0.5"
            aria-label={`Audio visualizer (${styleType})`}
          >
            {bars.map((pct, idx) => (
              <span
                key={idx}
                className={`rounded-full transition-all duration-300 ${
                  styleType === 'minimal_waveform'
                    ? 'w-1 bg-white/90'
                    : styleType === 'music_bars'
                      ? 'w-1.5 bg-[#3B82F6]'
                      : 'w-1.5 bg-gradient-to-t from-[#2563EB] to-[#60A5FA]'
                } ${isPlaying ? 'animate-pulse' : ''}`}
                style={{
                  height: isPlaying ? `${pct}%` : `${Math.max(20, Math.round(pct * 0.35))}%`,
                  animationDelay: `${idx * 90}ms`,
                  animationDuration: `${450 + (idx % 4) * 140}ms`,
                }}
              />
            ))}
          </div>
        )}

        {showSoundInfo && title && (
          <div className="flex items-center gap-1 max-w-[165px]">
            <Music className="w-3 h-3 text-[#60A5FA] shrink-0" />
            <span className="text-[11px] font-bold text-white truncate">
              {title}
              {artist ? <span className="font-normal text-white/70"> · {artist}</span> : null}
            </span>
          </div>
        )}
      </div>

      {/* Desktop / Touch Resize Controls (proportional, never alters audio volume) */}
      {interactive && onResize && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="flex flex-col gap-0.5 pl-1 border-l border-white/15"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onResize(0.12);
            }}
            aria-label="Increase sticker size"
            title="Larger"
            className="p-0.5 rounded bg-white/10 hover:bg-white/25 text-white cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onResize(-0.12);
            }}
            aria-label="Decrease sticker size"
            title="Smaller"
            className="p-0.5 rounded bg-white/10 hover:bg-white/25 text-white cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
