/**
 * Client-Side Browser Image Compression & Upload Validation Utilities
 * Resizes images to max 1400px (preserving aspect ratio), converts to WebP
 * (fallback JPEG) at quality 0.78, stepping down gently to target <= 400KB.
 */

export const MAX_IMAGE_DIMENSION = 1400;
export const TARGET_COMPRESSED_IMAGE_BYTES = 400 * 1024; // 400 KB target
export const MAX_COMPRESSED_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB hard cap after compression
export const MAX_NON_IMAGE_FILE_BYTES = 4.5 * 1024 * 1024; // 4.5 MB safe serverless limit

export interface ResizedDimensions {
  width: number;
  height: number;
  wasResized: boolean;
}

/**
 * Pure helper: Compute aspect-ratio-preserving dimensions within maxDimension
 */
export function computeResizedDimensions(
  originalWidth: number,
  originalHeight: number,
  maxDimension = MAX_IMAGE_DIMENSION
): ResizedDimensions {
  const safeW = Math.max(1, Math.round(originalWidth));
  const safeH = Math.max(1, Math.round(originalHeight));
  const safeMax = Math.max(64, Math.round(maxDimension));

  if (safeW <= safeMax && safeH <= safeMax) {
    return { width: safeW, height: safeH, wasResized: false };
  }

  const ratio = safeW >= safeH ? safeMax / safeW : safeMax / safeH;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
    wasResized: true,
  };
}

/**
 * Pure helper: Validate upload size with clear Persian error messages
 */
export function validateUploadFileSize(
  bytes: number,
  isImage: boolean
): { valid: boolean; error?: string } {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { valid: false, error: 'فایل انتخاب‌شده خالی یا نامعتبر است.' };
  }
  if (isImage && bytes > MAX_COMPRESSED_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'حجم تصویر حتی پس از فشرده‌سازی بیشتر از ۲ مگابایت است. لطفاً تصویر سبک‌تری انتخاب کنید.',
    };
  }
  if (!isImage && bytes > MAX_NON_IMAGE_FILE_BYTES) {
    return {
      valid: false,
      error: 'حداکثر حجم مجاز برای فایل‌های غیرتصویری در چت ۴.۵ مگابایت است.',
    };
  }
  return { valid: true };
}

/**
 * Pure helper: Convert filename extension to match compressed output MIME
 */
export function renameCompressedFile(originalName: string, outputMime: string): string {
  const ext = outputMime === 'image/webp' ? 'webp' : 'jpg';
  const base = String(originalName || 'image').replace(/\.[^.]+$/, '');
  return `${base || 'image'}.${ext}`;
}

export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  fileName: string;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نیست.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Compress any browser File image via HTML5 <canvas> before uploading to /api/media/upload.
 * - Preserves aspect ratio with longest side <= 1400px
 * - Prefers WebP (auto-falls back to JPEG if browser lacks WebP encode support)
 * - Starts at quality 0.78 and steps down gracefully to target <= 400KB
 */
export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('لطفاً یک فایل تصویری معتبر (JPG, PNG, WebP) انتخاب کنید.');
  }

  // Keep animated GIFs as-is if small enough, otherwise still validate limit
  if (file.type === 'image/gif' && file.size <= MAX_COMPRESSED_IMAGE_BYTES) {
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      dataUrl,
      mimeType: 'image/gif',
      fileName: file.name,
      originalSize: file.size,
      compressedSize: file.size,
      width: 0,
      height: 0,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const { width, height } = computeResizedDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      MAX_IMAGE_DIMENSION
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('مرورگر قادر به پردازش تصویر نیست.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    // Detect WebP encoding support cleanly
    let targetMime = 'image/webp';
    const probe = await canvasToBlob(canvas, 'image/webp', 0.78);
    if (!probe || probe.type !== 'image/webp') {
      targetMime = 'image/jpeg';
    }

    const qualitySteps = [0.78, 0.68, 0.58, 0.48, 0.38];
    let bestBlob: Blob | null = targetMime === 'image/webp' ? probe : null;

    for (const q of qualitySteps) {
      if (bestBlob && bestBlob.size <= TARGET_COMPRESSED_IMAGE_BYTES) {
        break;
      }
      const attempt = await canvasToBlob(canvas, targetMime, q);
      if (attempt) {
        bestBlob = attempt;
        if (attempt.size <= TARGET_COMPRESSED_IMAGE_BYTES) {
          break;
        }
      }
    }

    if (!bestBlob) {
      // Ultimate fallback to original file if canvas export failed
      const fallbackCheck = validateUploadFileSize(file.size, true);
      if (!fallbackCheck.valid) {
        throw new Error(fallbackCheck.error);
      }
      const fallbackUrl = await readBlobAsDataUrl(file);
      return {
        dataUrl: fallbackUrl,
        mimeType: file.type || 'image/jpeg',
        fileName: file.name,
        originalSize: file.size,
        compressedSize: file.size,
        width,
        height,
      };
    }

    const sizeCheck = validateUploadFileSize(bestBlob.size, true);
    if (!sizeCheck.valid) {
      throw new Error(sizeCheck.error);
    }

    const dataUrl = await readBlobAsDataUrl(bestBlob);
    return {
      dataUrl,
      mimeType: targetMime,
      fileName: renameCompressedFile(file.name, targetMime),
      originalSize: file.size,
      compressedSize: bestBlob.size,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
