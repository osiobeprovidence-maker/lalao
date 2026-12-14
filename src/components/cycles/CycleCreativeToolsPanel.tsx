import React, { useState, useRef, useEffect } from 'react';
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
  Mic,
  Square,
  Trash2,
  Check,
  Plus,
  FolderOpen,
  Pencil,
} from 'lucide-react';
import unicodeEmojiData from 'unicode-emoji-json';
import { api } from '../../../convex/_generated/api';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { validateCycleLinkUrl } from '../../utils/cycleEditorEngine';
import {
  AUDIO_DISCOVERY_TABS,
  AUDIO_VISUALIZER_STYLES,
  filterAudioTracks,
  formatAudioTime,
  clampAudioSegment,
  type AudioDiscoveryTab,
  type CycleAudioConfig,
} from '../../utils/cycleAudioExperience';

export type CycleAudioSelection = CycleAudioConfig;

interface CycleCreativeToolsPanelProps {
  onInsertSticker: (emoji: string) => void;
  onInsertImageSticker?: (imageUrl: string) => void;
  onInsertLink: (url: string) => void;
  onInsertLocation: (label: string) => void;
  onInsertWeather: (label: string) => void;
  onAddPhoto: () => void;
  selectedAudio: CycleAudioSelection | null;
  onSelectAudio: (audio: CycleAudioSelection | null) => void;
  onToast: (msg: string) => void;
}

type CreativeMode =
  | 'stickers'
  | 'emoji'
  | 'gifs'
  | 'link'
  | 'location'
  | 'weather'
  | 'photo'
  | 'audio';

const UNICODE_EMOJI_GROUPS = [
  { id: 'Smileys & Emotion', icon: '😀', label: 'Smileys & Emotion' },
  { id: 'People & Body', icon: '👋', label: 'People & Body' },
  { id: 'Animals & Nature', icon: '🦁', label: 'Animals & Nature' },
  { id: 'Food & Drink', icon: '🍕', label: 'Food & Drink' },
  { id: 'Travel & Places', icon: '✈️', label: 'Travel & Places' },
  { id: 'Activities', icon: '⚽️', label: 'Activities' },
  { id: 'Objects', icon: '💡', label: 'Objects' },
  { id: 'Symbols', icon: '✨', label: 'Symbols' },
  { id: 'Flags', icon: '🇳🇬', label: 'Flags' },
] as const;

const SKIN_TONES = [
  { id: '', label: 'Default', swatch: '#FBBF24' },
  { id: '\u{1F3FB}', label: 'Light', swatch: '#FDE2C8' },
  { id: '\u{1F3FC}', label: 'Medium-Light', swatch: '#E2B48E' },
  { id: '\u{1F3FD}', label: 'Medium', swatch: '#C68B59' },
  { id: '\u{1F3FE}', label: 'Medium-Dark', swatch: '#8D5524' },
  { id: '\u{1F3FF}', label: 'Dark', swatch: '#4A2C16' },
] as const;

const ALL_UNICODE_EMOJIS = Object.entries(
  unicodeEmojiData as Record<string, { name: string; group: string; skin_tone_support?: boolean }>,
).map(([char, meta]) => ({
  char,
  name: meta.name || '',
  group: meta.group || 'Symbols',
  skinToneSupport: Boolean(meta.skin_tone_support),
}));

export const CycleCreativeToolsPanel: React.FC<CycleCreativeToolsPanelProps> = ({
  onInsertSticker,
  onInsertImageSticker,
  onInsertLink,
  onInsertLocation,
  onInsertWeather,
  onAddPhoto,
  selectedAudio,
  onSelectAudio,
  onToast,
}) => {
  // Single active creative mode: only ONE panel is visible at a time
  const [activeMode, setActiveMode] = useState<CreativeMode>('stickers');
  const [search, setSearch] = useState('');
  const [emojiCategory, setEmojiCategory] = useState<string>('Smileys & Emotion');
  const [skinTone, setSkinTone] = useState<string>('');
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('lalao_recent_emojis');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // User-managed Sticker Library state
  const [stickerSubTab, setStickerSubTab] = useState<'my_stickers' | 'collections' | 'add'>('my_stickers');
  const [stickerRefreshKey, setStickerRefreshKey] = useState(0);
  const [stickerCollectionName, setStickerCollectionName] = useState('My Stickers');
  const [selectedCollectionFilter, setSelectedCollectionFilter] = useState<string | null>(null);
  const [renamingCollection, setRenamingCollection] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [uploadingSticker, setUploadingSticker] = useState(false);
  const stickerFileRef = useRef<HTMLInputElement | null>(null);

  const { data: userStickerData } = useSocialBackendQuery<{
    stickers: Array<{ id: string; collectionName: string; title: string; imageUrl: string; mimeType: string }>;
    collections: string[];
  }>(api.social.getDiscoverablePeople, 'listUserStickers', {}, stickerRefreshKey, activeMode === 'stickers');

  const addUserStickerMutation = useBackendMutation(null, 'app-social', 'addUserSticker');
  const renameCollectionMutation = useBackendMutation(null, 'app-social', 'renameStickerCollection');
  const deleteUserStickerMutation = useBackendMutation(null, 'app-social', 'deleteUserSticker');

  // Link state
  const [linkInput, setLinkInput] = useState('');
  const [linkErr, setLinkErr] = useState<string | null>(null);

  // Location state
  const [locationInput, setLocationInput] = useState('');
  const [loadingGeo, setLoadingGeo] = useState(false);

  // Weather state
  const [loadingWeather, setLoadingWeather] = useState(false);

  // Audio Library + Upload + Record state
  const [audioSearch, setAudioSearch] = useState('');
  const [audioTab, setAudioTab] = useState<AudioDiscoveryTab>('for_you');
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState(0);
  const [recentAudioIds, setRecentAudioIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('lalao_recent_audio_ids');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const audioFileRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);

  const { data: audioLibrary } = useSocialBackendQuery<any[]>(
    api.social.getDiscoverablePeople,
    'listCycleAudioLibrary',
    { query: audioSearch },
    0,
    activeMode === 'audio',
  );
  const generateUploadUrl = useBackendMutation(null, 'app-social', 'generateUploadUrl');
  const uploadCycleAudio = useBackendMutation(null, 'app-social', 'uploadCycleAudio');

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.src = '';
      }
    };
  }, [recordedUrl]);

  const handleConfirmLink = () => {
    const check = validateCycleLinkUrl(linkInput);
    if (!check.valid || !check.normalized) {
      setLinkErr(check.error || 'Enter a valid URL');
      return;
    }
    onInsertLink(check.normalized);
    setLinkInput('');
    setLinkErr(null);
    onToast('Link added to Cycle');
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
          if (!cw || typeof cw.temperature !== 'number') throw new Error('Weather unavailable');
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

  const uploadAudioBlobToLibrary = async (blob: Blob, title: string, durationSec = 0) => {
    setUploadingAudio(true);
    try {
      const uploadMeta: any = await generateUploadUrl({});
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');
      const res = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
      });
      if (!res.ok) throw new Error('Audio upload failed');
      const audioUrl = uploadMeta?.publicUrl;
      if (!audioUrl) throw new Error('Audio URL unavailable');
      const saved: any = await uploadCycleAudio({
        title: title.slice(0, 60) || 'My Audio',
        audioUrl,
        durationSeconds: durationSec,
        isPublic: true,
      });
      const nextAudio: CycleAudioSelection = {
        id: saved?.id || `aud_${Date.now()}`,
        title: title.slice(0, 60) || 'My Audio',
        creatorName: 'You',
        audioUrl,
        durationSeconds: durationSec || 30,
        startSeconds: 0,
        clipDurationSeconds: Math.min(15, durationSec || 15),
        showVisualizer: true,
        visualizerStyle: 'classic_equalizer',
        visualizerX: 0.5,
        visualizerY: 0.78,
        showSoundInfo: true,
      };
      onSelectAudio(nextAudio);
      setRecentAudioIds((prev) => {
        const next = [nextAudio.id, ...prev.filter((id) => id !== nextAudio.id)].slice(0, 20);
        try { localStorage.setItem('lalao_recent_audio_ids', JSON.stringify(next)); } catch {}
        return next;
      });
      onToast(`Added "${title}" to your Cycle and LaLao Audio Library`);
    } catch (err: any) {
      onToast(err?.message || 'Could not upload audio');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleUploadPersonalAudio = async (file: File) => {
    if (!file.type.startsWith('audio/')) {
      onToast('Select a valid audio file.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      onToast('Audio file exceeds 15 MB limit.');
      return;
    }
    const title = file.name.replace(/\.[^/.]+$/, '') || 'My Audio';
    await uploadAudioBlobToLibrary(file, title);
  };

  const handleStartRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onToast('Microphone permission denied or unavailable.');
    }
  };

  const handleStopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleDiscardRecording = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setRecordingSeconds(0);
  };

  const handleUploadStickerFile = async (file: File) => {
    const allowed = ['image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      onToast('Only PNG, WebP, and GIF sticker images are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onToast('Sticker image must be under 5 MB.');
      return;
    }
    setUploadingSticker(true);
    try {
      const uploadMeta: any = await generateUploadUrl({});
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');
      const res = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) throw new Error('Sticker upload failed');
      const imageUrl = uploadMeta?.publicUrl;
      if (!imageUrl) throw new Error('Sticker URL unavailable');
      const title = file.name.replace(/\.[^/.]+$/, '').slice(0, 50) || 'Sticker';
      await addUserStickerMutation({
        imageUrl,
        mimeType: file.type,
        collectionName: stickerCollectionName.trim() || 'My Stickers',
        title,
      });
      setStickerRefreshKey((k) => k + 1);
      setStickerSubTab('my_stickers');
      onToast('Sticker added to your library!');
    } catch (err: any) {
      onToast(err?.message || 'Could not upload sticker');
    } finally {
      setUploadingSticker(false);
    }
  };

  const handleSelectEmoji = (char: string) => {
    onInsertSticker(char);
    setRecentEmojis((prev) => {
      const next = [char, ...prev.filter((e) => e !== char)].slice(0, 18);
      try {
        localStorage.setItem('lalao_recent_emojis', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const userStickers = userStickerData?.stickers ?? [];
  const userCollections = userStickerData?.collections ?? [];
  const visibleStickers = userStickers.filter((s) => {
    const matchesCol = !selectedCollectionFilter || s.collectionName === selectedCollectionFilter;
    const q = search.trim().toLowerCase();
    const matchesQ = !q || s.title.toLowerCase().includes(q) || s.collectionName.toLowerCase().includes(q);
    return matchesCol && matchesQ;
  });

  const filteredUnicodeEmojis = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = q
      ? ALL_UNICODE_EMOJIS.filter(
          (e) => e.name.toLowerCase().includes(q) || e.group.toLowerCase().includes(q),
        )
      : ALL_UNICODE_EMOJIS.filter((e) => e.group === emojiCategory);
    return base.slice(0, 120);
  }, [search, emojiCategory]);

  return (
    <div className="space-y-3">
      {/* Top Creative Tool Selector (Link, Location, Weather, Photo, Audio) */}
      <div className="grid grid-cols-5 gap-1.5">
        {(
          [
            { id: 'link', label: 'Link', icon: Link2 },
            { id: 'location', label: 'Location', icon: MapPin },
            { id: 'weather', label: 'Weather', icon: CloudSun },
            { id: 'photo', label: 'Photo', icon: ImagePlus },
            { id: 'audio', label: 'Audio', icon: Music },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveMode(item.id)}
              className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold cursor-pointer transition-colors ${
                active || (item.id === 'audio' && selectedAudio)
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white/5 text-white/80 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Stickers | Emoji | GIFs Switcher Row */}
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
            onClick={() => setActiveMode(t.id)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeMode === t.id ? 'bg-[#2563EB] text-white' : 'text-white/60 hover:bg-white/5'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* CONTEXT-AWARE PANEL: ONLY the active tool's interface renders below */}

      {/* STRICTLY SEPARATED USER-MANAGED STICKER LIBRARY (ZERO EMOJIS AS PLACEHOLDERS) */}
      {activeMode === 'stickers' && (
        <div className="space-y-2.5">
          <input
            ref={stickerFileRef}
            type="file"
            accept="image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadStickerFile(f);
              e.target.value = '';
            }}
          />

          {/* Sub-tabs: My Stickers | My Collections | Add Stickers */}
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'my_stickers', label: 'My Stickers' },
                { id: 'collections', label: 'Collections' },
                { id: 'add', label: '+ Add' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setStickerSubTab(st.id);
                  if (st.id === 'my_stickers') setSelectedCollectionFilter(null);
                }}
                className={`flex-1 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  stickerSubTab === st.id
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-white/5 text-white/65 hover:bg-white/10'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {stickerSubTab === 'add' ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2.5">
              <span className="block text-xs font-bold text-white">Upload Sticker Image</span>
              <p className="text-[11px] text-white/55">
                Supports PNG, transparent PNG, WebP, and GIF (max 5 MB).
              </p>
              <input
                type="text"
                value={stickerCollectionName}
                onChange={(e) => setStickerCollectionName(e.target.value)}
                placeholder="Collection name (e.g. My Stickers)"
                className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-white focus:border-[#3B82F6] focus:outline-none"
              />
              <button
                type="button"
                disabled={uploadingSticker}
                onClick={() => stickerFileRef.current?.click()}
                className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingSticker ? 'Uploading...' : 'Choose Sticker File'}
              </button>
            </div>
          ) : stickerSubTab === 'collections' ? (
            <div className="space-y-1.5">
              {userCollections.length === 0 ? (
                <div className="py-5 text-center space-y-2 rounded-xl bg-white/[0.03] border border-white/10 px-3">
                  <p className="text-xs font-semibold text-white/75">No sticker collections yet.</p>
                  <button
                    type="button"
                    onClick={() => setStickerSubTab('add')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Stickers
                  </button>
                </div>
              ) : (
                userCollections.map((col) => (
                  <div
                    key={col}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-2"
                  >
                    {renamingCollection === col ? (
                      <div className="flex items-center gap-1 flex-1">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className="flex-1 rounded bg-black/50 border border-white/15 px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (renameDraft.trim()) {
                              await renameCollectionMutation({ oldName: col, newName: renameDraft.trim() });
                              setStickerRefreshKey((k) => k + 1);
                            }
                            setRenamingCollection(null);
                          }}
                          className="p-1 rounded bg-[#2563EB] text-white cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCollectionFilter(col);
                            setStickerSubTab('my_stickers');
                          }}
                          className="flex items-center gap-2 text-xs font-semibold text-white truncate cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                          <span className="truncate">{col}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingCollection(col);
                            setRenameDraft(col);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-white/60 cursor-pointer"
                          title="Rename collection"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : userStickers.length === 0 ? (
            <div className="py-6 text-center space-y-2.5 rounded-xl bg-white/[0.03] border border-white/10 px-3">
              <p className="text-xs font-semibold text-white/80">No stickers available yet.</p>
              <button
                type="button"
                onClick={() => setStickerSubTab('add')}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Stickers
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search my stickers..."
                  className="w-full rounded-lg bg-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
                />
              </div>
              <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto">
                {visibleStickers.map((stk) => (
                  <div key={stk.id} className="relative group rounded-xl bg-white/5 p-1.5 border border-white/10">
                    <button
                      type="button"
                      onClick={() => onInsertImageSticker?.(stk.imageUrl)}
                      className="w-full aspect-square flex items-center justify-center cursor-pointer"
                      title={stk.title}
                    >
                      <img src={stk.imageUrl} alt={stk.title} className="max-w-full max-h-full object-contain" />
                    </button>
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await deleteUserStickerMutation({ stickerId: stk.id });
                        setStickerRefreshKey((k) => k + 1);
                        onToast('Sticker deleted');
                      }}
                      className="absolute -top-1 -right-1 hidden group-hover:flex w-5 h-5 rounded-full bg-rose-600 text-white items-center justify-center cursor-pointer"
                      title="Delete sticker"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* COMPLETE OFFICIAL UNICODE EMOJI LIBRARY (9 Categories + Skin Tones + Recent + Search) */}
      {activeMode === 'emoji' && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search all Unicode emojis..."
              className="w-full rounded-lg bg-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
            />
          </div>

          {/* Skin Tone Variations */}
          <div className="flex items-center justify-between gap-1 px-0.5">
            <span className="text-[10px] font-semibold text-white/50">Skin tone</span>
            <div className="flex items-center gap-1.5">
              {SKIN_TONES.map((st) => (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => setSkinTone(st.id)}
                  title={st.label}
                  className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                    skinTone === st.id ? 'ring-2 ring-[#3B82F6] scale-110' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: st.swatch }}
                />
              ))}
            </div>
          </div>

          {/* 9 Official Unicode Categories */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {UNICODE_EMOJI_GROUPS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setEmojiCategory(cat.id);
                  setSearch('');
                }}
                title={cat.label}
                className={`px-2 py-1 rounded-lg text-sm cursor-pointer shrink-0 ${
                  emojiCategory === cat.id && !search
                    ? 'bg-[#2563EB]/30 ring-1 ring-[#3B82F6]'
                    : 'bg-white/5 hover:bg-white/10'
                }`}
              >
                {cat.icon}
              </button>
            ))}
          </div>

          {/* Recently Used Emojis */}
          {recentEmojis.length > 0 && !search && (
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-white/45">Recent</span>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {recentEmojis.slice(0, 8).map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleSelectEmoji(em)}
                    className="h-8 w-8 rounded-lg bg-white/5 hover:bg-white/15 text-lg flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Scrollable Emoji Grid */}
          <div className="grid grid-cols-6 gap-1 max-h-40 overflow-y-auto pr-0.5">
            {filteredUnicodeEmojis.map((em) => {
              const displayChar = em.skinToneSupport && skinTone ? `${em.char}${skinTone}` : em.char;
              return (
                <button
                  key={`${em.char}-${em.name}`}
                  type="button"
                  title={em.name}
                  onClick={() => handleSelectEmoji(displayChar)}
                  className="h-9 rounded-lg bg-white/5 hover:bg-white/15 text-xl flex items-center justify-center cursor-pointer"
                >
                  {displayChar}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeMode === 'gifs' && (
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search GIFs..."
              className="w-full rounded-lg bg-white/10 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
            />
          </div>
          <div className="py-5 text-center space-y-1.5 rounded-xl bg-white/[0.03] border border-white/10 px-3">
            <p className="text-xs font-semibold text-white/80">No saved GIFs yet</p>
            <p className="text-[11px] text-white/50">
              Save GIFs from your LaLao chats and they will appear here for your Cycles.
            </p>
          </div>
        </div>
      )}

      {activeMode === 'link' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2.5">
          <span className="block text-xs font-bold text-white">Insert Clickable Link</span>
          <input
            type="url"
            value={linkInput}
            onChange={(e) => {
              setLinkInput(e.target.value);
              if (linkErr) setLinkErr(null);
            }}
            placeholder="https://example.com"
            className="w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-white focus:border-[#3B82F6] focus:outline-none"
          />
          {linkErr && <p className="text-[11px] text-rose-400">{linkErr}</p>}
          <button
            type="button"
            onClick={handleConfirmLink}
            className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
          >
            Add Link Element
          </button>
        </div>
      )}

      {activeMode === 'location' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2.5">
          <span className="block text-xs font-bold text-white">Add Location</span>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder="City or place (e.g. Lagos, Nigeria)"
              className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-2 text-xs text-white focus:border-[#3B82F6] focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingGeo}
              onClick={handleUseCurrentLocation}
              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white cursor-pointer shrink-0"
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
            }}
            className="w-full py-2 rounded-lg bg-[#2563EB] disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
          >
            Add Location Element
          </button>
        </div>
      )}

      {activeMode === 'weather' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 space-y-2.5 text-center">
          <CloudSun className="w-6 h-6 text-[#3B82F6] mx-auto" />
          <p className="text-xs font-bold text-white">Live Weather Sticker</p>
          <p className="text-[11px] text-white/55">
            Fetches current temperature and weather conditions for your location.
          </p>
          <button
            type="button"
            disabled={loadingWeather}
            onClick={handleFetchRealWeather}
            className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
          >
            {loadingWeather ? 'Fetching live weather...' : 'Add Live Weather'}
          </button>
        </div>
      )}

      {activeMode === 'photo' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 space-y-2.5 text-center">
          <ImagePlus className="w-6 h-6 text-[#3B82F6] mx-auto" />
          <p className="text-xs font-bold text-white">Add Photo</p>
          <p className="text-[11px] text-white/55">
            Select another image or video from your device gallery.
          </p>
          <button
            type="button"
            onClick={onAddPhoto}
            className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
          >
            Choose Photo from Device
          </button>
        </div>
      )}

      {/* EXCLUSIVE AUDIO MODE 2.0: Discovery Tabs + Preview + Visualizer & Segment Controls + Upload + Record */}
      {activeMode === 'audio' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">LaLao Audio Library</span>
            {playingAudioId && (
              <span className="text-[10px] font-mono text-[#60A5FA]">
                Playing {formatAudioTime(audioProgress)}
              </span>
            )}
          </div>
          <audio
            ref={audioPreviewRef}
            className="hidden"
            onTimeUpdate={(e) => setAudioProgress(e.currentTarget.currentTime)}
            onEnded={() => {
              setPlayingAudioId(null);
              setAudioProgress(0);
            }}
          />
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

          {/* Attached Sound Controls: Segment, Visualizer Style, Sound Info Toggle */}
          {selectedAudio && (
            <div className="rounded-xl bg-[#2563EB]/15 border border-[#3B82F6]/40 p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-white">
                  🎵 {selectedAudio.title}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectAudio(null)}
                  className="text-rose-300 hover:text-rose-200 text-[11px] font-bold cursor-pointer shrink-0"
                >
                  Remove
                </button>
              </div>

              {/* Start Position & Clip Duration */}
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-white/70">
                  <span>Start: {formatAudioTime(selectedAudio.startSeconds)}</span>
                  <span>Clip: {selectedAudio.clipDurationSeconds}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, (selectedAudio.durationSeconds || 30) - selectedAudio.clipDurationSeconds)}
                  value={selectedAudio.startSeconds}
                  onChange={(e) => {
                    const clamped = clampAudioSegment(
                      selectedAudio.durationSeconds || 30,
                      Number(e.target.value),
                      selectedAudio.clipDurationSeconds,
                    );
                    onSelectAudio({ ...selectedAudio, ...clamped });
                  }}
                  className="w-full accent-[#2563EB]"
                />
              </div>

              {/* Visualizer Style Selector */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] text-white/70">
                  <span>Audio Visualizer</span>
                  <button
                    type="button"
                    onClick={() => onSelectAudio({ ...selectedAudio, showVisualizer: !selectedAudio.showVisualizer })}
                    className="font-bold text-[#60A5FA] cursor-pointer"
                  >
                    {selectedAudio.showVisualizer ? 'Hide' : 'Show'}
                  </button>
                </div>
                {selectedAudio.showVisualizer && (
                  <div className="grid grid-cols-3 gap-1">
                    {AUDIO_VISUALIZER_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onSelectAudio({ ...selectedAudio, visualizerStyle: st.id })}
                        className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold cursor-pointer truncate ${
                          selectedAudio.visualizerStyle === st.id
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-black/30 text-white/70 hover:bg-black/50'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Sound Info on Photo Toggle */}
              <label className="flex items-center justify-between text-[11px] text-white/80 cursor-pointer">
                <span>Show sound title on photo</span>
                <input
                  type="checkbox"
                  checked={selectedAudio.showSoundInfo}
                  onChange={(e) => onSelectAudio({ ...selectedAudio, showSoundInfo: e.target.checked })}
                  className="accent-[#2563EB]"
                />
              </label>
            </div>
          )}

          {/* Discovery Tabs: For You | Trending | My Sounds | Uploaded | Recent */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {AUDIO_DISCOVERY_TABS.map((dt) => (
              <button
                key={dt.id}
                type="button"
                onClick={() => setAudioTab(dt.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer ${
                  audioTab === dt.id ? 'bg-[#2563EB] text-white' : 'bg-white/5 text-white/65 hover:bg-white/10'
                }`}
              >
                {dt.label}
              </button>
            ))}
          </div>

          {/* 1. Search & Upload Audio */}
          <div className="flex gap-1.5">
            <input
              type="search"
              value={audioSearch}
              onChange={(e) => setAudioSearch(e.target.value)}
              placeholder="Search song, sound, or artist..."
              className="flex-1 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#3B82F6]"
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

          {/* 2. Record Audio Controls */}
          <div className="rounded-lg border border-white/10 bg-black/30 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white/75">Record Audio</span>
              {isRecording && (
                <span className="text-[11px] font-mono text-rose-400">
                  ● {formatAudioTime(recordingSeconds)}
                </span>
              )}
            </div>
            {!recordedBlob ? (
              <button
                type="button"
                onClick={isRecording ? handleStopRecording : () => void handleStartRecording()}
                className={`w-full py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  isRecording
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-white/10 hover:bg-white/15 text-white'
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="w-3.5 h-3.5" />
                    Stop Recording
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    Start Recording
                  </>
                )}
              </button>
            ) : (
              <div className="space-y-2">
                {recordedUrl && <audio src={recordedUrl} controls className="w-full h-8" />}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDiscardRecording}
                    className="flex-1 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-rose-300 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Discard
                  </button>
                  <button
                    type="button"
                    disabled={uploadingAudio}
                    onClick={async () => {
                      await uploadAudioBlobToLibrary(
                        recordedBlob,
                        `Voice Recording (${recordingSeconds}s)`,
                        recordingSeconds,
                      );
                      handleDiscardRecording();
                    }}
                    className="flex-1 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Use Recording
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 3. Shared Library Tracks */}
          <div className="max-h-36 overflow-y-auto space-y-1">
            {(() => {
              const filteredTracks = filterAudioTracks({
                tracks: audioLibrary ?? [],
                tab: audioTab,
                query: audioSearch,
                recentIds: recentAudioIds,
              });
              if (filteredTracks.length === 0) {
                return (
                  <p className="text-[11px] text-white/50 text-center py-3">
                    No audio tracks found. Upload or record audio to add to the LaLao Audio Library.
                  </p>
                );
              }
              return filteredTracks.map((track: any) => (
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
                    className="p-1.5 rounded-full bg-white/10 text-white cursor-pointer"
                    aria-label={playingAudioId === track.id ? 'Pause preview' : 'Play preview'}
                  >
                    {playingAudioId === track.id ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">{track.title}</p>
                    <p className="text-[10px] text-white/50 truncate">
                      {track.creatorName}{track.durationSeconds ? ` · ${formatAudioTime(track.durationSeconds)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const dur = track.durationSeconds || 30;
                      onSelectAudio({
                        id: track.id,
                        title: track.title,
                        creatorName: track.creatorName,
                        audioUrl: track.audioUrl,
                        durationSeconds: dur,
                        startSeconds: 0,
                        clipDurationSeconds: Math.min(15, dur),
                        showVisualizer: true,
                        visualizerStyle: 'classic_equalizer',
                        visualizerX: 0.5,
                        visualizerY: 0.78,
                        showSoundInfo: true,
                      });
                      setRecentAudioIds((prev) => {
                        const next = [track.id, ...prev.filter((id) => id !== track.id)].slice(0, 20);
                        try { localStorage.setItem('lalao_recent_audio_ids', JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="px-2.5 py-1 rounded-md bg-[#2563EB] text-[10px] font-bold text-white cursor-pointer"
                  >
                    Use
                  </button>
                </div>
              ));
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
