export type EditorTool = 'none' | 'pen' | 'eraser' | 'stickers' | 'text' | 'shapes';
export type ShapeType = 'circle' | 'triangle' | 'star' | 'speech_bubble' | 'arrow';
export type TextAlign = 'left' | 'center' | 'right';

export interface DrawPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface DrawStroke {
  id: string;
  tool: 'pen' | 'eraser';
  color: string;
  size: number;
  points: DrawPoint[];
}

export interface StickerLayer {
  id: string;
  emoji?: string;
  imageUrl?: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  scale: number;
  rotation: number; // degrees
}

export interface TextLayer {
  id: string;
  text: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  fontSize: number;
  color: string;
  align: TextAlign;
}

export interface ShapeLayer {
  id: string;
  shapeType: ShapeType;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  size: number;
  color: string;
  rotation: number; // degrees
}

export interface CycleEditorSnapshot {
  flipH: boolean;
  rotation: 0 | 90 | 180 | 270;
  strokes: DrawStroke[];
  stickers: StickerLayer[];
  texts: TextLayer[];
  shapes: ShapeLayer[];
}

export interface CycleEditorHistory {
  past: CycleEditorSnapshot[];
  present: CycleEditorSnapshot;
  future: CycleEditorSnapshot[];
}

export const EDITOR_COLOR_PALETTE = [
  '#FFFFFF',
  '#000000',
  '#2563EB', // LaLao blue
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#EC4899',
];

export const EDITOR_STICKERS = [
  '🔥', '❤️', '😂', '🎉', '👏', '✨',
  '⚽️', '🎵', '🇳🇬', '💯', '🚀', '😎',
  '😍', '🙏', '💪', '⭐', '👋', '💙',
];

export const SHAPE_TYPES: Array<{ id: ShapeType; label: string }> = [
  { id: 'circle', label: 'Circle' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'star', label: 'Star' },
  { id: 'speech_bubble', label: 'Speech Bubble' },
  { id: 'arrow', label: 'Arrow' },
];

export function createInitialSnapshot(): CycleEditorSnapshot {
  return {
    flipH: false,
    rotation: 0,
    strokes: [],
    stickers: [],
    texts: [],
    shapes: [],
  };
}

export function createInitialHistory(): CycleEditorHistory {
  return {
    past: [],
    present: createInitialSnapshot(),
    future: [],
  };
}

export function pushEditorState(
  history: CycleEditorHistory,
  next: CycleEditorSnapshot,
  maxHistory = 40,
): CycleEditorHistory {
  const past = [...history.past, history.present].slice(-maxHistory);
  return {
    past,
    present: next,
    future: [],
  };
}

export function undoEditorState(history: CycleEditorHistory): CycleEditorHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoEditorState(history: CycleEditorHistory): CycleEditorHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export function rotateClockwise(rotation: 0 | 90 | 180 | 270): 0 | 90 | 180 | 270 {
  return (((rotation + 90) % 360) as 0 | 90 | 180 | 270);
}

export type CycleAudience = 'everyone' | 'close_friends' | 'my_contacts' | 'selected_users';

export function canViewCycleStory(params: {
  viewerId: string;
  authorId: string;
  audience: CycleAudience;
  allowedUserIds?: string[];
  excludedUserIds?: string[];
  isBlocked?: boolean;
  isContact?: boolean;
  isCloseFriend?: boolean;
}): boolean {
  const {
    viewerId,
    authorId,
    audience,
    allowedUserIds = [],
    excludedUserIds = [],
    isBlocked = false,
    isContact = false,
    isCloseFriend = false,
  } = params;

  if (!viewerId) return false;
  if (viewerId === authorId) return true;
  if (isBlocked) return false;
  if (excludedUserIds.includes(viewerId)) return false;

  if (audience === 'everyone') return true;
  if (audience === 'selected_users') return allowedUserIds.includes(viewerId);
  if (audience === 'close_friends') return isCloseFriend || allowedUserIds.includes(viewerId);
  if (audience === 'my_contacts') return isContact;
  return false;
}

export function validateCycleLinkUrl(raw: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: undefined };
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (!parsed.hostname.includes('.')) {
      return { valid: false, error: 'Enter a valid URL (e.g. https://lalao.website)' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'Enter a valid URL (e.g. https://lalao.website)' };
  }
}

export function drawShapeOnContext(
  ctx: CanvasRenderingContext2D,
  shape: ShapeLayer,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const cx = shape.x * canvasWidth;
  const cy = shape.y * canvasHeight;
  const r = (shape.size / 360) * canvasWidth;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((shape.rotation * Math.PI) / 180);
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = Math.max(3, r * 0.12);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (shape.shapeType === 'circle') {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (shape.shapeType === 'triangle') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.9, r * 0.8);
    ctx.lineTo(-r * 0.9, r * 0.8);
    ctx.closePath();
    ctx.stroke();
  } else if (shape.shapeType === 'star') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const x = Math.cos(angle) * rad;
      const y = Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  } else if (shape.shapeType === 'speech_bubble') {
    const w = r * 1.6;
    const h = r * 1.1;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, r * 0.25);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-w * 0.15, h / 2);
    ctx.lineTo(-w * 0.35, h / 2 + r * 0.42);
    ctx.lineTo(w * 0.08, h / 2);
    ctx.stroke();
  } else if (shape.shapeType === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(r * 0.45, -r * 0.45);
    ctx.lineTo(r, 0);
    ctx.lineTo(r * 0.45, r * 0.45);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Composites the edited image (flip, rotation, aspect-ratio preserved on 9:16 canvas)
 * together with all pen/eraser strokes, shapes, stickers, and text layers into a PNG Blob.
 */
export function isAnimatedStickerUrl(url?: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('.gif') ||
    lower.includes('image/gif') ||
    lower.includes('giphy.com') ||
    lower.includes('tenor.com') ||
    lower.includes('.webp')
  );
}

export async function renderEditedImageToBlob(
  imageUrl: string,
  snapshot: CycleEditorSnapshot,
  outputWidth = 1080,
  outputHeight = 1920,
): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = imageUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // 1. Dark background
  ctx.fillStyle = '#0A0A0D';
  ctx.fillRect(0, 0, outputWidth, outputHeight);

  // 2. Draw transformed image preserving aspect ratio (contain inside 9:16)
  ctx.save();
  ctx.translate(outputWidth / 2, outputHeight / 2);
  ctx.rotate((snapshot.rotation * Math.PI) / 180);
  if (snapshot.flipH) ctx.scale(-1, 1);

  const isRotated90 = snapshot.rotation === 90 || snapshot.rotation === 270;
  const targetW = isRotated90 ? outputHeight : outputWidth;
  const targetH = isRotated90 ? outputWidth : outputHeight;
  const scale = Math.min(targetW / img.naturalWidth, targetH / img.naturalHeight);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // 3. Draw freehand strokes on separate offscreen layer so eraser only erases strokes
  if (snapshot.strokes.length > 0) {
    const strokeCanvas = document.createElement('canvas');
    strokeCanvas.width = outputWidth;
    strokeCanvas.height = outputHeight;
    const sctx = strokeCanvas.getContext('2d');
    if (sctx) {
      for (const stroke of snapshot.strokes) {
        if (stroke.points.length < 2) continue;
        sctx.save();
        sctx.lineCap = 'round';
        sctx.lineJoin = 'round';
        sctx.lineWidth = (stroke.size / 360) * outputWidth;
        if (stroke.tool === 'eraser') {
          sctx.globalCompositeOperation = 'destination-out';
          sctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          sctx.globalCompositeOperation = 'source-over';
          sctx.strokeStyle = stroke.color;
        }
        sctx.beginPath();
        sctx.moveTo(stroke.points[0].x * outputWidth, stroke.points[0].y * outputHeight);
        for (let i = 1; i < stroke.points.length; i++) {
          sctx.lineTo(stroke.points[i].x * outputWidth, stroke.points[i].y * outputHeight);
        }
        sctx.stroke();
        sctx.restore();
      }
      ctx.drawImage(strokeCanvas, 0, 0);
    }
  }

  // 4. Draw shapes
  for (const shape of snapshot.shapes) {
    drawShapeOnContext(ctx, shape, outputWidth, outputHeight);
  }

  // 5. Draw stickers (static image stickers and Unicode emojis; animated GIF/WebP stickers
  // are preserved as live overlays in creativeElements so they stay animated after publish)
  for (const sticker of snapshot.stickers) {
    if (sticker.imageUrl && isAnimatedStickerUrl(sticker.imageUrl)) {
      continue;
    }
    ctx.save();
    ctx.translate(sticker.x * outputWidth, sticker.y * outputHeight);
    ctx.rotate((sticker.rotation * Math.PI) / 180);
    if (sticker.imageUrl) {
      try {
        const sImg = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = sticker.imageUrl!;
        });
        const maxDim = (96 * sticker.scale / 360) * outputWidth;
        const ratio = Math.min(maxDim / sImg.naturalWidth, maxDim / sImg.naturalHeight);
        const w = sImg.naturalWidth * ratio;
        const h = sImg.naturalHeight * ratio;
        ctx.drawImage(sImg, -w / 2, -h / 2, w, h);
      } catch {
        // Skip broken image sticker gracefully
      }
    } else if (sticker.emoji) {
      const fontPx = Math.round((48 * sticker.scale / 360) * outputWidth);
      ctx.font = `${fontPx}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sticker.emoji, 0, 0);
    }
    ctx.restore();
  }

  // 6. Draw text layers
  for (const t of snapshot.texts) {
    if (!t.text.trim()) continue;
    ctx.save();
    const fontPx = Math.round((t.fontSize / 360) * outputWidth);
    ctx.font = `700 ${fontPx}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = t.color;
    ctx.textAlign = t.align;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10;
    const lines = t.text.split('\n');
    const lineHeight = fontPx * 1.25;
    const startY = t.y * outputHeight - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, t.x * outputWidth, startY + idx * lineHeight);
    });
    ctx.restore();
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to export edited image'))),
      'image/png',
      0.92,
    );
  });
}
