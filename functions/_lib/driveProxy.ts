/**
 * Anti-Filter Google Drive Media Proxy Helper (via Google Apps Script)
 * Runs purely inside Cloudflare Pages Functions (Workers Runtime).
 * NEVER exposes drive.google.com or script.google.com URLs to the frontend!
 */

import type { PagesEnv } from './types.ts';

export const DRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function isValidDriveFileId(fileId: string): boolean {
  return DRIVE_FILE_ID_REGEX.test(fileId);
}

/**
 * Pure Web Standard Base64 -> Uint8Array decoder (no Node Buffer)
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binaryStr = atob(clean);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

/**
 * Pure Web Standard Uint8Array -> Base64 encoder (chunked to avoid call stack overflow)
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Access Cloudflare Workers Edge Cache (caches.default) cleanly without DOM type clashes
 */
export function getCloudflareEdgeCache(): Cache | null {
  try {
    const cacheStorage = caches as unknown as { default?: Cache };
    return cacheStorage && cacheStorage.default ? cacheStorage.default : null;
  } catch {
    return null;
  }
}

export interface GasUploadResult {
  fileId: string;
  fileName: string;
  mimeType: string;
  size: number;
  folder?: string;
}

/**
 * Upload a file (raw Base64 without data: prefix) to Google Drive via Google Apps Script
 */
export async function uploadToGasDrive(
  env: PagesEnv,
  params: {
    category: 'receipt' | 'chat';
    fileName: string;
    mimeType: string;
    base64: string;
  }
): Promise<GasUploadResult> {
  const gasUrl = (env.GAS_DRIVE_URL || '').trim();
  const gasSecret = (env.GAS_DRIVE_SECRET || '').trim();

  if (!gasUrl || !gasSecret) {
    throw new Error('سرویس ذخیره‌سازی ابری (GAS_DRIVE_URL / GAS_DRIVE_SECRET) پیکربندی نشده است.');
  }

  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    redirect: 'follow',
    body: JSON.stringify({
      secret: gasSecret,
      action: 'upload',
      category: params.category,
      fileName: params.fileName,
      mimeType: params.mimeType,
      base64: params.base64,
    }),
  });

  if (!res.ok) {
    throw new Error(`خطا در ارتباط با سرویس ذخیره‌سازی ابری (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    fileId?: string;
    fileName?: string;
    mimeType?: string;
    size?: number;
    folder?: string;
  };

  if (!data || !data.ok || !data.fileId) {
    throw new Error(data?.error || 'آپلود فایل در فضای ابری با خطا مواجه شد.');
  }

  return {
    fileId: data.fileId,
    fileName: data.fileName || params.fileName,
    mimeType: data.mimeType || params.mimeType,
    size: Number(data.size || 0),
    folder: data.folder,
  };
}

export interface GasFetchResult {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  size: number;
}

/**
 * Fetch a file by Google Drive fileId via Google Apps Script (follows Google 302 redirects)
 */
export async function fetchFromGasDrive(
  env: PagesEnv,
  fileId: string
): Promise<GasFetchResult> {
  if (!isValidDriveFileId(fileId)) {
    throw new Error('شناسه فایل نامعتبر است.');
  }

  const gasUrl = (env.GAS_DRIVE_URL || '').trim();
  const gasSecret = (env.GAS_DRIVE_SECRET || '').trim();

  if (!gasUrl || !gasSecret) {
    throw new Error('سرویس ذخیره‌سازی ابری پیکربندی نشده است.');
  }

  const target = new URL(gasUrl);
  target.searchParams.set('secret', gasSecret);
  target.searchParams.set('fileId', fileId);

  const res = await fetch(target.toString(), {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(`خطا در دریافت فایل از فضای ابری (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    fileName?: string;
    mimeType?: string;
    size?: number;
    base64?: string;
  };

  if (!data || !data.ok || !data.base64) {
    throw new Error(data?.error || 'فایل مورد نظر یافت نشد.');
  }

  const bytes = base64ToUint8Array(data.base64);
  return {
    bytes,
    fileName: data.fileName || 'file',
    mimeType: data.mimeType || 'application/octet-stream',
    size: bytes.byteLength,
  };
}

/**
 * Sanitize filename for Content-Disposition header
 */
export function safeDispositionFileName(fileName: string): string {
  const cleaned = String(fileName || 'download')
    .replace(/[\r\n"\\]/g, '_')
    .trim();
  return cleaned || 'download';
}
