/**
 * Shared feed post preview configuration and word-counting utilities.
 * All feed surfaces use FEED_PREVIEW_WORD_LIMIT as the single source of truth.
 */
export const FEED_PREVIEW_WORD_LIMIT = 40;

/**
 * Strips HTML tags and formatting artifacts before counting words.
 */
export function stripFormattingForWordCount(text: string): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Counts real words in a post body, excluding HTML markup and formatting artifacts.
 */
export function countWords(text: string): number {
  const cleaned = stripFormattingForWordCount(text);
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export interface PostPreviewResult {
  previewText: string;
  isTruncated: boolean;
  totalWords: number;
}

/**
 * Truncates a post body to `limit` words while preserving paragraph breaks where possible.
 * Short posts (<= limit words) are returned unchanged with `isTruncated: false`.
 */
export function buildPostPreview(
  text: string,
  limit: number = FEED_PREVIEW_WORD_LIMIT,
): PostPreviewResult {
  const raw = (text || '').trim();
  const totalWords = countWords(raw);
  if (!raw || totalWords <= limit) {
    return {
      previewText: raw,
      isTruncated: false,
      totalWords,
    };
  }

  const paragraphs = raw.split(/\n+/);
  const keptParagraphs: string[] = [];
  let remaining = limit;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length <= remaining) {
      keptParagraphs.push(trimmed);
      remaining -= words.length;
      if (remaining === 0) break;
    } else {
      keptParagraphs.push(words.slice(0, remaining).join(' '));
      remaining = 0;
      break;
    }
  }

  const joined = keptParagraphs.join('\n\n').replace(/[.,;:!?\s]+$/, '');
  return {
    previewText: `${joined}…`,
    isTruncated: true,
    totalWords,
  };
}

/**
 * Splits a Topic Post's stored text (`Title\n\nBody`) into title and body.
 */
export function splitTopicPostText(text: string): {
  title: string | null;
  body: string;
} {
  const raw = (text || '').trim();
  const parts = raw.split('\n\n');
  if (parts.length > 1 && parts[0].trim().length <= 180) {
    return {
      title: parts[0].trim(),
      body: parts.slice(1).join('\n\n').trim(),
    };
  }
  return {
    title: null,
    body: raw,
  };
}
