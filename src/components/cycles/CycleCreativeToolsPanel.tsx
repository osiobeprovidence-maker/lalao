import React, { useState, useRef } from 'react';
import {
  Search,
  Link2,
  MapPin,
  CloudSun,
  ImagePlus,
  Music,
  Play,
  Pause,
  Upload,
  Check,
  X,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { EDITOR_STICKERS, validateCycleLinkUrl } from '../../utils/cycleEditorEngine';

export interface CycleAudioSelection {
  id: string;
  title: string;
  creatorName: string;
  audioUrl: string;
}

interface CycleCreativeToolsPanelProps {
  onInsertSticker: (emoji: string) => void;
  onInsertLink: (url: string) => void;
  onInsertLocation: (label: string) => void;
  onInsertWeather: (label: string) => void;
  onAddPhoto: () => void;
  selectedAudio: CycleAudioSelection | null;
  onSelectAudio: (audio: CycleAudioSelection | null) => void;
  onToast: (msg: string) => void;
}

type PickerTab = 'stickers' | 'emoji' | 'gifs';
type SubModal = 'none' | 'link' | 'location' | 'audio';

const EMOJI_CATEGORIES: Array<{ id: string; label: string; icon: string; items: string[] }> = [
  { id: 'faces', label: 'Faces', icon: '😀', items: ['😀', '😂', '😍', '😎', '🤩', '🥳', '😭', '🤯', '🙏', '🔥', '💯', '❤️'] },
  { id: 'animals', label: 'Animals', icon: '🦁', items: ['🦁', '🐶', '🐱', '🦋', '🦅', '🐬', '🐢', '🦄'] },
  { id: 'food', label: 'Food', icon: '🍕', items: ['🍕', '🍔', '🍗', '🍚', '🍹', '☕', '🎂', '🍉'] },
  { id: 'activities', label: 'Activities', icon: '⚽️', items: ['⚽️', '🏀', '🎵', '🎸', '🎮', '🎬', '🏆', '🎉'] },
  { id: 'travel', label: 'Places', icon: '✈️', items: ['✈️', '🚗', '🏖️', '🌍', '🏙️', '🚀', '⛽', '🗺️'] },
  { id: 'symbols', label: 'Symbols', icon: '✨', items: ['✨', '💙', '⭐', '⚡', '💬', '📍', '🔗', '✅'] },
  { id: 'flags', label: 'Flags', icon: '🇳🇬', items: ['🇳🇬', '🇬🇭', '🇰🇪', '🇿🇦', '🇬🇧', '🇺🇸', '🇨🇦', '🇫🇷'] },
];

export const CycleCreativeToolsPanel: React.FC<CycleCreativeToolsPanelProps> = ({
  onInsertSticker,
  onInsertLink,
  onInsertLocation,
  onInsertWeather,
  onAddPhoto,
  selectedAudio,
  onSelectAudio,
  onToast,
}) => {
  const [tab, setTab] = useState<PickerTab>('stickers');
  const [search, setSearch] = useState('');
  const [emojiCategory, setEmojiCategory] = useState('faces');
  const [subModal, setSubModal] = useState<SubModal>('none');

  // Link state
  const [linkInput, setLinkInput] = useState('');
  const [linkErr, setLinkErr] = useState<string | null>(null);

  // Location state
  const [locationInput, setLocationInput] = useState('');
  const [loadingGeo, setLoadingGeo] = useState(false);

  // Weather state
  const [loadingWeather, setLoadingWeather] = useState(false);

  // Audio Library state
  const [audioSearch, setAudioSearch] = useState('');
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);

  const { data: audioLibrary } = useSocialBackendQuery<any[]>(
    api.social.getDiscoverablePeople,
    'listCycleAudioLibrary',
    { query: audioSearch },
    0,
    subModal === 'audio',
  );
  const generateUploadUrl = useBackendMutation(null, 'app-social', 'generateUploadUrl');
  const uploadCycleAudio = useBackendMutation(null, 'app-social', 'uploadCycleAudio');

  // Saved GIFs from local chat history if any
  const savedGifs: Array<{ id: string; url: string; title: string }> = [];

  const handleConfirmLink = () => {
    const check = validateCycleLinkUrl(linkInput);
    if (!check.valid || !check.normalized) {
      setLinkErr(check.error || 'Enter a valid URL');
      return;
    }
    onInsertLink(check.normalized);
    setLinkInput('');
    setLinkErr(null);
    setSubModal('none');
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      onToast('Geolocation not supported. Enter a location manually.');
      return;
    }
    setLoadingGeo(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`,
          );
          const data = await res.json();
          const city =
            data?.address?.city ||
            data?.address?.town ||
            data?.address?.state ||
            `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`;
          setLocationInput(city);
        } catch {
          onToast('Could not resolve address. Enter location manually.');
        } finally {
          setLoadingGeo(false);
        }
      },
      () => {
        setLoadingGeo(false);
        onToast('Location permission denied. Enter a location manually.');
      },
      { timeout: 8000 },
    );
  };

  const handleFetchRealWeather = () => {
    if (!navigator.geolocation) {
      onToast('Location permission is needed to fetch live weather.');
      return;
    }
    setLoadingWeather(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`,
          );
          const data = await res.json();
          const cw = data?.current_weather;
          if (!cw || typeof cw.temperature !== 'number') {
            throw new Error('Weather unavailable');
          }
          const temp = Math.round(cw.temperature);
          const code = Number(cw.weathercode ?? 0);
          const icon = code === 0 ? '☀️' : code <= 3 ? '⛅' : code >= 51 ? '🌧️' : '☁️';
          onInsertWeather(`${icon} ${temp}°C`);
          onToast(`Added live weather: ${icon} ${temp}°C`);
        } catch {
          onToast('Could not fetch live weather right now.');
        } finally {
          setLoadingWeather(false);
        }
      },
      () => {
        setLoadingWeather(false);
        onToast('Allow location access to add live weather.');
      },
      { timeout: 8000 },
    );
  };

  const handleUploadPersonalAudio = async (file: File) => {
    if (!file.type.startsWith('audio/')) {
      onToast('Select a valid audio file.');
      return;
    }
    setUploadingAudio(true);
    try {
      const uploadMeta: any = await generateUploadUrl({});
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');
      const res = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) throw new Error('Audio upload failed');
      const audioUrl = uploadMeta?.publicUrl;
      if (!audioUrl) throw new Error('Audio URL unavailable');
      const title = file.name.replace(/\.[^/.]+$/, '').slice(0, 60) || 'My Audio';
      const saved: any = await uploadCycleAudio({ title, audioUrl, isPublic: true });
      onSelectAudio({
        id: saved?.id || `aud_${Date.now()}`,
        title,
        creatorName: 'You',
        audioUrl,
      });
      onToast(`Added "${title}" to your Cycle and LaLao Audio Library`);
      setSubModal('none');
    } catch (err: any) {
      onToast(err?.message || 'Could not upload audio');
    } finally {
      setUploadingAudio(false);
    }
  };

  const activeEmojiList =
    EMOJI_CATEGORIES.find((c) => c.id === emojiCategory)?.items ?? EMOJI_CATEGORIES[0].items;

  return (
    <div className="space-y-3">
      {/* Always-Accessible Creative Tool Quick Actions (Never hidden when switching tabs!) */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={() => setSubModal(subModal === 'link' ? 'none' : 'link')}
          className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold cursor-pointer ${
            subModal === 'link' ? 'bg-[#2563EB] text-white' : 'bg-white/5 text-white/80 hover:bg-white/10'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          Link
        </button>
        <button
          type="button"
          onClick={() => setSubModal(subModal === 'location' ? 'none' : 'location')}
          className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold cursor-pointer ${
            subModal === 'location' ? 'bg-[#2563EB] text-white' : 'bg-white/5 text-white/80 hover:bg-white/10'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          Location
        </button>
        <button
          type="button"
          disabled={loadingWeather}
          onClick={handleFetchRealWeather}
          className="flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold bg-white/5 text-white/80 hover:bg-white/10 disabled:opacity-50 cursor-pointer"
        >
          <CloudSun className="w-3.5 h-3.5" />
          {loadingWeather ? '...' : 'Weather'}
        </button>
        <button
          type="button"
          onClick={onAddPhoto}
          className="flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold bg-white/5 text-white/80 hover:bg-white/10 cursor-pointer"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          Photo
        </button>
        <button
          type="button"
          onClick={() => setSubModal(subModal === 'audio' ? 'none' : 'audio')}
          className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold cursor-pointer ${
            subModal === 'audio' || selectedAudio
              ? 'bg-[#2563EB] text-white'
              : 'bg-white/5 text-white/80 hover:bg-white/10'
          }`}
        >
          <Music className="w-3.5 h-3.5" />
          Audio
        </button>
      </div>

      {/* Inline Sub-Panels for Link / Location / Audio */}
      {subModal === 'link' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">Insert Clickable Link</span>
            <button type="button" onClick={() => setSubModal('none')} className="text-white/50 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="url"
            value={linkInput}
            onChange={(e) => {
              setLinkInput(e.target.value);
              if (linkErr) setLinkErr(null);
            }}
            placeholder="https://example.com"
            className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-white focus:border-[#3B82F6] focus:outline-none"
          />
          {linkErr && <p className="text-[11px] text-rose-400">{linkErr}</p>}
          <button
            type="button"
            onClick={handleConfirmLink}
            className="w-full py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
          >
            Add Link Element
          </button>
        </div>
      )}

      {subModal === 'location' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">Add Location</span>
            <button type="button" onClick={() => setSubModal('none')} className="text-white/50 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="City or place (e.g. Lagos, Nigeria)"
              className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-white focus:border-[#3B82F6] focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingGeo}
              onClick={handleUseCurrentLocation}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white cursor-pointer shrink-0"
            >
              {loadingGeo ? '...' : 'GPS'}
            </button>
          </div>
          <button
            type="button"
            disabled={!locationInput.trim()}
            onClick={() => {
              onInsertLocation(`📍 ${locationInput.trim()}`);
              setLocationInput('');
              setSubModal('none');
            }}
            className="w-full py-1.5 rounded-lg bg-[#2563EB] disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
          >
            Add Location Element
          </button>
        </div>
      )}

      {subModal === 'audio' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">LaLao Audio Library</span>
            <button type="button" onClick={() => setSubModal('none')} className="text-white/50 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <audio ref={audioPreviewRef} className="hidden" onEnded={() => setPlayingAudioId(null)} />
          <input
            ref={audioFileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadPersonalAudio(f);
              e.target.value = '';
            }}
          />
          {selectedAudio && (
            <div className="flex items-center justify-between rounded-lg bg-[#2563EB]/20 border border-[#3B82F6]/40 px-2.5 py-1.5 text-xs">
              <span className="truncate font-semibold text-white">🎵 {selectedAudio.title}</span>
              <button
                type="button"
                onClick={() => onSelectAudio(null)}
                className="text-rose-300 hover:text-rose-200 text-[11px] font-bold ml-2 cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              type="search"
              value={audioSearch}
              onChange={(e) => setAudioSearch(e.target.value)}
              placeholder="Search audio..."
              className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-white focus:outline-none"
            />
            <button
              type="button"
              disabled={uploadingAudio}
              onClick={() => audioFileRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Upload className="w-3 h-3" />
              {uploadingAudio ? '...' : 'Upload'}
            </button>
          </div>
          <div className="max-h-36 overflow-y-auto space-y-1">
            {(audioLibrary ?? []).length === 0 ? (
              <p className="text-[11px] text-white/50 text-center py-3">
                No audio tracks yet. Upload your own audio to share it in the LaLao Audio Library.
              </p>
            ) : (
              (audioLibrary ?? []).map((track: any) => (
                <div
                  key={track.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!audioPreviewRef.current) return;
                      if (playingAudioId === track.id) {
                        audioPreviewRef.current.pause();
                        setPlayingAudioId(null);
                      } else {
                        audioPreviewRef.current.src = track.audioUrl;
                        void audioPreviewRef.current.play();
                        setPlayingAudioId(track.id);
                      }
                    }}
                    className="p-1 rounded-full bg-white/10 text-white cursor-pointer"
                  >
                    {playingAudioId === track.id ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                    <p className="text-[10px] text-white/50 truncate">{track.creatorName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectAudio({
                        id: track.id,
                        title: track.title,
                        creatorName: track.creatorName,
                        audioUrl: track.audioUrl,
                      });
                      setSubModal('none');
                    }}
                    className="px-2 py-1 rounded-md bg-[#2563EB] text-[10px] font-bold text-white cursor-pointer"
                  >
                    Use
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3-Tab Picker: Stickers | Emoji | GIFs */}
      <div className="flex items-center gap-1 border-b border-white/10 pb-1.5">
        {(
          [
            { id: 'stickers', label: 'Stickers' },
            { id: 'emoji', label: 'Emoji' },
            { id: 'gifs', label: 'GIFs' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              tab === t.id ? 'bg-[#2563EB] text-white' : 'text-white/60 hover:bg-white/5'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search Field */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${tab}...`}
          className="w-full rounded-lg bg-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
        />
      </div>

      {/* Tab Content */}
      {tab === 'stickers' && (
        <div className="grid grid-cols-6 gap-1.5">
          {EDITOR_STICKERS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onInsertSticker(emoji)}
              className="h-9 rounded-lg bg-white/5 hover:bg-white/15 text-xl flex items-center justify-center cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {tab === 'emoji' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {EMOJI_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setEmojiCategory(cat.id)}
                title={cat.label}
                className={`px-2 py-1 rounded-lg text-sm cursor-pointer shrink-0 ${
                  emojiCategory === cat.id ? 'bg-[#2563EB]/30 ring-1 ring-[#3B82F6]' : 'bg-white/5 hover:bg-white/10'
                }`}
              >
                {cat.icon}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {activeEmojiList.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onInsertSticker(em)}
                className="h-9 rounded-lg bg-white/5 hover:bg-white/15 text-xl flex items-center justify-center cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'gifs' && (
        <div className="py-5 text-center space-y-1.5 rounded-xl bg-white/[0.03] border border-white/10 px-3">
          {savedGifs.length === 0 ? (
            <>
              <p className="text-xs font-semibold text-white/80">No saved GIFs yet</p>
              <p className="text-[11px] text-white/50">
                Save GIFs from your LaLao chats and they will appear here for your Cycles.
              </p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
