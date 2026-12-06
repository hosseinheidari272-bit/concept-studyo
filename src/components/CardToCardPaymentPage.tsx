import React, { useState, useRef, useEffect } from 'react';
import {
  CoinSystemSettings,
  OrderItem,
  PaymentGatewaySettings,
  PaymentPurpose,
  PaymentRequestItem,
} from '../types';
import { formatPersianPrice, toPersianDigits } from '../utils/persianDate';
import { compressImageFile } from '../utils/imageCompression';
import { formatFileSizeFa } from '../utils/chatMediaUtils';
import { apiFetch as fetch } from '../utils/offlineApiBridge';
import { useTheme } from '../context/ThemeContext';

interface CardToCardPaymentPageProps {
  token: string | null;
  gatewayConfig: PaymentGatewaySettings;
  coinSystem: CoinSystemSettings;
  orders: OrderItem[];
  initialPurpose?: PaymentPurpose;
  initialPackageId?: string;
  initialOrderId?: string;
  onRequireLogin: () => void;
  onPaymentSubmitted?: (payment: PaymentRequestItem) => void;
  onViewPaymentHistory: () => void;
}

export const CardToCardPaymentPage: React.FC<CardToCardPaymentPageProps> = ({
  token,
  gatewayConfig,
  coinSystem,
  orders,
  initialPurpose,
  initialPackageId,
  initialOrderId,
  onRequireLogin,
  onPaymentSubmitted,
  onViewPaymentHistory,
}) => {
  const { isLight } = useTheme();
  const activePackages = (coinSystem.packages || []).filter((p) => p.isActive !== false);

  const [purpose, setPurpose] = useState<PaymentPurpose>(
    initialPurpose || (initialOrderId ? 'order_payment' : 'coin_topup')
  );
  const [selectedPackageId, setSelectedPackageId] = useState<string>(
    initialPackageId || activePackages[0]?.id || ''
  );
  const [useCustomCoins, setUseCustomCoins] = useState(false);
  const [customCoinsInput, setCustomCoinsInput] = useState('3');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    initialOrderId || orders[0]?.id || ''
  );
  const [directAmountInput, setDirectAmountInput] = useState<string>('1000000');
  const [orderAmountInput, setOrderAmountInput] = useState<string>('');
  const [cardLast4, setCardLast4] = useState('');
  const [referenceCode, setReferenceCode] = useState('');
  const [note, setNote] = useState('');

  // وضعیت کپی و توست
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // وضعیت انتخاب، فشرده‌سازی و آپلود رسید
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [receiptPreview, setReceiptPreview] = useState<{
    dataUrl: string;
    mimeType: string;
    fileName: string;
    originalSize: number;
    compressedSize: number;
  } | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedPayment, setSubmittedPayment] = useState<PaymentRequestItem | null>(null);

  useEffect(() => {
    if (initialPurpose) setPurpose(initialPurpose);
    if (initialPackageId) {
      setSelectedPackageId(initialPackageId);
      setUseCustomCoins(false);
    }
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
      setPurpose('order_payment');
    }
  }, [initialPurpose, initialPackageId, initialOrderId]);

  useEffect(() => {
    if (purpose === 'order_payment') {
      const ord = orders.find((o) => o.id === selectedOrderId) || orders[0];
      if (ord) {
        if (!selectedOrderId) setSelectedOrderId(ord.id);
        setOrderAmountInput(String(ord.calculatedPrice || 0));
      }
    }
  }, [purpose, selectedOrderId, orders]);

  const showCopyToast = (label: string) => {
    setCopyToast(`${label} با موفقیت کپی شد ✓`);
    setTimeout(() => setCopyToast(null), 2600);
  };

  const handleCopy = (value: string, label: string) => {
    if (!value) return;
    const clean = value.replace(/\s|-/g, '');
    navigator.clipboard?.writeText(clean);
    showCopyToast(label);
  };

  // محاسبه مبلغ نمایشی (مبلغ نهایی روی سرور نیز مجدد اعتبارسنجی می‌شود)
  const selectedPackage = activePackages.find((p) => p.id === selectedPackageId) || activePackages[0];
  const customCoinsCount = Math.max(1, Math.floor(Number(customCoinsInput) || 1));
  const selectedOrder = orders.find((o) => o.id === selectedOrderId);

  const computedAmountToman =
    purpose === 'coin_topup'
      ? useCustomCoins
        ? customCoinsCount * (coinSystem.unitPriceToman || 500000)
        : selectedPackage?.priceToman || coinSystem.unitPriceToman || 500000
      : purpose === 'order_payment'
      ? Math.max(0, Math.round(Number(orderAmountInput) || selectedOrder?.calculatedPrice || 0))
      : Math.max(0, Math.round(Number(directAmountInput) || 0));

  const processSelectedFile = async (file: File) => {
    setErrorMsg(null);
    if (!file.type.startsWith('image/')) {
      setErrorMsg('لطفاً فقط فایل تصویری (JPG، PNG یا WebP) برای رسید پرداخت انتخاب کنید.');
      return;
    }
    setIsCompressing(true);
    try {
      const compressed = await compressImageFile(file);
      setReceiptPreview({
        dataUrl: compressed.dataUrl,
        mimeType: compressed.mimeType,
        fileName: compressed.fileName,
        originalSize: compressed.originalSize,
        compressedSize: compressed.compressedSize,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در بهینه‌سازی تصویر رسید');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!token) {
      onRequireLogin();
      return;
    }

    if (!receiptPreview) {
      setErrorMsg('بارگذاری تصویر رسید پرداخت کارت‌به‌کارت الزامی است.');
      return;
    }

    if (purpose === 'order_payment' && !selectedOrderId) {
      setErrorMsg('لطفاً سفارش مورد نظر را انتخاب کنید یا نوع پرداخت را روی پرداخت مستقیم قرار دهید.');
      return;
    }

    if (computedAmountToman < 10000) {
      setErrorMsg('مبلغ پرداخت باید حداقل ۱۰,۰۰۰ تومان باشد.');
      return;
    }

    setIsSubmitting(true);
    setUploadProgress(20);

    try {
      // مرحله ۱: آپلود تصویر فشرده‌شده رسید به پروکسی ضد فیلتر رسانه
      const uploadRes = await fetch('/api/media/upload?category=receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: 'receipt',
          fileName: receiptPreview.fileName,
          mimeType: receiptPreview.mimeType,
          dataUrl: receiptPreview.dataUrl,
        }),
      });

      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok || !uploadData.fileId) {
        throw new Error(uploadData.error || 'خطا در آپلود تصویر رسید به سرور رسانه.');
      }

      setUploadProgress(68);

      // مرحله ۲: ثبت رکورد پرداخت کارت‌به‌کارت در پایگاه داده Supabase
      const payPayload: Record<string, unknown> = {
        purpose,
        amountToman: computedAmountToman,
        cardLast4: cardLast4.replace(/\D/g, '').slice(0, 4) || undefined,
        referenceCode: referenceCode.trim() || undefined,
        note: note.trim() || undefined,
        receiptFileId: uploadData.fileId,
        receiptUrl: uploadData.mediaUrl || `/api/media/${uploadData.fileId}`,
        receiptMimeType: receiptPreview.mimeType,
        receiptFileName: receiptPreview.fileName,
      };

      if (purpose === 'coin_topup') {
        if (useCustomCoins) {
          payPayload.coins = customCoinsCount;
        } else if (selectedPackage) {
          payPayload.packageId = selectedPackage.id;
          payPayload.coins = selectedPackage.coins;
        }
      } else if (purpose === 'order_payment') {
        payPayload.orderId = selectedOrderId;
      }

      const payRes = await fetch('/api/payments/card-to-card', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payPayload),
      });

      const payData = await payRes.json().catch(() => ({}));
      if (!payRes.ok || !payData.payment) {
        throw new Error(payData.error || 'خطا در ثبت نهایی پرداخت کارت‌به‌کارت.');
      }

      setUploadProgress(100);
      setSubmittedPayment(payData.payment);
      setReceiptPreview(null);
      setCardLast4('');
      setReferenceCode('');
      setNote('');
      if (onPaymentSubmitted) {
        onPaymentSubmitted(payData.payment);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطای غیرمنتظره در ثبت رسید پرداخت.');
    } finally {
      setIsSubmitting(false);
      setTimeout(() => setUploadProgress(0), 600);
    }
  };

  if (submittedPayment) {
    return (
      <div
        data-testid="card-to-card-success"
        className={`rounded-3xl border p-6 sm:p-10 text-center space-y-5 max-w-2xl mx-auto ${
          isLight
            ? 'bg-white border-emerald-300 shadow-lg text-slate-900'
            : 'bg-[#070B14] border-emerald-500/40 shadow-2xl text-white'
        }`}
      >
        <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border-2 border-emerald-400 text-emerald-400 flex items-center justify-center mx-auto shadow-[0_0_25px_rgba(16,185,129,0.25)]">
          <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-xl font-black text-emerald-400">
            رسید پرداخت کارت‌به‌کارت با موفقیت ثبت شد
          </h3>
          <p className={`text-xs sm:text-sm leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            تصویر رسید شما به‌صورت امن ذخیره شد و در صف بررسی مدیریت قرار گرفت. نیازی به ارسال رسید در چت نیست؛ می‌توانید وضعیت تایید را به‌صورت لحظه‌ای در بخش «تاریخچه پرداخت‌ها» مشاهده کنید.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-right max-w-md mx-auto">
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/90 border-slate-800'}`}>
            <span className="text-[11px] text-slate-400 block mb-1">کد پیگیری پرداخت:</span>
            <strong className="text-base font-mono font-black text-cyan-400" dir="ltr">
              {submittedPayment.trackingCode}
            </strong>
          </div>
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/90 border-slate-800'}`}>
            <span className="text-[11px] text-slate-400 block mb-1">مبلغ ثبت‌شده:</span>
            <strong className="text-base font-black text-amber-400">
              {formatPersianPrice(submittedPayment.amountToman)}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            data-testid="go-to-payment-history-btn"
            onClick={onViewPaymentHistory}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-black text-xs sm:text-sm shadow-[0_0_20px_rgba(0,229,255,0.3)] transition-all"
          >
            📜 مشاهده تاریخچه پرداخت‌ها
          </button>
          <button
            type="button"
            onClick={() => setSubmittedPayment(null)}
            className={`px-5 py-3 rounded-xl border text-xs font-bold transition-colors ${
              isLight
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            ثبت پرداخت جدید
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* اعلان کپی شد */}
      {copyToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-2xl bg-emerald-500 text-slate-950 font-black text-xs shadow-2xl flex items-center gap-2 animate-fadeIn"
        >
          <span>✓</span>
          <span>{copyToast}</span>
        </div>
      )}

      {/* کارت ۱: اطلاعات حساب بانکی (کارت و شبا با کپی ۱-کلیکی) */}
      <section className="p-5 sm:p-7 rounded-3xl bg-[#070A12] border-2 border-cyan-500/40 text-white space-y-5 shadow-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/90 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-xl text-[11px] font-black bg-cyan-400 text-slate-950">
                پرداخت مستقیم کارت‌به‌کارت / شبا
              </span>
              {!gatewayConfig.onlineEnabled && (
                <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  روش فعال و تاییدشده (بدون نیاز به فیلترشکن)
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-black text-white">
              اطلاعات حساب رسمی استودیو دیزاین کانسپت
            </h2>
          </div>
          <div className="text-xs text-slate-300">
            <span className="text-slate-400">صاحب حساب: </span>
            <strong className="text-amber-300">
              {gatewayConfig.cardHolderName || 'مدیریت استودیو دیزاین کانسپت'}
            </strong>
            <span className="mx-2 text-slate-600">|</span>
            <span className="text-cyan-300">{gatewayConfig.bankName || 'بانک ملت / سامان'}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* کادر شماره شبا */}
          <div className="p-4 rounded-2xl bg-[#0D1322] border border-cyan-500/30 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-cyan-300">شماره شبا (IBAN)</span>
              <span className="text-[10px] text-slate-400 font-mono">پایا / ساتنا / کارت‌به‌کارت</span>
            </div>
            <div
              dir="ltr"
              className="text-sm sm:text-base font-mono font-black tracking-wider text-white bg-black/50 px-3.5 py-2.5 rounded-xl border border-slate-800 text-center select-all"
            >
              {gatewayConfig.shebaNumber || 'IR240130100000000057446210'}
            </div>
            <button
              type="button"
              data-testid="copy-sheba-btn"
              onClick={() =>
                handleCopy(gatewayConfig.shebaNumber || 'IR240130100000000057446210', 'شماره شبا')
              }
              className="w-full py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition-all active:scale-95"
            >
              📋 کپی کردن شماره شبا
            </button>
          </div>

          {/* کادر شماره کارت */}
          <div className="p-4 rounded-2xl bg-[#0D1322] border border-amber-400/30 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300">شماره کارت بانکی</span>
              <span className="text-[10px] text-slate-400 font-mono">۱۶ رقمی شتاب</span>
            </div>
            <div
              dir="ltr"
              className="text-sm sm:text-base font-mono font-black tracking-widest text-white bg-black/50 px-3.5 py-2.5 rounded-xl border border-slate-800 text-center select-all"
            >
              {gatewayConfig.cardNumber?.trim()
                ? gatewayConfig.cardNumber
                : 'در حال استفاده از شماره شبا (قابل تنظیم توسط مدیریت)'}
            </div>
            <button
              type="button"
              disabled={!gatewayConfig.cardNumber?.trim()}
              onClick={() => handleCopy(gatewayConfig.cardNumber, 'شماره کارت')}
              className="w-full py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-xs transition-all active:scale-95"
            >
              📋 کپی کردن شماره کارت
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/70 border border-slate-800 rounded-2xl p-3.5">
          💡 {gatewayConfig.paymentInstruction || 'پس از واریز مبلغ، تصویر رسید پرداخت را در فرم زیر بارگذاری کنید. لطفاً رسید پرداخت را در چت پشتیبانی ارسال نفرمایید تا بررسی مالی سریع‌تر انجام شود.'}
        </p>
      </section>

      {/* کارت ۲: فرم ثبت رسید پرداخت کارت‌به‌کارت */}
      <form
        onSubmit={handleSubmit}
        className={`p-5 sm:p-7 rounded-3xl border space-y-6 ${
          isLight
            ? 'bg-white border-slate-200 shadow-sm text-slate-900'
            : 'bg-slate-950/90 border-slate-800 text-slate-100 shadow-xl'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/60 pb-4">
          <div>
            <h3 className="text-base sm:text-lg font-black">ثبت رسید واریز کارت‌به‌کارت</h3>
            <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              تصویر رسید قبل از ارسال به‌صورت خودکار در مرورگر شما فشرده و بهینه می‌شود تا در کمترین زمان بارگذاری گردد.
            </p>
          </div>
          <button
            type="button"
            onClick={onViewPaymentHistory}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
              isLight
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-cyan-300'
            }`}
          >
            📜 تاریخچه پرداخت‌های من
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* انتخاب هدف پرداخت */}
        <div className="space-y-2.5">
          <label className="block text-xs font-black">بابت چه موردی پرداخت انجام می‌دهید؟</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { id: 'coin_topup' as const, label: '🪙 شارژ کیف پول کوین', desc: 'انتخاب بسته آماده یا تعداد دلخواه' },
              { id: 'order_payment' as const, label: '📦 پرداخت هزینه سفارش', desc: 'متصل به یکی از سفارش‌های شما' },
              { id: 'direct_payment' as const, label: '💳 پرداخت مستقیم', desc: 'پیش‌پرداخت یا مبلغ توافقی' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`purpose-${opt.id}`}
                onClick={() => setPurpose(opt.id)}
                className={`p-3.5 rounded-2xl border text-right transition-all ${
                  purpose === opt.id
                    ? 'bg-cyan-500/15 border-cyan-400 text-cyan-300 shadow-[0_0_15px_rgba(0,229,255,0.15)]'
                    : isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <span className="block text-xs font-black">{opt.label}</span>
                <span className="block text-[11px] opacity-75 mt-1">{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* جزئیات انتخابی بر اساس نوع پرداخت */}
        {purpose === 'coin_topup' && (
          <div className="space-y-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-amber-300">انتخاب بسته کوین استودیو:</span>
              <button
                type="button"
                onClick={() => setUseCustomCoins((prev) => !prev)}
                className="text-xs font-bold text-cyan-400 hover:text-cyan-300 underline"
              >
                {useCustomCoins ? 'انتخاب از بسته‌های آماده' : 'ورود تعداد دلخواه کوین'}
              </button>
            </div>

            {useCustomCoins ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">تعداد کوین مورد نظر:</label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={customCoinsInput}
                    onChange={(e) => setCustomCoinsInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 text-sm text-white outline-none font-mono"
                  />
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-amber-400/30 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-400">مبلغ قابل واریز (تاییدشده توسط سرور):</span>
                  <strong className="text-base font-black text-amber-300 mt-0.5">
                    {formatPersianPrice(computedAmountToman)}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {activePackages.map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => setSelectedPackageId(pkg.id)}
                    className={`p-3 rounded-2xl border text-right transition-all ${
                      selectedPackageId === pkg.id
                        ? 'bg-[#07090E] border-amber-400 text-white shadow-[0_0_15px_rgba(250,204,21,0.2)]'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="block text-xs font-black text-amber-300">
                      {toPersianDigits(pkg.coins)} {coinSystem.coinName || 'کوین'}
                    </span>
                    <span className="block text-[11px] text-slate-400 mt-0.5 truncate">{pkg.title}</span>
                    <span className="block text-xs font-bold text-white mt-2">
                      {formatPersianPrice(pkg.priceToman)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {purpose === 'order_payment' && (
          <div className="space-y-3 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            {orders.length === 0 ? (
              <p className="text-xs text-amber-300">
                شما هنوز سفارشی ثبت نکرده‌اید. می‌توانید نوع پرداخت را روی «شارژ کیف پول کوین» یا «پرداخت مستقیم» قرار دهید.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">انتخاب سفارش:</label>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs sm:text-sm text-white outline-none"
                  >
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        STD-{ord.trackingCode} — {ord.serviceTitle} ({formatPersianPrice(ord.calculatedPrice)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    مبلغ واریزی (تومان — کل یا پیش‌پرداخت ۵۰٪):
                  </label>
                  <input
                    type="number"
                    min={10000}
                    step={10000}
                    value={orderAmountInput}
                    onChange={(e) => setOrderAmountInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 text-sm text-white font-mono outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {purpose === 'direct_payment' && (
          <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800 space-y-2">
            <label className="block text-xs font-bold text-slate-300">
              مبلغ واریزی (به تومان):
            </label>
            <input
              type="number"
              min={10000}
              step={10000}
              required
              data-testid="direct-amount-input"
              value={directAmountInput}
              onChange={(e) => setDirectAmountInput(e.target.value)}
              className="w-full sm:max-w-sm px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-cyan-400 text-sm text-white font-mono outline-none"
            />
            <span className="block text-xs font-bold text-amber-300">
              معادل: {formatPersianPrice(computedAmountToman)}
            </span>
          </div>
        )}

        {/* اطلاعات تکمیلی رسید (اختیاری) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">
              ۴ رقم آخر کارت مبدأ <span className="opacity-60 font-normal">(اختیاری)</span>
            </label>
            <input
              type="text"
              dir="ltr"
              maxLength={4}
              placeholder="مثال: 4821"
              value={cardLast4}
              onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none text-center ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900'
                  : 'bg-slate-900 border-slate-700 text-white focus:border-cyan-400'
              }`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              شماره پیگیری / مرجع بانکی <span className="opacity-60 font-normal">(اختیاری)</span>
            </label>
            <input
              type="text"
              dir="ltr"
              maxLength={40}
              placeholder="مثال: 94820144"
              value={referenceCode}
              onChange={(e) => setReferenceCode(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono outline-none ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900'
                  : 'bg-slate-900 border-slate-700 text-white focus:border-cyan-400'
              }`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              توضیح کوتاه <span className="opacity-60 font-normal">(اختیاری)</span>
            </label>
            <input
              type="text"
              maxLength={200}
              placeholder="مثال: واریز از همراه بانک ملت"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900'
                  : 'bg-slate-900 border-slate-700 text-white focus:border-cyan-400'
              }`}
            />
          </div>
        </div>

        {/* آپلودر اختصاصی تصویر رسید (Drag & Drop + فشرده‌سازی خودکار + پیش‌نمایش زنده) */}
        <div className="space-y-2">
          <label className="block text-xs font-black">
            بارگذاری تصویر رسید پرداخت <span className="text-rose-400">* (الزامی)</span>
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            data-testid="receipt-file-input"
            onChange={handleFileChange}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isCompressing && fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-5 sm:p-7 text-center transition-all ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/10'
                : receiptPreview
                ? 'border-emerald-500/60 bg-emerald-950/20'
                : isLight
                ? 'border-slate-300 bg-slate-50 hover:border-cyan-500'
                : 'border-slate-700 bg-slate-900/60 hover:border-cyan-500/60'
            }`}
          >
            {isCompressing ? (
              <div className="py-6 flex flex-col items-center gap-2.5">
                <span className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
                <span className="text-xs font-bold text-cyan-300">
                  در حال بهینه‌سازی و فشرده‌سازی هوشمند تصویر رسید...
                </span>
              </div>
            ) : receiptPreview ? (
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <img
                  src={receiptPreview.dataUrl}
                  alt="پیش‌نمایش رسید پرداخت"
                  className="max-h-44 rounded-xl border border-slate-700 object-contain shadow-lg"
                />
                <div className="text-right space-y-2">
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-black">
                    ✓ تصویر رسید آماده ارسال است
                  </span>
                  <p className="text-xs font-bold truncate max-w-[240px]">{receiptPreview.fileName}</p>
                  <p className="text-[11px] text-slate-400">
                    حجم بهینه‌شده: <strong className="text-cyan-300">{formatFileSizeFa(receiptPreview.compressedSize)}</strong>{' '}
                    (حجم اولیه: {formatFileSizeFa(receiptPreview.originalSize)})
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReceiptPreview(null);
                    }}
                    className="px-3 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-bold"
                  >
                    حذف و انتخاب تصویر دیگر
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-4 space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center mx-auto">
                  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <p className="text-xs sm:text-sm font-black">
                  تصویر رسید واریزی را اینجا بکشید و رها کنید یا کلیک نمایید
                </p>
                <p className="text-[11px] text-slate-400">
                  فرمت‌های مجاز: JPG، PNG، WebP — فشرده‌سازی خودکار زیر ۴۰۰ کیلوبایت (حداکثر ۲ مگابایت)
                </p>
              </div>
            )}
          </div>
        </div>

        {/* نوار پیشرفت آپلود */}
        {uploadProgress > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-cyan-300 font-bold">
              <span>در حال بارگذاری امن رسید و ثبت درخواست...</span>
              <span>{toPersianDigits(uploadProgress)}٪</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* فوتر جمع‌بندی و دکمه ارسال */}
        <div className="pt-3 border-t border-slate-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] text-slate-400 block">مبلغ نهایی ثبت‌شده در این رسید:</span>
            <strong className="text-lg font-black text-amber-400">
              {formatPersianPrice(computedAmountToman)}
            </strong>
          </div>

          <button
            type="submit"
            data-testid="submit-card-to-card-btn"
            disabled={isSubmitting || isCompressing || !receiptPreview}
            className="w-full sm:w-auto px-7 py-3 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 hover:from-amber-300 hover:to-yellow-200 disabled:opacity-45 text-slate-950 font-black text-xs sm:text-sm shadow-[0_0_20px_rgba(250,204,21,0.3)] transition-all active:scale-95"
          >
            {isSubmitting ? 'در حال ارسال رسید...' : '✓ ثبت و ارسال رسید کارت‌به‌کارت'}
          </button>
        </div>
      </form>
    </div>
  );
};
