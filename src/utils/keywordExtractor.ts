/**
 * Zero-API-cost intelligent keyword & multi-word phrase extractor for Lalao Search.
 * Extracts meaningful searchable phrases without requiring manual hashtags.
 */

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further',
  'once', 'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more',
  'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than',
  'too', 'very', 'can', 'will', 'just', 'should', 'now', 'is', 'am', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did', 'doing',
  'would', 'could', 'ought', 'i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves',
  'you', 'your', 'yours', 'yourself', 'he', 'him', 'his', 'she', 'her', 'hers', 'it', 'its',
  'they', 'them', 'their', 'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those',
  'really', 'actually', 'basically', 'literally', 'maybe', 'still', 'also', 'even', 'much',
  'many', 'well', 'back', 'going', 'make', 'made', 'get', 'got', 'like', 'know', 'think',
  'want', 'need', 'look', 'come', 'take', 'see', 'use', 'find', 'give', 'tell', 'say', 'said',
  'dont', "don't", 'cant', "can't", 'wont', "won't", 'im', "i'm", 'ive', "i've", 'thats', "that's",
]);

function normalizeToken(raw: string): string {
  return raw.replace(/^[^a-zA-Z0-9#]+|[^a-zA-Z0-9]+$/g, '');
}

/**
 * Extracts up to `maxKeywords` meaningful searchable phrases/keywords from post text.
 * Prioritizes multi-word phrases (2-3 words) and capitalized entities over single generic words.
 */
export function extractSearchableKeywords(text: string, maxKeywords: number = 3): string[] {
  if (!text || text.trim().length < 12) return [];

  // Strip URLs and HTML tags
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const rawTokens = cleaned.split(' ').map(normalizeToken).filter(Boolean);
  const candidates = new Map<string, { display: string; score: number }>();

  const addCandidate = (phrase: string, scoreBoost: number) => {
    const key = phrase.toLowerCase();
    if (key.length < 3) return;
    const existing = candidates.get(key);
    if (existing) {
      existing.score += scoreBoost;
    } else {
      candidates.set(key, { display: phrase, score: scoreBoost });
    }
  };

  // 1. Extract meaningful 2-word and 3-word phrases
  for (let i = 0; i < rawTokens.length; i++) {
    const t1 = rawTokens[i];
    const l1 = t1.toLowerCase();
    if (!t1 || t1.startsWith('#') || STOP_WORDS.has(l1) || l1.length < 3 || /^\d+$/.test(l1)) continue;

    if (i + 1 < rawTokens.length) {
      const t2 = rawTokens[i + 1];
      const l2 = t2.toLowerCase();
      if (t2 && !t2.startsWith('#') && !STOP_WORDS.has(l2) && l2.length >= 3 && !/^\d+$/.test(l2)) {
        const isCapitalized = /^[A-Z]/.test(t1) || /^[A-Z]/.test(t2);
        // Check 3-word phrase
        if (i + 2 < rawTokens.length) {
          const t3 = rawTokens[i + 2];
          const l3 = t3.toLowerCase();
          if (t3 && !t3.startsWith('#') && !STOP_WORDS.has(l3) && l3.length >= 3 && !/^\d+$/.test(l3)) {
            addCandidate(`${t1} ${t2} ${t3}`, isCapitalized ? 6 : 4.5);
          }
        }
        addCandidate(`${t1} ${t2}`, isCapitalized ? 5 : 3.5);
      }
    }

    // 2. Meaningful single keywords (longer or capitalized)
    if (l1.length >= 5 || /^[A-Z][a-z]{3,}/.test(t1)) {
      addCandidate(t1, /^[A-Z]/.test(t1) ? 2.5 : 1.5);
    }
  }

  // Sort by score descending, deduplicate overlapping substrings
  const sorted = Array.from(candidates.values()).sort((a, b) => b.score - a.score);
  const selected: string[] = [];

  for (const item of sorted) {
    if (selected.length >= maxKeywords) break;
    const lower = item.display.toLowerCase();
    const overlaps = selected.some(
      (s) => s.toLowerCase().includes(lower) || lower.includes(s.toLowerCase()),
    );
    if (!overlaps) {
      selected.push(item.display);
    }
  }

  return selected;
}

export interface SearchableItem {
  title?: string;
  text?: string;
  topics?: string[];
  authorName?: string;
  authorUsername?: string;
  engagement?: number;
}

/**
 * Relevance-first search scoring (keyword/title/content/topic relevance weighted above raw engagement).
 */
export function scoreSearchMatch(query: string, item: SearchableItem): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const terms = q.split(/\s+/).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const title = (item.title || '').toLowerCase();
  const text = (item.text || '').toLowerCase();
  const topics = (item.topics || []).map((t) => t.toLowerCase());
  const author = `${item.authorName || ''} ${item.authorUsername || ''}`.toLowerCase();

  let score = 0;

  // Exact phrase matches
  if (title.includes(q)) score += 40;
  if (text.includes(q)) score += 25;
  if (topics.some((t) => t.includes(q))) score += 20;
  if (author.includes(q)) score += 18;

  // Individual term matches
  for (const term of terms) {
    if (title.includes(term)) score += 12;
    if (text.includes(term)) score += 7;
    if (topics.some((t) => t.includes(term))) score += 8;
    if (author.includes(term)) score += 6;
  }

  if (score === 0) return 0;

  // Small bounded engagement boost so engagement never dominates relevance
  const engagementBoost = Math.min(8, Math.log1p(Math.max(0, item.engagement || 0)) * 2);
  return score + engagementBoost;
}
