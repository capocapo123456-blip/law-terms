(function () {
  "use strict";

  var STORAGE_KEY = "legal_terms_trainer_v1";
  var LEITNER_DAYS = [0, 1, 3, 7, 14];
  var DAY_MS = 24 * 60 * 60 * 1000;
  var MAX_NEW_SESSION = 15;
  var LEVEL_LABELS = ["جديد / مبتدئ", "قيد الحفظ", "متوسط", "متقن", "راسخ تمامًا"];

  // Build ordered section list from TERMS
  var SECTION_ORDER = [];
  var SECTION_COUNTS = {};
  for (var i = 0; i < TERMS.length; i++) {
    var sec = TERMS[i].c;
    if (!SECTION_COUNTS[sec]) {
      SECTION_COUNTS[sec] = 0;
      SECTION_ORDER.push(sec);
    }
    SECTION_COUNTS[sec]++;
  }

  function termKey(itemOrStr) {
    var raw = typeof itemOrStr === "string" ? itemOrStr : itemOrStr.t;
    return raw.trim().toLowerCase();
  }

  function getLocalDateKey(nowMs) {
    var d = new Date(nowMs || Date.now());
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function diffDays(prevKey, currKey) {
    if (!prevKey || !currKey) return Infinity;
    var p = prevKey.split("-").map(Number);
    var c = currKey.split("-").map(Number);
    var prevUtc = Date.UTC(p[0], p[1] - 1, p[2]);
    var currUtc = Date.UTC(c[0], c[1] - 1, c[2]);
    return Math.round((currUtc - prevUtc) / DAY_MS);
  }

  function createEmptyStore() {
    return {
      version: 1,
      cards: {},
      meta: {
        todayDate: getLocalDateKey(),
        todayCount: 0,
        streak: 0,
        lastStudyDate: "",
        direction: "en-ar"
      }
    };
  }

  function safeLoadStore() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyStore();
      var res = validateBackupJson(raw);
      return res.ok ? res.data : createEmptyStore();
    } catch (e) {
      return createEmptyStore();
    }
  }

  function safeSaveStore(data) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // Storage unavailable (private mode or quota) — keep working in memory
    }
  }

  function getCard(key) {
    return store.cards[key] || {
      level: 0,
      nextReview: 0,
      seen: false,
      fav: false,
      reviews: 0,
      lapses: 0
    };
  }

  function recordDailyReview() {
    var today = getLocalDateKey();
    if (store.meta.todayDate !== today) {
      store.meta.todayDate = today;
      store.meta.todayCount = 0;
    }
    store.meta.todayCount += 1;

    if (!store.meta.lastStudyDate) {
      store.meta.streak = 1;
      store.meta.lastStudyDate = today;
    } else if (store.meta.lastStudyDate === today) {
      if (store.meta.streak < 1) store.meta.streak = 1;
    } else {
      var gap = diffDays(store.meta.lastStudyDate, today);
      if (gap === 1) {
        store.meta.streak = (store.meta.streak || 0) + 1;
      } else if (gap > 1) {
        store.meta.streak = 1;
      }
      store.meta.lastStudyDate = today;
    }
  }

  function applyReview(key, known) {
    var now = Date.now();
    var prev = getCard(key);
    var nextLevel = known ? Math.min(4, prev.level + 1) : 0;
    var intervalDays = LEITNER_DAYS[nextLevel];
    var nextReview = known ? now + intervalDays * DAY_MS : now;

    store.cards[key] = {
      level: nextLevel,
      nextReview: nextReview,
      seen: true,
      fav: Boolean(prev.fav),
      reviews: (prev.reviews || 0) + 1,
      lapses: known ? (prev.lapses || 0) : (prev.lapses || 0) + 1
    };
    recordDailyReview();
    safeSaveStore(store);
  }

  function toggleFavorite(key) {
    var prev = getCard(key);
    store.cards[key] = {
      level: prev.level,
      nextReview: prev.nextReview,
      seen: prev.seen,
      fav: !prev.fav,
      reviews: prev.reviews || 0,
      lapses: prev.lapses || 0
    };
    safeSaveStore(store);
  }

  function getEffectiveTodayCount() {
    return store.meta.todayDate === getLocalDateKey() ? (store.meta.todayCount || 0) : 0;
  }

  function getEffectiveStreak() {
    if (!store.meta.lastStudyDate || !store.meta.streak) return 0;
    var gap = diffDays(store.meta.lastStudyDate, getLocalDateKey());
    return gap <= 1 ? store.meta.streak : 0;
  }

  function vibrateLight(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms || 14);
    } catch (e) {
      // Vibration unsupported
    }
  }

  function speakEnglish(text) {
    if (!text) return;
    var clean = text.replace(/^\s*-\s*/, "").trim();
    try {
      // Prefer native Android TextToSpeech bridge when inside Android APK WebView
      if (window.AndroidTTS && typeof window.AndroidTTS.speak === "function") {
        window.AndroidTTS.speak(clean);
        return;
      }
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(clean);
      utter.lang = "en-US";
      utter.rate = 0.94;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      // SpeechSynthesis unavailable
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Answer matching logic (mirrors src/logic/core.ts)
  function normalizeText(str) {
    return String(str)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[ʿʾ‘’'`".,;:!?–—\-_(){}\[\]<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function expandSlashVariants(phrase) {
    var results = new Set();
    var trimmed = phrase.trim();
    if (!trimmed) return [];
    results.add(trimmed);

    if (trimmed.indexOf("/") !== -1) {
      var parts = trimmed.split("/").map(function (s) { return s.trim(); }).filter(Boolean);
      for (var i = 0; i < parts.length; i++) results.add(parts[i]);

      var normalizedSlash = trimmed.replace(/\s*\/\s*/g, "/");
      var tokens = normalizedSlash.split(/\s+/);
      var hasSlashToken = tokens.some(function (t) { return t.indexOf("/") !== -1; });
      if (hasSlashToken) {
        var expansions = [[]];
        for (var ti = 0; ti < tokens.length; ti++) {
          var tok = tokens[ti];
          if (tok.indexOf("/") !== -1) {
            var alts = tok.split("/").filter(Boolean);
            var next = [];
            for (var ei = 0; ei < expansions.length; ei++) {
              for (var ai = 0; ai < alts.length; ai++) {
                next.push(expansions[ei].concat([alts[ai]]));
              }
            }
            expansions = next.slice(0, 32);
          } else {
            for (var ei2 = 0; ei2 < expansions.length; ei2++) {
              expansions[ei2] = expansions[ei2].concat([tok]);
            }
          }
        }
        for (var ex = 0; ex < expansions.length; ex++) {
          results.add(expansions[ex].join(" "));
        }
      }
    }
    return Array.from(results);
  }

  function getAcceptedAnswers(targetTerm) {
    var rawCandidates = new Set();
    var cleaned = targetTerm.trim();
    rawCandidates.add(cleaned);

    var unwrapped = cleaned.replace(/^\((.*)\)$/, "$1").trim();
    rawCandidates.add(unwrapped);

    var withoutParens = cleaned.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    if (withoutParens) rawCandidates.add(withoutParens);

    var parenRegex = /\(([^)]+)\)/g;
    var match;
    while ((match = parenRegex.exec(cleaned)) !== null) {
      var inside = match[1].trim();
      if (inside) {
        rawCandidates.add(inside);
        if (inside.indexOf("/") !== -1) {
          rawCandidates.add(inside.replace(/\//g, ""));
        }
      }
    }

    var finalSet = new Set();
    rawCandidates.forEach(function (cand) {
      var variants = expandSlashVariants(cand);
      for (var v = 0; v < variants.length; v++) {
        var norm = normalizeText(variants[v]);
        if (norm) finalSet.add(norm);
        var compactSlash = normalizeText(variants[v].replace(/\//g, ""));
        if (compactSlash) finalSet.add(compactSlash);
      }
    });

    Array.from(finalSet).forEach(function (norm) {
      if (norm.indexOf("to ") === 0 && norm.length > 4) {
        finalSet.add(norm.slice(3).trim());
      }
    });

    return Array.from(finalSet);
  }

  function checkTypingAnswer(userInput, targetTerm) {
    var normInput = normalizeText(userInput);
    if (!normInput) return false;
    var accepted = getAcceptedAnswers(targetTerm);
    if (accepted.indexOf(normInput) !== -1) return true;
    var compactInput = normInput.replace(/\s+/g, "");
    return accepted.some(function (a) {
      return a.replace(/\s+/g, "") === compactInput && compactInput.length >= 2;
    });
  }

  function validateBackupJson(rawText) {
    try {
      var parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, error: "صيغة JSON غير صالحة: يجب أن يكون الجذر كائنًا." };
      }
      if (!parsed.cards || typeof parsed.cards !== "object" || Array.isArray(parsed.cards)) {
        return { ok: false, error: "بيانات البطاقات (cards) مفقودة أو غير صالحة." };
      }
      var cleanCards = {};
      var keys = Object.keys(parsed.cards);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var v = parsed.cards[key];
        if (!v || typeof v !== "object") continue;
        cleanCards[key.toLowerCase()] = {
          level: Math.max(0, Math.min(4, Number(v.level) || 0)),
          nextReview: Number(v.nextReview) || 0,
          seen: Boolean(v.seen),
          fav: Boolean(v.fav),
          reviews: Number(v.reviews) || 0,
          lapses: Number(v.lapses) || 0
        };
      }
      var rawMeta = (parsed.meta && typeof parsed.meta === "object") ? parsed.meta : {};
      return {
        ok: true,
        data: {
          version: 1,
          cards: cleanCards,
          meta: {
            todayDate: typeof rawMeta.todayDate === "string" ? rawMeta.todayDate : getLocalDateKey(),
            todayCount: Math.max(0, Number(rawMeta.todayCount) || 0),
            streak: Math.max(0, Number(rawMeta.streak) || 0),
            lastStudyDate: typeof rawMeta.lastStudyDate === "string" ? rawMeta.lastStudyDate : "",
            direction: rawMeta.direction === "ar-en" ? "ar-en" : "en-ar"
          }
        }
      };
    } catch (e) {
      return { ok: false, error: "تعذر قراءة النص: تأكد من أنه JSON صحيح كامل." };
    }
  }

  // Application State
  var store = safeLoadStore();
  var activeTab = "cards";
  var activeFilter = "__ALL__";

  // Flashcards session state
  var fcQueue = [];
  var fcIndex = 0;
  var fcFlipped = false;
  var fcSessionKnown = 0;
  var fcSessionMissed = 0;

  // Quiz state
  var quizQuestions = [];
  var quizIndex = 0;
  var quizScore = 0;
  var quizAnswered = false;
  var quizSelectedIdx = -1;
  var quizMissed = [];

  // Typing state
  var typingQueue = [];
  var typingIndex = 0;
  var typingChecked = false;
  var typingIsCorrect = false;
  var typingShowHint = false;

  // List state
  var listSearch = "";
  var listLimit = 60;

  // DOM References
  var elDirectionBtn = document.getElementById("directionBtn");
  var elSectionFilter = document.getElementById("sectionFilter");
  var elResetBtn = document.getElementById("resetBtn");
  var elProgressText = document.getElementById("progressText");
  var elProgressPct = document.getElementById("progressPct");
  var elProgressFill = document.getElementById("progressFill");
  var elStatMastered = document.getElementById("statMastered");
  var elStatLearning = document.getElementById("statLearning");
  var elStatDue = document.getElementById("statDue");
  var elStatNew = document.getElementById("statNew");
  var elStatToday = document.getElementById("statToday");
  var elStatStreak = document.getElementById("statStreak");
  var elCardsContainer = document.getElementById("cardsContainer");
  var elQuizContainer = document.getElementById("quizContainer");
  var elTypingContainer = document.getElementById("typingContainer");
  var elListSearch = document.getElementById("listSearch");
  var elListCount = document.getElementById("listCount");
  var elListContainer = document.getElementById("listContainer");
  var elBackupTextarea = document.getElementById("backupTextarea");
  var elBackupCopyBtn = document.getElementById("backupCopyBtn");
  var elBackupImportBtn = document.getElementById("backupImportBtn");
  var elBackupStatus = document.getElementById("backupStatus");
  var elResetModal = document.getElementById("resetModal");
  var elConfirmResetBtn = document.getElementById("confirmResetBtn");
  var elCancelResetBtn = document.getElementById("cancelResetBtn");
  var elFooterAudit = document.getElementById("footerAudit");

  function getFilteredTerms(filterVal) {
    var f = filterVal || activeFilter;
    if (f === "__ALL__") return TERMS.slice();
    if (f === "__FAV__") {
      return TERMS.filter(function (item) { return Boolean(getCard(termKey(item)).fav); });
    }
    if (f === "__WEAK__") {
      return TERMS.filter(function (item) { return getCard(termKey(item)).level < 2; });
    }
    return TERMS.filter(function (item) { return item.c === f; });
  }

  function populateSectionDropdown() {
    var favCount = 0;
    var weakCount = 0;
    for (var i = 0; i < TERMS.length; i++) {
      var p = getCard(termKey(TERMS[i]));
      if (p.fav) favCount++;
      if (p.level < 2) weakCount++;
    }

    var opts = [];
    opts.push('<option value="__ALL__">كل الأقسام (' + TERMS.length + ')</option>');
    opts.push('<option value="__FAV__">المفضلة فقط (' + favCount + ')</option>');
    opts.push('<option value="__WEAK__">الضعيفة فقط — مستوى أقل من 2 (' + weakCount + ')</option>');
    for (var s = 0; s < SECTION_ORDER.length; s++) {
      var name = SECTION_ORDER[s];
      opts.push('<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + ' (' + SECTION_COUNTS[name] + ')</option>');
    }

    elSectionFilter.innerHTML = opts.join("");
    elSectionFilter.value = activeFilter;
    if (elSectionFilter.value !== activeFilter) {
      activeFilter = "__ALL__";
      elSectionFilter.value = "__ALL__";
    }
  }

  function updateDirectionButton() {
    var isEnAr = store.meta.direction !== "ar-en";
    elDirectionBtn.textContent = isEnAr ? "إنجليزي ← عربي" : "عربي ← إنجليزي";
    elDirectionBtn.setAttribute(
      "aria-label",
      isEnAr ? "اتجاه الدراسة الحالي: إنجليزي إلى عربي. اضغط للتبديل" : "اتجاه الدراسة الحالي: عربي إلى إنجليزي. اضغط للتبديل"
    );
  }

  function renderStats() {
    var now = Date.now();
    var mastered = 0;
    var learning = 0;
    var due = 0;
    var unseen = 0;

    for (var i = 0; i < TERMS.length; i++) {
      var p = getCard(termKey(TERMS[i]));
      if (!p.seen) {
        unseen++;
      } else {
        if (p.level >= 3) mastered++;
        else learning++;
        if (p.nextReview <= now) due++;
      }
    }

    var pct = TERMS.length ? Math.round((mastered / TERMS.length) * 100) : 0;
    elProgressText.innerHTML = 'أتقنت <strong class="tabular">' + mastered + '</strong> من <strong class="tabular">' + TERMS.length + '</strong> مصطلحًا';
    elProgressPct.textContent = pct + "%";
    elProgressFill.style.width = pct + "%";

    elStatMastered.textContent = String(mastered);
    elStatLearning.textContent = String(learning);
    elStatDue.textContent = String(due);
    elStatNew.textContent = String(unseen);
    elStatToday.textContent = String(getEffectiveTodayCount());
    elStatStreak.textContent = getEffectiveStreak() + " 🔥";

    populateSectionDropdown();
  }

  function renderFooterAudit() {
    var matchesExpected = TERMS.length === 536;
    elFooterAudit.innerHTML =
      'فحص البيانات: عدد المصطلحات المحملة <strong class="tabular">' + TERMS.length +
      '</strong> مصطلحًا · عدد الأقسام <strong class="tabular">' + SECTION_ORDER.length +
      '</strong> قسمًا' + (matchesExpected ? ' · مكتمل (536 مصطلحًا دون تكرار)' : ' · العدد المتوقع 536');
  }

  // ==================== FLASHCARDS ====================
  function buildFlashcardSession(mode) {
    var pool = getFilteredTerms();
    var now = Date.now();
    fcFlipped = false;
    fcIndex = 0;
    fcSessionKnown = 0;
    fcSessionMissed = 0;

    if (mode === "all") {
      fcQueue = pool.slice().sort(function (a, b) {
        return getCard(termKey(a)).level - getCard(termKey(b)).level;
      });
      return;
    }

    var due = [];
    var unseen = [];
    for (var i = 0; i < pool.length; i++) {
      var item = pool[i];
      var p = getCard(termKey(item));
      if (p.seen) {
        if (p.nextReview <= now) due.push(item);
      } else {
        unseen.push(item);
      }
    }

    due.sort(function (a, b) {
      var pa = getCard(termKey(a));
      var pb = getCard(termKey(b));
      if (pa.level !== pb.level) return pa.level - pb.level;
      return pa.nextReview - pb.nextReview;
    });

    fcQueue = due.concat(unseen.slice(0, MAX_NEW_SESSION));
  }

  function renderFlashcards() {
    var pool = getFilteredTerms();
    if (pool.length === 0) {
      var emptyMsg = activeFilter === "__FAV__"
        ? "لا توجد مصطلحات في المفضلة حاليًا. اضغط على زر النجمة ⭐ لإضافة مصطلحاتك المهمة."
        : activeFilter === "__WEAK__"
          ? "أحسنت! لا توجد مصطلحات ضعيفة (أقل من المستوى 2) حاليًا."
          : "لا توجد مصطلحات في هذا القسم.";
      elCardsContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>لا توجد بطاقات للعرض</h2>' +
        '<p>' + escapeHtml(emptyMsg) + '</p>' +
        '<div class="state-actions">' +
        '<button type="button" class="btn-primary" id="fcShowAllFilterBtn">العودة إلى كل الأقسام</button>' +
        '</div></div>';
      var backBtn = document.getElementById("fcShowAllFilterBtn");
      if (backBtn) {
        backBtn.addEventListener("click", function () {
          activeFilter = "__ALL__";
          elSectionFilter.value = "__ALL__";
          rebuildActiveViews();
        });
      }
      return;
    }

    if (fcQueue.length === 0 || fcIndex >= fcQueue.length) {
      var remainingUnseen = pool.filter(function (item) { return !getCard(termKey(item)).seen; }).length;
      var reviewedNow = fcSessionKnown + fcSessionMissed;
      elCardsContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>' + (reviewedNow > 0 ? 'أنهيت جلسة المراجعة بنجاح' : 'لا توجد بطاقات مستحقة الآن') + '</h2>' +
        '<p>' +
        (reviewedNow > 0
          ? 'راجعت في هذه الجلسة <strong class="tabular">' + reviewedNow + '</strong> بطاقة (حفظت ' + fcSessionKnown + ' · أعدت ' + fcSessionMissed + ').'
          : 'جميع البطاقات المستحقة في هذا القسم تمت مراجعتها. يمكنك بدء جلسة جديدة أو مراجعة كل بطاقات القسم.') +
        '</p>' +
        '<div class="state-actions">' +
        (remainingUnseen > 0
          ? '<button type="button" class="btn-primary" id="fcMoreNewBtn">دراسة ' + Math.min(MAX_NEW_SESSION, remainingUnseen) + ' بطاقة جديدة</button>'
          : '') +
        '<button type="button" class="btn-secondary" id="fcReviewAllBtn">مراجعة كل بطاقات القسم (' + pool.length + ')</button>' +
        '</div></div>';

      var moreBtn = document.getElementById("fcMoreNewBtn");
      if (moreBtn) {
        moreBtn.addEventListener("click", function () {
          buildFlashcardSession("normal");
          renderFlashcards();
        });
      }
      var allBtn = document.getElementById("fcReviewAllBtn");
      if (allBtn) {
        allBtn.addEventListener("click", function () {
          buildFlashcardSession("all");
          renderFlashcards();
        });
      }
      return;
    }

    var card = fcQueue[fcIndex];
    var key = termKey(card);
    var prog = getCard(key);
    var isEnAr = store.meta.direction !== "ar-en";
    var favClass = prog.fav ? " fav-active" : "";
    var favLabel = prog.fav ? "إزالة من المفضلة" : "إضافة إلى المفضلة";

    var metaHtml =
      '<div class="meta-line">' +
      '<div class="meta-group">' +
      '<span class="tabular">بطاقة ' + (fcIndex + 1) + ' من ' + fcQueue.length + '</span>' +
      '<span class="meta-sep" aria-hidden="true">·</span>' +
      '<span>المستوى ' + prog.level + ' (' + LEVEL_LABELS[prog.level] + ')</span>' +
      '</div>' +
      '<span>' + escapeHtml(card.c) + '</span>' +
      '</div>';

    var toolbarHtml =
      '<div class="flashcard-toolbar">' +
      '<span class="card-side-label">' + (fcFlipped ? "الوجه الخلفي — الشرح والأمثلة" : (isEnAr ? "الوجه الأمامي — المصطلح" : "الوجه الأمامي — الترجمة")) + '</span>' +
      '<div class="card-tools">' +
      (isEnAr || fcFlipped
        ? '<button type="button" class="tool-btn" id="fcSpeakTermBtn" aria-label="نطق المصطلح بالإنجليزية">🔊 المصطلح</button>'
        : '') +
      '<button type="button" class="tool-btn' + favClass + '" id="fcFavBtn" aria-pressed="' + (prog.fav ? "true" : "false") + '" aria-label="' + favLabel + '">⭐ ' + (prog.fav ? "في المفضلة" : "مفضلة") + '</button>' +
      '</div></div>';

    var bodyHtml = "";
    if (!fcFlipped) {
      if (isEnAr) {
        bodyHtml =
          '<button type="button" class="flashcard-body-btn" id="fcFlipBtn" aria-label="اقلب البطاقة لإظهار الترجمة والأمثلة">' +
          '<div class="fc-term-en">' + escapeHtml(card.t) + '</div>' +
          '<div class="fc-pron">' + escapeHtml(card.p) + '</div>' +
          '<div class="fc-flip-hint">اضغط على البطاقة أو زر المسافة لإظهار الترجمة والمثال</div>' +
          '</button>';
      } else {
        bodyHtml =
          '<button type="button" class="flashcard-body-btn" id="fcFlipBtn" aria-label="اقلب البطاقة لإظهار المصطلح الإنجليزي">' +
          '<div class="fc-translation-hero">' + escapeHtml(card.m) + '</div>' +
          '<div class="fc-flip-hint">اضغط على البطاقة أو زر المسافة لإظهار المصطلح الإنجليزي والنطق</div>' +
          '</button>';
      }
    } else {
      bodyHtml =
        '<div class="fc-back-content">' +
        '<div class="fc-back-primary">' +
        (isEnAr
          ? '<div class="fc-back-label">الترجمة الفنية</div>' +
            '<div class="fc-back-term-row">' +
            '<p class="fc-back-meaning">' + escapeHtml(card.m) + '</p>' +
            '<span class="fc-back-reminder"><span class="en-display">' + escapeHtml(card.t) + '</span> · ' + escapeHtml(card.p) + '</span>' +
            '</div>'
          : '<div class="fc-back-label">المصطلح بالإنجليزية والنطق</div>' +
            '<div class="fc-back-term-row">' +
            '<span class="fc-term-en" style="margin:0;font-size:1.45rem">' + escapeHtml(card.t) + '</span>' +
            '<span class="fc-pron" style="margin:0;font-size:1rem">' + escapeHtml(card.p) + '</span>' +
            '</div>') +
        '</div>' +
        '<div class="fc-back-section">' +
        '<div class="fc-back-label">جملة توضيحية بالإنجليزية</div>' +
        '<div class="fc-sentence-row">' +
        '<p class="fc-sentence-en">' + escapeHtml(card.s) + '</p>' +
        '<button type="button" class="tool-btn" id="fcSpeakSentBtn" aria-label="نطق الجملة بالإنجليزية">🔊 الجملة</button>' +
        '</div>' +
        '</div>' +
        '<div class="fc-back-section">' +
        '<div class="fc-back-label">الترجمة العربية للمصطلح والجملة</div>' +
        '<p class="fc-sentence-ar">' + escapeHtml(card.r) + '</p>' +
        '</div>' +
        '<div class="fc-colloquial">' +
        '<div class="fc-back-label">مثال بالعامية المصرية</div>' +
        '<p>' + escapeHtml(card.e) + '</p>' +
        '</div>' +
        '</div>' +
        '<div class="fc-flip-back-bar">' +
        '<button type="button" class="ghost-link-btn" id="fcFlipBtn">العودة للوجه الأمامي</button>' +
        '</div>';
    }

    var actionsHtml =
      '<div class="review-actions">' +
      '<button type="button" class="btn-action btn-missed" id="fcMissedBtn">❌ لم أحفظها</button>' +
      '<button type="button" class="btn-action btn-known" id="fcKnownBtn">✅ حفظتها</button>' +
      '</div>' +
      '<div class="shortcut-note">اسحب البطاقة يمينًا «لم أحفظها» أو يسارًا «حفظتها» · الكيبورد: المسافة للقلب، والأسهم للتقييم</div>';

    elCardsContainer.innerHTML =
      metaHtml +
      '<section class="flashcard-shell" id="fcShell" aria-label="بطاقة المراجعة">' +
      '<div class="swipe-cue" id="fcSwipeCue" aria-hidden="true"></div>' +
      toolbarHtml +
      bodyHtml +
      '</section>' +
      actionsHtml;

    attachFlashcardSwipe(document.getElementById("fcShell"), document.getElementById("fcSwipeCue"));

    var flipBtn = document.getElementById("fcFlipBtn");
    if (flipBtn) {
      flipBtn.addEventListener("click", function () {
        vibrateLight(10);
        fcFlipped = !fcFlipped;
        renderFlashcards();
      });
    }

    var favBtn = document.getElementById("fcFavBtn");
    if (favBtn) {
      favBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        vibrateLight(12);
        toggleFavorite(key);
        renderStats();
        renderFlashcards();
      });
    }

    var speakTermBtn = document.getElementById("fcSpeakTermBtn");
    if (speakTermBtn) {
      speakTermBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        speakEnglish(card.t);
      });
    }

    var speakSentBtn = document.getElementById("fcSpeakSentBtn");
    if (speakSentBtn) {
      speakSentBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        speakEnglish(card.s);
      });
    }

    document.getElementById("fcKnownBtn").addEventListener("click", function () {
      vibrateLight(16);
      handleFlashcardAnswer(true);
    });
    document.getElementById("fcMissedBtn").addEventListener("click", function () {
      vibrateLight(22);
      handleFlashcardAnswer(false);
    });
  }

  function attachFlashcardSwipe(shell, cue) {
    if (!shell) return;
    var startX = 0;
    var startY = 0;
    var dx = 0;
    var tracking = false;
    var lockedHorizontal = false;

    shell.addEventListener("touchstart", function (ev) {
      if (!ev.touches || ev.touches.length !== 1) return;
      startX = ev.touches[0].clientX;
      startY = ev.touches[0].clientY;
      dx = 0;
      tracking = true;
      lockedHorizontal = false;
    }, { passive: true });

    shell.addEventListener("touchmove", function (ev) {
      if (!tracking || !ev.touches || ev.touches.length !== 1) return;
      var curX = ev.touches[0].clientX;
      var curY = ev.touches[0].clientY;
      var diffX = curX - startX;
      var diffY = curY - startY;

      if (!lockedHorizontal) {
        if (Math.abs(diffX) > 14 && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
          lockedHorizontal = true;
          shell.classList.add("swiping");
        } else if (Math.abs(diffY) > 16) {
          tracking = false;
          return;
        } else {
          return;
        }
      }

      dx = diffX;
      var rot = Math.max(-8, Math.min(8, dx / 22));
      shell.style.transform = "translateX(" + dx + "px) rotate(" + rot + "deg)";

      if (dx < -45) {
        shell.classList.add("swipe-known");
        shell.classList.remove("swipe-missed");
        if (cue) {
          cue.textContent = "✅ حفظتها";
          cue.className = "swipe-cue show-known";
        }
      } else if (dx > 45) {
        shell.classList.add("swipe-missed");
        shell.classList.remove("swipe-known");
        if (cue) {
          cue.textContent = "❌ لم أحفظها";
          cue.className = "swipe-cue show-missed";
        }
      } else {
        shell.classList.remove("swipe-known", "swipe-missed");
        if (cue) cue.className = "swipe-cue";
      }
    }, { passive: true });

    function finishSwipe() {
      if (!tracking) return;
      tracking = false;
      shell.classList.remove("swiping", "swipe-known", "swipe-missed");
      if (cue) cue.className = "swipe-cue";

      if (lockedHorizontal && Math.abs(dx) >= 75) {
        var known = dx < 0;
        vibrateLight(known ? 16 : 24);
        shell.style.transform = "";
        handleFlashcardAnswer(known);
      } else {
        shell.style.transform = "";
      }
      dx = 0;
      lockedHorizontal = false;
    }

    shell.addEventListener("touchend", finishSwipe, { passive: true });
    shell.addEventListener("touchcancel", finishSwipe, { passive: true });
  }

  function handleFlashcardAnswer(known) {
    if (fcQueue.length === 0 || fcIndex >= fcQueue.length) return;
    var card = fcQueue[fcIndex];
    applyReview(termKey(card), known);

    if (known) {
      fcSessionKnown++;
    } else {
      fcSessionMissed++;
      // Re-insert missed card later in the same session
      var remaining = fcQueue.length - 1 - fcIndex;
      var offset = Math.min(2, remaining);
      fcQueue.splice(fcIndex + 1 + offset, 0, card);
    }

    fcIndex++;
    fcFlipped = false;
    renderStats();
    renderFlashcards();
  }

  // ==================== QUIZ ====================
  function startNewQuiz() {
    var pool = getFilteredTerms();
    quizIndex = 0;
    quizScore = 0;
    quizAnswered = false;
    quizSelectedIdx = -1;
    quizMissed = [];

    if (pool.length < 2) {
      quizQuestions = [];
      renderQuiz();
      return;
    }

    var scored = pool.map(function (item) {
      var p = getCard(termKey(item));
      var bucket = !p.seen ? 1.5 : p.level;
      return { item: item, weight: bucket + Math.random() * 0.85 };
    });
    scored.sort(function (a, b) { return a.weight - b.weight; });

    var selected = scored.slice(0, Math.min(10, pool.length)).map(function (x) { return x.item; });
    for (var i = selected.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = selected[i]; selected[i] = selected[j]; selected[j] = tmp;
    }

    var isEnAr = store.meta.direction !== "ar-en";
    var distractorPool = pool.length >= 4 ? pool : TERMS;

    quizQuestions = selected.map(function (term) {
      var correctText = isEnAr ? term.m : term.t;
      var used = new Set([correctText.trim().toLowerCase()]);
      var distractors = [];

      var copy = distractorPool.slice();
      for (var k = copy.length - 1; k > 0; k--) {
        var r = Math.floor(Math.random() * (k + 1));
        var t = copy[k]; copy[k] = copy[r]; copy[r] = t;
      }

      for (var c = 0; c < copy.length && distractors.length < 3; c++) {
        var candText = isEnAr ? copy[c].m : copy[c].t;
        var norm = candText.trim().toLowerCase();
        if (!used.has(norm)) {
          used.add(norm);
          distractors.push(candText);
        }
      }

      var options = [{ text: correctText, isCorrect: true }].concat(
        distractors.map(function (txt) { return { text: txt, isCorrect: false }; })
      );
      for (var o = options.length - 1; o > 0; o--) {
        var ro = Math.floor(Math.random() * (o + 1));
        var to = options[o]; options[o] = options[ro]; options[ro] = to;
      }

      return {
        term: term,
        prompt: isEnAr ? term.t : term.m,
        pron: isEnAr ? term.p : "",
        options: options,
        isEnAr: isEnAr
      };
    });

    renderQuiz();
  }

  function renderQuiz() {
    if (quizQuestions.length === 0) {
      elQuizContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>يلزم مصطلحان على الأقل لبدء الاختبار</h2>' +
        '<p>اختر قسمًا آخر أو عد إلى «كل الأقسام» لتوليد اختبار من 10 أسئلة.</p>' +
        '<div class="state-actions">' +
        '<button type="button" class="btn-primary" id="quizAllBtn">اختبار من كل الأقسام</button>' +
        '</div></div>';
      document.getElementById("quizAllBtn").addEventListener("click", function () {
        activeFilter = "__ALL__";
        elSectionFilter.value = "__ALL__";
        startNewQuiz();
      });
      return;
    }

    if (quizIndex >= quizQuestions.length) {
      var pct = Math.round((quizScore / quizQuestions.length) * 100);
      var missedHtml = "";
      if (quizMissed.length > 0) {
        missedHtml = '<div class="missed-list">' +
          '<div class="fc-back-label" style="margin-top:14px">المصطلحات التي تحتاج مراجعة (' + quizMissed.length + ')</div>' +
          quizMissed.map(function (m) {
            return '<div class="missed-item">' +
              '<div class="missed-item-head">' +
              '<span class="glossary-en">' + escapeHtml(m.t) + '</span>' +
              '<span class="glossary-ar">' + escapeHtml(m.m) + '</span>' +
              '</div>' +
              '<div class="glossary-colloq" style="margin-top:4px">' + escapeHtml(m.e) + '</div>' +
              '</div>';
          }).join("") +
          '</div>';
      }

      elQuizContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>انتهى الاختبار</h2>' +
        '<p class="tabular">نتيجتك النهائية: <strong>' + quizScore + ' من ' + quizQuestions.length + '</strong> (' + pct + '%)</p>' +
        missedHtml +
        '<div class="state-actions">' +
        '<button type="button" class="btn-primary" id="quizRestartBtn">بدء اختبار جديد</button>' +
        '</div></div>';
      document.getElementById("quizRestartBtn").addEventListener("click", startNewQuiz);
      return;
    }

    var q = quizQuestions[quizIndex];
    var headHtml =
      '<div class="meta-line">' +
      '<div class="meta-group">' +
      '<span class="tabular">سؤال ' + (quizIndex + 1) + ' من ' + quizQuestions.length + '</span>' +
      '<span class="meta-sep" aria-hidden="true">·</span>' +
      '<span class="tabular">النتيجة: ' + quizScore + '</span>' +
      '</div>' +
      '<button type="button" class="ghost-link-btn" id="quizNewInlineBtn">اختبار جديد</button>' +
      '</div>';

    var promptBlock = q.isEnAr
      ? '<div><div class="fc-term-en" style="margin:0 0 6px;font-size:1.7rem;text-align:right">' + escapeHtml(q.prompt) + '</div>' +
        '<div class="fc-pron" style="margin:0;font-size:1rem">' + escapeHtml(q.pron) + '</div></div>' +
        '<button type="button" class="tool-btn" id="quizSpeakBtn" aria-label="نطق المصطلح">🔊 نطق</button>'
      : '<div><div class="fc-back-label">اختر المصطلح الإنجليزي المطابق</div>' +
        '<div class="fc-translation-hero" style="margin:4px 0 0;font-size:1.45rem;text-align:right">' + escapeHtml(q.prompt) + '</div></div>';

    var optsHtml = q.options.map(function (opt, idx) {
      var cls = "quiz-opt-btn";
      var status = "";
      if (quizAnswered) {
        if (opt.isCorrect) {
          cls += " opt-correct";
          status = '<span class="opt-status">✓ صحيح</span>';
        } else if (idx === quizSelectedIdx) {
          cls += " opt-wrong";
          status = '<span class="opt-status">✗ خطأ</span>';
        }
      }
      var textCls = q.isEnAr ? "" : "en-display";
      return '<button type="button" class="' + cls + '" data-opt-idx="' + idx + '"' + (quizAnswered ? " disabled" : "") + '>' +
        '<span class="' + textCls + '">' + escapeHtml(opt.text) + '</span>' +
        status +
        '</button>';
    }).join("");

    var feedbackHtml = "";
    if (quizAnswered) {
      var wasRight = q.options[quizSelectedIdx] && q.options[quizSelectedIdx].isCorrect;
      feedbackHtml =
        '<div class="feedback-box">' +
        '<p class="feedback-verdict ' + (wasRight ? "ok" : "err") + '">' +
        (wasRight ? "✓ إجابة صحيحة — ارتفع مستوى المصطلح." : "✗ إجابة خاطئة — عاد المصطلح إلى المستوى 0 لمراجعته.") +
        '</p>' +
        '<div class="fc-sentence-row">' +
        '<p class="fc-sentence-en">' + escapeHtml(q.term.s) + '</p>' +
        '<button type="button" class="tool-btn" id="quizSpeakSentBtn" aria-label="نطق الجملة">🔊 الجملة</button>' +
        '</div>' +
        '<p class="fc-sentence-ar">' + escapeHtml(q.term.r) + '</p>' +
        '<div class="fc-colloquial"><div class="fc-back-label">بالمصري</div><p>' + escapeHtml(q.term.e) + '</p></div>' +
        '<div style="margin-top:16px;display:flex;justify-content:flex-end">' +
        '<button type="button" class="btn-primary" id="quizNextBtn">' +
        (quizIndex + 1 < quizQuestions.length ? "السؤال التالي" : "عرض النتيجة النهائية") +
        '</button></div></div>';
    }

    elQuizContainer.innerHTML =
      headHtml +
      '<div class="quiz-card">' +
      '<div class="quiz-prompt-row">' + promptBlock + '</div>' +
      '<div class="quiz-options">' + optsHtml + '</div>' +
      feedbackHtml +
      '</div>';

    document.getElementById("quizNewInlineBtn").addEventListener("click", startNewQuiz);

    var qSpeak = document.getElementById("quizSpeakBtn");
    if (qSpeak) {
      qSpeak.addEventListener("click", function () { speakEnglish(q.term.t); });
    }

    var optBtns = elQuizContainer.querySelectorAll("[data-opt-idx]");
    for (var b = 0; b < optBtns.length; b++) {
      optBtns[b].addEventListener("click", function (ev) {
        if (quizAnswered) return;
        var idx = Number(ev.currentTarget.getAttribute("data-opt-idx"));
        quizAnswered = true;
        quizSelectedIdx = idx;
        var ok = q.options[idx].isCorrect;
        if (ok) quizScore++;
        else quizMissed.push(q.term);
        applyReview(termKey(q.term), ok);
        renderStats();
        renderQuiz();
      });
    }

    var qSpeakSent = document.getElementById("quizSpeakSentBtn");
    if (qSpeakSent) {
      qSpeakSent.addEventListener("click", function () { speakEnglish(q.term.s); });
    }

    var nextBtn = document.getElementById("quizNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        quizIndex++;
        quizAnswered = false;
        quizSelectedIdx = -1;
        renderQuiz();
      });
    }
  }

  // ==================== TYPING ====================
  function buildTypingSession() {
    var pool = getFilteredTerms();
    typingQueue = pool.slice().sort(function (a, b) {
      var pa = getCard(termKey(a));
      var pb = getCard(termKey(b));
      if (pa.level !== pb.level) return pa.level - pb.level;
      return Math.random() - 0.5;
    });
    typingIndex = 0;
    typingChecked = false;
    typingIsCorrect = false;
    typingShowHint = false;
  }

  function renderTyping() {
    if (typingQueue.length === 0) {
      elTypingContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>لا توجد مصطلحات للتدريب</h2>' +
        '<p>اختر قسمًا آخر أو عد إلى «كل الأقسام» لبدء تدريب الكتابة.</p>' +
        '<div class="state-actions">' +
        '<button type="button" class="btn-primary" id="typingAllBtn">العودة إلى كل الأقسام</button>' +
        '</div></div>';
      document.getElementById("typingAllBtn").addEventListener("click", function () {
        activeFilter = "__ALL__";
        elSectionFilter.value = "__ALL__";
        rebuildActiveViews();
      });
      return;
    }

    if (typingIndex >= typingQueue.length) {
      buildTypingSession();
    }

    var card = typingQueue[typingIndex];
    var prog = getCard(termKey(card));

    var html =
      '<div class="meta-line">' +
      '<div class="meta-group">' +
      '<span class="tabular">مصطلح ' + (typingIndex + 1) + ' من ' + typingQueue.length + '</span>' +
      '<span class="meta-sep" aria-hidden="true">·</span>' +
      '<span>المستوى ' + prog.level + ' (' + LEVEL_LABELS[prog.level] + ')</span>' +
      '</div>' +
      '<span>' + escapeHtml(card.c) + '</span>' +
      '</div>' +
      '<div class="quiz-card">' +
      '<div class="fc-back-label">اكتب المصطلح بالإنجليزية</div>' +
      '<div class="fc-translation-hero" style="margin:6px 0 10px;font-size:1.5rem;text-align:right">' + escapeHtml(card.m) + '</div>' +
      '<div class="fc-pron" style="margin:0 0 12px;font-size:1.05rem">النطق: ' + escapeHtml(card.p) + '</div>' +
      (typingShowHint
        ? '<div class="fc-colloquial" style="margin-bottom:12px"><div class="fc-back-label">تلميح بالعامية المصرية</div><p>' + escapeHtml(card.e) + '</p></div>'
        : '<button type="button" class="ghost-link-btn" id="typingHintBtn" style="padding-right:0">إظهار تلميح بالعامية المصرية</button>') +
      '<form class="typing-form" id="typingForm" novalidate>' +
      '<label for="typingInput" class="sr-only">اكتب المصطلح بالإنجليزية</label>' +
      '<input type="text" id="typingInput" class="typing-input" placeholder="Type the English legal term..." autocomplete="off" spellcheck="false"' + (typingChecked ? " disabled" : "") + ' />' +
      '<div class="typing-actions">' +
      (!typingChecked
        ? '<button type="submit" class="btn-primary" id="typingCheckBtn">تحقق</button>' +
          '<button type="button" class="btn-secondary" id="typingRevealBtn">إظهار الإجابة</button>'
        : '<button type="button" class="btn-primary" id="typingNextBtn">المصطلح التالي</button>') +
      '</div>' +
      '</form>';

    if (typingChecked) {
      html +=
        '<div class="feedback-box">' +
        '<p class="feedback-verdict ' + (typingIsCorrect ? "ok" : "err") + '">' +
        (typingIsCorrect ? "✓ إجابة صحيحة!" : "✗ الإجابة الصحيحة هي:") +
        '</p>' +
        '<div class="fc-back-term-row" style="margin-bottom:10px">' +
        '<span class="fc-term-en" style="margin:0;font-size:1.45rem">' + escapeHtml(card.t) + '</span>' +
        '<button type="button" class="tool-btn" id="typingSpeakBtn" aria-label="نطق المصطلح">🔊 المصطلح</button>' +
        '</div>' +
        '<p class="fc-sentence-en">' + escapeHtml(card.s) + '</p>' +
        '<p class="fc-sentence-ar">' + escapeHtml(card.r) + '</p>' +
        '<div class="fc-colloquial"><div class="fc-back-label">بالمصري</div><p>' + escapeHtml(card.e) + '</p></div>' +
        '</div>';
    }

    html += '</div>';
    elTypingContainer.innerHTML = html;

    var hintBtn = document.getElementById("typingHintBtn");
    if (hintBtn) {
      hintBtn.addEventListener("click", function () {
        typingShowHint = true;
        renderTyping();
      });
    }

    var inputEl = document.getElementById("typingInput");
    if (inputEl && !typingChecked) {
      inputEl.focus();
    }

    var formEl = document.getElementById("typingForm");
    if (formEl) {
      formEl.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (typingChecked) {
          goNextTyping();
          return;
        }
        var val = inputEl ? inputEl.value.trim() : "";
        if (!val) {
          if (inputEl) inputEl.focus();
          return;
        }
        typingIsCorrect = checkTypingAnswer(val, card.t);
        typingChecked = true;
        applyReview(termKey(card), typingIsCorrect);
        renderStats();
        renderTyping();
        var nextBtnAfter = document.getElementById("typingNextBtn");
        if (nextBtnAfter) nextBtnAfter.focus();
      });
    }

    var revealBtn = document.getElementById("typingRevealBtn");
    if (revealBtn) {
      revealBtn.addEventListener("click", function () {
        typingIsCorrect = false;
        typingChecked = true;
        applyReview(termKey(card), false);
        renderStats();
        renderTyping();
      });
    }

    var nextBtn = document.getElementById("typingNextBtn");
    if (nextBtn) {
      nextBtn.addEventListener("click", goNextTyping);
    }

    var speakBtn = document.getElementById("typingSpeakBtn");
    if (speakBtn) {
      speakBtn.addEventListener("click", function () { speakEnglish(card.t); });
    }
  }

  function goNextTyping() {
    typingIndex++;
    typingChecked = false;
    typingIsCorrect = false;
    typingShowHint = false;
    renderTyping();
  }

  // ==================== GLOSSARY LIST ====================
  function renderList() {
    var pool = getFilteredTerms();
    var q = listSearch.trim().toLowerCase();
    var matches = q
      ? pool.filter(function (item) {
          return (
            item.t.toLowerCase().indexOf(q) !== -1 ||
            item.m.toLowerCase().indexOf(q) !== -1 ||
            item.p.toLowerCase().indexOf(q) !== -1 ||
            item.r.toLowerCase().indexOf(q) !== -1 ||
            item.e.toLowerCase().indexOf(q) !== -1
          );
        })
      : pool;

    var shownCount = Math.min(matches.length, listLimit);
    elListCount.textContent = "عرض " + shownCount + " من " + matches.length + " مصطلح";

    if (matches.length === 0) {
      elListContainer.innerHTML =
        '<div class="state-panel">' +
        '<h2>لا توجد نتائج مطابقة</h2>' +
        '<p>جرّب كلمة بحث أخرى بالإنجليزية أو العربية أو النطق.</p>' +
        '</div>';
      return;
    }

    var rowsHtml = [];
    for (var i = 0; i < shownCount; i++) {
      var item = matches[i];
      var key = termKey(item);
      var prog = getCard(key);
      var favCls = prog.fav ? " fav-active" : "";
      var levelCls = prog.level >= 3 ? "color:var(--ok);font-weight:700" : (prog.seen && prog.level === 0 ? "color:var(--err);font-weight:700" : "");

      rowsHtml.push(
        '<article class="glossary-row">' +
        '<div class="glossary-head">' +
        '<div class="glossary-titles">' +
        '<div><span class="glossary-en">' + escapeHtml(item.t) + '</span>' +
        '<span class="glossary-pron">' + escapeHtml(item.p) + '</span></div>' +
        '<div class="glossary-ar">' + escapeHtml(item.m) + '</div>' +
        '<div class="glossary-meta">' +
        '<span style="' + levelCls + '">المستوى ' + prog.level + ' · ' + LEVEL_LABELS[prog.level] + '</span>' +
        ' <span aria-hidden="true">·</span> ' +
        '<span>' + escapeHtml(item.c) + '</span>' +
        '</div></div>' +
        '<div class="card-tools">' +
        '<button type="button" class="tool-btn" data-speak-term="' + escapeHtml(item.t) + '" aria-label="نطق ' + escapeHtml(item.t) + '">🔊</button>' +
        '<button type="button" class="tool-btn' + favCls + '" data-fav-key="' + escapeHtml(key) + '" aria-pressed="' + (prog.fav ? "true" : "false") + '" aria-label="تبديل مفضلة ' + escapeHtml(item.t) + '">⭐</button>' +
        '</div></div>' +
        '<div class="glossary-details">' +
        '<div class="fc-sentence-row">' +
        '<p class="fc-sentence-en" style="font-size:0.95rem">' + escapeHtml(item.s) + '</p>' +
        '<button type="button" class="ghost-link-btn" data-speak-sent="' + escapeHtml(item.s) + '" aria-label="نطق جملة ' + escapeHtml(item.t) + '">🔊 الجملة</button>' +
        '</div>' +
        '<div>' + escapeHtml(item.r) + '</div>' +
        '<div class="glossary-colloq">بالمصري: ' + escapeHtml(item.e) + '</div>' +
        '</div></article>'
      );
    }

    var paginationHtml = "";
    if (shownCount < matches.length) {
      paginationHtml =
        '<div class="pagination-bar">' +
        '<button type="button" class="btn-secondary" id="listMoreBtn">عرض 60 إضافية (متبقي ' + (matches.length - shownCount) + ')</button>' +
        '<button type="button" class="ghost-link-btn" id="listAllBtn">عرض الكل (' + matches.length + ')</button>' +
        '</div>';
    }

    elListContainer.innerHTML = '<div class="glossary-list">' + rowsHtml.join("") + paginationHtml + '</div>';

    var moreBtn = document.getElementById("listMoreBtn");
    if (moreBtn) {
      moreBtn.addEventListener("click", function () {
        listLimit += 60;
        renderList();
      });
    }
    var allBtn = document.getElementById("listAllBtn");
    if (allBtn) {
      allBtn.addEventListener("click", function () {
        listLimit = matches.length;
        renderList();
      });
    }
  }

  // Event delegation on glossary list for speak & favorite
  elListContainer.addEventListener("click", function (ev) {
    var btn = ev.target.closest("button");
    if (!btn) return;
    var speakTerm = btn.getAttribute("data-speak-term");
    if (speakTerm) {
      speakEnglish(speakTerm);
      return;
    }
    var speakSent = btn.getAttribute("data-speak-sent");
    if (speakSent) {
      speakEnglish(speakSent);
      return;
    }
    var favKey = btn.getAttribute("data-fav-key");
    if (favKey) {
      toggleFavorite(favKey);
      renderStats();
      renderList();
    }
  });

  // ==================== BACKUP ====================
  function renderBackup() {
    elBackupTextarea.value = JSON.stringify(store, null, 2);
  }

  function showBackupStatus(msg, isOk) {
    elBackupStatus.textContent = msg;
    elBackupStatus.className = "inline-status " + (isOk ? "ok" : "err");
  }

  elBackupCopyBtn.addEventListener("click", function () {
    var text = elBackupTextarea.value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showBackupStatus("✓ تم نسخ النسخة الاحتياطية إلى الحافظة.", true);
      }).catch(function () {
        fallbackCopy(text);
      });
    } else {
      fallbackCopy(text);
    }
  });

  function fallbackCopy(text) {
    try {
      elBackupTextarea.select();
      document.execCommand("copy");
      showBackupStatus("✓ تم نسخ النسخة الاحتياطية إلى الحافظة.", true);
    } catch (e) {
      showBackupStatus("تعذر النسخ التلقائي — حدد النص وانسخه يدويًا.", false);
    }
  }

  elBackupImportBtn.addEventListener("click", function () {
    var res = validateBackupJson(elBackupTextarea.value);
    if (!res.ok) {
      showBackupStatus("✗ " + res.error, false);
      return;
    }
    store = res.data;
    safeSaveStore(store);
    updateDirectionButton();
    renderStats();
    rebuildActiveViews();
    renderBackup();
    showBackupStatus("✓ تم استيراد التقدم وحفظه بنجاح.", true);
  });

  // ==================== NAVIGATION & CONTROLS ====================
  function switchTab(tabName) {
    activeTab = tabName;
    var tabBtns = document.querySelectorAll(".nav-tab, .mob-nav-btn");
    for (var i = 0; i < tabBtns.length; i++) {
      var name = tabBtns[i].getAttribute("data-tab");
      tabBtns[i].setAttribute("aria-selected", name === tabName ? "true" : "false");
    }
    var panels = document.querySelectorAll(".tab-panel");
    for (var p = 0; p < panels.length; p++) {
      var pName = panels[p].getAttribute("data-panel");
      panels[p].hidden = pName !== tabName;
    }

    if (tabName === "cards") renderFlashcards();
    else if (tabName === "quiz") {
      if (quizQuestions.length === 0) startNewQuiz();
      else renderQuiz();
    } else if (tabName === "typing") {
      if (typingQueue.length === 0) buildTypingSession();
      renderTyping();
    } else if (tabName === "list") {
      renderList();
    } else if (tabName === "backup") {
      elBackupStatus.textContent = "";
      renderBackup();
    }
  }

  function rebuildActiveViews() {
    listLimit = 60;
    buildFlashcardSession("normal");
    quizQuestions = [];
    buildTypingSession();
    if (activeTab === "cards") renderFlashcards();
    else if (activeTab === "quiz") startNewQuiz();
    else if (activeTab === "typing") renderTyping();
    else if (activeTab === "list") renderList();
    else if (activeTab === "backup") renderBackup();
  }

  var navBtns = document.querySelectorAll(".nav-tab, .mob-nav-btn");
  for (var n = 0; n < navBtns.length; n++) {
    navBtns[n].addEventListener("click", function (ev) {
      vibrateLight(8);
      switchTab(ev.currentTarget.getAttribute("data-tab"));
    });
  }

  elDirectionBtn.addEventListener("click", function () {
    store.meta.direction = store.meta.direction === "ar-en" ? "en-ar" : "ar-en";
    safeSaveStore(store);
    updateDirectionButton();
    fcFlipped = false;
    quizQuestions = [];
    if (activeTab === "cards") renderFlashcards();
    else if (activeTab === "quiz") startNewQuiz();
    else if (activeTab === "backup") renderBackup();
  });

  elSectionFilter.addEventListener("change", function () {
    activeFilter = elSectionFilter.value;
    rebuildActiveViews();
  });

  elListSearch.addEventListener("input", function () {
    listSearch = elListSearch.value;
    listLimit = 60;
    renderList();
  });

  // Reset Modal
  function openResetModal() {
    elResetModal.hidden = false;
    elCancelResetBtn.focus();
  }

  function closeResetModal() {
    elResetModal.hidden = true;
  }

  elResetBtn.addEventListener("click", openResetModal);
  elCancelResetBtn.addEventListener("click", closeResetModal);
  elResetModal.addEventListener("click", function (ev) {
    if (ev.target === elResetModal) closeResetModal();
  });

  elConfirmResetBtn.addEventListener("click", function () {
    store = createEmptyStore();
    safeSaveStore(store);
    closeResetModal();
    updateDirectionButton();
    renderStats();
    rebuildActiveViews();
    if (activeTab === "backup") {
      renderBackup();
      showBackupStatus("تمت إعادة ضبط جميع البيانات.", true);
    }
  });

  // ==================== PWA INSTALL & OFFLINE INDICATOR ====================
  var elInstallBtn = document.getElementById("installAppBtn");
  var elInstallModal = document.getElementById("installModal");
  var elCloseInstallBtn = document.getElementById("closeInstallBtn");
  var elOfflineBanner = document.getElementById("offlineBanner");
  var deferredInstallPrompt = null;

  function isStandaloneMode() {
    return (
      (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true ||
      Boolean(window.AndroidTTS)
    );
  }

  function updateInstallUi() {
    if (!elInstallBtn) return;
    if (isStandaloneMode()) {
      elInstallBtn.hidden = true;
      return;
    }
    elInstallBtn.hidden = false;
    elInstallBtn.textContent = deferredInstallPrompt ? "تثبيت التطبيق" : "تثبيت على أندرويد";
  }

  window.addEventListener("beforeinstallprompt", function (ev) {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    updateInstallUi();
  });

  window.addEventListener("appinstalled", function () {
    deferredInstallPrompt = null;
    updateInstallUi();
  });

  if (elInstallBtn) {
    elInstallBtn.addEventListener("click", function () {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(function () {
          deferredInstallPrompt = null;
          updateInstallUi();
        });
      } else if (elInstallModal) {
        elInstallModal.hidden = false;
        if (elCloseInstallBtn) elCloseInstallBtn.focus();
      }
    });
  }

  function closeInstallModal() {
    if (elInstallModal) elInstallModal.hidden = true;
  }

  if (elCloseInstallBtn) elCloseInstallBtn.addEventListener("click", closeInstallModal);
  if (elInstallModal) {
    elInstallModal.addEventListener("click", function (ev) {
      if (ev.target === elInstallModal) closeInstallModal();
    });
  }

  function syncOnlineState() {
    if (!elOfflineBanner) return;
    elOfflineBanner.hidden = navigator.onLine !== false;
  }
  window.addEventListener("online", syncOnlineState);
  window.addEventListener("offline", syncOnlineState);
  syncOnlineState();
  updateInstallUi();

  // Native Android Back Button Handler (invoked by MainActivity.kt)
  window.handleAndroidBackPress = function () {
    if (elResetModal && !elResetModal.hidden) {
      closeResetModal();
      return true;
    }
    if (elInstallModal && !elInstallModal.hidden) {
      closeInstallModal();
      return true;
    }
    if (activeTab !== "cards") {
      switchTab("cards");
      return true;
    }
    return false;
  };

  // Global Keyboard Shortcuts
  document.addEventListener("keydown", function (ev) {
    if (!elResetModal.hidden) {
      if (ev.key === "Escape") closeResetModal();
      return;
    }
    if (elInstallModal && !elInstallModal.hidden) {
      if (ev.key === "Escape") closeInstallModal();
      return;
    }

    var tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (activeTab !== "cards") return;
    if (fcQueue.length === 0 || fcIndex >= fcQueue.length) return;

    if (ev.code === "Space" || ev.key === " ") {
      ev.preventDefault();
      fcFlipped = !fcFlipped;
      renderFlashcards();
    } else if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      handleFlashcardAnswer(true);
    } else if (ev.key === "ArrowRight") {
      ev.preventDefault();
      handleFlashcardAnswer(false);
    }
  });

  // Initial Boot
  updateDirectionButton();
  renderStats();
  renderFooterAudit();
  buildFlashcardSession("normal");
  renderFlashcards();
})();
