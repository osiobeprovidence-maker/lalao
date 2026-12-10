import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Loader2,
  MapPin,
  Hand,
  Video,
  X,
  ChevronDown,
  Globe,
  Users,
  Smile,
  BarChart2,
  Calendar,
  Hash,
  FileText,
  Music,
  Sliders,
  Volume2,
  VolumeX,
  RefreshCw,
  Disc,
  Briefcase,
  Tag,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
import { SoundPickerModal, SelectedSoundData } from '../sounds/SoundPickerModal';
import { useLalao } from '../../context/LalaoContext';
import { Avatar } from '../common/Avatar';
import { useBackendAction, useBackendMutation, useBackendQuery } from '../../hooks/useSupabaseBackend';
import { Popover } from '../common/Popover';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { uploadImageToCloudinary } from '../../lib/cloudinary';
import { compressImage } from '../../lib/imageCompression';
import { getCoordinatesForLocation } from '../../utils/locationUtils';
import { GifPickerPopover } from './GifPickerPopover';
import { EmojiPickerPopover } from './EmojiPickerPopover';

const MAX_CHARS = 280;

interface PostComposerProps {
  embedded?: boolean;
  onClose?: () => void;
  initialAudience?: string;
  initialPageRefId?: string;
  initialGroupRefId?: string;
  groupRefId?: string;
  placeholder?: string;
  initialText?: string;
  onSuccess?: () => void;
}

function PostComposerInner({
  embedded = false,
  onClose,
  initialAudience = 'everyone',
  initialPageRefId,
  initialGroupRefId,
  groupRefId,
  placeholder,
  initialText = '',
  onSuccess,
}: PostComposerProps) {
  const effectiveGroupRefId = initialGroupRefId || groupRefId;
  const {
    currentUser,
    pages,
    location,
    detectGpsLocation,
    createPost,
    saveDraft,
    getDrafts,
    setCreateFlowType,
    setIsCreateSheetOpen,
    setIsLocationModalOpen,
    setActiveTab,
    triggerShareToast,
    generateCloudinarySignature,
  } = useLalao();

  const generateUploadUrl = useBackendMutation(api.social.generateUploadUrl, 'app-social', 'generateUploadUrl');
  const createR2VideoUpload = useBackendAction(api.mux.createDirectUpload, 'app-user', 'createR2VideoUpload');
  const createMuxDirectUpload = useBackendAction(api.mux.createDirectUpload, 'app-user', 'createMuxDirectUpload');
  const pollMuxStatus = useBackendAction(api.mux.pollAndUpdatePost, 'app-user', 'pollMuxAndUpdatePost', { invalidateSocial: true });
  const checkMuxUploadStatus = useBackendAction(api.mux.pollAndUpdatePost, 'app-user', 'checkMuxUploadStatus');

  // States
  const [text, setText] = useState(initialText || '');

  useEffect(() => {
    if (initialText) {
      setText(initialText);
    }
  }, [initialText]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [restoredMuxUploadId, setRestoredMuxUploadId] = useState<string | null>(null);
  const [restoredMuxState, setRestoredMuxState] = useState<{
    status: 'checking' | 'uploading' | 'processing' | 'ready' | 'failed';
    playbackId?: string;
    playbackUrl?: string;
    thumbnailUrl?: string;
    error?: string;
  } | null>(null);
  const [showRecentUploadsModal, setShowRecentUploadsModal] = useState(false);

  useEffect(() => {
    if (!restoredMuxUploadId) {
      setRestoredMuxState(null);
      return;
    }
    let cancelled = false;
    setRestoredMuxState({ status: 'checking' });
    checkMuxUploadStatus({ muxUploadId: restoredMuxUploadId })
      .then((res: any) => {
        if (cancelled) return;
        const status = res?.status;
        if (status === 'ready' && res?.playbackId) {
          setRestoredMuxState({
            status: 'ready',
            playbackId: res.playbackId,
            playbackUrl: res.playbackUrl,
            thumbnailUrl: res.thumbnailUrl,
          });
        } else if (status === 'failed' || status === 'errored') {
          setRestoredMuxState({
            status: 'failed',
            error: res?.error || 'Saved video draft expired or failed to process.',
          });
        } else {
          setRestoredMuxState({ status: status === 'uploading' ? 'uploading' : 'processing' });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRestoredMuxState({
            status: 'failed',
            error: 'Could not verify saved video draft status. Remove or replace it to continue.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [restoredMuxUploadId]);
  const [attachedLocation, setAttachedLocation] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New features states
  const [audience, setAudience] = useState(
    effectiveGroupRefId ? 'group' : initialPageRefId ? 'page' : initialAudience
  );
  const [showAudienceDropdown, setShowAudienceDropdown] = useState(false);
  const [audienceStep, setAudienceStep] = useState<'main' | 'communities' | 'pages' | 'topics'>('main');
  const [selectedPageRefId, setSelectedPageRefId] = useState<string | null>(initialPageRefId || null);
  const [selectedGroupRefId, setSelectedGroupRefId] = useState<string | null>(effectiveGroupRefId || null);
  const [selectedTopicSlugs, setSelectedTopicSlugs] = useState<string[]>([]);
  const [showTopicSelector, setShowTopicSelector] = useState(false);
  const [topicSearchQuery, setTopicSearchQuery] = useState('');
  const [replyPermission, setReplyPermission] = useState('everyone');
  const [showReplyDropdown, setShowReplyDropdown] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>([]);
  const [showPoll, setShowPoll] = useState(false);
  const [showGifPicker, setShowGifPicker] = useState(false);
  const [gifUrl, setGifUrl] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [eventDate, setEventDate] = useState('');
  
  // Rally UI states
  const [showRallyTypeSelector, setShowRallyTypeSelector] = useState(false);
  const [rallyType, setRallyType] = useState<'ASK' | 'HELP' | 'JOIN' | null>(null);
  const [rallyTitle, setRallyTitle] = useState('');
  const [rallyDescription, setRallyDescription] = useState('');
  const [rallyLocation, setRallyLocation] = useState('');
  const [rallyEventDate, setRallyEventDate] = useState('');
  const [rallyEventTime, setRallyEventTime] = useState('');
  const [rallyPeopleNeeded, setRallyPeopleNeeded] = useState<number | ''>('');
  const [rallyCompensationType, setRallyCompensationType] = useState<'free' | 'paying' | 'charging' | 'other' | ''>('');
  const [rallyCompensationAmount, setRallyCompensationAmount] = useState('');

  // Sounds & Music Integration
  const [attachedSound, setAttachedSound] = useState<SelectedSoundData | null>(null);
  const [showSoundPicker, setShowSoundPicker] = useState(false);
  const [soundStartOffset, setSoundStartOffset] = useState<number>(0);
  const [soundVolume, setSoundVolume] = useState<number>(0.8);
  const [originalAudioVolume, setOriginalAudioVolume] = useState<number>(1.0);
  const [showSoundSettings, setShowSoundSettings] = useState(false);

  // Load pending sound if user clicked "Use this Sound" from Sound Details
  useEffect(() => {
    try {
      const saved = localStorage.getItem('lalao_pending_sound');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id) {
          setAttachedSound({
            soundId: parsed.id,
            title: parsed.title,
            authorName: parsed.creatorName || 'Original',
            audioUrl: parsed.audioUrl,
            duration: parsed.duration || 15,
          });
          setMediaType('video');
          localStorage.removeItem('lalao_pending_sound');
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Data for audience
  const topicsData = useBackendQuery<any[]>(api.topics.listActiveTopics, 'app-social', 'listActiveTopics', currentUser ? {} : 'skip');
  const followedCommunities = useBackendQuery<any[]>(api.pages.getMyFollowedCommunities, 'app-social', 'getMyFollowedCommunities', currentUser ? {} : 'skip');

  // Real drafts check
  const draftsData = useBackendQuery<any[]>(api.social.getDrafts, 'app-social', 'getDrafts', currentUser ? {} : 'skip');
  const recentUploadsData = useBackendQuery<Array<{ url: string; createdAt: number; source: string }>>(
    api.social.getDrafts,
    'app-social',
    'getRecentUploads',
    currentUser && showRecentUploadsModal ? { limit: 24 } : 'skip'
  );
  const hasDrafts = Boolean(draftsData && draftsData.length > 0);
  const [showDraftsModal, setShowDraftsModal] = useState(false);

  // File pickers
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const submitLockRef = useRef(false);

  const handleEmojiSelect = (emoji: string) => {
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newText = text.substring(0, start) + emoji + text.substring(end);
      setText(newText);
      setTimeout(() => {
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + emoji.length;
      }, 0);
    } else {
      setText(prev => prev + emoji);
    }
    setShowEmojiPicker(false);
  };

  useEffect(() => {
    return () => {
      if (mediaUrl.startsWith('blob:')) {
        URL.revokeObjectURL(mediaUrl);
      }
    };
  }, [mediaUrl]);

  const resetComposer = () => {
    if (mediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(mediaUrl);
    }
    setText('');
    setSelectedFile(null);
    setMediaUrl('');
    setMediaType('image');
    setRestoredMuxUploadId(null);
    setShowRecentUploadsModal(false);
    setAttachedLocation(null);
    setAudience(initialPageRefId ? 'page' : 'everyone');
    setSelectedPageRefId(initialPageRefId || null);
    setSelectedTopicSlugs([]);
    setAudienceStep('main');
    setReplyPermission('everyone');
    setShowPoll(false);
    setPollQuestion('');
    setPollOptions([]);
    setShowGifPicker(false);
    setGifUrl('');
    setShowEmojiPicker(false);
    setEventDate('');
    setShowRallyTypeSelector(false);
    setRallyType(null);
    setRallyTitle('');
    setRallyDescription('');
    setRallyLocation('');
    setRallyEventDate('');
    setRallyEventTime('');
    setRallyPeopleNeeded('');
    setRallyCompensationType('');
    setRallyCompensationAmount('');
    setCreateFlowType(null);
    setIsCreateSheetOpen(false);
    if (embedded) setActiveTab('home');
    if (onClose) onClose();
  };

  const hasDraftContent = Boolean(
    text.trim() || selectedFile || mediaUrl || restoredMuxUploadId || pollQuestion.trim() || gifUrl || eventDate
  );

  const handleClose = async () => {
    if (hasDraftContent) {
      if (window.confirm('Save as draft?')) {
        try {
          let draftMediaUrl: string | undefined;
          let draftMediaType: 'image' | 'video' | undefined;

          if (selectedFile) {
            if (mediaType === 'video') {
              const r2Response = await createR2VideoUpload({ contentType: selectedFile.type || 'video/mp4' });
              const uploadUrl = r2Response?.uploadUrl;
              const publicUrl = r2Response?.publicUrl;
              if (typeof uploadUrl !== 'string' || !uploadUrl || typeof publicUrl !== 'string' || !publicUrl.startsWith('https://')) {
                throw new Error('Could not initialize video upload for draft.');
              }
              await uploadFileWithProgress(uploadUrl, 'PUT', selectedFile, () => undefined);
              draftMediaUrl = publicUrl;
              draftMediaType = 'video';
            } else {
              const fileToUpload = selectedFile.type.startsWith('image/')
                ? await compressImage(selectedFile, { maxWidth: 1600, quality: 0.82 })
                : selectedFile;
              const sig = await generateCloudinarySignature('posts');
              const uploadedUrl = await uploadImageToCloudinary(fileToUpload, sig);
              if (typeof uploadedUrl !== 'string' || !uploadedUrl.startsWith('https://')) {
                throw new Error('Could not upload image for draft.');
              }
              draftMediaUrl = uploadedUrl;
              draftMediaType = 'image';
            }
          } else if (restoredMuxUploadId) {
            draftMediaUrl = `mux:${restoredMuxUploadId}`;
            draftMediaType = 'video';
          } else if (mediaUrl && !mediaUrl.startsWith('blob:')) {
            draftMediaUrl = mediaUrl;
            draftMediaType = mediaType;
          }

          await saveDraft({
            text,
            mediaUrl: draftMediaUrl,
            mediaType: draftMediaType,
            audience,
            replyPermission,
            pollQuestion: showPoll ? pollQuestion : undefined,
            pollOptions: showPoll ? pollOptions : undefined,
            pageRefId: selectedPageRefId || undefined,
            gifUrl: gifUrl || undefined,
          });
          triggerShareToast('Draft saved!');
        } catch (err: any) {
          console.error('[Lalao Draft Save] Failed:', err);
          triggerShareToast(err?.message || 'Failed to save draft media. Please try again.');
          return;
        }
      }
    }
    resetComposer();
  };

  const handleFileSelect = (file: File | null, kind: 'image' | 'video') => {
    if (!file) return;
    if (mediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(mediaUrl);
    }
    setSelectedFile(file);
    setMediaType(kind);
    setMediaUrl(URL.createObjectURL(file));
  };

  const generateVideoPoster = (file: File): Promise<{ dataUrl: string, width: number, height: number }> =>
    new Promise((resolve) => {
      const video = document.createElement('video');
      const objectUrl = URL.createObjectURL(file);
      let resolved = false;
      let attempt = 0;
      const finish = (dataUrl: string, width: number, height: number) => {
        if (resolved) return;
        resolved = true;
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(objectUrl);
        resolve({ dataUrl, width, height });
      };
      const seekToCandidate = () => {
        const times = [1.5, 1, Math.min(3, Math.max(0.1, video.duration * 0.75))];
        const time = times[attempt];
        if (time === undefined) return;
        video.currentTime = Math.min(time, Math.max(0.1, video.duration - 0.1));
      };

      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.onloadedmetadata = seekToCandidate;
      video.onseeked = () => {
        const sourceWidth = video.videoWidth || 640;
        const sourceHeight = video.videoHeight || 360;
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(sourceWidth, 1280);
        canvas.height = Math.max(1, Math.round(canvas.width * (sourceHeight / sourceWidth)));
        const context = canvas.getContext('2d');
        if (!context) {
          finish('', sourceWidth, sourceHeight);
          return;
        }

        try {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const sampleWidth = Math.min(canvas.width, 32);
          const sampleHeight = Math.min(canvas.height, 32);
          const pixels = context.getImageData(
            Math.floor((canvas.width - sampleWidth) / 2),
            Math.floor((canvas.height - sampleHeight) / 2),
            sampleWidth,
            sampleHeight,
          ).data;
          let brightness = 0;
          for (let index = 0; index < pixels.length; index += 4) {
            brightness += (pixels[index] * 0.2126) + (pixels[index + 1] * 0.7152) + (pixels[index + 2] * 0.0722);
          }
          const averageBrightness = brightness / Math.max(1, pixels.length / 4);
          if (averageBrightness < 14 && attempt < 2 && video.duration > 1.5) {
            attempt += 1;
            seekToCandidate();
            return;
          }
          finish(canvas.toDataURL('image/jpeg', 0.82), sourceWidth, sourceHeight);
        } catch {
          finish('', sourceWidth, sourceHeight);
        }
      };
      video.onerror = () => finish('', 640, 360);
      video.src = objectUrl;
    });

  const uploadFileWithProgress = (
    url: string,
    method: 'PUT' | 'POST',
    file: File,
    onProgress: (pct: number) => void
  ): Promise<any> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader('Content-Type', file.type);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {});
          } catch {
            resolve({});
          }
        } else {
          reject(new Error(`Upload failed with status ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(file);
    });

  const handleSubmit = async () => {
    if (!text.trim() && !selectedFile && !mediaUrl && !restoredMuxUploadId && !pollQuestion.trim() && !gifUrl) return;
    if (isSubmitting || submitLockRef.current) return;

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      let finalMediaUrl = mediaUrl && !mediaUrl.startsWith('blob:') ? mediaUrl : '';
      let finalMediaStorageId: string | undefined;
      let finalMuxUploadId: string | undefined = restoredMuxUploadId || undefined;
      let finalMuxPlaybackId: string | undefined = restoredMuxState?.status === 'ready' ? restoredMuxState.playbackId : undefined;
      let finalMediaStatus: 'uploading' | 'processing' | 'ready' | 'failed' | undefined =
        restoredMuxUploadId
          ? restoredMuxState?.status === 'ready'
            ? 'ready'
            : 'processing'
          : finalMediaUrl
            ? 'ready'
            : undefined;
      if (restoredMuxUploadId && !selectedFile && restoredMuxState?.status === 'failed') {
        triggerShareToast(restoredMuxState.error || 'Remove or replace the expired video draft before publishing.');
        return;
      }
      let finalMediaWidth: number | undefined;
      let finalMediaHeight: number | undefined;

      if (selectedFile) {
        if (mediaType === 'video') {
          try {
            const { width, height } = await generateVideoPoster(selectedFile);
            finalMediaWidth = width;
            finalMediaHeight = height;
            const r2Response = await createR2VideoUpload({ contentType: selectedFile.type || 'video/mp4' });
            const uploadUrl = r2Response?.uploadUrl;
            const publicUrl = r2Response?.publicUrl;
            if (typeof uploadUrl !== 'string' || !uploadUrl || typeof publicUrl !== 'string' || !publicUrl.startsWith('https://')) {
              throw new Error('Invalid R2 video upload response.');
            }
            await uploadFileWithProgress(uploadUrl, 'PUT', selectedFile, () => undefined);
            finalMediaUrl = publicUrl;
            finalMediaStatus = 'ready';
          } catch (videoErr) {
            console.error('[Lalao Media Upload] R2 video upload failed:', videoErr);
            triggerShareToast('Video upload failed. Check your connection and try again.');
            setIsSubmitting(false);
            return;
          }
        } else {
          try {
            const fileToUpload = selectedFile.type.startsWith('image/')
              ? await compressImage(selectedFile, { maxWidth: 1600, quality: 0.82 })
              : selectedFile;
            const sig = await generateCloudinarySignature('posts');
            const uploadedUrl = await uploadImageToCloudinary(fileToUpload, sig);
            if (typeof uploadedUrl !== 'string' || !uploadedUrl.startsWith('https://')) {
              throw new Error('Cloudinary returned an invalid image URL.');
            }
            finalMediaUrl = uploadedUrl;
            finalMediaStatus = 'ready';
          } catch (cloudErr) {
            console.error('[Lalao Media Upload] Cloudinary image upload failed:', cloudErr);
            triggerShareToast('Image upload failed. Please try again.');
            setIsSubmitting(false);
            return;
          }
        }
      }

      const verifiedGpsLocationName = location.isGpsDetected ? (location.name || '').trim() : '';

      let rallyData = undefined;
      if (rallyType) {
        rallyData = {
          type: rallyType,
          title: rallyTitle.trim(),
          description: rallyDescription.trim() || text.trim(),
          location: rallyLocation.trim() || (attachedLocation || '').trim() || verifiedGpsLocationName,
          eventDate: rallyEventDate.trim(),
          eventTime: rallyEventTime.trim(),
          peopleNeeded: typeof rallyPeopleNeeded === 'number' ? rallyPeopleNeeded : undefined,
          compensationType: rallyCompensationType || undefined,
          compensationAmount: rallyCompensationAmount.trim() || undefined,
        };
      }

      const postLocationName = rallyLocation.trim() || (attachedLocation || '').trim() || verifiedGpsLocationName;
      let postCoords: {
        lat?: number;
        lng?: number;
        accuracy?: number;
        capturedAt?: number;
        country?: string;
        state?: string;
        city?: string;
        neighborhood?: string;
      } = {};

      const isNearbyPost = audience === 'nearby';

      // 1. If audience is Nearby, require verified device GPS reading
      if (isNearbyPost) {
        if (
          !location.isGpsDetected ||
          typeof location.latitude !== 'number' ||
          typeof location.longitude !== 'number' ||
          (location.accuracy && location.accuracy > 100)
        ) {
          triggerShareToast('Acquiring fresh device GPS for Nearby distribution...');
          const gpsResult = await detectGpsLocation();
          if (!gpsResult.success) {
            triggerShareToast(gpsResult.error || 'Verified GPS location required for Nearby');
            setIsSubmitting(false);
            return;
          }
        }

        // Use the confirmed device GPS coordinates
        postCoords = {
          lat: location.latitude,
          lng: location.longitude,
          accuracy: location.accuracy,
          capturedAt: location.capturedAt || Date.now(),
          country: location.country,
          state: location.state,
          city: location.city,
          neighborhood: location.neighborhood,
        };
      } else if (postLocationName) {
        // For general posts, use attached location or GPS if active
        if (location.isGpsDetected && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
          postCoords = {
            lat: location.latitude,
            lng: location.longitude,
            accuracy: location.accuracy,
            capturedAt: location.capturedAt || Date.now(),
            country: location.country,
            state: location.state,
            city: location.city,
            neighborhood: location.neighborhood,
          };
        }
      }

      const created = await createPost({
        text: text.trim(),
        mediaUrl: finalMediaUrl || undefined,
        mediaStorageId: finalMediaStorageId,
        mediaType: selectedFile || finalMediaUrl || finalMuxUploadId ? mediaType : undefined,
        mediaWidth: finalMediaWidth,
        mediaHeight: finalMediaHeight,
        muxUploadId: finalMuxUploadId,
        muxPlaybackId: finalMuxPlaybackId,
        mediaStatus: finalMediaStatus,
        gifUrl: gifUrl || undefined,
        location: postLocationName || undefined,
        latitude: postCoords.lat,
        longitude: postCoords.lng,
        locationAccuracy: postCoords.accuracy,
        locationCapturedAt: postCoords.capturedAt,
        locationCountry: postCoords.country,
        locationState: postCoords.state,
        locationCity: postCoords.city,
        locationNeighborhood: postCoords.neighborhood,
        nearbyEnabled: isNearbyPost,
        audience,
        replyPermission,
        pollQuestion: showPoll ? pollQuestion.trim() : undefined,
        pollOptions: showPoll ? pollOptions.filter(o => o.trim() !== '') : undefined,
        pageRefId: selectedPageRefId || undefined,
        groupRefId: selectedGroupRefId || undefined,
        contentTopics: selectedTopicSlugs.length > 0 ? selectedTopicSlugs : undefined,
        rallyData: rallyData as any,
        // Sound attachment
        soundId: attachedSound?.soundId as any,
        soundTitle: attachedSound?.title,
        soundAuthorName: attachedSound?.authorName,
        soundAudioUrl: attachedSound?.audioUrl,
        soundStartOffset: attachedSound ? soundStartOffset : undefined,
        soundVolume: attachedSound ? soundVolume : undefined,
        originalAudioVolume: attachedSound ? originalAudioVolume : undefined,
      });

      if (!created?.id) {
        return;
      }

      if (finalMuxUploadId) {
        const postId = created.id as any;
        const muxUploadId = finalMuxUploadId;
        void (async () => {
          const maxAttempts = 12;
          const intervalMs = 3000;
          for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
              const pollRes = await pollMuxStatus({ postId, muxUploadId });
              const status = pollRes?.status;
              if (status === 'ready') return;
              if (status === 'errored' || status === 'failed') {
                console.error('[Lalao Mux Poll] Video processing failed:', pollRes);
                triggerShareToast('Video processing failed. Please try uploading again.');
                return;
              }
            } catch (pollErr) {
              console.error(`[Lalao Mux Poll] Attempt ${attempt}/${maxAttempts} failed:`, pollErr);
            }
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, intervalMs));
            }
          }
          console.warn('[Lalao Mux Poll] Video processing still pending after max attempts.');
        })();
      }

      resetComposer();
      setCreateFlowType(null);
      setIsCreateSheetOpen(false);
      setActiveTab('home');
      onClose?.();
      onSuccess?.();
    } catch (err: any) {
      console.error('Post submit failed:', err);
      triggerShareToast(err?.message || 'Failed to publish post. Please try again.');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const getAudienceLabel = () => {
    if (audience === 'community' && selectedPageRefId) {
      const comm = followedCommunities?.find((c: any) => c._id === selectedPageRefId);
      if (comm) return comm.name;
    }
    if (audience === 'page' && selectedPageRefId) {
      const pg = pages?.find((p: any) => p._id === selectedPageRefId);
      if (pg) return pg.name;
    }
    if (audience === 'interest' && selectedTopicSlugs.length > 0) {
      const top = topicsData?.find((t: any) => t.slug === selectedTopicSlugs[0]);
      if (top) return top.displayName;
    }

    switch (audience) {
      case 'everyone': return 'Everyone';
      case 'nearby': return 'Nearby';
      case 'community': return 'Communities';
      case 'interest': return 'Interests & Topics';
      case 'page': return 'Page';
      default: return 'Everyone';
    }
  };

  const renderAudienceSelector = () => {
    if (audienceStep === 'communities') {
      return (
        <div className="p-2 w-64">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-theme-divider-light">
            <button onClick={() => setAudienceStep('main')} className="p-1 hover:bg-theme-surface-hover rounded-full"><ChevronDown className="w-4 h-4 rotate-90" /></button>
            <span className="font-semibold text-sm">Select Community</span>
          </div>
          {followedCommunities === undefined ? <div className="p-4 text-center"><Loader2 className="w-4 h-4 animate-spin mx-auto text-theme-tertiary" /></div> :
           followedCommunities.length === 0 ? <div className="p-4 text-center text-xs text-theme-tertiary">No communities joined.</div> :
           followedCommunities.map((c: any) => (
             <button key={c._id} onClick={() => { setAudience('community'); setSelectedPageRefId(c._id); setShowAudienceDropdown(false); setAudienceStep('main'); }} className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-surface-hover rounded-lg flex items-center gap-2">
               <Avatar src={c.avatar || ''} alt={c.name} size="sm" />
               <span className="font-semibold truncate">{c.name}</span>
             </button>
           ))
          }
        </div>
      );
    }
    
    if (audienceStep === 'pages') {
      const myOwnedPages = pages?.filter((p: any) => p.type !== 'community') || [];
      return (
        <div className="p-2 w-64">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-theme-divider-light">
            <button onClick={() => setAudienceStep('main')} className="p-1 hover:bg-theme-surface-hover rounded-full"><ChevronDown className="w-4 h-4 rotate-90" /></button>
            <span className="font-semibold text-sm">Post as Page</span>
          </div>
          {myOwnedPages.length === 0 ? <div className="p-4 text-center text-xs text-theme-tertiary">No eligible Pages.</div> :
           myOwnedPages.map((p: any) => (
             <button key={p._id} onClick={() => { setAudience('page'); setSelectedPageRefId(p._id); setShowAudienceDropdown(false); setAudienceStep('main'); }} className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-surface-hover rounded-lg flex items-center gap-2">
               <Avatar src={p.avatar || ''} alt={p.name} size="sm" />
               <span className="font-semibold truncate">{p.name}</span>
             </button>
           ))
          }
        </div>
      );
    }

    if (audienceStep === 'topics') {
      return (
        <div className="p-2 w-64">
          <div className="flex items-center gap-2 mb-2 pb-2 border-b border-theme-divider-light">
            <button onClick={() => setAudienceStep('main')} className="p-1 hover:bg-theme-surface-hover rounded-full"><ChevronDown className="w-4 h-4 rotate-90" /></button>
            <span className="font-semibold text-sm">Select Topic</span>
          </div>
          {topicsData === undefined ? <div className="p-4 text-center"><Loader2 className="w-4 h-4 animate-spin mx-auto text-theme-tertiary" /></div> :
           topicsData.length === 0 ? <div className="p-4 text-center text-xs text-theme-tertiary">No topics available.</div> :
           topicsData.map((t: any) => (
             <button key={t.slug} onClick={() => { setAudience('interest'); setSelectedTopicSlugs([t.slug]); setShowAudienceDropdown(false); setAudienceStep('main'); }} className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-surface-hover rounded-lg flex items-center gap-2">
               <Hash className="w-4 h-4 text-theme-tertiary" />
               <span className="font-semibold truncate">{t.displayName}</span>
             </button>
           ))
          }
        </div>
      );
    }

    // Main step
    const hasPages = pages && pages.some((p: any) => p.type !== 'community');
    
    return (
      <div className="p-2 w-64">
        <div className="text-[11px] font-bold text-theme-tertiary uppercase tracking-wider px-2 py-1 mb-1">Choose Audience</div>
        <button onClick={() => { setAudience('everyone'); setSelectedPageRefId(null); setSelectedTopicSlugs([]); setShowAudienceDropdown(false); }} className={`w-full text-left px-3 py-2 text-sm hover:bg-theme-surface-hover rounded-lg flex items-center gap-2 ${audience === 'everyone' ? 'bg-[#5E43F3]/5 text-[#5E43F3]' : 'text-theme-primary'}`}>
          <Globe className="w-4 h-4" />
          <div>
            <div className="font-semibold">Everyone</div>
            <div className="text-[10px] opacity-70">Public algorithmic feed</div>
          </div>
        </button>
        <button onClick={() => { setAudience('nearby'); setSelectedPageRefId(null); setSelectedTopicSlugs([]); setShowAudienceDropdown(false); }} className={`w-full text-left px-3 py-2 text-sm hover:bg-theme-surface-hover rounded-lg flex items-center gap-2 ${audience === 'nearby' ? 'bg-[#5E43F3]/5 text-[#5E43F3]' : 'text-theme-primary'}`}>
          <MapPin className="w-4 h-4" />
          <div>
            <div className="font-semibold">Nearby</div>
            <div className="text-[10px] opacity-70">Local feed for your selected area</div>
          </div>
        </button>
        <button onClick={() => setAudienceStep('communities')} className={`w-full text-left px-3 py-2 text-sm hover:bg-theme-surface-hover rounded-lg flex items-center gap-2 ${audience === 'community' ? 'bg-[#5E43F3]/5 text-[#5E43F3]' : 'text-theme-primary'}`}>
          <Users className="w-4 h-4" />
          <div className="flex-1">
            <div className="font-semibold">Communities</div>
            <div className="text-[10px] opacity-70">Post to a specific community</div>
          </div>
          <ChevronDown className="w-4 h-4 -rotate-90 opacity-50" />
        </button>
        <button onClick={() => setAudienceStep('topics')} className={`w-full text-left px-3 py-2 text-sm hover:bg-theme-surface-hover rounded-lg flex items-center gap-2 ${audience === 'interest' ? 'bg-[#5E43F3]/5 text-[#5E43F3]' : 'text-theme-primary'}`}>
          <Hash className="w-4 h-4" />
          <div className="flex-1">
            <div className="font-semibold">Interests & Topics</div>
            <div className="text-[10px] opacity-70">Post to a specific topic or interest</div>
          </div>
          <ChevronDown className="w-4 h-4 -rotate-90 opacity-50" />
        </button>
        {hasPages && (
          <button onClick={() => setAudienceStep('pages')} className={`w-full text-left px-3 py-2 text-sm hover:bg-theme-surface-hover rounded-lg flex items-center gap-2 ${audience === 'page' ? 'bg-[#5E43F3]/5 text-[#5E43F3]' : 'text-theme-primary'}`}>
            <Briefcase className="w-4 h-4" />
            <div className="flex-1">
              <div className="font-semibold">Post as Page</div>
              <div className="text-[10px] opacity-70">Post as your eligible Page</div>
            </div>
            <ChevronDown className="w-4 h-4 -rotate-90 opacity-50" />
          </button>
        )}
      </div>
    );
  };
  
  const getReplyLabel = () => {
    switch (replyPermission) {
      case 'everyone': return 'Everyone';
      case 'followers': return 'Followers';
      case 'following': return 'Following';
      case 'friends': return 'Friends';
      case 'closeFriends': return 'Close Friends';
      case 'sameInterests': return 'Same Interests';
      case 'mentioned': return 'Mentioned';
      default: return 'Everyone';
    }
  };

  return (
    <div className="mx-auto w-full max-w-[600px] px-3 py-4 sm:px-5 sm:py-6">
      <div className="overflow-hidden rounded-[24px] border border-theme-divider bg-theme-surface shadow-sm flex flex-col relative">
        
        {/* TOP BAR: Avatar, Audience, Drafts, Close */}
        <div className="flex items-center justify-between gap-3 border-b border-theme-divider-light px-4 py-3">
          <div className="flex items-center gap-2">
            <Avatar src={currentUser.avatar} alt={currentUser.name} size="sm" />
            <Popover
              isOpen={showAudienceDropdown}
              onClose={() => { setShowAudienceDropdown(false); setAudienceStep('main'); }}
              width={256}
              trigger={
                <button 
                  onClick={() => setShowAudienceDropdown(!showAudienceDropdown)}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-theme-divider text-sm font-semibold text-[#5E43F3] hover:bg-[#5E43F3]/5 transition max-w-[200px]"
                >
                  <span className="truncate">{getAudienceLabel()}</span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                </button>
              }
              content={renderAudienceSelector()}
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowDraftsModal(true)}
              className="text-sm font-semibold text-[#5E43F3] hover:underline"
            >
              Drafts {hasDrafts && <span className="text-xs bg-[#5E43F3] text-white px-1.5 py-0.5 rounded-full ml-1">{draftsData?.length}</span>}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-theme-tertiary transition hover:bg-theme-surface-hover hover:text-theme-primary"
              aria-label="Close composer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* COMPOSER AREA */}
        <div className="px-4 py-3 min-h-[120px]">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            placeholder={placeholder || "What’s on your mind?"}
            className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-theme-primary placeholder:text-theme-tertiary focus:outline-none"
            autoFocus
          />

          {showPoll && (
            <div className="mt-2 rounded-xl border border-theme-divider p-3 space-y-2 relative">
              <button 
                onClick={() => { setShowPoll(false); setPollQuestion(''); setPollOptions([]); }}
                className="absolute top-2 right-2 p-1 text-theme-tertiary hover:text-theme-secondary rounded-full hover:bg-theme-surface-hover transition"
              >
                <X className="w-4 h-4" />
              </button>
              <input 
                value={pollQuestion}
                onChange={e => setPollQuestion(e.target.value)}
                placeholder="Ask a question..."
                className="w-full text-sm font-semibold p-2 rounded-md border border-theme-divider focus:outline-none focus:border-[#5E43F3]"
              />
              {pollOptions.map((opt, i) => (
                <div key={i} className="flex gap-2">
                  <input 
                    value={opt}
                    onChange={e => {
                      const newOpts = [...pollOptions];
                      newOpts[i] = e.target.value;
                      setPollOptions(newOpts);
                    }}
                    placeholder={`Option ${i + 1}`}
                    className="flex-1 text-sm p-2 rounded-md border border-theme-divider focus:outline-none focus:border-[#5E43F3]"
                  />
                  {pollOptions.length > 2 && (
                    <button onClick={() => setPollOptions(pollOptions.filter((_, idx) => idx !== i))} className="text-red-500 p-2"><X className="w-4 h-4" /></button>
                  )}
                </div>
              ))}
              {pollOptions.length < 4 && (
                <button onClick={() => setPollOptions([...pollOptions, ''])} className="text-[#5E43F3] text-sm font-semibold p-2">
                  + Add option
                </button>
              )}
            </div>
          )}

          {/* SELECTED TOPICS CHIPS (Requirement 4) */}
          {selectedTopicSlugs.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {selectedTopicSlugs.map((slug) => {
                const topic = topicsData?.find((t: any) => t.slug === slug);
                const label = topic?.displayName || slug.replace('_', ' ');
                return (
                  <span
                    key={slug}
                    className="inline-flex items-center gap-1 rounded-full border border-[#5E43F3]/30 bg-[#5E43F3]/10 px-2.5 py-1 text-[11px] font-semibold text-[#5E43F3]"
                  >
                    <span>{topic?.icon || '#'}</span>
                    <span>{label}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedTopicSlugs(selectedTopicSlugs.filter((s) => s !== slug))}
                      className="ml-0.5 text-[#5E43F3] hover:text-rose-500 transition-colors"
                      title="Remove topic"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {/* TOPIC PICKER MODAL/DRAWER (Requirement 4: Creator topic selection & search) */}
          {showTopicSelector && (
            <div className="mt-3 p-3 rounded-2xl border border-[#5E43F3]/30 bg-theme-surface shadow-md space-y-2.5 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-theme-primary flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#5E43F3]" /> Select Post Topics (Optional)
                </span>
                <button
                  type="button"
                  onClick={() => setShowTopicSelector(false)}
                  className="p-1 rounded-full hover:bg-theme-surface-hover text-theme-tertiary hover:text-theme-primary"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <input
                type="text"
                value={topicSearchQuery}
                onChange={(e) => setTopicSearchQuery(e.target.value)}
                placeholder="Search topics (e.g. Gaming, LGBTQ+, Tech, Anime)..."
                className="w-full px-3 py-1.5 rounded-xl bg-theme-base border border-theme-divider-light text-theme-primary text-xs focus:outline-none focus:border-[#5E43F3]"
              />

              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pt-1">
                {(topicsData || [])
                  .filter((t: any) =>
                    !topicSearchQuery.trim() ||
                    t.displayName.toLowerCase().includes(topicSearchQuery.toLowerCase()) ||
                    t.slug.toLowerCase().includes(topicSearchQuery.toLowerCase())
                  )
                  .map((t: any) => {
                    const isSelected = selectedTopicSlugs.includes(t.slug);
                    return (
                      <button
                        key={t.slug}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setSelectedTopicSlugs(selectedTopicSlugs.filter((s) => s !== t.slug));
                          } else {
                            if (selectedTopicSlugs.length >= 4) {
                              triggerShareToast('You can select up to 4 topics per post');
                              return;
                            }
                            setSelectedTopicSlugs([...selectedTopicSlugs, t.slug]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer flex items-center gap-1 ${
                          isSelected
                            ? 'border-[#5E43F3] bg-[#5E43F3] text-white shadow-xs font-semibold'
                            : 'border-theme-divider-light bg-theme-base text-theme-secondary hover:text-theme-primary hover:border-[#5E43F3]/40'
                        }`}
                      >
                        <span>{t.icon || '#'}</span>
                        <span>{t.displayName}</span>
                        {t.isSensitive && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-black/20 text-white font-bold">
                            Opt-in
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
              <p className="text-[10px] text-theme-tertiary">
                Tagging helps distribute content to interested viewers. For sensitive topics, proactive recommendations are only sent to viewers who opted in.
              </p>
            </div>
          )}

          {eventDate && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#5E43F3]/20 bg-[#5E43F3]/5 px-2.5 py-1 text-[11px] font-semibold text-[#5E43F3]">
              <Calendar className="h-3 w-3 text-[#5E43F3]" />
              <span>Event Date: {new Date(eventDate).toLocaleDateString()}</span>
              <button
                type="button"
                onClick={() => setEventDate('')}
                className="text-[#5E43F3] hover:text-[#4E34E0]"
                aria-label="Remove date"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {/* RALLY UI */}
          {showRallyTypeSelector && !rallyType && (
            <div className="mt-3 p-3 rounded-xl border border-theme-divider bg-theme-base relative">
              <button 
                onClick={() => setShowRallyTypeSelector(false)}
                className="absolute top-2 right-2 p-1 text-theme-tertiary hover:text-theme-secondary rounded-full hover:bg-theme-surface-hover transition"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 className="text-sm font-bold text-theme-primary mb-3 flex items-center gap-1.5"><Hand className="w-4 h-4 text-[#5E43F3]" /> Select Rally Type</h3>
              <div className="grid grid-cols-3 gap-2">
                <button 
                  onClick={() => setRallyType('ASK')}
                  className="flex flex-col items-center justify-center p-3 rounded-lg border border-theme-divider bg-theme-surface hover:border-[#5E43F3] hover:bg-[#5E43F3]/5 transition"
                >
                  <span className="font-black text-[13px] text-theme-primary mb-0.5">ASK</span>
                  <span className="text-[10px] text-theme-tertiary font-medium">I need something</span>
                </button>
                <button 
                  onClick={() => setRallyType('HELP')}
                  className="flex flex-col items-center justify-center p-3 rounded-lg border border-theme-divider bg-theme-surface hover:border-[#5E43F3] hover:bg-[#5E43F3]/5 transition"
                >
                  <span className="font-black text-[13px] text-theme-primary mb-0.5">HELP</span>
                  <span className="text-[10px] text-theme-tertiary font-medium">I can help</span>
                </button>
                <button 
                  onClick={() => setRallyType('JOIN')}
                  className="flex flex-col items-center justify-center p-3 rounded-lg border border-theme-divider bg-theme-surface hover:border-[#5E43F3] hover:bg-[#5E43F3]/5 transition"
                >
                  <span className="font-black text-[13px] text-theme-primary mb-0.5">JOIN</span>
                  <span className="text-[10px] text-theme-tertiary font-medium">Join me</span>
                </button>
              </div>
            </div>
          )}

          {rallyType && (
            <div className="mt-3 p-3 rounded-xl border border-[#5E43F3]/30 bg-[#5E43F3]/5 relative space-y-3">
              <button 
                onClick={() => { setRallyType(null); setShowRallyTypeSelector(false); }}
                className="absolute top-2 right-2 p-1 text-[#5E43F3]/60 hover:text-[#5E43F3] rounded-full hover:bg-[#5E43F3]/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
              
              <div className="flex items-center gap-2">
                <span className="bg-[#5E43F3] text-white text-[10px] font-black px-2 py-0.5 rounded uppercase">{rallyType} RALLY</span>
                <button onClick={() => setRallyType(null)} className="text-[11px] text-[#5E43F3] font-semibold hover:underline">Change</button>
              </div>

              <input 
                value={rallyTitle}
                onChange={e => setRallyTitle(e.target.value)}
                placeholder="Rally Title (e.g., Need a plumber, Free tutoring)"
                className="w-full text-sm font-semibold p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
              />

              <div className="grid grid-cols-2 gap-2">
                <input 
                  type="date"
                  value={rallyEventDate}
                  onChange={e => setRallyEventDate(e.target.value)}
                  className="w-full text-sm p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
                />
                <input 
                  type="time"
                  value={rallyEventTime}
                  onChange={e => setRallyEventTime(e.target.value)}
                  className="w-full text-sm p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input 
                  type="number"
                  placeholder="People needed (opt)"
                  value={rallyPeopleNeeded}
                  onChange={e => setRallyPeopleNeeded(e.target.value ? parseInt(e.target.value) : '')}
                  min={1}
                  className="w-full text-sm p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
                />
                <select 
                  value={rallyCompensationType}
                  onChange={e => setRallyCompensationType(e.target.value as any)}
                  className="w-full text-sm p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
                >
                  <option value="">Compensation...</option>
                  <option value="free">Free</option>
                  <option value="paying">Paying</option>
                  <option value="charging">Charging</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {rallyCompensationType && rallyCompensationType !== 'free' && (
                <input 
                  value={rallyCompensationAmount}
                  onChange={e => setRallyCompensationAmount(e.target.value)}
                  placeholder="Amount / Details (e.g., ₦5000)"
                  className="w-full text-sm p-2 rounded-md border border-white/50 bg-theme-surface focus:outline-none focus:border-[#5E43F3]"
                />
              )}
            </div>
          )}

          {gifUrl && !mediaUrl && (
            <div className="relative mt-3 overflow-hidden rounded-[16px] border border-theme-divider bg-theme-surface-hover">
              <img src={gifUrl} alt="Post GIF attachment" className="max-h-[360px] w-full object-cover" />
              <button
                type="button"
                onClick={() => setGifUrl('')}
                className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
                aria-label="Remove GIF"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {restoredMuxUploadId && !mediaUrl && (
            <div className="relative mt-3 overflow-hidden rounded-[16px] border border-theme-divider bg-theme-surface-hover p-3">
              {restoredMuxState?.status === 'ready' && restoredMuxState.thumbnailUrl ? (
                <div className="relative">
                  <img
                    src={restoredMuxState.thumbnailUrl}
                    alt="Restored video draft preview"
                    className="max-h-[320px] w-full rounded-xl object-cover"
                  />
                  <span className="absolute bottom-2.5 left-2.5 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
                    Video ready
                  </span>
                </div>
              ) : restoredMuxState?.status === 'failed' ? (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                  {restoredMuxState.error || 'Saved video draft expired or failed. Remove or replace it to continue.'}
                </div>
              ) : (
                <div className="flex items-center gap-2 py-4 text-xs text-theme-secondary">
                  <Loader2 className="h-4 w-4 animate-spin text-[#5E43F3]" />
                  <span>
                    {restoredMuxState?.status === 'checking'
                      ? 'Checking saved video draft status...'
                      : 'Video is processing on Mux. You can publish now or wait for preview.'}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setRestoredMuxUploadId(null);
                  setRestoredMuxState(null);
                }}
                className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors"
                aria-label="Remove restored video"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {mediaUrl && (
            <div className="relative mt-3 overflow-hidden rounded-[16px] border border-theme-divider bg-theme-surface-hover">
              {mediaType === 'video' ? (
                <div className="relative">
                  <video src={mediaUrl} controls className="max-h-[360px] w-full object-cover" />
                  {/* Floating Add Sound button on video */}
                  <button
                    type="button"
                    onClick={() => setShowSoundPicker(true)}
                    className="absolute top-3 left-3 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md text-white text-xs font-bold border border-white/20 shadow-lg cursor-pointer transition-all active:scale-95"
                    title={attachedSound ? 'Change attached audio' : 'Add sound to video'}
                  >
                    <Music className="w-3.5 h-3.5 text-[#5E43F3]" />
                    <span className="truncate max-w-[160px] sm:max-w-xs">{attachedSound ? attachedSound.title : 'Add Sound'}</span>
                  </button>
                </div>
              ) : (
                <img src={mediaUrl} alt="Post attachment" className="max-h-[360px] w-full object-cover" />
              )}
              <button
                type="button"
                onClick={() => {
                  if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
                  setMediaUrl('');
                  setSelectedFile(null);
                }}
                className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors"
                aria-label="Remove media"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Attached Sound Pill & Audio Controls */}
          {attachedSound && (
            <div className="mt-3 p-3 rounded-2xl border border-[#5E43F3]/30 bg-[#5E43F3]/10 space-y-2.5 animate-in fade-in">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[#5E43F3] text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Disc className="w-4 h-4 animate-spin [animation-duration:4s]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-theme-primary truncate">
                      {attachedSound.title}
                    </div>
                    <div className="text-[10px] text-theme-secondary truncate">
                      by {attachedSound.authorName} • {attachedSound.duration}s
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowSoundPicker(true)}
                    className="p-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-hover text-theme-primary text-xs flex items-center gap-1 border border-theme-divider transition-colors"
                    title="Replace with another sound"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#5E43F3]" />
                    <span className="text-[11px] font-semibold hidden sm:inline">Replace</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSoundSettings(!showSoundSettings)}
                    className="p-1.5 rounded-lg bg-theme-surface hover:bg-theme-surface-hover text-theme-primary text-xs flex items-center gap-1 border border-theme-divider transition-colors"
                    title="Audio Settings"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#5E43F3]" />
                    <span className="text-[11px] font-semibold hidden sm:inline">Mix Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttachedSound(null)}
                    className="p-1.5 rounded-lg text-theme-tertiary hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    title="Remove sound"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Collapsible Audio Mixer & Offset Trimming */}
              {showSoundSettings && (
                <div className="pt-2 border-t border-[#5E43F3]/20 space-y-2.5 text-xs">
                  <div>
                    <div className="flex justify-between text-[11px] text-theme-secondary mb-1">
                      <span>Sound Start Offset: {soundStartOffset.toFixed(1)}s</span>
                      <span className="text-[#5E43F3] font-mono">Max {attachedSound.duration}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, attachedSound.duration - 1)}
                      step={0.5}
                      value={soundStartOffset}
                      onChange={(e) => setSoundStartOffset(parseFloat(e.target.value))}
                      className="w-full accent-[#5E43F3]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex justify-between text-[11px] text-theme-secondary mb-1">
                        <span>Sound Volume</span>
                        <span>{Math.round(soundVolume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={soundVolume}
                        onChange={(e) => setSoundVolume(parseFloat(e.target.value))}
                        className="w-full accent-[#5E43F3]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-theme-secondary mb-1">
                        <span>Video Audio</span>
                        <span>{Math.round(originalAudioVolume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={originalAudioVolume}
                        onChange={(e) => setOriginalAudioVolume(parseFloat(e.target.value))}
                        className="w-full accent-[#5E43F3]"
                      />
                    </div>
                  </div>

                  <div className="pt-1 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setOriginalAudioVolume((prev) => prev > 0 ? 0 : 1.0)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        originalAudioVolume === 0
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                          : 'bg-theme-surface border-theme-divider text-theme-secondary hover:text-theme-primary'
                      }`}
                    >
                      {originalAudioVolume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      <span>{originalAudioVolume === 0 ? 'Video Audio Muted' : 'Mute Video Audio'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* WHO CAN REPLY */}
        <div className="px-4 py-2 border-t border-theme-divider-light flex items-center relative">
          <div className="relative">
            <button 
              onClick={() => setShowReplyDropdown(!showReplyDropdown)}
              className="flex items-center gap-1 text-[12px] font-semibold text-theme-tertiary hover:text-theme-primary transition"
            >
              Who can reply: <span className="text-[#5E43F3]">{getReplyLabel()}</span> <ChevronDown className="w-3 h-3" />
            </button>
            {showReplyDropdown && (
              <div className="absolute bottom-full left-0 mb-1 w-48 rounded-xl border border-theme-divider bg-theme-surface shadow-lg p-2 z-[60]">
                <div className="text-[11px] font-bold text-theme-tertiary uppercase tracking-wider px-2 py-1 mb-1">Reply permissions</div>
                {['everyone', 'followers', 'following', 'friends', 'closeFriends', 'sameInterests', 'mentioned'].map(opt => (
                  <button 
                    key={opt}
                    onClick={() => { setReplyPermission(opt); setShowReplyDropdown(false); }} 
                    className="w-full text-left px-3 py-2 text-sm text-theme-primary hover:bg-theme-surface-hover rounded-lg capitalize"
                  >
                    {opt.replace(/([A-Z])/g, ' $1').trim()}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* TOOLBAR */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-theme-divider-light bg-theme-surface px-4 py-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Photo"
            >
              <ImageIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowRecentUploadsModal(true)}
              className="flex h-9 items-center justify-center rounded-full px-2.5 text-xs font-semibold text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Recent Uploads"
            >
              Recent
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Video"
            >
              <Video className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowSoundPicker(true)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                attachedSound
                  ? 'bg-[#5E43F3] text-white shadow-md shadow-[#5E43F3]/30'
                  : 'text-[#5E43F3] hover:bg-[#5E43F3]/10'
              }`}
              title="Add Music / Sound"
            >
              <Music className="h-5 w-5" />
            </button>
            <Popover
              isOpen={showGifPicker}
              onClose={() => setShowGifPicker(false)}
              width={320}
              trigger={
                <button
                  type="button"
                  onClick={() => { setShowGifPicker(!showGifPicker); setShowEmojiPicker(false); }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
                  title="GIF"
                >
                  <div className="text-[10px] font-black border-2 border-current rounded px-0.5">GIF</div>
                </button>
              }
              content={<GifPickerPopover onSelectGif={(url) => { setGifUrl(url); setShowGifPicker(false); }} onClose={() => setShowGifPicker(false)} />}
            />
            <button
              type="button"
              onClick={() => { setShowPoll(!showPoll); if(!showPoll) setPollOptions(['', '']); setShowGifPicker(false); setShowEmojiPicker(false); }}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Poll"
            >
              <BarChart2 className="h-5 w-5" />
            </button>
            <Popover
              isOpen={showEmojiPicker}
              onClose={() => setShowEmojiPicker(false)}
              width={320}
              trigger={
                <button
                  type="button"
                  onClick={() => { setShowEmojiPicker(!showEmojiPicker); setShowGifPicker(false); }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
                  title="Emoji"
                >
                  <Smile className="h-5 w-5" />
                </button>
              }
              content={<EmojiPickerPopover onSelectEmoji={handleEmojiSelect} onClose={() => setShowEmojiPicker(false)} />}
            />
            <div className="relative flex items-center justify-center">
              <input
                type="date"
                onChange={(e) => setEventDate(e.target.value)}
                value={eventDate}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                title="Select Date"
              />
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition pointer-events-none"
                title="Calendar"
              >
                <Calendar className="h-5 w-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('location')}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Location"
            >
              <MapPin className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowTopicSelector(!showTopicSelector)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                showTopicSelector || selectedTopicSlugs.length > 0
                  ? 'bg-[#5E43F3] text-white shadow-md shadow-[#5E43F3]/20'
                  : 'text-[#5E43F3] hover:bg-[#5E43F3]/10'
              }`}
              title="Topics & Tags"
            >
              <Tag className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setShowRallyTypeSelector(!showRallyTypeSelector)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition ${showRallyTypeSelector || rallyType ? 'text-white bg-[#5E43F3]' : 'text-[#5E43F3] hover:bg-[#5E43F3]/10'}`}
              title="Rally"
            >
              <Hand className="h-5 w-5" />
            </button>
          </div>

          <button
            id="single-post-submit"
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || (!text.trim() && !selectedFile && !mediaUrl && !restoredMuxUploadId && !pollQuestion.trim() && !gifUrl)}
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#5E43F3] px-5 py-2 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#4E34E0] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Post'}
          </button>
        </div>
      </div>

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          handleFileSelect(e.target.files?.[0] ?? null, 'image');
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          handleFileSelect(e.target.files?.[0] ?? null, 'video');
          e.target.value = '';
        }}
      />

      {showDraftsModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-theme-surface p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-theme-divider-light pb-3 mb-3">
              <h3 className="font-bold text-theme-primary">Your Drafts</h3>
              <button onClick={() => setShowDraftsModal(false)} className="text-theme-tertiary hover:text-theme-primary"><X className="h-5 w-5" /></button>
            </div>
            {hasDrafts ? (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {draftsData?.map((draft: any) => (
                  <button
                    key={draft._id}
                    onClick={() => {
                      setText(draft.text || '');
                      setAudience(draft.audience || 'everyone');
                      setReplyPermission(draft.replyPermission || 'everyone');
                      setGifUrl(draft.gifUrl || '');
                      setSelectedPageRefId(draft.pageRefId || null);
                      setSelectedFile(null);
                      if (typeof draft.mediaUrl === 'string' && draft.mediaUrl.startsWith('mux:')) {
                        setRestoredMuxUploadId(draft.mediaUrl.slice(4));
                        setMediaUrl('');
                        setMediaType('video');
                      } else if (typeof draft.mediaUrl === 'string' && draft.mediaUrl && !draft.mediaUrl.startsWith('blob:')) {
                        setRestoredMuxUploadId(null);
                        setMediaUrl(draft.mediaUrl);
                        setMediaType(draft.mediaType === 'video' ? 'video' : 'image');
                      } else {
                        setRestoredMuxUploadId(null);
                        setMediaUrl('');
                      }
                      if (draft.pollQuestion) {
                        setShowPoll(true);
                        setPollQuestion(draft.pollQuestion);
                        setPollOptions(draft.pollOptions || []);
                      } else {
                        setShowPoll(false);
                        setPollQuestion('');
                        setPollOptions([]);
                      }
                      setShowDraftsModal(false);
                    }}
                    className="w-full text-left p-3 rounded-xl border border-theme-divider hover:bg-theme-base flex items-center gap-3"
                  >
                    {typeof draft.mediaUrl === 'string' && draft.mediaUrl.startsWith('https://') && draft.mediaType !== 'video' && (
                      <img src={draft.mediaUrl} alt="Draft media" className="h-11 w-11 rounded-lg object-cover shrink-0 border border-theme-divider" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-theme-primary line-clamp-2">{draft.text || (draft.mediaUrl ? 'Media draft' : 'Empty text')}</div>
                      <div className="text-xs text-theme-tertiary mt-1 flex items-center gap-2">
                        <span>{new Date(draft.updatedAt).toLocaleDateString()}</span>
                        {draft.mediaUrl && (
                          <span className="rounded bg-[#5E43F3]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#5E43F3]">
                            {draft.mediaType === 'video' || String(draft.mediaUrl).startsWith('mux:') ? 'Video' : 'Image'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-sm text-theme-tertiary">No drafts yet.</div>
            )}
          </div>
        </div>
      )}
      {showRecentUploadsModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-theme-surface p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-theme-divider-light pb-3 mb-3">
              <h3 className="font-bold text-theme-primary">Recent Uploads</h3>
              <button
                type="button"
                onClick={() => setShowRecentUploadsModal(false)}
                className="text-theme-tertiary hover:text-theme-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {recentUploadsData === undefined ? (
              <div className="flex items-center justify-center py-8 text-theme-tertiary">
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                <span className="text-sm">Loading recent uploads...</span>
              </div>
            ) : !Array.isArray(recentUploadsData) || recentUploadsData.length === 0 ? (
              <div className="text-center py-8 text-sm text-theme-tertiary">
                No recent image uploads yet.
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 max-h-72 overflow-y-auto">
                {recentUploadsData.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => {
                      if (mediaUrl.startsWith('blob:')) {
                        URL.revokeObjectURL(mediaUrl);
                      }
                      setSelectedFile(null);
                      setRestoredMuxUploadId(null);
                      setMediaType('image');
                      setMediaUrl(item.url);
                      setShowRecentUploadsModal(false);
                    }}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-theme-divider bg-theme-base hover:ring-2 hover:ring-[#5E43F3]"
                  >
                    <img
                      src={item.url}
                      alt="Recent upload"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Sound Picker Modal */}
      <SoundPickerModal
        isOpen={showSoundPicker}
        onClose={() => setShowSoundPicker(false)}
        onSelectSound={(sound) => {
          setAttachedSound(sound);
          setMediaType('video');
        }}
      />
    </div>
  );
}

export function PostComposer(props: PostComposerProps) {
  return (
    <ErrorBoundary fallback={
      <div className="bg-theme-surface rounded-2xl p-6 border border-theme-divider shadow-sm text-center">
        <h3 className="font-bold text-theme-primary mb-2">Composer Unavailable</h3>
        <p className="text-sm text-theme-tertiary mb-4">We're having trouble connecting to the server.</p>
        <button onClick={() => window.location.reload()} className="px-4 py-2 bg-[#5E43F3] text-white rounded-full font-medium text-sm">
          Refresh Page
        </button>
      </div>
    }>
      <PostComposerInner {...props} />
    </ErrorBoundary>
  );
};
