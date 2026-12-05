import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installOfflineApiBridge } from './utils/offlineApiBridge';

import { ErrorBoundary } from './components/ErrorBoundary';

// فعال‌سازی موتور هیبریدی و آفلاین جهت کارکرد ۱۰۰٪ روی GitHub Pages، Netlify، هاست‌های ایرانی و اینترنت ملی
installOfflineApiBridge();

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    try {
      const key = 'cs_chunk_retry_reloaded_at';
      const last = Number(sessionStorage.getItem(key) || '0');
      const now = Date.now();
      if (!last || now - last > 15000) {
        sessionStorage.setItem(key, String(now));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

const rootElement = document.getElementById('root');
if (rootElement) {
  (window as any).__CONCEPT_STUDIO_MOUNTED__ = true;
  createRoot(rootElement).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );

  // محو سریع و نرم لودر اولیه و نمایش فوری بدنه اصلی سایت
  let revealed = false;
  const revealAppSmoothly = () => {
    if (revealed) return;
    revealed = true;
    rootElement.classList.add('cs-app-ready');
    const loader = document.getElementById('cs-initial-loader');
    if (loader) {
      loader.style.pointerEvents = 'none';
      loader.classList.add('cs-loader-fadeout');
      setTimeout(() => {
        if (loader.parentNode) {
          loader.parentNode.removeChild(loader);
        }
      }, 190);
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(revealAppSmoothly);
  }
  setTimeout(revealAppSmoothly, 16);
}

// ثبت سرویس‌ورکر برای کش آفلاین کامل فونت‌ها، استایل‌ها و هسته برنامه
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // در محیط‌هایی که سرویس‌ورکر محدود است بدون خطا ادامه می‌دهد
    });
  });
}
