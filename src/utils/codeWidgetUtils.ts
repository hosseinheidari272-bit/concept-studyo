export interface ChatCodeWidgetInput {
  id?: string;
  title?: string;
  html: string;
  css?: string;
  js?: string;
}

export interface CodeWidgetValidationResult {
  valid: boolean;
  error?: string;
  widget?: ChatCodeWidgetInput;
}

export interface CodeWidgetTemplate {
  id: string;
  title: string;
  badge: string;
  description: string;
  html: string;
  css: string;
  js: string;
}

const MAX_WIDGET_TOTAL_CHARS = 48000;

/**
 * بررسی سطح دسترسی ارسال کد/ویجت زنده در چت:
 * - برای مدیریت (admin) همیشه باز است
 * - برای کاربران (client/guest) به صورت پیش‌فرض خاموش است مگر اینکه مدیریت دستی برای آن گفت‌وگو یا آن کاربر فعال کرده باشد
 */
export function canUserSendCodeWidget(params: {
  role?: 'admin' | 'client' | 'guest' | null;
  threadAllowUserCode?: boolean;
  userCodeWidgetEnabled?: boolean;
  globalAllowUserCode?: boolean;
}): boolean {
  if (params.role === 'admin') return true;
  if (params.threadAllowUserCode === true) return true;
  if (params.userCodeWidgetEnabled === true) return true;
  if (params.globalAllowUserCode === true) return true;
  return false;
}

/**
 * اگر کاربر یک کد یکپارچه شامل <style> و <script> در بخش HTML قرار داده باشد،
 * آن‌ها را به صورت هوشمند تفکیک و تمیز می‌کند تا هم کدهای یکجا و هم کدهای سه تبی (HTML/CSS/JS) بی‌نقص اجرا شوند.
 */
export function parseCombinedCodeInput(
  rawHtml: string,
  rawCss: string = '',
  rawJs: string = ''
): { html: string; css: string; js: string } {
  let html = String(rawHtml || '');
  const extractedCss: string[] = [];
  const extractedJs: string[] = [];

  // استخراج تگ‌های <style> از درون HTML
  html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_match, cssContent) => {
    if (cssContent && String(cssContent).trim()) {
      extractedCss.push(String(cssContent).trim());
    }
    return '';
  });

  // استخراج تگ‌های <script> درون‌خطی از درون HTML (نادیده گرفتن تگ‌های دارای src خارجی)
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_match, attrs, jsContent) => {
    if (/\bsrc\s*=/i.test(String(attrs || ''))) {
      return '';
    }
    if (jsContent && String(jsContent).trim()) {
      extractedJs.push(String(jsContent).trim());
    }
    return '';
  });

  // اگر تگ کامل <html> یا <body> وارد شده بود، محتوای درونی body را استخراج می‌کنیم
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch && bodyMatch[1]) {
    html = bodyMatch[1];
  } else {
    html = html
      .replace(/<!doctype[^>]*>/gi, '')
      .replace(/<\/?(?:html|head|meta|title)\b[^>]*>/gi, '');
  }

  const finalCss = [extractedCss.join('\n\n'), String(rawCss || '').trim()]
    .filter(Boolean)
    .join('\n\n');
  const finalJs = [extractedJs.join('\n\n'), String(rawJs || '').trim()]
    .filter(Boolean)
    .join('\n\n');

  return {
    html: html.trim(),
    css: finalCss.trim(),
    js: finalJs.trim(),
  };
}

/**
 * پاک‌سازی امنیتی کدها جهت جلوگیری از هرگونه دسترسی به صفحه والد، کوکی‌ها، توکن‌ها یا ارسال درخواست شبکه
 */
export function sanitizeAndValidateCodeWidget(
  input: Partial<ChatCodeWidgetInput>
): CodeWidgetValidationResult {
  const parsed = parseCombinedCodeInput(
    input.html || '',
    input.css || '',
    input.js || ''
  );

  if (!parsed.html && !parsed.js) {
    return {
      valid: false,
      error: 'لطفاً حداقل کد HTML یا اسکریپت خروجی را وارد فرمایید.',
    };
  }

  const totalLen = parsed.html.length + parsed.css.length + parsed.js.length;
  if (totalLen > MAX_WIDGET_TOTAL_CHARS) {
    return {
      valid: false,
      error: 'حجم کد واردشده بیش از حد مجاز (۴۸ کیلوبایت) است. لطفاً کد را خلاصه‌تر کنید.',
    };
  }

  // حذف تگ‌های خطرناک از HTML (مانند iframe تو در تو، object، embed، base، meta refresh)
  const safeHtml = parsed.html
    .replace(/<\/?(?:iframe|frame|frameset|object|embed|applet|base|meta|link)\b[^>]*>/gi, '')
    .replace(/javascript\s*:/gi, 'void(0);');

  // جلوگیری از بستن تگ style در CSS یا فراخوانی آدرس‌های جاوااسکریپت
  const safeCss = parsed.css
    .replace(/<\/style/gi, '<\\/style')
    .replace(/expression\s*\(/gi, 'noop(')
    .replace(/javascript\s*:/gi, '');

  // جلوگیری از بستن تگ script و مسدودسازی دسترسی به parent/top/cookie/storage در JS
  const safeJs = parsed.js
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\b(?:document\.cookie|localStorage|sessionStorage|indexedDB)\b/g, '({})')
    .replace(/\b(?:window\.top|top\.location|parent\.location|parent\.document|window\.parent\.document)\b/g, '({})');

  const cleanTitle = String(input.title || '')
    .replace(/[\r\n<>]/g, ' ')
    .trim()
    .slice(0, 100);

  return {
    valid: true,
    widget: {
      id: input.id || `wdg_${Date.now().toString(36)}`,
      title: cleanTitle || 'خروجی تعاملی استودیو',
      html: safeHtml,
      css: safeCss,
      js: safeJs,
    },
  };
}

/**
 * ساخت سند ایزوله و امن (Sandboxed Iframe srcDoc) همراه با:
 * - سیاست امنیتی سخت‌گیرانه CSP (مسدودسازی کامل شبکه، فرم و فریم خارجی)
 * - استایل پایه فارسی (راست‌به‌چپ، جدول‌های مدرن، دکمه‌ها و اسکرول نرم)
 * - گزارش خودکار ارتفاع خروجی به پنجره چت برای نمایش کامل بدون اسکرول اضافی
 */
export function buildSandboxedWidgetSrcDoc(
  widget: ChatCodeWidgetInput,
  widgetId: string
): string {
  const validation = sanitizeAndValidateCodeWidget(widget);
  const safe = validation.widget || {
    html: '',
    css: '',
    js: '',
    title: 'خروجی تعاملی',
  };
  const safeId = String(widgetId || safe.id || 'wdg_default').replace(/[^a-zA-Z0-9_-]/g, '');

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https: http: blob:; font-src data: https: http:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      color: #f1f5f9;
      font-family: 'Vazirmatn', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, sans-serif;
      font-size: 13px;
      line-height: 1.65;
      direction: rtl;
      overflow-x: auto;
      -webkit-font-smoothing: antialiased;
    }
    #cs-widget-root {
      padding: 12px;
      width: 100%;
    }
    /* استایل‌های پیش‌فرض حرفه‌ای برای جداول تا بدون CSS اضافه هم زیبا دیده شوند */
    table {
      width: 100%;
      border-collapse: collapse;
      border-spacing: 0;
      margin: 4px 0;
      font-size: 12.5px;
      background: rgba(15, 23, 42, 0.75);
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid rgba(16, 185, 129, 0.28);
    }
    th, td {
      padding: 10px 12px;
      text-align: right;
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
    }
    th {
      background: rgba(16, 185, 129, 0.16);
      color: #6ee7b7;
      font-weight: 800;
      white-space: nowrap;
    }
    tr:last-child td {
      border-bottom: none;
    }
    tr:hover td {
      background: rgba(255, 255, 255, 0.03);
    }
    button {
      font-family: inherit;
      cursor: pointer;
    }
    ${safe.css || ''}
  </style>
</head>
<body>
  <div id="cs-widget-root">${safe.html || ''}</div>
  <script>
    (function() {
      var WIDGET_ID = "${safeId}";
      var lastReportedHeight = 0;
      function reportHeight() {
        try {
          var root = document.getElementById('cs-widget-root');
          if (!root) return;
          var h = Math.ceil(Math.max(root.scrollHeight, root.offsetHeight, 64));
          if (Math.abs(h - lastReportedHeight) > 2) {
            lastReportedHeight = h;
            window.parent.postMessage({
              type: 'CS_WIDGET_RESIZE',
              widgetId: WIDGET_ID,
              height: h
            }, '*');
          }
        } catch (e) {}
      }
      window.addEventListener('load', function() {
        reportHeight();
        setTimeout(reportHeight, 80);
        setTimeout(reportHeight, 300);
      });
      if (typeof ResizeObserver !== 'undefined') {
        try {
          var ro = new ResizeObserver(reportHeight);
          ro.observe(document.body);
        } catch (e) {}
      }
      document.addEventListener('click', function() {
        setTimeout(reportHeight, 50);
      });
    })();
  </script>
  <script>
    try {
      ${safe.js || ''}
    } catch (err) {
      console.warn('Widget script error:', err);
    }
  </script>
</body>
</html>`;
}

/**
 * قالب‌های آماده مدیریت برای طراحی سریع جدول، پیش‌فاکتور و زمان‌بندی در چت
 */
export const CODE_WIDGET_TEMPLATES: CodeWidgetTemplate[] = [
  {
    id: 'tpl_pricing_table',
    title: 'جدول مقایسه پکیج‌ها و تعرفه اختصاصی',
    badge: 'جدول آماده ۱',
    description: 'جدول حرفه‌ای مقایسه خدمات، زمان تحویل و تعرفه با قابلیت انتخاب ردیف توسط مشتری',
    html: `<div class="pkg-box">
  <div class="pkg-header">
    <span class="pkg-title">پیشنهاد اختصاصی اجرای پروژه</span>
    <span class="pkg-sub">برای انتخاب روی ردیف مورد نظر کلیک کنید</span>
  </div>
  <table>
    <thead>
      <tr>
        <th>عنوان پکیج</th>
        <th>خروجی و کیفیت</th>
        <th>زمان تحویل</th>
        <th>سرمایه‌گذاری</th>
      </tr>
    </thead>
    <tbody>
      <tr onclick="selectRow(this, 'پکیج استاندارد')">
        <td><strong>استاندارد استودیو</strong></td>
        <td>Full HD + اصلاح رنگ</td>
        <td>۲ تا ۳ روز</td>
        <td class="price">۴,۸۰۰,۰۰۰ تومان</td>
      </tr>
      <tr class="recommended" onclick="selectRow(this, 'پکیج سینمایی VIP')">
        <td><strong>سینمایی VIP ★</strong></td>
        <td>4K UHD + رندر 3D + سورس</td>
        <td>۲ روز کاری</td>
        <td class="price">۷,۵۰۰,۰۰۰ تومان</td>
      </tr>
      <tr onclick="selectRow(this, 'پکیج جامع برندینگ')">
        <td><strong>پکیج جامع کمپین</strong></td>
        <td>تیزر 4K + ۳ کاور تبلیغاتی</td>
        <td>۳ تا ۴ روز</td>
        <td class="price">۹,۹۰۰,۰۰۰ تومان</td>
      </tr>
    </tbody>
  </table>
  <div id="selected-status" class="pkg-footer">گزینه پیشنهادی استودیو: <strong>سینمایی VIP</strong></div>
</div>`,
    css: `.pkg-box {
  background: linear-gradient(145deg, #0b1322, #070d17);
  border: 1px solid rgba(16, 185, 129, 0.35);
  border-radius: 16px;
  padding: 14px;
}
.pkg-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  flex-wrap: wrap;
  gap: 6px;
}
.pkg-title {
  font-weight: 900;
  font-size: 14px;
  color: #34d399;
}
.pkg-sub {
  font-size: 11px;
  color: #94a3b8;
}
tr {
  cursor: pointer;
  transition: background 0.2s ease;
}
tr.recommended td {
  background: rgba(16, 185, 129, 0.12);
}
tr.active-row td {
  background: rgba(6, 182, 212, 0.22) !important;
  color: #ffffff;
}
.price {
  color: #6ee7b7;
  font-weight: 800;
  white-space: nowrap;
}
.pkg-footer {
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.25);
  font-size: 12px;
  color: #a7f3d0;
  text-align: center;
}`,
    js: `window.selectRow = function(rowEl, name) {
  var rows = document.querySelectorAll('tbody tr');
  for (var i = 0; i < rows.length; i++) {
    rows[i].classList.remove('active-row');
  }
  rowEl.classList.add('active-row');
  var status = document.getElementById('selected-status');
  if (status) {
    status.innerHTML = '✓ پکیج انتخابی شما: <strong>' + name + '</strong> (در پیام بعدی نام پکیج را ارسال فرمایید)';
  }
};`,
  },
  {
    id: 'tpl_timeline_schedule',
    title: 'جدول زمان‌بندی و مراحل تحویل پروژه',
    badge: 'جدول آماده ۲',
    description: 'نمایش شفاف فازهای اجرایی پروژه، وضعیت پیشرفت و زمان تحویل هر مرحله',
    html: `<div class="timeline-card">
  <div class="tl-head">
    <span>برنامه زمان‌بندی اجرای پروژه شما</span>
    <span class="tl-badge">تضمین کیفیت کانسپت</span>
  </div>
  <table>
    <thead>
      <tr>
        <th>مرحله</th>
        <th>شرح اقدامات فنی</th>
        <th>زمان تحویل</th>
        <th>وضعیت</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>فاز ۱</strong></td>
        <td>طراحی کانسپت اولیه، سناریو و استوری‌بورد</td>
        <td>روز اول</td>
        <td><span class="st st-done">تکمیل‌شده ✓</span></td>
      </tr>
      <tr>
        <td><strong>فاز ۲</strong></td>
        <td>مدل‌سازی سه‌بعدی، متریال‌دهی و نورپردازی</td>
        <td>روز دوم</td>
        <td><span class="st st-active">در حال اجرا ⚡</span></td>
      </tr>
      <tr>
        <td><strong>فاز ۳</strong></td>
        <td>رندر نهایی 4K، صداگذاری و تحویل سورس</td>
        <td>روز سوم</td>
        <td><span class="st st-wait">مرحله بعدی</span></td>
      </tr>
    </tbody>
  </table>
</div>`,
    css: `.timeline-card {
  background: #0a111e;
  border: 1px solid rgba(56, 189, 248, 0.3);
  border-radius: 16px;
  padding: 14px;
}
.tl-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  font-weight: 800;
  color: #e0f2fe;
}
.tl-badge {
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 8px;
  background: rgba(16, 185, 129, 0.18);
  color: #6ee7b7;
}
.st {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
}
.st-done {
  background: rgba(16, 185, 129, 0.2);
  color: #6ee7b7;
}
.st-active {
  background: rgba(245, 158, 11, 0.2);
  color: #fcd34d;
}
.st-wait {
  background: rgba(148, 163, 184, 0.15);
  color: #cbd5e1;
}`,
    js: ``,
  },
  {
    id: 'tpl_interactive_invoice',
    title: 'ماشین‌حساب و پیش‌فاکتور تعاملی خدمات',
    badge: 'تعاملی با JS',
    description: 'کارت تعاملی که به مشتری اجازه می‌دهد آپشن‌های دلخواه را تیک بزند و جمع کل را لحظه‌ای ببیند',
    html: `<div class="calc-card">
  <h4>انتخاب آپشن‌های پروژه و محاسبه آنی</h4>
  <div class="opt-list">
    <label class="opt-item">
      <input type="checkbox" checked onchange="recalc()" data-price="4500000" />
      <span>طراحی و رندر سه‌بعدی محصول (4K)</span>
      <strong>۴,۵۰۰,۰۰۰ تومان</strong>
    </label>
    <label class="opt-item">
      <input type="checkbox" checked onchange="recalc()" data-price="2500000" />
      <span>انیمیشن و موشن‌گرافیک تبلیغاتی</span>
      <strong>۲,۵۰۰,۰۰۰ تومان</strong>
    </label>
    <label class="opt-item">
      <input type="checkbox" onchange="recalc()" data-price="1200000" />
      <span>گویندگی استودیویی و ساند دیزاین</span>
      <strong>۱,۲۰۰,۰۰۰ تومان</strong>
    </label>
  </div>
  <div class="total-bar">
    <span>مبلغ نهایی برآورد شده:</span>
    <strong id="total-val">۷,۰۰۰,۰۰۰ تومان</strong>
  </div>
</div>`,
    css: `.calc-card {
  background: linear-gradient(145deg, #09131c, #0d1b2a);
  border: 1px solid rgba(16, 185, 129, 0.4);
  border-radius: 16px;
  padding: 14px;
}
.calc-card h4 {
  margin: 0 0 10px 0;
  color: #34d399;
  font-size: 14px;
}
.opt-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.opt-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.2);
  cursor: pointer;
}
.opt-item strong {
  color: #38bdf8;
  font-size: 12px;
}
.total-bar {
  margin-top: 12px;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(16, 185, 129, 0.16);
  border: 1px solid rgba(16, 185, 129, 0.35);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.total-bar strong {
  font-size: 15px;
  color: #6ee7b7;
}`,
    js: `window.recalc = function() {
  var checks = document.querySelectorAll('input[type="checkbox"]');
  var sum = 0;
  for (var i = 0; i < checks.length; i++) {
    if (checks[i].checked) {
      sum += Number(checks[i].getAttribute('data-price') || 0);
    }
  }
  var formatted = sum.toLocaleString('fa-IR') + ' تومان';
  var el = document.getElementById('total-val');
  if (el) el.textContent = formatted;
};`,
  },
];
