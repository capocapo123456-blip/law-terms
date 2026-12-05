import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const termsJson = fs.readFileSync(path.join(root, 'src/data/terms.json'), 'utf8');
const terms = JSON.parse(termsJson);
if (terms.length !== 536) {
  throw new Error(`Expected 536 terms, got ${terms.length}`);
}

const css = fs.readFileSync(path.join(root, 'src/standalone/app.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'src/standalone/app.js'), 'utf8');

// Escape </script> defensively inside embedded JSON
const safeTermsJson = JSON.stringify(terms).replace(/<\//g, '<\\/');

function buildHtml(isAndroidAsset) {
  const pwaHeadTags = isAndroidAsset
    ? ''
    : `
    <meta name="theme-color" content="#1b365d" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="المعجم" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>المعجم القانوني — حفظ المصطلحات القانونية</title>
    <meta name="description" content="تطبيق أندرويد وويب عربي يعمل بدون إنترنت لحفظ 536 مصطلحًا قانونيًا بنظام التكرار المتباعد والاختبارات التفاعلية والكتابة." />
    <meta property="og:title" content="المعجم القانوني — حفظ المصطلحات القانونية" />
    <meta property="og:description" content="تطبيق أندرويد وويب عربي يعمل بدون إنترنت لحفظ 536 مصطلحًا قانونيًا بنظام التكرار المتباعد والاختبارات التفاعلية والكتابة." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />${pwaHeadTags}
    <style>
${css}
    </style>
  </head>
  <body>
    <div class="offline-banner" id="offlineBanner" role="status" aria-live="polite" hidden>
      وضع عدم الاتصال — جميع المصطلحات الـ 536 وتقدمك محفوظة وتعمل محليًا بدون إنترنت
    </div>

    <header class="topbar">
      <div class="topbar-inner">
        <h1 class="brand-title">المعجم القانوني</h1>
        <nav class="nav-tabs" role="tablist" aria-label="أقسام التطبيق">
          <button type="button" class="nav-tab" role="tab" data-tab="cards" aria-selected="true">بطاقات</button>
          <button type="button" class="nav-tab" role="tab" data-tab="quiz" aria-selected="false">اختبار</button>
          <button type="button" class="nav-tab" role="tab" data-tab="typing" aria-selected="false">كتابة</button>
          <button type="button" class="nav-tab" role="tab" data-tab="list" aria-selected="false">القائمة</button>
          <button type="button" class="nav-tab" role="tab" data-tab="backup" aria-selected="false">نسخ احتياطي</button>
        </nav>
        <button type="button" class="direction-btn" id="directionBtn">إنجليزي ← عربي</button>
      </div>
    </header>

    <main class="main-wrap">
      <section class="study-bar" aria-label="إعدادات الدراسة والإحصاءات">
        <div class="study-bar-top">
          <div class="filter-group">
            <label for="sectionFilter" class="filter-label">القسم:</label>
            <select id="sectionFilter" class="section-select" aria-label="اختيار القسم"></select>
          </div>
          <div class="study-bar-actions">
            <button type="button" class="install-btn" id="installAppBtn">تثبيت على أندرويد</button>
            <button type="button" class="reset-btn" id="resetBtn">إعادة ضبط</button>
          </div>
        </div>

        <div class="progress-row">
          <div class="progress-header">
            <span id="progressText">أتقنت <strong class="tabular">0</strong> من <strong class="tabular">536</strong> مصطلحًا</span>
            <span id="progressPct" class="tabular">0%</span>
          </div>
          <div class="progress-track" aria-hidden="true">
            <div class="progress-fill" id="progressFill"></div>
          </div>
        </div>

        <div class="stats-strip" aria-label="إحصاءات التعلم">
          <div class="stat-item">
            <span class="stat-value ok tabular" id="statMastered">0</span>
            <span class="stat-label">أتقنته (مستوى 3+)</span>
          </div>
          <div class="stat-item">
            <span class="stat-value accent tabular" id="statLearning">0</span>
            <span class="stat-label">قيد التعلم</span>
          </div>
          <div class="stat-item">
            <span class="stat-value tabular" id="statDue">0</span>
            <span class="stat-label">مستحق للمراجعة</span>
          </div>
          <div class="stat-item">
            <span class="stat-value tabular" id="statNew">536</span>
            <span class="stat-label">جديد</span>
          </div>
          <div class="stat-item">
            <span class="stat-value accent tabular" id="statToday">0</span>
            <span class="stat-label">راجعته اليوم</span>
          </div>
          <div class="stat-item">
            <span class="stat-value gold tabular" id="statStreak">0 🔥</span>
            <span class="stat-label">سلسلة الأيام</span>
          </div>
        </div>
      </section>

      <section class="tab-panel stage-narrow" data-panel="cards" aria-label="بطاقات المراجعة">
        <div id="cardsContainer"></div>
      </section>

      <section class="tab-panel stage-narrow" data-panel="quiz" aria-label="اختبار الاختيار من متعدد" hidden>
        <div id="quizContainer"></div>
      </section>

      <section class="tab-panel stage-narrow" data-panel="typing" aria-label="تدريب الكتابة" hidden>
        <div id="typingContainer"></div>
      </section>

      <section class="tab-panel" data-panel="list" aria-label="قائمة المصطلحات" hidden>
        <div class="search-bar-row">
          <label for="listSearch" class="sr-only">ابحث في المصطلحات</label>
          <input type="search" id="listSearch" class="search-input" placeholder="ابحث بالإنجليزية أو العربية أو النطق..." />
          <span class="list-count tabular" id="listCount"></span>
        </div>
        <div id="listContainer"></div>
      </section>

      <section class="tab-panel stage-narrow" data-panel="backup" aria-label="النسخ الاحتياطي والاستيراد" hidden>
        <div class="backup-card">
          <h2>النسخ الاحتياطي واستعادة التقدم</h2>
          <p class="backup-desc">انسخ نص JSON التالي لحفظ مستوياتك ومفضلتك وسلسلة أيامك، أو الصق نسخة محفوظة سابقًا واضغط «استيراد».</p>
          <label for="backupTextarea" class="sr-only">بيانات التقدم بصيغة JSON</label>
          <textarea id="backupTextarea" class="backup-textarea" spellcheck="false"></textarea>
          <div class="backup-actions">
            <button type="button" class="btn-primary" id="backupCopyBtn">نسخ</button>
            <button type="button" class="btn-secondary" id="backupImportBtn">استيراد</button>
          </div>
          <div id="backupStatus" class="inline-status" role="status" aria-live="polite"></div>
        </div>

        <div class="android-card">
          <h3>تثبيت تطبيق أندرويد وبناء ملف APK</h3>
          <p class="backup-desc" style="margin-bottom:0">يتوفر المشروع بنسختين لأجهزة أندرويد تعملان بالكامل بدون إنترنت:</p>
          <ol class="android-steps">
            <li><strong>تثبيت فوري كتطبيق أندرويد (PWA):</strong> افتح رابط التطبيق من متصفح Chrome على جوالك ثم اضغط «تثبيت على أندرويد» (أو قائمة المتصفح ⋮ ← تثبيت التطبيق) ليظهر بأيقونة مستقلة على الشاشة الرئيسية.</li>
            <li><strong>بناء ملف APK أصلي من مجلد Android المرفق:</strong> افتح مجلد <span class="code-inline">android/</span> في Android Studio أو شغّل الأمر <span class="code-inline">./gradlew assembleDebug</span> للحصول على ملف <span class="code-inline">app-debug.apk</span> جاهزًا للتثبيت، أو ارفع المشروع إلى GitHub ليقوم ملف <span class="code-inline">.github/workflows/build-apk.yml</span> ببناء وتجهيز ملف APK تلقائيًا.</li>
          </ol>
        </div>
      </section>
    </main>

    <footer class="app-footer">
      <div class="footer-inner">
        <div class="footer-audit" id="footerAudit">فحص البيانات: جارٍ التحميل...</div>
        <div>يعمل بالكامل بدون إنترنت · نظام التكرار المتباعد (Leitner)</div>
      </div>
    </footer>

    <nav class="mobile-bottom-nav" role="tablist" aria-label="التنقل السريع للجوال">
      <button type="button" class="mob-nav-btn" role="tab" data-tab="cards" aria-selected="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><line x1="7" y1="10" x2="17" y2="10"/><line x1="7" y1="14" x2="13" y2="14"/></svg>
        <span>بطاقات</span>
      </button>
      <button type="button" class="mob-nav-btn" role="tab" data-tab="quiz" aria-selected="false">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        <span>اختبار</span>
      </button>
      <button type="button" class="mob-nav-btn" role="tab" data-tab="typing" aria-selected="false">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        <span>كتابة</span>
      </button>
      <button type="button" class="mob-nav-btn" role="tab" data-tab="list" aria-selected="false">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
        <span>القائمة</span>
      </button>
      <button type="button" class="mob-nav-btn" role="tab" data-tab="backup" aria-selected="false">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>النسخ</span>
      </button>
    </nav>

    <div class="modal-backdrop" id="resetModal" hidden>
      <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="resetModalTitle">
        <h2 id="resetModalTitle">تأكيد إعادة الضبط</h2>
        <p>هل أنت متأكد من مسح جميع مستويات الحفظ والمفضلة وإحصاءات اليوم وسلسلة الأيام؟ لا يمكن التراجع عن هذه الخطوة إلا إذا احتفظت بنسخة احتياطية.</p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" id="cancelResetBtn">إلغاء</button>
          <button type="button" class="btn-danger" id="confirmResetBtn">نعم، إعادة الضبط</button>
        </div>
      </div>
    </div>

    <div class="modal-backdrop" id="installModal" hidden>
      <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="installModalTitle">
        <h2 id="installModalTitle">تثبيت التطبيق على أندرويد (PWA / APK)</h2>
        <p>يمكنك تثبيت التطبيق فورًا على هاتفك للعمل بدون إنترنت تمامًا:</p>
        <ol class="android-steps" style="margin-bottom:20px">
          <li><strong>على أندرويد (Chrome):</strong> اضغط قائمة المتصفح (⋮) في الأعلى ثم اختر <strong>تثبيت التطبيق</strong> أو <strong>الإضافة إلى الشاشة الرئيسية</strong>.</li>
          <li><strong>على آيفون (Safari):</strong> اضغط زر <strong>مشاركة</strong> ثم اختر <strong>إضافة إلى الشاشة الرئيسية</strong>.</li>
          <li><strong>ملف APK مستقل:</strong> افتح مجلد <span class="code-inline">android/</span> في Android Studio وشغّل <span class="code-inline">./gradlew assembleDebug</span> أو فعّل GitHub Actions المرفق لتنزيل <span class="code-inline">app-debug.apk</span> جاهزًا.</li>
        </ol>
        <div class="modal-actions">
          <button type="button" class="btn-primary" id="closeInstallBtn">حسنًا</button>
        </div>
      </div>
    </div>

    <script>
const TERMS = ${safeTermsJson};
${js}
    </script>
  </body>
</html>
`;
}

const webHtml = buildHtml(false);
const androidHtml = buildHtml(true);

fs.writeFileSync(path.join(root, 'index.html'), webHtml, 'utf8');

const androidAssetDir = path.join(root, 'android/app/src/main/assets/www');
fs.mkdirSync(androidAssetDir, { recursive: true });
fs.writeFileSync(path.join(androidAssetDir, 'index.html'), androidHtml, 'utf8');

console.log(`Generated /index.html (${Buffer.byteLength(webHtml, 'utf8')} bytes) and /android/app/src/main/assets/www/index.html (${terms.length} terms)`);
