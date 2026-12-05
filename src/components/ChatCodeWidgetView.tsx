import React, { useState, useEffect, useMemo } from 'react';
import { ChatCodeWidget } from '../types';
import {
  buildSandboxedWidgetSrcDoc,
  sanitizeAndValidateCodeWidget,
  CODE_WIDGET_TEMPLATES,
  CodeWidgetTemplate,
} from '../utils/codeWidgetUtils';

interface ChatCodeWidgetOutputProps {
  widget: ChatCodeWidget;
  messageId?: string;
}

/**
 * نمایشگر امن و ایزوله خروجی کد (HTML / CSS / JS) درون حباب چت
 * - فقط خروجی گرافیکی و تعاملی رندر شده را نمایش می‌دهد (نه کدهای خام)
 * - ایزوله‌شده با sandbox="allow-scripts" (بدون allow-same-origin) و CSP سخت‌گیرانه
 */
export const ChatCodeWidgetOutput: React.FC<ChatCodeWidgetOutputProps> = ({
  widget,
  messageId,
}) => {
  const widgetInstanceId = useMemo(
    () =>
      `wdg_${(widget.id || messageId || 'item').replace(/[^a-zA-Z0-9_-]/g, '')}_${Math.random()
        .toString(36)
        .slice(2, 7)}`,
    [widget.id, messageId]
  );

  const [iframeHeight, setIframeHeight] = useState<number>(210);
  const [isExpandedModalOpen, setIsExpandedModalOpen] = useState<boolean>(false);

  const srcDoc = useMemo(
    () => buildSandboxedWidgetSrcDoc(widget, widgetInstanceId),
    [widget, widgetInstanceId]
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (
        data &&
        typeof data === 'object' &&
        data.type === 'CS_WIDGET_RESIZE' &&
        data.widgetId === widgetInstanceId &&
        typeof data.height === 'number'
      ) {
        const clamped = Math.min(Math.max(Math.ceil(data.height) + 8, 72), 540);
        setIframeHeight(clamped);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [widgetInstanceId]);

  return (
    <>
      <div
        data-testid="chat-code-widget-output"
        className="w-full min-w-[250px] sm:min-w-[340px] max-w-full rounded-2xl overflow-hidden border border-emerald-500/35 bg-[#070D17] shadow-[0_8px_28px_rgba(0,0,0,0.45)] my-1"
      >
        {/* نوار عنوان خروجی تعاملی */}
        <div className="px-3 py-2 bg-[#0B1524] border-b border-slate-800/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="text-[11px] font-black text-emerald-300 truncate">
              {widget.title || 'خروجی تعاملی استودیو'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsExpandedModalOpen(true)}
            title="مشاهده در ابعاد بزرگ‌تر"
            className="px-2 py-0.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-[10px] font-bold text-cyan-300 border border-slate-700 transition-colors shrink-0"
          >
            بزرگ‌نمایی ⤢
          </button>
        </div>

        {/* فریم ایزوله نمایش خروجی زنده (بدون نمایش کد) */}
        <div className="w-full bg-[#060B13] relative">
          <iframe
            title={widget.title || 'خروجی تعاملی چت'}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            style={{ height: `${iframeHeight}px` }}
            className="w-full border-0 block transition-[height] duration-200"
          />
        </div>
      </div>

      {/* مودال بزرگ‌نمایی تمام‌صفحه برای جداول عریض یا طرح‌های بزرگ */}
      {isExpandedModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center"
          onClick={() => setIsExpandedModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] rounded-3xl bg-[#080E1A] border border-emerald-500/40 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#0C1526] border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <h4 className="text-sm font-black text-white">
                  {widget.title || 'پیش‌نمایش تمام‌صفحه خروجی تعاملی'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsExpandedModalOpen(false)}
                className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
              >
                بستن ✕
              </button>
            </div>
            <div className="flex-1 overflow-auto p-2 bg-[#060B13]">
              <iframe
                title={widget.title || 'خروجی بزرگ‌نمایی‌شده'}
                sandbox="allow-scripts"
                srcDoc={srcDoc}
                className="w-full min-h-[480px] h-[68vh] border-0 block"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface PendingCodeWidgetPreviewProps {
  widget: ChatCodeWidget | null;
  onEdit: () => void;
  onRemove: () => void;
}

export const PendingCodeWidgetPreview: React.FC<PendingCodeWidgetPreviewProps> = ({
  widget,
  onEdit,
  onRemove,
}) => {
  if (!widget) return null;

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200">
      <div className="flex items-center gap-2 min-w-0">
        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-black shrink-0">
          LIVE UI
        </span>
        <span className="font-bold text-white truncate">
          {widget.title || 'خروجی تعاملی آماده ارسال'}
        </span>
        <span className="text-[10px] text-emerald-300/80 hidden sm:inline">
          (فقط خروجی گرافیکی برای مخاطب ارسال می‌شود)
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onEdit}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-bold transition-colors"
        >
          ویرایش طرح
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[11px] font-bold transition-colors"
          title="حذف طرح"
        >
          ✕
        </button>
      </div>
    </div>
  );
};

interface ChatCodeWidgetModalProps {
  isOpen: boolean;
  initialWidget?: ChatCodeWidget | null;
  onClose: () => void;
  onConfirmWidget?: (widget: ChatCodeWidget, sendImmediately?: boolean) => void;
  onAttach?: (widget: ChatCodeWidget) => void;
  onSendDirect?: (widget: ChatCodeWidget) => void | Promise<void>;
}

/**
 * پنجره طراحی و ارسال خروجی زنده HTML / CSS / JS در چت
 * با پشتیبانی از حالت کد یکپارچه یا ۳ تبی، قالب‌های آماده استودیویی و پیش‌نمایش آنی خروجی
 */
export const ChatCodeWidgetModal: React.FC<ChatCodeWidgetModalProps> = ({
  isOpen,
  initialWidget,
  onClose,
  onConfirmWidget,
  onAttach,
  onSendDirect,
}) => {
  const [title, setTitle] = useState<string>(initialWidget?.title || 'جدول و طرح اختصاصی پروژه');
  const [editorMode, setEditorMode] = useState<'split' | 'combined'>('split');
  const [activeCodeTab, setActiveCodeTab] = useState<'html' | 'css' | 'js'>('html');

  const [htmlCode, setHtmlCode] = useState<string>(
    initialWidget?.html || CODE_WIDGET_TEMPLATES[0].html
  );
  const [cssCode, setCssCode] = useState<string>(
    initialWidget?.css ?? CODE_WIDGET_TEMPLATES[0].css
  );
  const [jsCode, setJsCode] = useState<string>(
    initialWidget?.js ?? CODE_WIDGET_TEMPLATES[0].js
  );
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setTitle(initialWidget?.title || 'جدول و طرح اختصاصی پروژه');
      setHtmlCode(initialWidget?.html || CODE_WIDGET_TEMPLATES[0].html);
      setCssCode(initialWidget?.css ?? CODE_WIDGET_TEMPLATES[0].css);
      setJsCode(initialWidget?.js ?? CODE_WIDGET_TEMPLATES[0].js);
      setErrorMsg('');
    }
  }, [isOpen, initialWidget]);

  const handleApplyTemplate = (tpl: CodeWidgetTemplate) => {
    setTitle(tpl.title);
    setHtmlCode(tpl.html);
    setCssCode(tpl.css);
    setJsCode(tpl.js);
    setErrorMsg('');
  };

  const livePreviewWidget: ChatCodeWidget = useMemo(
    () => ({
      id: 'preview_live',
      title: title.trim() || 'پیش‌نمایش خروجی ارسالی',
      html: htmlCode,
      css: editorMode === 'combined' ? '' : cssCode,
      js: editorMode === 'combined' ? '' : jsCode,
    }),
    [title, htmlCode, cssCode, jsCode, editorMode]
  );

  const handleAction = (sendImmediately: boolean) => {
    const validation = sanitizeAndValidateCodeWidget({
      title: title.trim() || 'خروجی تعاملی استودیو',
      html: htmlCode,
      css: editorMode === 'combined' ? '' : cssCode,
      js: editorMode === 'combined' ? '' : jsCode,
    });

    if (!validation.valid || !validation.widget) {
      setErrorMsg(validation.error || 'کد واردشده معتبر نیست.');
      return;
    }

    if (onConfirmWidget) {
      onConfirmWidget(validation.widget, sendImmediately);
    } else if (sendImmediately && onSendDirect) {
      void onSendDirect(validation.widget);
    } else if (onAttach) {
      onAttach(validation.widget);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="code-widget-modal-title"
      className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-md p-2 sm:p-4 flex items-center justify-center overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-3xl bg-[#080D18] border border-emerald-500/40 shadow-[0_20px_70px_rgba(16,185,129,0.2)] text-slate-100 flex flex-col overflow-hidden my-auto max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* هدر مودال */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0C1424] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center font-mono font-black text-sm">
              {'</>'}
            </div>
            <div>
              <h3 id="code-widget-modal-title" className="text-sm sm:text-base font-black text-white">
                طراحی و ارسال خروجی زنده (HTML / CSS / JS) در چت
              </h3>
              <p className="text-[11px] text-slate-400">
                کد خود را بنویسید یا از قالب‌های آماده انتخاب کنید؛ <strong className="text-emerald-300">فقط خروجی گرافیکی رندرشده</strong> برای مخاطب در چت ارسال می‌شود.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره طراحی کد"
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
          >
            ✕
          </button>
        </div>

        {/* بدنه اصلی مودال */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* نوار قالب‌های آماده برای سرعت بالا */}
          <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-800/80">
            <span className="text-xs font-bold text-slate-400 ml-1">قالب‌های آماده سریع:</span>
            {CODE_WIDGET_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleApplyTemplate(tpl)}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-emerald-950/60 border border-slate-700 hover:border-emerald-500/50 text-xs font-bold text-slate-200 hover:text-emerald-300 transition-colors flex items-center gap-1.5"
              >
                <span className="text-emerald-400">✦</span>
                <span>{tpl.title}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setTitle('طرح سفارشی');
                setHtmlCode('<table>\n  <thead>\n    <tr><th>ردیف</th><th>شرح خدمات</th><th>مبلغ</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>۱</td><td>طراحی اختصاصی</td><td>۳,۵۰۰,۰۰۰ تومان</td></tr>\n  </tbody>\n</table>');
                setCssCode('');
                setJsCode('');
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-400 hover:text-white transition-colors"
            >
              جدول خام سریع
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 font-bold">
              {errorMsg}
            </div>
          )}

          {/* ردیف عنوان و انتخاب حالت ویرایشگر */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                عنوان بالای کارت خروجی در چت
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: جدول زمان‌بندی و تعرفه اختصاصی پروژه"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-400 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <div className="flex items-center justify-between md:justify-end gap-2">
              <span className="text-xs text-slate-400 font-semibold">شیوه ورود کد:</span>
              <div className="inline-flex rounded-xl bg-slate-900 p-1 border border-slate-800 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setEditorMode('split')}
                  className={`px-3 py-1 rounded-lg transition-colors ${
                    editorMode === 'split'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ۳ تب مجزا (HTML / CSS / JS)
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('combined')}
                  className={`px-3 py-1 rounded-lg transition-colors ${
                    editorMode === 'combined'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  کد یکپارچه (یکجا)
                </button>
              </div>
            </div>
          </div>

          {/* دو ستون: ویرایشگر کد و پیش‌نمایش زنده خروجی */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* ستون ۱: ویرایشگر کد */}
            <div className="flex flex-col rounded-2xl bg-[#050911] border border-slate-800 overflow-hidden">
              {editorMode === 'split' ? (
                <div className="flex items-center border-b border-slate-800 bg-[#0A101D] px-2 pt-1.5 gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveCodeTab('html')}
                    className={`px-4 py-2 rounded-t-xl text-xs font-mono font-bold transition-colors ${
                      activeCodeTab === 'html'
                        ? 'bg-[#050911] text-emerald-400 border-t border-x border-slate-700'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCodeTab('css')}
                    className={`px-4 py-2 rounded-t-xl text-xs font-mono font-bold transition-colors ${
                      activeCodeTab === 'css'
                        ? 'bg-[#050911] text-cyan-400 border-t border-x border-slate-700'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    CSS
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCodeTab('js')}
                    className={`px-4 py-2 rounded-t-xl text-xs font-mono font-bold transition-colors ${
                      activeCodeTab === 'js'
                        ? 'bg-[#050911] text-amber-400 border-t border-x border-slate-700'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    JavaScript
                  </button>
                </div>
              ) : (
                <div className="px-3.5 py-2 border-b border-slate-800 bg-[#0A101D] text-xs font-bold text-emerald-300 flex items-center justify-between">
                  <span>کد یکپارچه (شامل تگ‌های HTML، &lt;style&gt; و &lt;script&gt;)</span>
                  <span className="font-mono text-[10px] text-slate-400">All-in-One</span>
                </div>
              )}

              <div className="flex-1 p-2">
                {editorMode === 'combined' || activeCodeTab === 'html' ? (
                  <textarea
                    dir="ltr"
                    rows={11}
                    data-testid="code-widget-html-input"
                    value={htmlCode}
                    onChange={(e) => setHtmlCode(e.target.value)}
                    placeholder={
                      editorMode === 'combined'
                        ? '<style>...</style>\n<table>...</table>\n<script>...</script>'
                        : 'کد HTML جدول یا طرح خود را اینجا وارد کنید...'
                    }
                    className="w-full h-full min-h-[240px] p-3 rounded-xl bg-[#03060C] text-emerald-100 font-mono text-xs leading-relaxed outline-none resize-y border border-slate-800/80 focus:border-emerald-500/50"
                  />
                ) : activeCodeTab === 'css' ? (
                  <textarea
                    dir="ltr"
                    rows={11}
                    data-testid="code-widget-css-input"
                    value={cssCode}
                    onChange={(e) => setCssCode(e.target.value)}
                    placeholder="استایل‌های CSS اختصاصی..."
                    className="w-full h-full min-h-[240px] p-3 rounded-xl bg-[#03060C] text-cyan-100 font-mono text-xs leading-relaxed outline-none resize-y border border-slate-800/80 focus:border-cyan-500/50"
                  />
                ) : (
                  <textarea
                    dir="ltr"
                    rows={11}
                    data-testid="code-widget-js-input"
                    value={jsCode}
                    onChange={(e) => setJsCode(e.target.value)}
                    placeholder="کدهای تعاملی JavaScript..."
                    className="w-full h-full min-h-[240px] p-3 rounded-xl bg-[#03060C] text-amber-100 font-mono text-xs leading-relaxed outline-none resize-y border border-slate-800/80 focus:border-amber-500/50"
                  />
                )}
              </div>
            </div>

            {/* ستون ۲: پیش‌نمایش زنده خروجی ارسالی */}
            <div className="flex flex-col rounded-2xl bg-[#070C16] border border-slate-800 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-300 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>پیش‌نمایش زنده خروجی (دقیقاً همان چیزی که کاربر می‌بیند):</span>
                </span>
                <span className="text-[10px] text-emerald-400 font-bold">Sandbox ایزوله و امن</span>
              </div>

              <div className="flex-1 flex items-start justify-center overflow-auto p-1">
                <ChatCodeWidgetOutput widget={livePreviewWidget} messageId="composer_preview" />
              </div>
            </div>
          </div>
        </div>

        {/* فوتر مودال */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#0C1424] border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <span className="text-emerald-400 font-bold">🔒 امنیت ۱۰۰٪:</span>
            <span>اجرا در محیط ایزوله بدون دسترسی به کوکی‌ها یا اطلاعات سایت و ارسال صرفاً خروجی بصری.</span>
          </div>

          <div className="flex items-center gap-2 mr-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={() => handleAction(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-300 text-xs font-bold transition-colors"
            >
              پیوست به پیام فعلی
            </button>
            <button
              type="button"
              data-testid="send-code-widget-immediately-btn"
              onClick={() => handleAction(true)}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-[0_0_20px_rgba(16,185,129,0.35)] transition-all flex items-center gap-1.5"
            >
              <span>ارسال مستقیم خروجی در چت</span>
              <svg className="w-4 h-4 rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
