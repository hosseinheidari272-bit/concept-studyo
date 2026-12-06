import React, { useState, useEffect } from 'react';

interface ProxyImageProps {
  src: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  onClick?: () => void;
  eager?: boolean;
}

/**
 * Anti-filter Lazy Proxy Image component for `/api/media/:fileId` assets.
 * Features:
 * - Native lazy-loading (`loading="lazy"`)
 * - Smooth skeleton/spinner while loading through Cloudflare Media Proxy
 * - Graceful error state with one-click «تلاش مجدد» retry button
 */
export const ProxyImage: React.FC<ProxyImageProps> = ({
  src,
  alt,
  className = 'w-full h-auto object-contain',
  containerClassName = '',
  onClick,
  eager = false,
}) => {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    setStatus('loading');
    setRetryCount(0);
  }, [src]);

  const effectiveSrc =
    retryCount > 0
      ? `${src}${src.includes('?') ? '&' : '?'}retry=${retryCount}`
      : src;

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setStatus('loading');
    setRetryCount((prev) => prev + 1);
  };

  return (
    <div className={`relative overflow-hidden ${containerClassName}`}>
      {status === 'loading' && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/80 backdrop-blur-xs min-h-[120px] z-10"
        >
          <span className="w-7 h-7 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
          <span className="text-[11px] font-bold text-slate-300">در حال بارگذاری تصویر...</span>
        </div>
      )}

      {status === 'error' ? (
        <div className="min-h-[140px] w-full flex flex-col items-center justify-center gap-2.5 p-4 bg-slate-950/90 border border-rose-500/30 rounded-xl text-center">
          <span className="text-rose-400 text-xs font-bold">
            خطا در بارگذاری تصویر از سرور رسانه
          </span>
          <button
            type="button"
            onClick={handleRetry}
            className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-black transition-colors"
          >
            ↻ تلاش مجدد
          </button>
        </div>
      ) : (
        <img
          src={effectiveSrc}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onClick={onClick}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('error')}
          className={`${className} transition-opacity duration-300 ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0 min-h-[120px]'
          }`}
        />
      )}
    </div>
  );
};
