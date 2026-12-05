import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAY_MS,
  LEITNER_INTERVALS_DAYS,
  applyReview,
  buildSessionQueue,
  checkTypingAnswer,
  computeStats,
  createEmptyStore,
  generateQuizQuestions,
  requeueMissedCard,
  termKey,
  validateBackupJson,
  type LegalTerm,
} from './core';

const termsPath = path.resolve(process.cwd(), 'src/data/terms.json');
const TERMS: LegalTerm[] = JSON.parse(fs.readFileSync(termsPath, 'utf8'));

test('dataset integrity: exactly 536 unique non-empty legal terms', () => {
  assert.equal(TERMS.length, 536);

  const seen = new Set<string>();
  const sections = new Set<string>();
  for (const item of TERMS) {
    assert.ok(item.t.trim().length > 0, 'term t must be non-empty');
    assert.ok(item.p.trim().length > 0, `pronunciation p missing for ${item.t}`);
    assert.ok(item.m.trim().length > 0, `translation m missing for ${item.t}`);
    assert.ok(item.s.trim().length > 0, `sentence s missing for ${item.t}`);
    assert.ok(item.r.trim().length > 0, `sentence translation r missing for ${item.t}`);
    assert.ok(item.e.trim().length > 0, `colloquial e missing for ${item.t}`);
    assert.ok(item.c.trim().length > 0, `section c missing for ${item.t}`);

    const key = termKey(item);
    assert.equal(seen.has(key), false, `duplicate term found: ${item.t}`);
    seen.add(key);
    sections.add(item.c);
  }
  assert.equal(sections.size, 19);
});

test('Leitner transitions follow [0, 1, 3, 7, 14] days and mistake resets to 0', () => {
  assert.deepEqual([...LEITNER_INTERVALS_DAYS], [0, 1, 3, 7, 14]);
  const t0 = Date.UTC(2026, 4, 1, 10, 0, 0);
  let store = createEmptyStore(t0);
  const k = termKey('Law');

  // 0 -> 1 (1 day)
  store = applyReview(store, k, true, t0);
  assert.equal(store.cards[k].level, 1);
  assert.equal(store.cards[k].nextReview, t0 + 1 * DAY_MS);

  // 1 -> 2 (3 days)
  store = applyReview(store, k, true, t0 + DAY_MS);
  assert.equal(store.cards[k].level, 2);
  assert.equal(store.cards[k].nextReview, t0 + DAY_MS + 3 * DAY_MS);

  // 2 -> 3 (7 days)
  store = applyReview(store, k, true, t0 + 4 * DAY_MS);
  assert.equal(store.cards[k].level, 3);
  assert.equal(store.cards[k].nextReview, t0 + 4 * DAY_MS + 7 * DAY_MS);

  // 3 -> 4 (14 days)
  store = applyReview(store, k, true, t0 + 11 * DAY_MS);
  assert.equal(store.cards[k].level, 4);
  assert.equal(store.cards[k].nextReview, t0 + 11 * DAY_MS + 14 * DAY_MS);

  // 4 stays 4 (14 days)
  store = applyReview(store, k, true, t0 + 25 * DAY_MS);
  assert.equal(store.cards[k].level, 4);

  // Mistake resets to 0 immediately due
  store = applyReview(store, k, false, t0 + 26 * DAY_MS);
  assert.equal(store.cards[k].level, 0);
  assert.equal(store.cards[k].nextReview, t0 + 26 * DAY_MS);
});

test('session queue orders due weakest first then caps new cards at 15', () => {
  const now = Date.UTC(2026, 4, 10, 12, 0, 0);
  const store = createEmptyStore(now);
  const sample = TERMS.slice(0, 30);

  // Mark item 5 as due level 2, item 2 as due level 0, item 7 as not due yet
  store.cards[termKey(sample[5])] = { level: 2, nextReview: now - 1000, seen: true };
  store.cards[termKey(sample[2])] = { level: 0, nextReview: now - 500, seen: true };
  store.cards[termKey(sample[7])] = { level: 3, nextReview: now + 5 * DAY_MS, seen: true };

  const queue = buildSessionQueue(sample, store, now, 15);
  assert.equal(queue.length, 2 + 15);
  assert.equal(queue[0].t, sample[2].t); // weakest due first (level 0)
  assert.equal(queue[1].t, sample[5].t); // next weakest due (level 2)
  assert.equal(queue.some(q => q.t === sample[7].t), false); // future card excluded

  // Missed card re-enters the same session queue
  const requeued = requeueMissedCard(queue, 0, queue[0]);
  assert.equal(requeued.length, queue.length + 1);
  assert.equal(requeued[3].t, sample[2].t);
});

test('smart typing matcher handles case, punctuation, slashes, and parentheses', () => {
  assert.equal(checkTypingAnswer('law', 'Law'), true);
  assert.equal(checkTypingAnswer('PUBLIC LAW!', 'Public law'), true);
  assert.equal(checkTypingAnswer('plaintiff', 'Plaintiff / Claimant'), true);
  assert.equal(checkTypingAnswer('Claimant', 'Plaintiff / Claimant'), true);
  assert.equal(checkTypingAnswer('give a judicial ruling', 'Render /Give /Pass a judicial ruling'), true);
  assert.equal(checkTypingAnswer('pass a judicial ruling', 'Render /Give /Pass a judicial ruling'), true);
  assert.equal(checkTypingAnswer('charge', 'Charge (accusation)'), true);
  assert.equal(checkTypingAnswer('accusation', 'Charge (accusation)'), true);
  assert.equal(checkTypingAnswer('letter of credit', 'Letter of credit (L/C)'), true);
  assert.equal(checkTypingAnswer('lc', 'Letter of credit (L/C)'), true);
  assert.equal(checkTypingAnswer('lawful', '(Lawful / Halal)'), true);
  assert.equal(checkTypingAnswer('halal', '(Lawful / Halal)'), true);
  assert.equal(checkTypingAnswer('supplication', 'Supplication (Duʿāʾ)'), true);
  assert.equal(checkTypingAnswer('ocean', 'Ocean (- Indian Ocean, - Pacific Ocean, - Atlantic Ocean, - Arctic Ocean)'), true);
  assert.equal(checkTypingAnswer('lease contract', 'Lease/tenancy contract'), true);
  assert.equal(checkTypingAnswer('tenancy contract', 'Lease/tenancy contract'), true);
  assert.equal(checkTypingAnswer('public prosecutors charge', 'Public prosecutor’s charge'), true);
  assert.equal(checkTypingAnswer('work visa', '- Work visa'), true);
  assert.equal(checkTypingAnswer('sue someone', 'To sue someone'), true);
  assert.equal(checkTypingAnswer('jus cogens', 'Peremptory norms (Jus cogens)'), true);

  assert.equal(checkTypingAnswer('', 'Law'), false);
  assert.equal(checkTypingAnswer('criminal law', 'Public law'), false);
});

test('quiz generator builds 10 questions with 4 unique options in both directions', () => {
  const store = createEmptyStore(Date.now());
  const qEnAr = generateQuizQuestions(TERMS.slice(0, 40), TERMS, store, 'en-ar', 10);
  assert.equal(qEnAr.length, 10);
  for (const q of qEnAr) {
    assert.equal(q.options.length, 4);
    assert.equal(q.options.filter(o => o.isCorrect).length, 1);
    const uniqueTexts = new Set(q.options.map(o => o.text.trim().toLowerCase()));
    assert.equal(uniqueTexts.size, 4);
  }

  const qArEn = generateQuizQuestions(TERMS.slice(0, 40), TERMS, store, 'ar-en', 10);
  assert.equal(qArEn.length, 10);
  assert.equal(qArEn[0].prompt, qArEn[0].term.m);
});

test('daily review count and consecutive streak update accurately', () => {
  const day1 = Date.UTC(2026, 4, 1, 9, 0, 0);
  const day2 = Date.UTC(2026, 4, 2, 11, 0, 0);
  const day5 = Date.UTC(2026, 4, 5, 11, 0, 0);

  let store = createEmptyStore(day1);
  store = applyReview(store, termKey('Law'), true, day1);
  store = applyReview(store, termKey('Court'), true, day1 + 60_000);
  let stats = computeStats(TERMS, store, day1 + 120_000);
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.streak, 1);

  // Next consecutive day increments streak
  store = applyReview(store, termKey('Lawyer'), true, day2);
  stats = computeStats(TERMS, store, day2);
  assert.equal(stats.todayCount, 1);
  assert.equal(stats.streak, 2);

  // Gap of 3 days resets streak to 0 before study, then 1 after study
  assert.equal(computeStats(TERMS, store, day5).streak, 0);
  store = applyReview(store, termKey('Session'), true, day5);
  assert.equal(computeStats(TERMS, store, day5).streak, 1);
});

test('backup JSON validator accepts valid backup and rejects malformed input', () => {
  const store = applyReview(createEmptyStore(), termKey('Law'), true);
  const res = validateBackupJson(JSON.stringify(store));
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.cards[termKey('Law')].level, 1);
  }

  assert.equal(validateBackupJson('{bad json').ok, false);
  assert.equal(validateBackupJson('{"foo": 123}').ok, false);
});

test('standalone index.html is fully offline RTL with all 536 terms embedded', () => {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(html.includes('<html lang="ar" dir="rtl">'));
  assert.equal(/<script[^>]+src=/i.test(html), false, 'must have no external script src');
  assert.equal(/<link[^>]+rel=["']stylesheet["']/i.test(html), false, 'must have no external stylesheet');

  const match = html.match(/const TERMS = (\[[\s\S]*?\]);/);
  assert.ok(match, 'TERMS JSON array must be embedded');
  const embedded: LegalTerm[] = JSON.parse(match[1].replace(/<\\\//g, '</'));
  assert.equal(embedded.length, 536);
  const sections = new Set(embedded.map(item => item.c));
  assert.equal(sections.size, 19);
});

test('Android APK project and PWA icon assets are present and synchronized', () => {
  const requiredFiles = [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
    'android/settings.gradle.kts',
    'android/app/build.gradle.kts',
    'android/app/src/main/AndroidManifest.xml',
    'android/app/src/main/java/com/legalglossary/app/MainActivity.kt',
    'android/app/src/main/assets/www/index.html',
    '.github/workflows/build-apk.yml',
  ];
  for (const rel of requiredFiles) {
    const full = path.resolve(process.cwd(), rel);
    assert.equal(fs.existsSync(full), true, `Missing required file: ${rel}`);
    assert.ok(fs.statSync(full).size > 0, `File is empty: ${rel}`);
  }

  const androidHtml = fs.readFileSync(
    path.resolve(process.cwd(), 'android/app/src/main/assets/www/index.html'),
    'utf8'
  );
  const match = androidHtml.match(/const TERMS = (\[[\s\S]*?\]);/);
  assert.ok(match, 'Android offline HTML must embed TERMS');
  const embedded: LegalTerm[] = JSON.parse(match[1].replace(/<\\\//g, '</'));
  assert.equal(embedded.length, 536);
});
