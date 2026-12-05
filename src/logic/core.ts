export interface LegalTerm {
  t: string; // Term in English
  p: string; // Arabic pronunciation
  m: string; // Technical Arabic translation
  s: string; // Simple English sentence
  r: string; // Arabic translation of term and sentence
  e: string; // Egyptian colloquial example
  c: string; // Section name
}

export interface TermProgress {
  level: number;      // 0..4
  nextReview: number; // epoch ms
  seen: boolean;
  fav?: boolean;
  reviews?: number;
  lapses?: number;
}

export interface StudyMeta {
  todayDate: string;  // YYYY-MM-DD
  todayCount: number;
  streak: number;
  lastStudyDate: string; // YYYY-MM-DD
  direction: 'en-ar' | 'ar-en';
}

export interface ProgressStore {
  version: number;
  cards: Record<string, TermProgress>;
  meta: StudyMeta;
}

export const LEITNER_INTERVALS_DAYS = [0, 1, 3, 7, 14] as const;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_NEW_PER_SESSION = 15;

export function termKey(term: Pick<LegalTerm, 't'> | string): string {
  const raw = typeof term === 'string' ? term : term.t;
  return raw.trim().toLowerCase();
}

export function getLocalDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function diffDaysBetweenKeys(prevKey: string, currKey: string): number {
  if (!prevKey || !currKey) return Infinity;
  const [py, pm, pd] = prevKey.split('-').map(Number);
  const [cy, cm, cd] = currKey.split('-').map(Number);
  const prevUtc = Date.UTC(py, pm - 1, pd);
  const currUtc = Date.UTC(cy, cm - 1, cd);
  return Math.round((currUtc - prevUtc) / DAY_MS);
}

export function createEmptyStore(nowMs: number = Date.now()): ProgressStore {
  return {
    version: 1,
    cards: {},
    meta: {
      todayDate: getLocalDateKey(nowMs),
      todayCount: 0,
      streak: 0,
      lastStudyDate: '',
      direction: 'en-ar',
    },
  };
}

export function getCardProgress(store: ProgressStore, key: string): TermProgress {
  return store.cards[key] || { level: 0, nextReview: 0, seen: false, fav: false, reviews: 0, lapses: 0 };
}

export function applyDailyMeta(meta: StudyMeta, nowMs: number = Date.now()): StudyMeta {
  const today = getLocalDateKey(nowMs);
  const next: StudyMeta = { ...meta };

  if (next.todayDate !== today) {
    next.todayDate = today;
    next.todayCount = 0;
  }

  next.todayCount += 1;

  if (!next.lastStudyDate) {
    next.streak = 1;
    next.lastStudyDate = today;
  } else if (next.lastStudyDate === today) {
    if (next.streak < 1) next.streak = 1;
  } else {
    const gap = diffDaysBetweenKeys(next.lastStudyDate, today);
    if (gap === 1) {
      next.streak = (next.streak || 0) + 1;
    } else if (gap > 1) {
      next.streak = 1;
    }
    next.lastStudyDate = today;
  }

  return next;
}

export function getEffectiveStreak(meta: StudyMeta, nowMs: number = Date.now()): number {
  if (!meta.lastStudyDate || !meta.streak) return 0;
  const today = getLocalDateKey(nowMs);
  const gap = diffDaysBetweenKeys(meta.lastStudyDate, today);
  return gap <= 1 ? meta.streak : 0;
}

export function getEffectiveTodayCount(meta: StudyMeta, nowMs: number = Date.now()): number {
  const today = getLocalDateKey(nowMs);
  return meta.todayDate === today ? meta.todayCount : 0;
}

export function applyReview(
  store: ProgressStore,
  key: string,
  known: boolean,
  nowMs: number = Date.now()
): ProgressStore {
  const prev = getCardProgress(store, key);
  const nextLevel = known ? Math.min(4, prev.level + 1) : 0;
  const intervalDays = LEITNER_INTERVALS_DAYS[nextLevel];
  const nextReview = known ? nowMs + intervalDays * DAY_MS : nowMs;

  const updatedCard: TermProgress = {
    ...prev,
    level: nextLevel,
    nextReview,
    seen: true,
    reviews: (prev.reviews || 0) + 1,
    lapses: known ? (prev.lapses || 0) : (prev.lapses || 0) + 1,
  };

  return {
    ...store,
    cards: {
      ...store.cards,
      [key]: updatedCard,
    },
    meta: applyDailyMeta(store.meta, nowMs),
  };
}

export function buildSessionQueue(
  terms: LegalTerm[],
  store: ProgressStore,
  nowMs: number = Date.now(),
  maxNew: number = MAX_NEW_PER_SESSION
): LegalTerm[] {
  const due: LegalTerm[] = [];
  const unseen: LegalTerm[] = [];

  for (const item of terms) {
    const p = getCardProgress(store, termKey(item));
    if (p.seen) {
      if (p.nextReview <= nowMs) {
        due.push(item);
      }
    } else {
      unseen.push(item);
    }
  }

  due.sort((a, b) => {
    const pa = getCardProgress(store, termKey(a));
    const pb = getCardProgress(store, termKey(b));
    if (pa.level !== pb.level) return pa.level - pb.level;
    return pa.nextReview - pb.nextReview;
  });

  return [...due, ...unseen.slice(0, maxNew)];
}

export function requeueMissedCard<T>(queue: T[], currentIndex: number, card: T): T[] {
  const remaining = queue.slice(currentIndex + 1);
  const insertAt = Math.min(2, remaining.length);
  const nextQueue = [...queue.slice(0, currentIndex + 1), ...remaining];
  nextQueue.splice(currentIndex + 1 + insertAt, 0, card);
  return nextQueue;
}

export function normalizeText(str: string): string {
  return str
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ʿʾ‘’'`".,;:!?–—\-_(){}\[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function expandSlashVariants(phrase: string): string[] {
  const results = new Set<string>();
  const trimmed = phrase.trim();
  if (!trimmed) return [];
  results.add(trimmed);

  // Split whole phrase by "/"
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/').map(s => s.trim()).filter(Boolean);
    for (const part of parts) {
      results.add(part);
    }

    // Handle shared prefix/suffix around slash groups, e.g.:
    // "Render /Give /Pass a judicial ruling" -> "Render a judicial ruling", "Give a judicial ruling", "Pass a judicial ruling"
    // "Lease/tenancy contract" -> "Lease contract", "tenancy contract"
    const normalizedSlash = trimmed.replace(/\s*\/\s*/g, '/');
    const tokens = normalizedSlash.split(/\s+/);
    const hasSlashToken = tokens.some(tok => tok.includes('/'));
    if (hasSlashToken) {
      let expansions: string[][] = [[]];
      for (const tok of tokens) {
        if (tok.includes('/')) {
          const alts = tok.split('/').filter(Boolean);
          const next: string[][] = [];
          for (const prefix of expansions) {
            for (const alt of alts) {
              next.push([...prefix, alt]);
            }
          }
          expansions = next.slice(0, 32);
        } else {
          expansions = expansions.map(prefix => [...prefix, tok]);
        }
      }
      for (const exp of expansions) {
        results.add(exp.join(' '));
      }
    }
  }

  return Array.from(results);
}

export function getAcceptedAnswers(targetTerm: string): string[] {
  const rawCandidates = new Set<string>();
  const cleaned = targetTerm.trim();

  rawCandidates.add(cleaned);

  // Remove outer parentheses if wrapped completely like "(Lawful / Halal)"
  const unwrapped = cleaned.replace(/^\((.*)\)$/, '$1').trim();
  rawCandidates.add(unwrapped);

  // Without any parenthetical segments, e.g., "Charge (accusation)" -> "Charge"
  const withoutParens = cleaned.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (withoutParens) rawCandidates.add(withoutParens);

  // Extract inside parenthetical segments, e.g., "Charge (accusation)" -> "accusation"
  const parenRegex = /\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(cleaned)) !== null) {
    const inside = match[1].trim();
    if (inside) {
      rawCandidates.add(inside);
      // Also handle compact abbreviations like "L/C" -> "lc"
      if (inside.includes('/')) {
        rawCandidates.add(inside.replace(/\//g, ''));
      }
    }
  }

  // Expand slash variants for every candidate
  const finalNormalized = new Set<string>();
  for (const cand of Array.from(rawCandidates)) {
    for (const variant of expandSlashVariants(cand)) {
      const norm = normalizeText(variant);
      if (norm) finalNormalized.add(norm);
      const compactSlash = normalizeText(variant.replace(/\//g, ''));
      if (compactSlash) finalNormalized.add(compactSlash);
    }
  }

  // Also strip leading "to " for verb infinitives like "To sue someone" -> "sue someone"
  for (const norm of Array.from(finalNormalized)) {
    if (norm.startsWith('to ') && norm.length > 4) {
      finalNormalized.add(norm.slice(3).trim());
    }
  }

  return Array.from(finalNormalized);
}

export function checkTypingAnswer(userInput: string, targetTerm: string): boolean {
  const normInput = normalizeText(userInput);
  if (!normInput) return false;
  const accepted = getAcceptedAnswers(targetTerm);
  if (accepted.includes(normInput)) return true;

  // Also check compact form without spaces for abbreviations like "lc" vs "l c"
  const compactInput = normInput.replace(/\s+/g, '');
  return accepted.some(a => a.replace(/\s+/g, '') === compactInput && compactInput.length >= 2);
}

export interface QuizQuestion {
  term: LegalTerm;
  prompt: string;
  pronunciation: string;
  options: { text: string; isCorrect: boolean }[];
}

export function generateQuizQuestions(
  pool: LegalTerm[],
  allTerms: LegalTerm[],
  store: ProgressStore,
  direction: 'en-ar' | 'ar-en',
  count: number = 10,
  rng: () => number = Math.random
): QuizQuestion[] {
  if (pool.length < 2) return [];

  // Sort weakest first with mild randomization within same bucket
  const scored = pool.map(item => {
    const p = getCardProgress(store, termKey(item));
    const bucket = !p.seen ? 1.5 : p.level; // level 0 weakest, then unseen, then level 1..4
    return { item, weight: bucket + rng() * 0.85 };
  });
  scored.sort((a, b) => a.weight - b.weight);

  const selected = scored.slice(0, Math.min(count, pool.length)).map(s => s.item);
  // Shuffle selected order so weak terms are mixed nicely
  for (let i = selected.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [selected[i], selected[j]] = [selected[j], selected[i]];
  }

  const distractorSource = pool.length >= 4 ? pool : allTerms;

  return selected.map(term => {
    const correctText = direction === 'en-ar' ? term.m : term.t;
    const usedTexts = new Set<string>([correctText.trim().toLowerCase()]);
    const distractors: string[] = [];

    const shuffled = [...distractorSource];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    for (const cand of shuffled) {
      if (distractors.length >= 3) break;
      const text = direction === 'en-ar' ? cand.m : cand.t;
      const norm = text.trim().toLowerCase();
      if (!usedTexts.has(norm)) {
        usedTexts.add(norm);
        distractors.push(text);
      }
    }

    const options = [
      { text: correctText, isCorrect: true },
      ...distractors.map(text => ({ text, isCorrect: false })),
    ];

    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }

    return {
      term,
      prompt: direction === 'en-ar' ? term.t : term.m,
      pronunciation: direction === 'en-ar' ? term.p : '',
      options,
    };
  });
}

export interface StudyStats {
  total: number;
  mastered: number;
  learning: number;
  due: number;
  unseen: number;
  todayCount: number;
  streak: number;
}

export function computeStats(
  terms: LegalTerm[],
  store: ProgressStore,
  nowMs: number = Date.now()
): StudyStats {
  let mastered = 0;
  let learning = 0;
  let due = 0;
  let unseen = 0;

  for (const item of terms) {
    const p = getCardProgress(store, termKey(item));
    if (!p.seen) {
      unseen++;
    } else {
      if (p.level >= 3) mastered++;
      else learning++;
      if (p.nextReview <= nowMs) due++;
    }
  }

  return {
    total: terms.length,
    mastered,
    learning,
    due,
    unseen,
    todayCount: getEffectiveTodayCount(store.meta, nowMs),
    streak: getEffectiveStreak(store.meta, nowMs),
  };
}

export function validateBackupJson(rawText: string): { ok: true; data: ProgressStore } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'صيغة JSON غير صالحة: يجب أن يكون الجذر كائنًا.' };
    }
    if (!parsed.cards || typeof parsed.cards !== 'object' || Array.isArray(parsed.cards)) {
      return { ok: false, error: 'بيانات البطاقات (cards) مفقودة أو غير صالحة.' };
    }

    const cleanCards: Record<string, TermProgress> = {};
    for (const [k, v] of Object.entries(parsed.cards)) {
      if (!v || typeof v !== 'object') continue;
      const obj = v as Record<string, unknown>;
      const level = Math.max(0, Math.min(4, Number(obj.level) || 0));
      const nextReview = Number(obj.nextReview) || 0;
      const seen = Boolean(obj.seen);
      const fav = Boolean(obj.fav);
      cleanCards[k.toLowerCase()] = {
        level,
        nextReview,
        seen,
        fav,
        reviews: Number(obj.reviews) || 0,
        lapses: Number(obj.lapses) || 0,
      };
    }

    const rawMeta = (parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {}) as Record<string, unknown>;
    const cleanStore: ProgressStore = {
      version: 1,
      cards: cleanCards,
      meta: {
        todayDate: typeof rawMeta.todayDate === 'string' ? rawMeta.todayDate : getLocalDateKey(),
        todayCount: Math.max(0, Number(rawMeta.todayCount) || 0),
        streak: Math.max(0, Number(rawMeta.streak) || 0),
        lastStudyDate: typeof rawMeta.lastStudyDate === 'string' ? rawMeta.lastStudyDate : '',
        direction: rawMeta.direction === 'ar-en' ? 'ar-en' : 'en-ar',
      },
    };

    return { ok: true, data: cleanStore };
  } catch {
    return { ok: false, error: 'تعذر قراءة النص: تأكد من أنه JSON صحيح كامل.' };
  }
}
