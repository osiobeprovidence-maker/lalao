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
  Briefcase,
  Tag,
  Search,
  Plus,
  MessageSquareText,
  Sparkles,
} from 'lucide-react';
import { api } from '../../../convex/_generated/api';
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
  const [composerMode, setComposerMode] = useState<'normal' | 'topic'>('normal');
  const [topicTitle, setTopicTitle] = useState('');
  const [customTopics, setCustomTopics] = useState<Array<{ slug: string; name: string }>>([]);
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const addCustomTopicMutation = useBackendMutation(
    (api as any).topics?.addCustomTopic,
    'app-social',
    'addCustomTopic',
  );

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

  // Data for audience
  const topicsData = useBackendQuery<any[]>(api.topics.listActiveTopics, 'app-social', 'listActiveTopics', currentUser ? {} : 'skip');
  const followedCommunities = useBackendQuery<any[]>(api.pages.getMyFollowedCommunities, 'app-social', 'getMyFollowedCommunities', currentUser ? {} : 'skip');

  // Real drafts check
  const draftsData = useBackendQuery<any[]>(api.social.getDrafts, 'app-social', 'getDrafts', currentUser ? {} : 'skip');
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
    setTopicTitle('');
    setTopicSearchQuery('');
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

      const composedText =
        composerMode === 'topic' && topicTitle.trim()
          ? (text.trim() ? `${topicTitle.trim()}\n\n${text.trim()}` : topicTitle.trim())
          : text.trim();

      if (composerMode === 'topic' && selectedTopicSlugs.length === 0) {
        triggerShareToast('Please select or create a topic before publishing a Topic Post.');
        setIsSubmitting(false);
        submitLockRef.current = false;
        return;
      }

      const created = await createPost({
        text: composedText,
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

  const availableTopics: Array<{ slug: string; name: string }> = React.useMemo(() => {
    const map = new Map<string, { slug: string; name: string }>();
    if (Array.isArray(topicsData)) {
      for (const t of topicsData) {
        const slug = String(t.slug || t.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const name = String(t.displayName || t.name || slug);
        if (slug) map.set(slug, { slug, name });
      }
    }
    for (const ct of customTopics) {
      map.set(ct.slug, ct);
    }
    return Array.from(map.values());
  }, [topicsData, customTopics]);

  const filteredTopics = React.useMemo(() => {
    const q = topicSearchQuery.trim().toLowerCase();
    if (!q) return availableTopics;
    return availableTopics.filter(
      (t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q),
    );
  }, [availableTopics, topicSearchQuery]);

  const canCreateCustomTopic = React.useMemo(() => {
    const q = topicSearchQuery.trim();
    if (q.length < 2) return false;
    const slug = q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) return false;
    return !availableTopics.some((t) => t.slug === slug || t.name.toLowerCase() === q.toLowerCase());
  }, [topicSearchQuery, availableTopics]);

  const handleCreateCustomTopic = async () => {
    const displayName = topicSearchQuery.trim();
    if (!displayName || isCreatingTopic) return;
    const slug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) return;
    setIsCreatingTopic(true);
    try {
      await addCustomTopicMutation({ displayName });
      setCustomTopics((prev) => [...prev, { slug, name: displayName }]);
      setSelectedTopicSlugs((prev) => (prev.includes(slug) ? prev : [...prev, slug]));
      setTopicSearchQuery('');
    } catch {
      // Fallback: still allow local selection so user isn't blocked
      setCustomTopics((prev) => [...prev, { slug, name: displayName }]);
      setSelectedTopicSlugs((prev) => (prev.includes(slug) ? prev : [...prev, slug]));
      setTopicSearchQuery('');
    } finally {
      setIsCreatingTopic(false);
    }
  };

  const canSubmitPost =
    composerMode === 'topic'
      ? selectedTopicSlugs.length > 0 &&
        Boolean(topicTitle.trim() || text.trim() || selectedFile || mediaUrl || restoredMuxUploadId || pollQuestion.trim() || gifUrl)
      : Boolean(text.trim() || selectedFile || mediaUrl || restoredMuxUploadId || pollQuestion.trim() || gifUrl);

  return (
    <div className="mx-auto w-full max-w-[620px] px-3 py-4 sm:px-5 sm:py-6">
      <div className="overflow-hidden rounded-[28px] border border-theme-divider bg-theme-surface shadow-sm flex flex-col relative">

        {/* POST TYPE TABS + DRAFTS + CLOSE */}
        <div className="flex items-center justify-between gap-3 border-b border-theme-divider-light bg-theme-base/50 px-4 py-3 sm:px-5">
          <div
            role="tablist"
            aria-label="Post type"
            className="inline-flex items-center rounded-full bg-theme-surface p-1 border border-theme-divider shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'normal'}
              onClick={() => setComposerMode('normal')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                composerMode === 'normal'
                  ? 'bg-[#5E43F3] text-white shadow-sm'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Normal Post</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'topic'}
              onClick={() => setComposerMode('topic')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs sm:text-[13px] font-bold transition-all ${
                composerMode === 'topic'
                  ? 'bg-[#5E43F3] text-white shadow-sm'
                  : 'text-theme-secondary hover:text-theme-primary'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>Topic Post</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowDraftsModal(true)}
              className="text-xs sm:text-sm font-semibold text-[#5E43F3] hover:underline"
            >
              Drafts {hasDrafts && <span className="text-[11px] bg-[#5E43F3] text-white px-1.5 py-0.5 rounded-full ml-1">{draftsData?.length}</span>}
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

        {/* USER PROFILE & AUDIENCE BAR */}
        <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={currentUser.avatar} alt={currentUser.name} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-theme-primary truncate">{currentUser.name}</span>
                <span className="text-xs text-theme-tertiary truncate">@{currentUser.username}</span>
              </div>
              <div className="mt-1">
                <Popover
                  isOpen={showAudienceDropdown}
                  onClose={() => { setShowAudienceDropdown(false); setAudienceStep('main'); }}
                  width={256}
                  trigger={
                    <button
                      type="button"
                      onClick={() => setShowAudienceDropdown(!showAudienceDropdown)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[#5E43F3]/30 bg-[#5E43F3]/5 text-xs font-semibold text-[#5E43F3] hover:bg-[#5E43F3]/10 transition max-w-[210px]"
                    >
                      <Globe className="w-3 h-3 shrink-0" />
                      <span className="truncate">{getAudienceLabel()}</span>
                      <ChevronDown className="w-3 h-3 shrink-0" />
                    </button>
                  }
                  content={renderAudienceSelector()}
                />
              </div>
            </div>
          </div>
        </div>

        {/* TOPIC POST SELECTOR (ONLY IN TOPIC POST MODE) */}
        {composerMode === 'topic' && (
          <div className="mx-4 sm:mx-5 mt-2 rounded-2xl border border-[#5E43F3]/20 bg-theme-base/60 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#5E43F3] flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5" />
                Choose a Topic
              </span>
              {selectedTopicSlugs.length > 0 && (
                <span className="text-[11px] font-semibold text-theme-secondary">
                  {selectedTopicSlugs.length} selected
                </span>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-tertiary" />
              <input
                type="text"
                value={topicSearchQuery}
                onChange={(e) => setTopicSearchQuery(e.target.value)}
                placeholder="Search topics or create a new one..."
                className="w-full rounded-xl border border-theme-divider bg-theme-surface py-2 pl-9 pr-3 text-xs sm:text-sm text-theme-primary placeholder:text-theme-tertiary focus:border-[#5E43F3] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {filteredTopics.slice(0, 18).map((topic) => {
                const isSelected = selectedTopicSlugs.includes(topic.slug);
                return (
                  <button
                    key={topic.slug}
                    type="button"
                    onClick={() =>
                      setSelectedTopicSlugs((prev) =>
                        prev.includes(topic.slug)
                          ? prev.filter((s) => s !== topic.slug)
                          : [...prev, topic.slug],
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      isSelected
                        ? 'bg-[#5E43F3] text-white shadow-xs'
                        : 'bg-theme-surface border border-theme-divider text-theme-secondary hover:border-[#5E43F3]/50 hover:text-theme-primary'
                    }`}
                  >
                    <span>#{topic.name}</span>
                  </button>
                );
              })}

              {canCreateCustomTopic && (
                <button
                  type="button"
                  disabled={isCreatingTopic}
                  onClick={handleCreateCustomTopic}
                  className="inline-flex items-center gap-1 rounded-full border border-dashed border-[#5E43F3] bg-[#5E43F3]/10 px-3 py-1 text-xs font-bold text-[#5E43F3] hover:bg-[#5E43F3]/20 transition disabled:opacity-60"
                >
                  {isCreatingTopic ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                  <span>Create "#{topicSearchQuery.trim()}"</span>
                </button>
              )}
            </div>

            <input
              type="text"
              value={topicTitle}
              onChange={(e) => setTopicTitle(e.target.value)}
              maxLength={140}
              placeholder="Discussion title or question (optional)"
              className="w-full rounded-xl border border-theme-divider bg-theme-surface px-3.5 py-2.5 text-sm font-semibold text-theme-primary placeholder:text-theme-tertiary focus:border-[#5E43F3] focus:outline-none"
            />
          </div>
        )}

        {/* COMPOSER AREA */}
        <div className="px-4 py-3 sm:px-5 min-h-[140px]">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            placeholder={
              composerMode === 'topic'
                ? 'Start a discussion, ask a question, or share your thoughts on this topic...'
                : (placeholder || "What's on your mind?")
            }
            className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-theme-primary placeholder:text-theme-tertiary focus:outline-none"
            autoFocus
          />

          {text.length > 0 && (
            <div className="mt-1 flex justify-end">
              <span
                className={`text-[11px] font-semibold ${
                  text.length > MAX_CHARS ? 'text-amber-500' : 'text-theme-tertiary'
                }`}
              >
                {text.length}/{MAX_CHARS}
              </span>
            </div>
          )}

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
              onClick={() => videoInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E43F3] hover:bg-[#5E43F3]/10 transition"
              title="Video"
            >
              <Video className="h-5 w-5" />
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
            disabled={isSubmitting || !canSubmitPost}
            className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#5E43F3] px-5 py-2 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#4E34E0] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : composerMode === 'topic' ? 'Post Topic' : 'Post'}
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
