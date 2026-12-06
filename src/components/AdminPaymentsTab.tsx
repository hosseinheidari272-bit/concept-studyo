import React, { useState, useEffect, useCallback } from 'react';
import { PaymentRequestItem, PaymentRequestStatus } from '../types';
import { formatPersianPrice, toPersianDigits, formatJalaliDateTime } from '../utils/persianDate';
import { apiFetch as fetch } from '../utils/offlineApiBridge';
import { ProxyImage } from './ProxyImage';

interface AdminPaymentsTabProps {
  token: string | null;
  onPaymentResolved?: () => void;
  onNotify?: (type: 'success' | 'error', text: string) => void;
  onPendingCountChange?: (count: number) => void;
}

const PURPOSE_LABELS: Record<string, string> = {
  coin_topup: 'شارژ کیف پول کوین',
  order_payment: 'پرداخت هزینه سفارش',
  direct_payment: 'پرداخت مستقیم',
};

const STATUS_BADGE: Record<
  PaymentRequestStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'در انتظار تایید',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  },
  approved: {
    label: 'تایید شده ✓',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  rejected: {
    label: 'رد شده ✕',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  },
};

export const AdminPaymentsTab: React.FC<AdminPaymentsTabProps> = ({
  token,
  onPaymentResolved,
  onNotify,
  onPendingCountChange,
}) => {
  const [payments, setPayments] = useState<PaymentRequestItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentRequestStatus>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [receiptModalItem, setReceiptModalItem] = useState<PaymentRequestItem | null>(null);

  const loadPayments = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/payments', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'خطا در دریافت لیست پرداخت‌های کارت‌به‌کارت');
      } else {
        const list: PaymentRequestItem[] = Array.isArray(data.payments) ? data.payments : [];
        setPayments(list);
        if (onPendingCountChange) {
          onPendingCountChange(list.filter((p) => p.status === 'pending').length);
        }
      }
    } catch {
      setError('خطا در برقراری ارتباط با سرور برای دریافت پرداخت‌ها');
    } finally {
      setLoading(false);
    }
  }, [token, onPendingCountChange]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const handleResolve = async (item: PaymentRequestItem, action: 'approve' | 'reject') => {
    if (!token || resolvingId) return;
    setResolvingId(item.id);
    setError('');
    try {
      const note = (adminNotes[item.id] || '').trim();
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(item.id)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, adminNote: note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'خطا در تعیین وضعیت پرداخت';
        setError(msg);
        onNotify?.('error', msg);
      } else {
        onNotify?.(
          'success',
          data.message || (action === 'approve' ? 'پرداخت با موفقیت تایید شد.' : 'درخواست پرداخت رد شد.')
        );
        await loadPayments();
        onPaymentResolved?.();
      }
    } catch {
      const msg = 'خطا در ارتباط با سرور هنگام بررسی پرداخت';
      setError(msg);
      onNotify?.('error', msg);
    } finally {
      setResolvingId(null);
    }
  };

  const counts = {
    all: payments.length,
    pending: payments.filter((p) => p.status === 'pending').length,
    approved: payments.filter((p) => p.status === 'approved').length,
    rejected: payments.filter((p) => p.status === 'rejected').length,
  };

  const filtered =
    statusFilter === 'all' ? payments : payments.filter((p) => p.status === statusFilter);

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-3xl bg-[#0B101E] border border-cyan-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
            <span>💳</span>
            <span>تایید و مدیریت پرداخت‌های کارت‌به‌کارت</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            تصاویر رسید صرفاً هنگام کلیک روی «مشاهده رسید» از طریق پروکسی امن بارگذاری می‌شوند. با تایید درخواست، موجودی کوین یا وضعیت پرداخت سفارش به‌صورت خودکار به‌روزرسانی می‌شود.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'همه' },
              { id: 'pending', label: 'در انتظار تایید' },
              { id: 'approved', label: 'تایید شده' },
              { id: 'rejected', label: 'رد شده' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black border transition-all ${
                statusFilter === f.id
                  ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                  : 'bg-slate-900/90 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              {f.label} ({toPersianDigits(counts[f.id])})
            </button>
          ))}

          <button
            type="button"
            onClick={loadPayments}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-xs font-bold transition-colors"
          >
            🔄 بروزرسانی
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-10 rounded-3xl bg-[#0B101E] border border-slate-800 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
          <span className="w-7 h-7 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
          <span>در حال بارگذاری لیست پرداخت‌های کارت‌به‌کارت...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 rounded-3xl bg-[#0B101E] border border-slate-800 text-center space-y-2">
          <span className="text-3xl block">🧾</span>
          <p className="text-sm font-black text-white">هیچ درخواست پرداختی در این دسته یافت نشد</p>
          <p className="text-xs text-slate-400">
            زمانی که کاربران رسید واریز کارت‌به‌کارت را ارسال کنند، در این بخش نمایش داده می‌شود.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const badge = STATUS_BADGE[item.status] || STATUS_BADGE.pending;
            const isBusy = resolvingId === item.id;
            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 rounded-3xl bg-[#0B101E] border border-slate-800 hover:border-slate-700 transition-colors space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xs font-black text-cyan-300" dir="ltr">
                        {item.trackingCode}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${badge.className}`}>
                        {badge.label}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        {PURPOSE_LABELS[item.purpose] || item.purpose}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-white">
                      {item.userFullName || 'کاربر'}
                      {item.username && (
                        <span className="text-slate-400 font-mono text-xs mr-1.5">(@{item.username})</span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      زمان ثبت: {formatJalaliDateTime(item.createdAt)}
                      {item.coinsRequested ? ` • تعداد کوین: ${toPersianDigits(item.coinsRequested)} کوین` : ''}
                      {item.orderTrackingCode
                        ? ` • سفارش مرتبط: STD-${toPersianDigits(item.orderTrackingCode)}`
                        : item.orderId
                        ? ` • سفارش مرتبط: ${item.orderId}`
                        : ''}
                    </p>
                  </div>

                  <div className="text-left flex flex-col items-end gap-2">
                    <div className="text-base sm:text-lg font-black text-amber-300">
                      {formatPersianPrice(item.amountToman)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setReceiptModalItem(item)}
                      className="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-black transition-all flex items-center gap-1.5"
                    >
                      <span>🖼️</span>
                      <span>مشاهده رسید</span>
                    </button>
                  </div>
                </div>

                {(item.cardLast4 || item.referenceCode || item.note) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-950/70 border border-slate-800/80 text-xs">
                    {item.cardLast4 && (
                      <div>
                        <span className="text-slate-400 block text-[10px]">۴ رقم آخر کارت:</span>
                        <span className="font-mono font-bold text-slate-100">{toPersianDigits(item.cardLast4)}</span>
                      </div>
                    )}
                    {item.referenceCode && (
                      <div>
                        <span className="text-slate-400 block text-[10px]">شماره پیگیری بانکی:</span>
                        <span className="font-mono font-bold text-slate-100">{item.referenceCode}</span>
                      </div>
                    )}
                    {item.note && (
                      <div className="sm:col-span-3">
                        <span className="text-slate-400 block text-[10px]">توضیح کاربر:</span>
                        <span className="text-slate-200">{item.note}</span>
                      </div>
                    )}
                  </div>
                )}

                {item.status === 'pending' ? (
                  <div className="pt-2 border-t border-slate-800/80 flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
                    <input
                      type="text"
                      value={adminNotes[item.id] || ''}
                      onChange={(e) =>
                        setAdminNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="یادداشت مدیریت برای کاربر (اختیاری، مثلاً شماره تایید یا علت رد)..."
                      className="flex-1 px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(item, 'approve')}
                        className="flex-1 md:flex-none px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition-all disabled:opacity-50"
                      >
                        {isBusy ? 'در حال ثبت...' : '✓ تایید پرداخت'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(item, 'reject')}
                        className="flex-1 md:flex-none px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/50 text-rose-200 font-black text-xs transition-all disabled:opacity-50"
                      >
                        ✕ رد درخواست
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>
                      {item.adminNote ? (
                        <>
                          <strong className="text-slate-300">یادداشت مدیریت:</strong> {item.adminNote}
                        </>
                      ) : (
                        'بدون یادداشت مدیریت'
                      )}
                    </span>
                    {item.resolvedAt && (
                      <span>زمان بررسی: {formatJalaliDateTime(item.resolvedAt)}</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* مودال نمایش تنبل (Lazy-load) تصویر رسید از طریق /api/media/:fileId */}
      {receiptModalItem && (
        <div
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm p-4 flex items-center justify-center"
          onClick={() => setReceiptModalItem(null)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl bg-[#0B101E] border border-cyan-500/40 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-white">
                  رسید واریز — {receiptModalItem.trackingCode}
                </h4>
                <p className="text-[11px] text-slate-400">
                  {receiptModalItem.userFullName} • {formatPersianPrice(receiptModalItem.amountToman)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModalItem(null)}
                className="w-8 h-8 rounded-full bg-slate-900 border border-slate-700 hover:border-cyan-400 text-slate-300 hover:text-white flex items-center justify-center"
                aria-label="بستن رسید"
              >
                ✕
              </button>
            </div>
            <div className="p-4 bg-slate-950/90 flex items-center justify-center max-h-[72vh] overflow-auto">
              <ProxyImage
                src={receiptModalItem.receiptUrl}
                alt={`رسید ${receiptModalItem.trackingCode}`}
                className="max-h-[65vh] w-auto object-contain rounded-xl"
                containerClassName="w-full min-h-[240px] flex items-center justify-center rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
