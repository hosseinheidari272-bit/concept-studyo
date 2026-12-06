import React, { useState, useEffect } from 'react';
import { PaymentRequestItem } from '../types';
import { formatPersianPrice, toPersianDigits } from '../utils/persianDate';
import { apiFetch as fetch } from '../utils/offlineApiBridge';
import { ProxyImage } from './ProxyImage';
import { useTheme } from '../context/ThemeContext';

interface PaymentHistoryViewProps {
  token: string | null;
  onGoToCardToCard: () => void;
}

const PURPOSE_LABELS: Record<PaymentRequestItem['purpose'], string> = {
  coin_topup: 'شارژ کیف پول کوین',
  order_payment: 'پرداخت هزینه سفارش',
  direct_payment: 'پرداخت مستقیم',
};

export const PaymentHistoryView: React.FC<PaymentHistoryViewProps> = ({
  token,
  onGoToCardToCard,
}) => {
  const { isLight } = useTheme();
  const [payments, setPayments] = useState<PaymentRequestItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedReceiptPayment, setSelectedReceiptPayment] = useState<PaymentRequestItem | null>(null);

  const loadHistory = async () => {
    if (!token) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/payments/history', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setPayments(Array.isArray(data.payments) ? data.payments : []);
      } else {
        setErrorMsg(data.error || 'خطا در دریافت تاریخچه پرداخت‌ها');
      }
    } catch {
      setErrorMsg('خطا در برقراری ارتباط با سرور');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [token]);

  const renderStatusBadge = (status: PaymentRequestItem['status']) => {
    switch (status) {
      case 'approved':
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/35">
            ✓ تایید شده
          </span>
        );
      case 'rejected':
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-500/15 text-rose-400 border border-rose-500/35">
            ✕ رد شده
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-500/15 text-amber-300 border border-amber-500/35">
            ⏳ در انتظار تایید
          </span>
        );
    }
  };

  return (
    <div className="space-y-5" data-testid="payment-history-view">
      {/* هدر تاریخچه پرداخت‌ها */}
      <div
        className={`p-5 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isLight
            ? 'bg-white border-slate-200 shadow-sm text-slate-900'
            : 'bg-slate-900/80 border-slate-800 text-slate-100'
        }`}
      >
        <div>
          <h2 className="text-base sm:text-lg font-black flex items-center gap-2">
            <span>📜</span>
            <span>تاریخچه پرداخت‌ها و رسیدهای بانکی</span>
          </h2>
          <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            لیست کامل واریزی‌های کارت‌به‌کارت شما همراه با وضعیت بررسی مدیریت. تصویر رسیدها تنها هنگام کلیک روی «مشاهده رسید» بارگذاری می‌شود.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadHistory}
            disabled={isLoading}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
              isLight
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
                : 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            {isLoading ? 'در حال بروزرسانی...' : '↻ بروزرسانی لیست'}
          </button>
          <button
            type="button"
            onClick={onGoToCardToCard}
            className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-sm transition-all"
          >
            + ثبت پرداخت کارت‌به‌کارت
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold">
          ⚠️ {errorMsg}
        </div>
      )}

      {/* لیست پرداخت‌ها */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : payments.length === 0 ? (
        <div
          className={`p-10 rounded-3xl border text-center space-y-3 ${
            isLight
              ? 'bg-white border-slate-200 text-slate-700'
              : 'bg-slate-950/80 border-slate-800 text-slate-300'
          }`}
        >
          <div className="text-3xl">💳</div>
          <h3 className="text-sm font-black">هنوز پرداخت کارت‌به‌کارتی ثبت نکرده‌اید</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            پس از انجام واریز از صفحه اختصاصی کارت‌به‌کارت، وضعیت تایید و رسید شما در این بخش قابل مشاهده خواهد بود.
          </p>
          <button
            type="button"
            onClick={onGoToCardToCard}
            className="mt-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition-all"
          >
            ورود به صفحه پرداخت کارت‌به‌کارت
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {payments.map((pay) => {
            const jalaliDate = new Date(pay.createdAt).toLocaleDateString('fa-IR', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            });
            const jalaliTime = new Date(pay.createdAt).toLocaleTimeString('fa-IR', {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <article
                key={pay.id}
                data-testid={`payment-history-item-${pay.trackingCode}`}
                className={`p-4 sm:p-5 rounded-2xl border transition-all ${
                  isLight
                    ? 'bg-white border-slate-200 hover:border-cyan-400/60 text-slate-900'
                    : 'bg-[#090D16] border-slate-800 hover:border-cyan-500/40 text-slate-100'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        dir="ltr"
                        className="px-2.5 py-0.5 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 font-mono text-xs font-black"
                      >
                        {pay.trackingCode}
                      </span>
                      {renderStatusBadge(pay.status)}
                      <span className="text-xs font-bold text-amber-400">
                        {PURPOSE_LABELS[pay.purpose]}
                        {pay.coinsRequested ? ` (${toPersianDigits(pay.coinsRequested)} کوین)` : ''}
                        {pay.orderTrackingCode ? ` (سفارش STD-${toPersianDigits(pay.orderTrackingCode)})` : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span>
                        📅 {jalaliDate} — ساعت {jalaliTime}
                      </span>
                      {pay.cardLast4 && (
                        <span>
                          💳 ۴ رقم آخر کارت: <strong className="font-mono text-slate-200">{toPersianDigits(pay.cardLast4)}</strong>
                        </span>
                      )}
                      {pay.referenceCode && (
                        <span>
                          🔖 کد پیگیری بانک: <strong className="font-mono text-slate-200">{pay.referenceCode}</strong>
                        </span>
                      )}
                    </div>

                    {pay.note && (
                      <p className="text-xs text-slate-400">یادداشت شما: {pay.note}</p>
                    )}

                    {pay.adminNote && (
                      <div
                        className={`mt-2 p-2.5 rounded-xl text-xs font-bold border ${
                          pay.status === 'approved'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                        }`}
                      >
                        پاسخ مدیریت: {pay.adminNote}
                      </div>
                    )}
                  </div>

                  <div className="flex sm:flex-row md:flex-col items-center md:items-end justify-between gap-3 shrink-0 border-t md:border-t-0 border-slate-800/70 pt-3 md:pt-0">
                    <div className="text-right md:text-left">
                      <span className="text-[10px] text-slate-400 block">مبلغ پرداختی</span>
                      <strong className="text-base font-black text-amber-400">
                        {formatPersianPrice(pay.amountToman)}
                      </strong>
                    </div>

                    <button
                      type="button"
                      data-testid={`view-receipt-btn-${pay.trackingCode}`}
                      onClick={() => setSelectedReceiptPayment(pay)}
                      className="px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-black transition-all flex items-center gap-1.5"
                    >
                      <span>🖼️</span>
                      <span>مشاهده رسید</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* مدال/لایت‌باکس مشاهده رسید — فقط هنگام کلیک روی «مشاهده رسید» تصویر را از /api/media/:fileId بارگذاری می‌کند */}
      {selectedReceiptPayment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="مشاهده تصویر رسید پرداخت"
          data-testid="receipt-lightbox-modal"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md p-4 flex items-center justify-center"
          onClick={() => setSelectedReceiptPayment(null)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl bg-[#090D16] border border-cyan-500/35 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-black text-white">
                  رسید پرداخت {selectedReceiptPayment.trackingCode}
                </h3>
                <p className="text-xs text-slate-400">
                  {PURPOSE_LABELS[selectedReceiptPayment.purpose]} — {formatPersianPrice(selectedReceiptPayment.amountToman)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceiptPayment(null)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center"
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6 max-h-[72vh] overflow-y-auto flex flex-col items-center gap-3">
              <ProxyImage
                src={selectedReceiptPayment.receiptUrl}
                alt={`رسید پرداخت ${selectedReceiptPayment.trackingCode}`}
                containerClassName="w-full rounded-2xl bg-black/50 border border-slate-800"
                className="max-h-[58vh] w-full object-contain mx-auto"
                eager={true}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
