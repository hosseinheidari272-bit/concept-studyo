import React, { ComponentType, lazy } from 'react';

const RELOAD_STORAGE_KEY = 'cs_chunk_retry_reloaded_at';

/**
 * بارگذاری تنبل مقاوم در برابر خطای موقت شبکه یا تغییر هش فایل‌ها پس از به‌روزرسانی سرور
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      // تلاش مجدد کوتاه‌مدت در صورت قطعی لحظه‌ای یا تغییر شبکه
      try {
        await new Promise((resolve) => setTimeout(resolve, 250));
        return await importer();
      } catch (retryError) {
        if (typeof window !== 'undefined') {
          try {
            const lastReload = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
            const now = Date.now();
            if (!lastReload || now - lastReload > 15000) {
              sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
              window.location.reload();
              return await new Promise<{ default: T }>(() => {
                // منتظر ریلود صفحه می‌ماند
              });
            }
          } catch {
            // ignore storage errors
          }
        }
        throw retryError ?? firstError;
      }
    }
  });
}
