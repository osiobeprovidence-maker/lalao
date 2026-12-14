import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  FlipHorizontal2,
  RotateCw,
  Pencil,
  Eraser,
  Smile,
  Type,
  Shapes,
  Download,
  Undo2,
  Redo2,
  Trash2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Link2,
  ArrowLeft,
  Check,
  Upload,
  Globe,
  Users,
  Heart,
  UserCheck,
  UserX,
  Search,
  MessageSquare,
  UserCircle2,
  Clock,
  AlignLeft,
  AlignCenter,
  AlignRight,
  ChevronRight,
} from 'lucide-react';
import { useLalao } from '../../context/LalaoContext';
import { compressImage } from '../../lib/imageCompression';
import { useBackendMutation } from '../../hooks/useSupabaseBackend';
import { useSocialBackendQuery } from '../../hooks/useSocialBackendQuery';
import { api } from '../../../convex/_generated/api';
import { Avatar } from '../common/Avatar';
import { CycleCreativeToolsPanel, type CycleAudioSelection } from './CycleCreativeToolsPanel';
import { AnimatedAudioVisualizer } from './AnimatedAudioVisualizer';
import {
  clampCycleMusicDuration,
  clampCycleTrimRange,
  clampVisualizerScale,
  createFreshCycleDraftSession,
  CYCLE_DURATION_EXCEEDED_MESSAGE,
  formatAudioTime,
  MAX_CYCLE_DURATION_SECONDS,
  resolveVideoAudioPriority,
  validateCycleVideoDuration,
} from '../../utils/cycleAudioExperience';
import {
  type CycleAudience,
  type EditorTool,
  type ShapeType,
  type TextAlign,
  type DrawStroke,
  type StickerLayer,
  type TextLayer,
  type ShapeLayer,
  type CycleEditorHistory,
  EDITOR_COLOR_PALETTE,
  EDITOR_STICKERS,
  SHAPE_TYPES,
  createInitialHistory,
  pushEditorState,
  undoEditorState,
  redoEditorState,
  rotateClockwise,
  validateCycleLinkUrl,
  drawShapeOnContext,
  renderEditedImageToBlob,
  isAnimatedStickerUrl,
} from '../../utils/cycleEditorEngine';

interface CreateCycleModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ComposerStage = 'pick' | 'edit' | 'publish';
type SelectedLayerRef =
  | { kind: 'sticker'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'shape'; id: string }
  | null;

interface MediaItem {
  id: string;
  file: File;
  url: string;
  type: 'image' | 'video';
}

export const CreateCycleModal: React.FC<CreateCycleModalProps> = ({ isOpen, onClose }) => {
  const { postCycleStory, triggerShareToast, location, currentUser, messageContacts } = useLalao();
  const generateUploadUrlMutation = useBackendMutation(null, 'app-social', 'generateUploadUrl');
  const { data: cycleSettings } = useSocialBackendQuery<{
    defaultAudience: CycleAudience;
    closeFriendIds: string[];
    selectedUserIds: string[];
    excludedUserIds: string[];
    allowComments: boolean;
    postToProfile: boolean;
    linkForLinkEnabled: boolean;
    publishingIdentity: string;
  }>(api.social.getDiscoverablePeople, 'getCycleSettings', {}, 0, isOpen);

  useEffect(() => {
    if (!cycleSettings) return;
    const saved = cycleSettings.defaultAudience;
    if (saved === 'everyone' || saved === 'close_friends' || saved === 'my_contacts') {
      setAudience(saved);
    }
    setCloseFriendIds(cycleSettings.closeFriendIds ?? []);
    setSelectedUserIds(cycleSettings.selectedUserIds ?? []);
    setExcludedUserIds(cycleSettings.excludedUserIds ?? []);
    setAllowComments(cycleSettings.allowComments !== false);
    setPostToProfile(cycleSettings.postToProfile !== false);
  }, [cycleSettings]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const strokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [stage, setStage] = useState<ComposerStage>('pick');
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);

  // Editor state + undo/redo history
  const [history, setHistory] = useState<CycleEditorHistory>(() => createInitialHistory());
  const [toolsOpen, setToolsOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<EditorTool>('pen');
  const [activeColor, setActiveColor] = useState('#2563EB');
  const [brushSize, setBrushSize] = useState(6);
  const [eraserSize, setEraserSize] = useState(18);
  const [textDraft, setTextDraft] = useState('');
  const [textSize, setTextSize] = useState(24);
  const [textAlign, setTextAlign] = useState<TextAlign>('center');
  const [selectedLayer, setSelectedLayer] = useState<SelectedLayerRef>(null);

  // Drawing pointer state
  const isDrawingRef = useRef(false);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const draggingLayerRef = useRef<{ kind: 'sticker' | 'text' | 'shape'; id: string } | null>(null);

  // Video playback & 60-second duration/trim state
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number>(0);
  const [trimStartSeconds, setTrimStartSeconds] = useState<number>(0);
  const [trimEndSeconds, setTrimEndSeconds] = useState<number>(0);

  // Publish details (Post Cycle Audience & Privacy + Link-for-Link)
  const [caption, setCaption] = useState('');
  const [cycleLink, setCycleLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [audience, setAudience] = useState<CycleAudience>('everyone');
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [excludedUserIds, setExcludedUserIds] = useState<string[]>([]);
  const [allowComments, setAllowComments] = useState(true);
  const [postToProfile, setPostToProfile] = useState(true);
  const [pickerMode, setPickerMode] = useState<'close_friends' | 'selected_users' | 'exclude' | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [editedPreviewUrl, setEditedPreviewUrl] = useState<string | null>(null);
  const [selectedAudio, setSelectedAudio] = useState<CycleAudioSelection | null>(null);
  const [isPhotoAudioPlaying, setIsPhotoAudioPlaying] = useState(false);
  const photoAudioRef = useRef<HTMLAudioElement | null>(null);
  const draggingAudioVizRef = useRef(false);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);

  // Stop previous audio and load new source cleanly when audio changes or composer closes
  useEffect(() => {
    const el = photoAudioRef.current;
    if (!isOpen || !selectedAudio) {
      if (el) {
        el.pause();
        el.currentTime = 0;
      }
      setIsPhotoAudioPlaying(false);
      return;
    }
    if (el) {
      el.pause();
      el.src = selectedAudio.audioUrl;
      el.muted = isMuted;
      el.currentTime = selectedAudio.startSeconds || 0;
      el.load();
      if (!isMuted && isPlaying) {
        el.play().then(
          () => setIsPhotoAudioPlaying(true),
          () => setIsPhotoAudioPlaying(false),
        );
      } else {
        setIsPhotoAudioPlaying(false);
      }
    }
  }, [isOpen, selectedAudio?.audioUrl]);

  const handleTogglePhotoAudio = useCallback(async () => {
    const el = photoAudioRef.current;
    if (!el || !selectedAudio) return;
    if (!el.paused) {
      el.pause();
      setIsPhotoAudioPlaying(false);
      return;
    }
    try {
      if (el.src !== selectedAudio.audioUrl) {
        el.src = selectedAudio.audioUrl;
        el.load();
      }
      const startAt = selectedAudio.startSeconds || 0;
      const endAt = startAt + (selectedAudio.clipDurationSeconds || 15);
      if (el.currentTime < startAt || el.currentTime >= endAt) {
        el.currentTime = startAt;
      }
      await el.play();
      setIsPhotoAudioPlaying(true);
    } catch {
      setIsPhotoAudioPlaying(false);
      triggerShareToast('Could not play this audio track.');
    }
  }, [selectedAudio, triggerShareToast]);

  const selectablePeople = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const u of [...(messageContacts ?? [])]) {
      const uid = String(u?.id || u?._id || '');
      if (uid && uid !== currentUser?.id && !map.has(uid)) {
        map.set(uid, {
          id: uid,
          name: u.name || 'Lalao User',
          username: u.username || 'user',
          avatar: u.avatar || u.avatarUrl || '',
        });
      }
    }
    const list = [...map.values()];
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q),
    );
  }, [messageContacts, currentUser?.id, pickerSearch]);

  const togglePickerUser = (uid: string) => {
    const setter =
      pickerMode === 'close_friends'
        ? setCloseFriendIds
        : pickerMode === 'selected_users'
          ? setSelectedUserIds
          : setExcludedUserIds;
    setter((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const snapshot = history.present;
  const activeMedia = mediaItems[activeMediaIdx] ?? null;

  const videoDurationCheck = useMemo(
    () =>
      activeMedia?.type === 'video' && videoDurationSeconds > 0
        ? validateCycleVideoDuration(videoDurationSeconds, trimStartSeconds, trimEndSeconds || videoDurationSeconds)
        : { effectiveDuration: 0, isValid: true, needsTrim: false, message: null },
    [activeMedia?.type, videoDurationSeconds, trimStartSeconds, trimEndSeconds],
  );

  // Trigger native file picker immediately when opened with no media yet
  useEffect(() => {
    if (isOpen && mediaItems.length === 0) {
      setStage('pick');
      const timer = window.setTimeout(() => {
        fileInputRef.current?.click();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen, mediaItems.length]);

  // Clean up object URLs and reset ALL creative & audio state for a fresh next session
  const cleanupAndClose = useCallback(() => {
    mediaItems.forEach((m) => URL.revokeObjectURL(m.url));
    if (editedPreviewUrl) URL.revokeObjectURL(editedPreviewUrl);
    if (photoAudioRef.current) {
      photoAudioRef.current.pause();
      photoAudioRef.current.src = '';
    }
    const fresh = createFreshCycleDraftSession();
    setMediaItems([]);
    setActiveMediaIdx(0);
    setHistory(createInitialHistory());
    setToolsOpen(false);
    setSelectedLayer(null);
    setSelectedAudio(fresh.selectedAudio);
    setIsPhotoAudioPlaying(fresh.isPhotoAudioPlaying);
    setCaption(fresh.caption);
    setCycleLink(fresh.cycleLink);
    setLinkError(null);
    setEditedPreviewUrl(null);
    setStage('pick');
    onClose();
  }, [mediaItems, editedPreviewUrl, onClose]);

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: MediaItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.type.startsWith('image/') && !f.type.startsWith('video/')) continue;
      if (f.type.startsWith('video/') && f.size > 50 * 1024 * 1024) {
        triggerShareToast(`${f.name} exceeds the 50 MB video limit.`);
        continue;
      }
      added.push({
        id: `m_${Date.now()}_${i}`,
        file: f,
        url: URL.createObjectURL(f),
        type: f.type.startsWith('video/') ? 'video' : 'image',
      });
    }
    if (added.length === 0) return;
    setMediaItems((prev) => [...prev, ...added]);
    setActiveMediaIdx(mediaItems.length);
    setHistory(createInitialHistory());
    setSelectedLayer(null);
    setStage('edit');
  };

  // Re-render freehand strokes & shapes onto the interactive overlay canvas
  const redrawOverlayCanvas = useCallback(() => {
    const canvas = strokeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Draw strokes (pen + eraser)
    const allStrokes = activeStrokeRef.current
      ? [...snapshot.strokes, activeStrokeRef.current]
      : snapshot.strokes;

    for (const stroke of allStrokes) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = (stroke.size / 360) * w;
      if (stroke.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color;
      }
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw shapes on top
    for (const shape of snapshot.shapes) {
      drawShapeOnContext(ctx, shape, w, h);
    }
  }, [snapshot.strokes, snapshot.shapes]);

  useEffect(() => {
    redrawOverlayCanvas();
  }, [redrawOverlayCanvas, stage, activeMediaIdx]);

  const getNormalizedCoords = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = previewBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (!toolsOpen || (activeTool !== 'pen' && activeTool !== 'eraser')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedCoords(e);
    isDrawingRef.current = true;
    activeStrokeRef.current = {
      id: `s_${Date.now()}`,
      tool: activeTool,
      color: activeColor,
      size: activeTool === 'eraser' ? eraserSize : brushSize,
      points: [pt],
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (draggingAudioVizRef.current && selectedAudio) {
      const pt = getNormalizedCoords(e);
      setSelectedAudio((prev) => (prev ? { ...prev, visualizerX: pt.x, visualizerY: pt.y } : prev));
      return;
    }
    if (draggingLayerRef.current) {
      const pt = getNormalizedCoords(e);
      const target = draggingLayerRef.current;
      setHistory((prev) => {
        const p = prev.present;
        if (target.kind === 'sticker') {
          return {
            ...prev,
            present: {
              ...p,
              stickers: p.stickers.map((s) => (s.id === target.id ? { ...s, x: pt.x, y: pt.y } : s)),
            },
          };
        }
        if (target.kind === 'text') {
          return {
            ...prev,
            present: {
              ...p,
              texts: p.texts.map((t) => (t.id === target.id ? { ...t, x: pt.x, y: pt.y } : t)),
            },
          };
        }
        return {
          ...prev,
          present: {
            ...p,
            shapes: p.shapes.map((sh) => (sh.id === target.id ? { ...sh, x: pt.x, y: pt.y } : sh)),
          },
        };
      });
      return;
    }

    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getNormalizedCoords(e);
    activeStrokeRef.current.points.push(pt);
    redrawOverlayCanvas();
  };

  const handleCanvasPointerUp = () => {
    if (draggingAudioVizRef.current) {
      draggingAudioVizRef.current = false;
      return;
    }
    if (draggingLayerRef.current) {
      draggingLayerRef.current = null;
      return;
    }
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    isDrawingRef.current = false;
    activeStrokeRef.current = null;
    if (finished.points.length >= 2) {
      setHistory((prev) =>
        pushEditorState(prev, {
          ...prev.present,
          strokes: [...prev.present.strokes, finished],
        }),
      );
    }
  };

  const handleFlip = () => {
    setHistory((prev) => pushEditorState(prev, { ...prev.present, flipH: !prev.present.flipH }));
  };

  const handleRotate = () => {
    setHistory((prev) =>
      pushEditorState(prev, { ...prev.present, rotation: rotateClockwise(prev.present.rotation) }),
    );
  };

  const handleAddSticker = (emoji: string) => {
    const layer: StickerLayer = {
      id: `st_${Date.now()}`,
      emoji,
      x: 0.5,
      y: 0.45,
      scale: 1,
      rotation: 0,
    };
    setHistory((prev) =>
      pushEditorState(prev, { ...prev.present, stickers: [...prev.present.stickers, layer] }),
    );
    setSelectedLayer({ kind: 'sticker', id: layer.id });
  };

  const handleAddImageSticker = (imageUrl: string) => {
    const layer: StickerLayer = {
      id: `stkimg_${Date.now()}`,
      imageUrl,
      x: 0.5,
      y: 0.45,
      scale: 1,
      rotation: 0,
    };
    setHistory((prev) =>
      pushEditorState(prev, { ...prev.present, stickers: [...prev.present.stickers, layer] }),
    );
    setSelectedLayer({ kind: 'sticker', id: layer.id });
  };

  const handleAddText = () => {
    const trimmed = textDraft.trim();
    if (!trimmed) return;
    const layer: TextLayer = {
      id: `tx_${Date.now()}`,
      text: trimmed,
      x: 0.5,
      y: 0.5,
      fontSize: textSize,
      color: activeColor,
      align: textAlign,
    };
    setHistory((prev) =>
      pushEditorState(prev, { ...prev.present, texts: [...prev.present.texts, layer] }),
    );
    setSelectedLayer({ kind: 'text', id: layer.id });
    setTextDraft('');
  };

  const handleAddShape = (shapeType: ShapeType) => {
    const layer: ShapeLayer = {
      id: `sh_${Date.now()}`,
      shapeType,
      x: 0.5,
      y: 0.5,
      size: 56,
      color: activeColor,
      rotation: 0,
    };
    setHistory((prev) =>
      pushEditorState(prev, { ...prev.present, shapes: [...prev.present.shapes, layer] }),
    );
    setSelectedLayer({ kind: 'shape', id: layer.id });
  };

  const handleDeleteSelectedLayer = () => {
    if (!selectedLayer) return;
    setHistory((prev) => {
      const p = prev.present;
      if (selectedLayer.kind === 'sticker') {
        return pushEditorState(prev, {
          ...p,
          stickers: p.stickers.filter((s) => s.id !== selectedLayer.id),
        });
      }
      if (selectedLayer.kind === 'text') {
        return pushEditorState(prev, {
          ...p,
          texts: p.texts.filter((t) => t.id !== selectedLayer.id),
        });
      }
      return pushEditorState(prev, {
        ...p,
        shapes: p.shapes.filter((sh) => sh.id !== selectedLayer.id),
      });
    });
    setSelectedLayer(null);
  };

  const handleDownload = async () => {
    if (!activeMedia) return;
    try {
      let blob: Blob;
      let filename: string;
      if (activeMedia.type === 'image') {
        blob = await renderEditedImageToBlob(activeMedia.url, snapshot);
        filename = `lalao-cycle-${Date.now()}.png`;
      } else {
        blob = activeMedia.file;
        filename = activeMedia.file.name || `lalao-cycle-${Date.now()}.mp4`;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      triggerShareToast('Media downloaded');
    } catch {
      triggerShareToast('Could not download edited media');
    }
  };

  const handleProceedToPublish = async () => {
    if (!activeMedia) return;
    if (activeMedia.type === 'video' && !videoDurationCheck.isValid) {
      triggerShareToast(CYCLE_DURATION_EXCEEDED_MESSAGE);
      return;
    }
    setToolsOpen(false);
    setSelectedLayer(null);
    if (activeMedia.type === 'image') {
      try {
        const blob = await renderEditedImageToBlob(activeMedia.url, snapshot, 720, 1280);
        if (editedPreviewUrl) URL.revokeObjectURL(editedPreviewUrl);
        setEditedPreviewUrl(URL.createObjectURL(blob));
      } catch {
        setEditedPreviewUrl(activeMedia.url);
      }
    } else {
      setEditedPreviewUrl(activeMedia.url);
    }
    setStage('publish');
  };

  const handlePublishCycle = async () => {
    if (!activeMedia || isPublishing) return;
    if (activeMedia.type === 'video' && !videoDurationCheck.isValid) {
      triggerShareToast(CYCLE_DURATION_EXCEEDED_MESSAGE);
      return;
    }
    if (audience === 'selected_users' && selectedUserIds.length === 0) {
      triggerShareToast('Select at least one person for Selected Users.');
      return;
    }
    const linkCheck = validateCycleLinkUrl(cycleLink);
    if (!linkCheck.valid) {
      setLinkError(linkCheck.error ?? 'Invalid URL');
      return;
    }
    setLinkError(null);
    setIsPublishing(true);

    try {
      let fileToUpload: Blob | File = activeMedia.file;
      if (activeMedia.type === 'image') {
        const renderedBlob = await renderEditedImageToBlob(activeMedia.url, snapshot, 1080, 1920);
        const renderedFile = new File([renderedBlob], `cycle-${Date.now()}.png`, { type: 'image/png' });
        fileToUpload = await compressImage(renderedFile, {
          maxWidth: 1080,
          maxHeight: 1920,
          quality: 0.86,
        });
      }

      const uploadMeta: any = await generateUploadUrlMutation({});
      const signedUrl = typeof uploadMeta === 'string' ? uploadMeta : uploadMeta?.uploadUrl;
      if (!signedUrl) throw new Error('Unable to generate upload URL');

      const uploadRes = await fetch(signedUrl, {
        method: typeof uploadMeta === 'string' ? 'POST' : 'PUT',
        headers: { 'Content-Type': fileToUpload.type || 'application/octet-stream' },
        body: fileToUpload,
      });
      if (!uploadRes.ok) throw new Error('Media upload failed');

      let storageId: string | undefined = typeof uploadMeta === 'object' ? uploadMeta?.storageId : undefined;
      if (!storageId) {
        try {
          const body = await uploadRes.json();
          storageId = body?.storageId;
        } catch {}
      }
      const mediaUrl: string | undefined =
        typeof uploadMeta === 'object' && typeof uploadMeta?.publicUrl === 'string'
          ? uploadMeta.publicUrl
          : undefined;

      const combinedCaption = [caption.trim(), linkCheck.normalized ? `🔗 ${linkCheck.normalized}` : '']
        .filter(Boolean)
        .join('\n');

      const allowedUserIds =
        audience === 'selected_users'
          ? selectedUserIds
          : audience === 'close_friends'
            ? closeFriendIds
            : [];

      await postCycleStory({
        mediaType: activeMedia.type,
        mediaUrl,
        mediaStorageId: storageId,
        caption: combinedCaption || undefined,
        text: combinedCaption || undefined,
        linkUrl: linkCheck.normalized,
        audioId: selectedAudio?.id,
        audioUrl: selectedAudio?.audioUrl,
        audioTitle: selectedAudio?.title,
        creativeElements: [
          ...(selectedAudio
            ? [
                {
                  kind: 'audio_visualizer',
                  audioId: selectedAudio.id,
                  title: selectedAudio.title,
                  artist: selectedAudio.creatorName,
                  audioUrl: selectedAudio.audioUrl,
                  startSeconds: selectedAudio.startSeconds,
                  clipDurationSeconds: selectedAudio.clipDurationSeconds,
                  showVisualizer: selectedAudio.showVisualizer,
                  visualizerStyle: selectedAudio.visualizerStyle,
                  visualizerX: selectedAudio.visualizerX,
                  visualizerY: selectedAudio.visualizerY,
                  visualizerScale: clampVisualizerScale(selectedAudio.visualizerScale ?? 1),
                  showSoundInfo: selectedAudio.showSoundInfo,
                },
              ]
            : []),
          ...snapshot.stickers
            .filter((st) => st.imageUrl && (activeMedia.type === 'video' || isAnimatedStickerUrl(st.imageUrl)))
            .map((st) => ({
              kind: 'animated_sticker',
              id: st.id,
              imageUrl: st.imageUrl,
              x: st.x,
              y: st.y,
              scale: st.scale,
              rotation: st.rotation,
            })),
        ],
        audience,
        allowedUserIds,
        excludedUserIds,
        allowComments,
        postToProfile,
        location: location?.name,
      } as any);

      triggerShareToast('Cycle posted!');
      cleanupAndClose();
    } catch (err: any) {
      console.error('Cycle publish error:', err);
      triggerShareToast(err?.message || 'Failed to publish Cycle. Please try again.');
    } finally {
      setIsPublishing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="create-cycle-composer"
      className="fixed inset-0 z-50 flex flex-col bg-[#0A0A0D] text-white overflow-hidden animate-in fade-in duration-150"
    >
      {/* Hidden native device file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Header Bar */}
      <header className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0F1015]">
        <div className="flex items-center gap-2.5">
          {stage === 'publish' ? (
            <button
              type="button"
              onClick={() => setStage('edit')}
              className="p-2 rounded-full hover:bg-white/10 text-white/80 hover:text-white cursor-pointer"
              aria-label="Back to editor"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : null}
          <h2 className="text-sm font-bold tracking-tight">
            {stage === 'pick'
              ? 'New Cycle'
              : stage === 'edit'
                ? 'Edit Cycle'
                : 'Post Cycle'}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {stage === 'edit' && (
            <>
              <button
                type="button"
                onClick={() => setHistory((h) => undoEditorState(h))}
                disabled={history.past.length === 0}
                aria-label="Undo"
                className="p-2 rounded-full hover:bg-white/10 disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setHistory((h) => redoEditorState(h))}
                disabled={history.future.length === 0}
                aria-label="Redo"
                className="p-2 rounded-full hover:bg-white/10 disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={cleanupAndClose}
            aria-label="Close Cycle composer"
            className="p-2 rounded-full hover:bg-white/10 text-white/80 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* STAGE 1: Native File Picker Fallback */}
      {stage === 'pick' && (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-[#2563EB]/15 border border-[#2563EB]/30 flex items-center justify-center text-[#3B82F6]">
            <Upload className="w-7 h-7" />
          </div>
          <div className="max-w-xs space-y-1">
            <h3 className="text-base font-bold">Choose Photo or Video</h3>
            <p className="text-xs text-white/60">
              Select an image or video from your device to edit and share to your Cycle.
            </p>
          </div>
          <div className="flex items-center gap-3 mt-2">
            <button
              type="button"
              onClick={cleanupAndClose}
              className="px-4 py-2.5 rounded-xl border border-white/15 text-xs font-semibold text-white/80 hover:bg-white/10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
            >
              Select Media
            </button>
          </div>
        </div>
      )}

      {/* STAGE 2: Media Preview & Editing Workspace */}
      {stage === 'edit' && activeMedia && (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Center Portrait Preview + Caption + Bottom Bar */}
          <div className="flex-1 min-h-0 flex flex-col items-center justify-between p-3 md:p-5 overflow-hidden">
            {/* 9:16 Portrait Canvas */}
            <div className="flex-1 min-h-0 w-full flex items-center justify-center">
              <div
                ref={previewBoxRef}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                className="relative h-full max-h-[68vh] md:max-h-[72vh] aspect-[9/16] rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl select-none touch-none"
              >
                {activeMedia.type === 'image' ? (
                  <img
                    src={activeMedia.url}
                    alt="Cycle preview"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none transition-transform duration-150"
                    style={{
                      transform: `scaleX(${snapshot.flipH ? -1 : 1}) rotate(${snapshot.rotation}deg)`,
                    }}
                  />
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      src={activeMedia.url}
                      autoPlay
                      loop
                      playsInline
                      muted={resolveVideoAudioPriority({ hasAddedMusic: Boolean(selectedAudio), userMuted: isMuted }).videoMuted}
                      onLoadedMetadata={(e) => {
                        const dur = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0;
                        setVideoDurationSeconds(dur);
                        setTrimStartSeconds(0);
                        setTrimEndSeconds(dur);
                        if (dur > MAX_CYCLE_DURATION_SECONDS) {
                          triggerShareToast(CYCLE_DURATION_EXCEEDED_MESSAGE);
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        const capEnd = Math.min(
                          trimEndSeconds > trimStartSeconds ? trimEndSeconds : v.duration || MAX_CYCLE_DURATION_SECONDS,
                          trimStartSeconds + MAX_CYCLE_DURATION_SECONDS,
                        );
                        if (v.currentTime >= capEnd) {
                          v.currentTime = trimStartSeconds;
                          if (selectedAudio && photoAudioRef.current) {
                            photoAudioRef.current.currentTime = selectedAudio.startSeconds || 0;
                          }
                        }
                      }}
                      onPlay={() => {
                        if (selectedAudio && photoAudioRef.current && photoAudioRef.current.paused) {
                          void photoAudioRef.current.play().catch(() => {});
                        }
                      }}
                      onPause={() => {
                        if (photoAudioRef.current && !photoAudioRef.current.paused) {
                          photoAudioRef.current.pause();
                        }
                      }}
                      onEnded={() => {
                        if (photoAudioRef.current) {
                          photoAudioRef.current.pause();
                        }
                      }}
                      className="w-full h-full object-contain transition-transform duration-150"
                      style={{
                        transform: `scaleX(${snapshot.flipH ? -1 : 1}) rotate(${snapshot.rotation}deg)`,
                      }}
                    />
                    {videoDurationSeconds > 0 && (
                      <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-[11px] font-semibold text-white">
                        <span>{formatAudioTime(videoDurationCheck.effectiveDuration)}</span>
                        <span className="text-white/50">/</span>
                        <span className={videoDurationCheck.needsTrim ? 'text-red-400' : 'text-emerald-400'}>
                          Max {MAX_CYCLE_DURATION_SECONDS}s
                        </span>
                      </div>
                    )}
                    {videoDurationCheck.needsTrim && (
                      <div className="absolute inset-x-3 bottom-16 z-30 rounded-xl bg-red-950/95 border border-red-400/40 p-3 text-white shadow-xl space-y-2">
                        <p className="text-xs font-semibold leading-snug">{CYCLE_DURATION_EXCEEDED_MESSAGE}</p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const clamped = clampCycleTrimRange(videoDurationSeconds, trimStartSeconds, trimStartSeconds + MAX_CYCLE_DURATION_SECONDS);
                              setTrimStartSeconds(clamped.trimStart);
                              setTrimEndSeconds(clamped.trimEnd);
                              if (videoRef.current) videoRef.current.currentTime = clamped.trimStart;
                              triggerShareToast('Trimmed Cycle video to 60 seconds.');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
                          >
                            Trim to 60s
                          </button>
                          <span className="text-[11px] text-white/75">
                            Current: {formatAudioTime(videoDurationCheck.effectiveDuration)}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (!videoRef.current) return;
                          if (videoRef.current.paused) {
                            void videoRef.current.play().catch(() => {});
                            if (selectedAudio && photoAudioRef.current && !isMuted) {
                              photoAudioRef.current.muted = false;
                              void photoAudioRef.current.play().then(
                                () => setIsPhotoAudioPlaying(true),
                                () => setIsPhotoAudioPlaying(false),
                              );
                            }
                            setIsPlaying(true);
                          } else {
                            videoRef.current.pause();
                            if (photoAudioRef.current && !photoAudioRef.current.paused) {
                              photoAudioRef.current.pause();
                            }
                            setIsPhotoAudioPlaying(false);
                            setIsPlaying(false);
                          }
                        }}
                        aria-label={isPlaying ? 'Pause video' : 'Play video'}
                        className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                      >
                        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextMuted = !isMuted;
                          setIsMuted(nextMuted);
                          const priority = resolveVideoAudioPriority({
                            hasAddedMusic: Boolean(selectedAudio),
                            userMuted: nextMuted,
                          });
                          if (videoRef.current) {
                            videoRef.current.muted = priority.videoMuted;
                            if (!priority.videoMuted) videoRef.current.volume = 1;
                          }
                          if (photoAudioRef.current && selectedAudio) {
                            photoAudioRef.current.muted = !priority.playAddedMusic;
                            if (priority.playAddedMusic && isPlaying) {
                              void photoAudioRef.current.play().then(
                                () => setIsPhotoAudioPlaying(true),
                                () => setIsPhotoAudioPlaying(false),
                              );
                            } else {
                              photoAudioRef.current.pause();
                              setIsPhotoAudioPlaying(false);
                            }
                          }
                        }}
                        aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                        className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                      >
                        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </>
                )}

                {/* Interactive Drawing & Shapes Overlay Canvas */}
                <canvas
                  ref={strokeCanvasRef}
                  width={360}
                  height={640}
                  onPointerDown={handleCanvasPointerDown}
                  className={`absolute inset-0 w-full h-full z-10 ${
                    toolsOpen && (activeTool === 'pen' || activeTool === 'eraser')
                      ? 'cursor-crosshair pointer-events-auto'
                      : 'pointer-events-none'
                  }`}
                />

                {/* Draggable Stickers */}
                {snapshot.stickers.map((st) => {
                  const isSel = selectedLayer?.kind === 'sticker' && selectedLayer.id === st.id;
                  return (
                    <div
                      key={st.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedLayer({ kind: 'sticker', id: st.id });
                        draggingLayerRef.current = { kind: 'sticker', id: st.id };
                      }}
                      style={{
                        left: `${st.x * 100}%`,
                        top: `${st.y * 100}%`,
                        transform: `translate(-50%, -50%) scale(${st.scale}) rotate(${st.rotation}deg)`,
                      }}
                      className={`absolute z-20 cursor-move select-none ${
                        isSel ? 'ring-2 ring-[#3B82F6] rounded-lg p-0.5' : ''
                      }`}
                    >
                      {st.imageUrl ? (
                        <img
                          src={st.imageUrl}
                          alt="Sticker"
                          draggable={false}
                          className="w-20 h-20 object-contain pointer-events-none"
                        />
                      ) : (
                        <span className="text-4xl">{st.emoji}</span>
                      )}
                    </div>
                  );
                })}

                {/* Draggable & Resizable Animated Audio Visualizer & Sound Info Overlay */}
                {selectedAudio && (
                  <>
                    <audio
                      ref={photoAudioRef}
                      src={selectedAudio.audioUrl}
                      preload="auto"
                      className="hidden"
                      onPlay={() => setIsPhotoAudioPlaying(true)}
                      onPause={() => setIsPhotoAudioPlaying(false)}
                      onTimeUpdate={(e) => {
                        const maxClip = clampCycleMusicDuration(
                          selectedAudio.clipDurationSeconds,
                          activeMedia.type === 'video' && videoDurationCheck.effectiveDuration > 0
                            ? videoDurationCheck.effectiveDuration
                            : MAX_CYCLE_DURATION_SECONDS,
                        );
                        const endAt = selectedAudio.startSeconds + maxClip;
                        if (e.currentTarget.currentTime >= endAt) {
                          e.currentTarget.pause();
                          e.currentTarget.currentTime = selectedAudio.startSeconds;
                          setIsPhotoAudioPlaying(false);
                        }
                      }}
                      onEnded={() => setIsPhotoAudioPlaying(false)}
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        draggingAudioVizRef.current = true;
                      }}
                      onTouchStart={(e) => {
                        if (e.touches.length === 2) {
                          e.stopPropagation();
                          draggingAudioVizRef.current = false;
                          const dx = e.touches[0].clientX - e.touches[1].clientX;
                          const dy = e.touches[0].clientY - e.touches[1].clientY;
                          pinchStartDistRef.current = Math.hypot(dx, dy);
                          pinchStartScaleRef.current = selectedAudio.visualizerScale ?? 1;
                        }
                      }}
                      onTouchMove={(e) => {
                        if (e.touches.length === 2 && pinchStartDistRef.current) {
                          e.stopPropagation();
                          const dx = e.touches[0].clientX - e.touches[1].clientX;
                          const dy = e.touches[0].clientY - e.touches[1].clientY;
                          const ratio = Math.hypot(dx, dy) / pinchStartDistRef.current;
                          const nextScale = clampVisualizerScale(pinchStartScaleRef.current * ratio);
                          setSelectedAudio((prev) => (prev ? { ...prev, visualizerScale: nextScale } : prev));
                        }
                      }}
                      onTouchEnd={() => {
                        pinchStartDistRef.current = null;
                      }}
                      style={{
                        left: `${Math.max(12, Math.min(88, (selectedAudio.visualizerX ?? 0.5) * 100))}%`,
                        top: `${Math.max(10, Math.min(90, (selectedAudio.visualizerY ?? 0.78) * 100))}%`,
                        transform: `translate(-50%, -50%) scale(${clampVisualizerScale(selectedAudio.visualizerScale ?? 1)})`,
                      }}
                      className="absolute z-20 cursor-move touch-none"
                      title="Drag to move · Pinch or use +/- to resize"
                    >
                      <AnimatedAudioVisualizer
                        styleType={selectedAudio.visualizerStyle}
                        isPlaying={isPhotoAudioPlaying}
                        showVisualizer={selectedAudio.showVisualizer}
                        showSoundInfo={selectedAudio.showSoundInfo}
                        title={selectedAudio.title}
                        artist={selectedAudio.creatorName}
                        onTogglePlay={() => void handleTogglePhotoAudio()}
                        interactive
                        onResize={(delta) =>
                          setSelectedAudio((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  visualizerScale: clampVisualizerScale((prev.visualizerScale ?? 1) + delta),
                                }
                              : prev,
                          )
                        }
                      />
                    </div>
                  </>
                )}

                {/* Draggable Text Layers */}
                {snapshot.texts.map((t) => {
                  const isSel = selectedLayer?.kind === 'text' && selectedLayer.id === t.id;
                  return (
                    <div
                      key={t.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedLayer({ kind: 'text', id: t.id });
                        draggingLayerRef.current = { kind: 'text', id: t.id };
                      }}
                      style={{
                        left: `${t.x * 100}%`,
                        top: `${t.y * 100}%`,
                        color: t.color,
                        fontSize: `${t.fontSize}px`,
                        textAlign: t.align,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className={`absolute z-20 max-w-[85%] font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] cursor-move whitespace-pre-wrap px-2 py-0.5 ${
                        isSel ? 'ring-2 ring-[#3B82F6] rounded-lg bg-black/30' : ''
                      }`}
                    >
                      {t.text}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Caption Input */}
            <div className="w-full max-w-md mt-3 shrink-0">
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption..."
                aria-label="Cycle caption"
                className="w-full rounded-xl bg-white/10 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-white/45 focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            {/* Bottom Controls Bar */}
            <div className="w-full max-w-md mt-3 shrink-0 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={cleanupAndClose}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-white/75 hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleFlip}
                  title="Flip horizontally"
                  aria-label="Flip horizontally"
                  className={`p-2.5 rounded-xl cursor-pointer transition-colors ${
                    snapshot.flipH ? 'bg-[#2563EB] text-white' : 'bg-white/10 text-white/85 hover:bg-white/15'
                  }`}
                >
                  <FlipHorizontal2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRotate}
                  title="Rotate"
                  aria-label="Rotate"
                  className="p-2.5 rounded-xl bg-white/10 text-white/85 hover:bg-white/15 cursor-pointer"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setToolsOpen((o) => !o)}
                  title="Drawing & editing tools"
                  aria-label="Drawing tools"
                  className={`p-2.5 rounded-xl cursor-pointer transition-colors ${
                    toolsOpen ? 'bg-[#2563EB] text-white' : 'bg-white/10 text-white/85 hover:bg-white/15'
                  }`}
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownload()}
                  title="Download edited media"
                  aria-label="Download"
                  className="p-2.5 rounded-xl bg-white/10 text-white/85 hover:bg-white/15 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handleProceedToPublish()}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Editing Tools Drawer (Right side panel on desktop, bottom drawer on mobile) */}
          {toolsOpen && (
            <aside className="shrink-0 w-full md:w-80 border-t md:border-t-0 md:border-l border-white/10 bg-[#12131A] p-4 flex flex-col gap-4 max-h-[42vh] md:max-h-none overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-white/60">
                  Editing Tools
                </span>
                <div className="flex items-center gap-2">
                  {selectedLayer && (
                    <button
                      type="button"
                      onClick={handleDeleteSelectedLayer}
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                      title="Remove selected item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setToolsOpen(false)}
                    className="px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>

              {/* 5 Primary Tool Tabs */}
              <div className="grid grid-cols-5 gap-1.5">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: Pencil },
                    { id: 'eraser', label: 'Eraser', icon: Eraser },
                    { id: 'stickers', label: 'Stickers', icon: Smile },
                    { id: 'text', label: 'Text', icon: Type },
                    { id: 'shapes', label: 'Shapes', icon: Shapes },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeTool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTool(item.id)}
                      className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold cursor-pointer transition-colors ${
                        active ? 'bg-[#2563EB] text-white' : 'bg-white/5 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* Color Palette (for Pen, Text, Shapes) */}
              {(activeTool === 'pen' || activeTool === 'text' || activeTool === 'shapes') && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/60">Color</span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {EDITOR_COLOR_PALETTE.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setActiveColor(hex)}
                        aria-label={`Color ${hex}`}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                          activeColor === hex ? 'border-[#3B82F6] scale-110' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Pen Size */}
              {activeTool === 'pen' && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-white/60">
                    <span>Brush Thickness</span>
                    <span>{brushSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={24}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              )}

              {/* Eraser Size */}
              {activeTool === 'eraser' && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] text-white/60">
                    <span>Eraser Size</span>
                    <span>{eraserSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={48}
                    value={eraserSize}
                    onChange={(e) => setEraserSize(Number(e.target.value))}
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              )}

              {/* Complete Creative Tools Panel (Stickers | Emoji | GIFs + Link, Location, Weather, Photo, Audio) */}
              {activeTool === 'stickers' && (
                <CycleCreativeToolsPanel
                  onInsertSticker={handleAddSticker}
                  onInsertImageSticker={handleAddImageSticker}
                  onInsertLink={(url) => {
                    setCycleLink(url);
                    const layer: TextLayer = {
                      id: `lnk_${Date.now()}`,
                      text: `🔗 ${url.replace(/^https?:\/\//i, '')}`,
                      x: 0.5,
                      y: 0.62,
                      fontSize: 18,
                      color: '#60A5FA',
                      align: 'center',
                    };
                    setHistory((prev) =>
                      pushEditorState(prev, { ...prev.present, texts: [...prev.present.texts, layer] }),
                    );
                    setSelectedLayer({ kind: 'text', id: layer.id });
                  }}
                  onInsertLocation={(label) => {
                    const layer: TextLayer = {
                      id: `loc_${Date.now()}`,
                      text: label,
                      x: 0.5,
                      y: 0.25,
                      fontSize: 18,
                      color: '#FFFFFF',
                      align: 'center',
                    };
                    setHistory((prev) =>
                      pushEditorState(prev, { ...prev.present, texts: [...prev.present.texts, layer] }),
                    );
                    setSelectedLayer({ kind: 'text', id: layer.id });
                  }}
                  onInsertWeather={(label) => {
                    const layer: TextLayer = {
                      id: `wth_${Date.now()}`,
                      text: label,
                      x: 0.5,
                      y: 0.35,
                      fontSize: 22,
                      color: '#FFFFFF',
                      align: 'center',
                    };
                    setHistory((prev) =>
                      pushEditorState(prev, { ...prev.present, texts: [...prev.present.texts, layer] }),
                    );
                    setSelectedLayer({ kind: 'text', id: layer.id });
                  }}
                  onAddPhoto={() => fileInputRef.current?.click()}
                  selectedAudio={selectedAudio}
                  onSelectAudio={setSelectedAudio}
                  onToast={triggerShareToast}
                />
              )}

              {/* Text Controls */}
              {activeTool === 'text' && (
                <div className="space-y-3">
                  <textarea
                    rows={2}
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    placeholder="Type text to place on media..."
                    className="w-full rounded-xl bg-white/10 border border-white/10 p-2.5 text-xs text-white placeholder:text-white/45 focus:border-[#3B82F6] focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'left', icon: AlignLeft },
                          { id: 'center', icon: AlignCenter },
                          { id: 'right', icon: AlignRight },
                        ] as const
                      ).map((al) => {
                        const Icon = al.icon;
                        return (
                          <button
                            key={al.id}
                            type="button"
                            onClick={() => setTextAlign(al.id)}
                            className={`p-1.5 rounded-lg cursor-pointer ${
                              textAlign === al.id ? 'bg-[#2563EB] text-white' : 'bg-white/10 text-white/70'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={44}
                      value={textSize}
                      onChange={(e) => setTextSize(Number(e.target.value))}
                      className="w-24 accent-[#2563EB]"
                    />
                    <button
                      type="button"
                      onClick={handleAddText}
                      disabled={!textDraft.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#2563EB] disabled:opacity-40 text-xs font-bold text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}

              {/* Shapes Controls (All 5 Shapes) */}
              {activeTool === 'shapes' && (
                <div className="grid grid-cols-2 gap-2">
                  {SHAPE_TYPES.map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => handleAddShape(sh.id)}
                      className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-[#2563EB]/20 border border-white/10 hover:border-[#3B82F6] text-xs font-semibold text-white cursor-pointer text-left"
                    >
                      + {sh.label}
                    </button>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      )}

      {/* STAGE 2: Simplified Post Cycle Publishing Screen (Advanced settings live in Messages -> Settings -> Cycle Settings) */}
      {stage === 'publish' && activeMedia && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6">
          <div className="mx-auto max-w-3xl grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Left Column: Edited Media Preview + Read-Only Caption & Audio Summary */}
            <div className="md:col-span-5 flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#12131A] p-4">
              <div className="relative w-44 md:w-52 aspect-[9/16] rounded-xl overflow-hidden bg-black border border-white/10">
                {activeMedia.type === 'image' ? (
                  <img
                    src={editedPreviewUrl || activeMedia.url}
                    alt="Edited Cycle preview"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <video
                    src={activeMedia.url}
                    muted
                    playsInline
                    className="w-full h-full object-contain"
                  />
                )}
                {selectedAudio && (
                  <div className="absolute bottom-2 inset-x-2 rounded-lg bg-black/70 backdrop-blur-sm border border-white/15 px-2 py-1 text-[10px] font-semibold text-white truncate text-center">
                    🎵 {selectedAudio.title}
                  </div>
                )}
              </div>
              {caption.trim() && (
                <p className="w-full text-center text-xs text-white/80 line-clamp-3 px-2">
                  {caption.trim()}
                </p>
              )}
            </div>

            {/* Right Column: Minimal Audience Selection + Post Cycle (Caption already entered in Stage 1) */}
            <div className="md:col-span-7 rounded-2xl border border-white/10 bg-[#12131A] p-5 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-white">Post Cycle</h3>
                  <p className="text-xs text-white/60 mt-0.5">
                    Choose who can view your Cycle.
                  </p>
                </div>

                {/* 3 Simple Audience Options */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-white/60">
                    Audience
                  </span>
                  {(
                    [
                      {
                        id: 'everyone' as CycleAudience,
                        title: 'Everyone',
                        desc: 'Anyone on LaLao can view the Cycle.',
                        icon: Globe,
                      },
                      {
                        id: 'close_friends' as CycleAudience,
                        title: 'Close Friends',
                        desc: 'Only members on your Close Friends list can view it.',
                        icon: Heart,
                      },
                      {
                        id: 'my_contacts' as CycleAudience,
                        title: 'My Contacts',
                        desc: 'Only accepted connections and mutual contacts on LaLao.',
                        icon: Users,
                      },
                    ]
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = audience === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAudience(opt.id)}
                        className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#2563EB]/15 border-[#3B82F6]'
                            : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                              active ? 'bg-[#2563EB] text-white' : 'bg-white/10 text-white/75'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white leading-tight">{opt.title}</p>
                            <p className="text-xs text-white/60 mt-0.5">{opt.desc}</p>
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            active ? 'border-[#3B82F6] bg-[#2563EB]' : 'border-white/30'
                          }`}
                        >
                          {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </span>
                      </button>
                    );
                  })}
                  <p className="text-[11px] text-white/45 pt-1">
                    Manage Close Friends, Selected Users, Exclude People, Comments, Profile visibility, and Link-for-Link in Messages → Settings → Cycle Settings.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setStage('edit')}
                  disabled={isPublishing}
                  className="px-4 py-2.5 rounded-xl border border-white/15 text-xs font-semibold text-white/80 hover:bg-white/10 cursor-pointer whitespace-nowrap"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handlePublishCycle()}
                  disabled={isPublishing}
                  className="px-6 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-bold uppercase tracking-wide text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  {isPublishing ? 'Posting...' : 'Post Cycle'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
