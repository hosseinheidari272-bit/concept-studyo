/**
 * ============================================================================
 * CONCEPT STUDIO — Cloudflare Pages Functions Catch-All API Router
 * Route: /api/* (functions/api/[[route]].ts)
 * Runtime: Pure Cloudflare Workers Web Standard Runtime (NO Express, NO Node fs/path/crypto)
 * Database: Supabase PostgreSQL via PostgREST REST API
 * Media Storage: Google Drive via private Google Apps Script Proxy + Edge Cache
 * ============================================================================
 */

import type {
  PagesContext,
  PagesEnv,
  DbUserRow,
  DbSessionRow,
  DbServiceRow,
  DbOrderRow,
  DbCoinTxRow,
  DbPaymentRequestRow,
  DbChatThreadRow,
  DbChatMessageRow,
  DbTestimonialRow,
  DbLoginAttemptRow,
} from '../_lib/types.ts';
import {
  mapUserToProfile,
  mapServiceRow,
  mapOrderRow,
  mapCoinTxRow,
  mapPaymentRequestRow,
  mapChatThreadRow,
  mapTestimonialRow,
} from '../_lib/types.ts';
import {
  hashPasswordPBKDF2,
  verifyPasswordPBKDF2,
  computeCoinSignatureHMAC,
  verifyCoinSignatureHMAC,
  generateRandomHex,
  generateId,
  generateTrackingCode,
} from '../_lib/crypto.ts';
import {
  sbSelect,
  sbSelectOne,
  sbInsert,
  sbUpdate,
  sbUpsert,
  sbDelete,
  pgVal,
  SupabaseError,
} from '../_lib/supabase.ts';
import {
  isValidDriveFileId,
  uploadToGasDrive,
  fetchFromGasDrive,
  getCloudflareEdgeCache,
  safeDispositionFileName,
  uint8ArrayToBase64,
} from '../_lib/driveProxy.ts';
import {
  getSiteSettings,
  ensureInitialAdminSeeded,
  normalizeSiteSettings,
} from '../_lib/defaults.ts';
import {
  normalizeIranianPhone,
  validateIranianMobileDetailed,
} from '../../src/utils/phoneUtils.ts';
import { classifyAttachmentMime } from '../../src/utils/chatMediaUtils.ts';
import {
  sanitizeAndValidateCodeWidget,
  canUserSendCodeWidget,
} from '../../src/utils/codeWidgetUtils.ts';
import type { ChatAttachment } from '../../src/types/index.ts';

const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days
const MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB compressed image limit
const MAX_FILE_UPLOAD_BYTES = 4.5 * 1024 * 1024; // 4.5 MB non-image file limit
const LOGIN_MAX_ATTEMPTS = 7;
const LOGIN_LOCK_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function cleanText(input: unknown, maxLen = 1000): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim().slice(0, maxLen);
}

async function readJsonBody<T = Record<string, unknown>>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

function getBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

interface AuthSessionContext {
  session: DbSessionRow;
  user: DbUserRow;
}

async function resolveAuth(request: Request, env: PagesEnv): Promise<AuthSessionContext | null> {
  const token = getBearerToken(request);
  if (!token) return null;

  const session = await sbSelectOne<DbSessionRow>(env, 'sessions', `token=eq.${pgVal(token)}`);
  if (!session) return null;

  if (session.expires_at && new Date(session.expires_at).getTime() < Date.now()) {
    await sbDelete(env, 'sessions', `token=eq.${pgVal(token)}`).catch(() => {});
    return null;
  }

  const user = await sbSelectOne<DbUserRow>(env, 'users', `id=eq.${pgVal(session.user_id)}`);
  if (!user) return null;

  return { session, user };
}

function getHmacSecret(env: PagesEnv): string {
  return (env.COIN_HMAC_SECRET || '').trim() || 'concept_studio_default_hmac_key_change_in_prod';
}

async function ensureValidCoinBalance(env: PagesEnv, user: DbUserRow): Promise<number> {
  const coins = Math.max(0, Math.floor(Number(user.coins || 0)));
  if (coins === 0) return 0;
  const secret = getHmacSecret(env);
  if (!user.coin_signature) {
    // Sign legacy/initial balances safely
    const sig = await computeCoinSignatureHMAC(user.id, coins, secret);
    await sbUpdate(env, 'users', `id=eq.${pgVal(user.id)}`, { coin_signature: sig }).catch(() => {});
    return coins;
  }
  const valid = await verifyCoinSignatureHMAC(user.id, coins, user.coin_signature, secret);
  if (!valid) {
    // Anti-tamper protection: do not honor tampered balance
    return 0;
  }
  return coins;
}

async function updateUserCoinsSigned(
  env: PagesEnv,
  userId: string,
  newCoins: number
): Promise<{ coins: number; signature: string }> {
  const safeCoins = Math.max(0, Math.floor(Number(newCoins) || 0));
  const signature = await computeCoinSignatureHMAC(userId, safeCoins, getHmacSecret(env));
  await sbUpdate(env, 'users', `id=eq.${pgVal(userId)}`, {
    coins: safeCoins,
    coin_signature: signature,
  });
  return { coins: safeCoins, signature };
}

function extractBase64Payload(raw: string): { base64: string; mimeFromDataUrl?: string } {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/i);
  if (match) {
    return { mimeFromDataUrl: match[1].toLowerCase(), base64: match[2].replace(/\s+/g, '') };
  }
  return { base64: trimmed.replace(/\s+/g, '') };
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Helper to load threads with their messages in two lightweight queries
 */
async function loadThreadsWithMessages(
  env: PagesEnv,
  filterQuery: string
): Promise<ReturnType<typeof mapChatThreadRow>[]> {
  const threads = await sbSelect<DbChatThreadRow>(
    env,
    'chat_threads',
    `${filterQuery}${filterQuery ? '&' : ''}order=updated_at.desc`
  );
  if (threads.length === 0) return [];

  const threadIds = threads.map((t) => t.id);
  const inClause = threadIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
  const messages = await sbSelect<DbChatMessageRow>(
    env,
    'chat_messages',
    `thread_id=in.(${encodeURIComponent(inClause)})&order=timestamp.asc`
  );

  const byThread = new Map<string, DbChatMessageRow[]>();
  for (const m of messages) {
    const list = byThread.get(m.thread_id) || [];
    list.push(m);
    byThread.set(m.thread_id, list);
  }

  return threads.map((t) => mapChatThreadRow(t, byThread.get(t.id) || []));
}

// ============================================================================
// MAIN CLOUDFLARE PAGES FUNCTION ENTRYPOINT
// ============================================================================

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/api';

  // Handle CORS preflight safely (same-origin requests don't need wildcard *)
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  try {
    // ------------------------------------------------------------------------
    // 0. HEALTH CHECK
    // ------------------------------------------------------------------------
    if (pathname === '/api/health' && method === 'GET') {
      return json({
        ok: true,
        runtime: 'cloudflare-pages-functions',
        supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
        driveProxyConfigured: Boolean(env.GAS_DRIVE_URL && env.GAS_DRIVE_SECRET),
        timestamp: new Date().toISOString(),
      });
    }

    // ------------------------------------------------------------------------
    // 1. ANTI-FILTER MEDIA PROXY (GET /api/media/:fileId & POST /api/media/upload)
    // ------------------------------------------------------------------------
    const mediaGetMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
    if (mediaGetMatch && method === 'GET') {
      const fileId = decodeURIComponent(mediaGetMatch[1]);
      if (!isValidDriveFileId(fileId)) {
        return json({ error: 'شناسه فایل نامعتبر است.' }, 400);
      }

      const edgeCache = getCloudflareEdgeCache();
      // Normalize cache key (strip cache-buster query only if not explicitly bypassing)
      const cacheKeyUrl = new URL(request.url);
      const bypassCache = cacheKeyUrl.searchParams.has('retry');
      cacheKeyUrl.search = '';
      const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

      if (edgeCache && !bypassCache) {
        const cachedResponse = await edgeCache.match(cacheKey);
        if (cachedResponse) {
          return cachedResponse;
        }
      }

      try {
        const fetched = await fetchFromGasDrive(env, fileId);
        const mimeType = fetched.mimeType || 'application/octet-stream';
        const isSafeInlineImage =
          mimeType === 'image/webp' ||
          mimeType === 'image/jpeg' ||
          mimeType === 'image/jpg' ||
          mimeType === 'image/png' ||
          mimeType === 'image/gif';

        const headers = new Headers();
        headers.set('Content-Type', mimeType);
        headers.set('Content-Length', String(fetched.bytes.byteLength));
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Security-Policy', "default-src 'none'");
        headers.set('Cache-Control', 'public, max-age=604800, immutable');
        if (!isSafeInlineImage) {
          headers.set(
            'Content-Disposition',
            `attachment; filename="${safeDispositionFileName(fetched.fileName)}"`
          );
        } else {
          headers.set(
            'Content-Disposition',
            `inline; filename="${safeDispositionFileName(fetched.fileName)}"`
          );
        }

        const binaryBody = fetched.bytes.buffer.slice(
          fetched.bytes.byteOffset,
          fetched.bytes.byteOffset + fetched.bytes.byteLength
        ) as ArrayBuffer;

        const response = new Response(binaryBody, {
          status: 200,
          headers,
        });

        if (edgeCache) {
          context.waitUntil(edgeCache.put(cacheKey, response.clone()));
        }

        return response;
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'خطا در بازیابی فایل از فضای ابری' },
          404
        );
      }
    }

    if ((pathname === '/api/media/upload' || pathname === '/api/chat/upload') && method === 'POST') {
      const auth = await resolveAuth(request, env);
      const queryCategory = url.searchParams.get('category');

      let category: 'receipt' | 'chat' =
        pathname === '/api/chat/upload' ? 'chat' : queryCategory === 'receipt' ? 'receipt' : 'chat';
      let fileName = 'upload.bin';
      let mimeType = 'application/octet-stream';
      let rawBase64 = '';
      let sizeBytes = 0;

      const contentType = (request.headers.get('Content-Type') || '').toLowerCase();

      if (contentType.includes('multipart/form-data')) {
        const formData = await request.formData();
        const formCat = formData.get('category');
        if (formCat === 'receipt') category = 'receipt';
        const fileEntry = formData.get('file');
        if (!fileEntry || typeof fileEntry === 'string') {
          return json({ error: 'فایلی برای بارگذاری ارسال نشده است.' }, 400);
        }
        const blob = fileEntry as File;
        fileName = blob.name || 'upload.bin';
        mimeType = blob.type || 'application/octet-stream';
        const buf = new Uint8Array(await blob.arrayBuffer());
        sizeBytes = buf.byteLength;
        rawBase64 = uint8ArrayToBase64(buf);
      } else {
        const body = await readJsonBody<{
          category?: string;
          fileName?: string;
          mimeType?: string;
          dataUrl?: string;
          base64?: string;
        }>(request);
        if (body.category === 'receipt') category = 'receipt';
        fileName = cleanText(body.fileName || 'upload.bin', 140) || 'upload.bin';
        const extracted = extractBase64Payload(body.dataUrl || body.base64 || '');
        rawBase64 = extracted.base64;
        mimeType = (body.mimeType || extracted.mimeFromDataUrl || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase();
        sizeBytes = estimateBase64Bytes(rawBase64);
      }

      // Receipt uploads require authentication
      if (category === 'receipt' && !auth) {
        return json({ error: 'برای بارگذاری رسید پرداخت لطفاً وارد حساب کاربری خود شوید.' }, 401);
      }

      if (!rawBase64 || sizeBytes === 0) {
        return json({ error: 'محتوای فایل خالی است.' }, 400);
      }

      const classified = classifyAttachmentMime(mimeType, fileName);
      if (!classified.allowed) {
        return json(
          { error: 'فرمت این فایل مجاز نیست. لطفاً تصویر یا فایل مجاز پروژه ارسال نمایید.' },
          400
        );
      }

      if (category === 'receipt' && classified.type !== 'image') {
        return json(
          { error: 'رسید پرداخت کارت‌به‌کارت باید حتماً یک فایل تصویری معتبر (JPG, PNG, WebP) باشد.' },
          400
        );
      }

      if (classified.type === 'image' && sizeBytes > MAX_IMAGE_UPLOAD_BYTES) {
        return json(
          { error: 'حجم تصویر فشرده‌شده نباید بیشتر از ۲ مگابایت باشد.' },
          413
        );
      }

      if (classified.type !== 'image' && sizeBytes > MAX_FILE_UPLOAD_BYTES) {
        return json(
          { error: 'حداکثر حجم مجاز برای فایل‌های غیرتصویری در چت ۴.۵ مگابایت است.' },
          413
        );
      }

      const uploaded = await uploadToGasDrive(env, {
        category,
        fileName,
        mimeType,
        base64: rawBase64,
      });

      const mediaUrl = `/api/media/${uploaded.fileId}`;
      const attachment: ChatAttachment & { fileId: string } = {
        id: generateId('att'),
        fileId: uploaded.fileId,
        url: mediaUrl,
        type: classified.type,
        name: fileName,
        size: uploaded.size || sizeBytes,
        mimeType: uploaded.mimeType || mimeType,
      };

      return json(
        {
          ok: true,
          fileId: uploaded.fileId,
          mediaUrl,
          size: attachment.size,
          mimeType: attachment.mimeType,
          attachment,
        },
        201
      );
    }

    // ------------------------------------------------------------------------
    // 2. AUTHENTICATION & USER PROFILE
    // ------------------------------------------------------------------------
    if (pathname === '/api/auth/login' && method === 'POST') {
      await ensureInitialAdminSeeded(env);

      const body = await readJsonBody<{ username?: string; password?: string }>(request);
      const rawIdentifier = cleanText(body.username, 80);
      const password = String(body.password || '');

      if (!rawIdentifier || !password) {
        return json({ error: 'نام کاربری (یا شماره موبایل) و رمز عبور الزامی است.' }, 400);
      }

      const normKey = rawIdentifier.toLowerCase();
      const attempt = await sbSelectOne<DbLoginAttemptRow>(
        env,
        'login_attempts',
        `identifier=eq.${pgVal(normKey)}`
      );

      if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
        const remainingMin = Math.max(
          1,
          Math.ceil((new Date(attempt.locked_until).getTime() - Date.now()) / 60000)
        );
        return json(
          { error: `تعداد تلاش‌های ناموفق بیش از حد مجاز بوده است. لطفاً ${remainingMin} دقیقه دیگر تلاش کنید.` },
          429
        );
      }

      // Lookup by lowercase username or normalized Iranian phone
      let user = await sbSelectOne<DbUserRow>(
        env,
        'users',
        `username=ilike.${pgVal(rawIdentifier)}`
      );
      if (!user) {
        const normPhone = normalizeIranianPhone(rawIdentifier);
        if (normPhone.length === 11) {
          user = await sbSelectOne<DbUserRow>(env, 'users', `phone=eq.${pgVal(normPhone)}`);
        }
      }

      const passwordOk = user
        ? await verifyPasswordPBKDF2(password, user.salt, user.password_hash)
        : false;

      if (!user || !passwordOk) {
        const now = Date.now();
        const withinWindow =
          attempt && now - new Date(attempt.first_attempt_at).getTime() < LOGIN_LOCK_WINDOW_MS;
        const nextCount = withinWindow ? (attempt.failed_count || 0) + 1 : 1;
        const lockedUntil =
          nextCount >= LOGIN_MAX_ATTEMPTS
            ? new Date(now + LOGIN_LOCK_WINDOW_MS).toISOString()
            : null;

        await sbUpsert(
          env,
          'login_attempts',
          {
            identifier: normKey,
            failed_count: nextCount,
            first_attempt_at: withinWindow ? attempt!.first_attempt_at : new Date(now).toISOString(),
            locked_until: lockedUntil,
          },
          'identifier'
        ).catch(() => {});

        return json({ error: 'نام کاربری یا رمز عبور اشتباه است.' }, 401);
      }

      // Clear failed login attempts on success
      if (attempt) {
        await sbDelete(env, 'login_attempts', `identifier=eq.${pgVal(normKey)}`).catch(() => {});
      }

      const verifiedCoins = await ensureValidCoinBalance(env, user);
      const token = generateRandomHex(32);
      const nowIso = new Date().toISOString();
      const expiresIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();

      await sbInsert(env, 'sessions', {
        token,
        user_id: user.id,
        username: user.username,
        full_name: user.full_name,
        phone: user.phone,
        role: user.role,
        created_at: nowIso,
        expires_at: expiresIso,
      });

      const profile = mapUserToProfile({ ...user, coins: verifiedCoins });
      return json({
        token,
        user: profile,
      });
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      await ensureInitialAdminSeeded(env);

      const body = await readJsonBody<{
        username?: string;
        password?: string;
        fullName?: string;
        phone?: string;
      }>(request);

      const username = cleanText(body.username, 40).toLowerCase();
      const password = String(body.password || '');
      const fullName = cleanText(body.fullName, 80);
      const phoneVal = validateIranianMobileDetailed(String(body.phone || ''));

      if (!username || username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) {
        return json(
          { error: 'نام کاربری باید حداقل ۳ کاراکتر و شامل حروف انگلیسی، عدد یا _ باشد.' },
          400
        );
      }
      if (!password || password.length < 6) {
        return json({ error: 'رمز عبور باید حداقل ۶ کاراکتر باشد.' }, 400);
      }
      if (!fullName || fullName.length < 2) {
        return json({ error: 'نام و نام خانوادگی الزامی است.' }, 400);
      }
      if (!phoneVal.isValid) {
        return json({ error: phoneVal.error || 'شماره تلفن همراه معتبر ۱۱ رقمی با ۰۹ الزامی است.' }, 400);
      }

      const existingUser = await sbSelectOne<DbUserRow>(
        env,
        'users',
        `username=ilike.${pgVal(username)}`
      );
      if (existingUser) {
        return json({ error: 'این نام کاربری قبلاً ثبت شده است.' }, 409);
      }

      const existingPhone = await sbSelectOne<DbUserRow>(
        env,
        'users',
        `phone=eq.${pgVal(phoneVal.normalized)}`
      );
      if (existingPhone) {
        return json({ error: 'این شماره موبایل قبلاً در سیستم ثبت شده است.' }, 409);
      }

      const { salt, hash } = await hashPasswordPBKDF2(password);
      const userId = generateId('usr');
      const coinSignature = await computeCoinSignatureHMAC(userId, 0, getHmacSecret(env));
      const nowIso = new Date().toISOString();

      const [created] = await sbInsert<DbUserRow>(env, 'users', {
        id: userId,
        username,
        password_hash: hash,
        salt,
        full_name: fullName,
        phone: phoneVal.normalized,
        role: 'client',
        coins: 0,
        coin_signature: coinSignature,
        coin_enabled: false,
        code_widget_enabled: false,
        created_at: nowIso,
      });

      const token = generateRandomHex(32);
      await sbInsert(env, 'sessions', {
        token,
        user_id: created.id,
        username: created.username,
        full_name: created.full_name,
        phone: created.phone,
        role: created.role,
        created_at: nowIso,
        expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      });

      return json({ token, user: mapUserToProfile(created) }, 201);
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth) {
        return json({ error: 'نشست کاربری نامعتبر یا منقضی شده است.' }, 401);
      }
      const verifiedCoins = await ensureValidCoinBalance(env, auth.user);
      return json({ user: mapUserToProfile({ ...auth.user, coins: verifiedCoins }) });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const token = getBearerToken(request);
      if (token) {
        await sbDelete(env, 'sessions', `token=eq.${pgVal(token)}`).catch(() => {});
      }
      return json({ ok: true });
    }

    if (pathname === '/api/users/check-phone' && (method === 'GET' || method === 'POST')) {
      const rawPhone =
        method === 'GET'
          ? url.searchParams.get('phone') || ''
          : String((await readJsonBody<{ phone?: string }>(request)).phone || '');

      const detail = validateIranianMobileDetailed(rawPhone);
      if (!detail.isValid) {
        return json({ exists: false, registered: false, error: detail.error });
      }

      const userMatch = await sbSelectOne<DbUserRow>(
        env,
        'users',
        `phone=eq.${pgVal(detail.normalized)}`
      );
      if (userMatch) {
        return json({
          exists: true,
          registered: true,
          source: 'user',
          operatorName: detail.operatorName,
          user: {
            id: userMatch.id,
            fullName: userMatch.full_name,
            username: userMatch.username,
          },
        });
      }

      return json({
        exists: false,
        registered: false,
        operatorName: detail.operatorName,
      });
    }

    if (pathname === '/api/users/profile' && method === 'PUT') {
      const auth = await resolveAuth(request, env);
      if (!auth) return json({ error: 'احراز هویت الزامی است.' }, 401);

      const body = await readJsonBody<{ fullName?: string; phone?: string }>(request);
      const fullName = cleanText(body.fullName, 80);
      const phoneVal = validateIranianMobileDetailed(String(body.phone || ''));

      if (!fullName || fullName.length < 2) {
        return json({ error: 'نام و نام خانوادگی الزامی است.' }, 400);
      }
      if (!phoneVal.isValid) {
        return json({ error: phoneVal.error || 'شماره موبایل معتبر نیست.' }, 400);
      }

      const duplicate = await sbSelectOne<DbUserRow>(
        env,
        'users',
        `phone=eq.${pgVal(phoneVal.normalized)}&id=neq.${pgVal(auth.user.id)}`
      );
      if (duplicate) {
        return json({ error: 'این شماره موبایل متعلق به حساب کاربری دیگری است.' }, 409);
      }

      const [updated] = await sbUpdate<DbUserRow>(env, 'users', `id=eq.${pgVal(auth.user.id)}`, {
        full_name: fullName,
        phone: phoneVal.normalized,
      });

      await sbUpdate(env, 'sessions', `user_id=eq.${pgVal(auth.user.id)}`, {
        full_name: fullName,
        phone: phoneVal.normalized,
      }).catch(() => {});

      return json({
        message: 'مشخصات حساب کاربری با موفقیت بروزرسانی شد.',
        user: mapUserToProfile(updated || { ...auth.user, full_name: fullName, phone: phoneVal.normalized }),
      });
    }

    // ------------------------------------------------------------------------
    // 3. SERVICES & SITE SETTINGS
    // ------------------------------------------------------------------------
    if (pathname === '/api/services' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      const isAdminReq = url.searchParams.get('admin') === 'true' && auth?.user.role === 'admin';
      const query = isAdminReq
        ? 'order=sort_order.asc,number.asc'
        : 'is_active=eq.true&order=sort_order.asc,number.asc';

      const [serviceRows, settings] = await Promise.all([
        sbSelect<DbServiceRow>(env, 'services', query),
        getSiteSettings(env),
      ]);

      return json({
        services: serviceRows.map(mapServiceRow),
        showPrices: settings.showPrices,
        telegramUrl: settings.telegramUrl,
        baleUrl: settings.baleUrl,
        coinSystem: settings.coinSystem,
        promoBanner: settings.promoBanner,
        paymentGateway: settings.paymentGateway,
        settings,
      });
    }

    const serviceUpdateMatch = pathname.match(/^\/api\/services\/([^/]+)(?:\/price)?$/);
    if (serviceUpdateMatch && method === 'PUT') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') {
        return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      }
      const serviceId = decodeURIComponent(serviceUpdateMatch[1]);
      const body = await readJsonBody<{
        startingPrice?: number;
        discountPercent?: number;
        isActive?: boolean;
        title?: string;
        deliveryTime?: string;
      }>(request);

      const patch: Record<string, unknown> = {};
      if (typeof body.startingPrice === 'number' && body.startingPrice >= 0) {
        patch.starting_price = Math.round(body.startingPrice);
      }
      if (typeof body.discountPercent === 'number' && body.discountPercent >= 0 && body.discountPercent <= 95) {
        patch.discount_percent = Math.round(body.discountPercent);
      }
      if (typeof body.isActive === 'boolean') {
        patch.is_active = body.isActive;
      }
      if (typeof body.title === 'string' && body.title.trim()) {
        patch.title = cleanText(body.title, 160);
      }
      if (typeof body.deliveryTime === 'string' && body.deliveryTime.trim()) {
        patch.delivery_time = cleanText(body.deliveryTime, 120);
      }

      const [updated] = await sbUpdate<DbServiceRow>(
        env,
        'services',
        `id=eq.${pgVal(serviceId)}`,
        patch
      );
      if (!updated) return json({ error: 'خدمت مورد نظر یافت نشد.' }, 404);
      return json({ service: mapServiceRow(updated) });
    }

    if (pathname === '/api/services/batch-price' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') {
        return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      }
      const body = await readJsonBody<{ percentChange?: number }>(request);
      const pct = Number(body.percentChange || 0);
      if (!Number.isFinite(pct) || pct < -80 || pct > 300) {
        return json({ error: 'درصد تغییر قیمت نامعتبر است.' }, 400);
      }

      const rows = await sbSelect<DbServiceRow>(env, 'services', 'select=id,starting_price');
      const multiplier = 1 + pct / 100;
      await Promise.all(
        rows.map((r) => {
          const nextPrice = Math.max(100000, Math.round((Number(r.starting_price) * multiplier) / 50000) * 50000);
          return sbUpdate(env, 'services', `id=eq.${pgVal(r.id)}`, { starting_price: nextPrice });
        })
      );
      return json({ ok: true, updatedCount: rows.length });
    }

    if (pathname === '/api/settings' && method === 'GET') {
      const settings = await getSiteSettings(env);
      return json({ settings });
    }

    if (pathname === '/api/settings' && method === 'PUT') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') {
        return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      }
      const current = await getSiteSettings(env);
      const body = await readJsonBody<Partial<typeof current>>(request);

      const nextShowPrices = typeof body.showPrices === 'boolean' ? body.showPrices : current.showPrices;
      const nextTelegram = typeof body.telegramUrl === 'string' ? cleanText(body.telegramUrl, 300) : current.telegramUrl;
      const nextBale = typeof body.baleUrl === 'string' ? cleanText(body.baleUrl, 300) : current.baleUrl;
      const nextCoinSystem = body.coinSystem ? { ...current.coinSystem, ...body.coinSystem } : current.coinSystem;
      const nextPromoBanner = body.promoBanner ? { ...current.promoBanner, ...body.promoBanner } : current.promoBanner;
      const nextPaymentGateway = body.paymentGateway
        ? { ...current.paymentGateway, ...body.paymentGateway }
        : current.paymentGateway;

      const [saved] = await sbUpsert(
        env,
        'settings',
        {
          id: 'main',
          show_prices: nextShowPrices,
          telegram_url: nextTelegram,
          bale_url: nextBale,
          coin_system: nextCoinSystem,
          promo_banner: nextPromoBanner,
          payment_gateway: nextPaymentGateway,
          updated_at: new Date().toISOString(),
        },
        'id'
      );

      return json({
        settings: normalizeSiteSettings(saved as unknown as import('../_lib/types.ts').DbSettingsRow),
      });
    }

    // ------------------------------------------------------------------------
    // 4. ORDERS
    // ------------------------------------------------------------------------
    if (pathname === '/api/orders' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth) return json({ error: 'احراز هویت الزامی است.' }, 401);

      const query =
        auth.user.role === 'admin'
          ? 'order=created_at.desc'
          : `user_id=eq.${pgVal(auth.user.id)}&order=created_at.desc`;
      const rows = await sbSelect<DbOrderRow>(env, 'orders', query);
      return json({ orders: rows.map(mapOrderRow) });
    }

    if (pathname === '/api/orders' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      const body = await readJsonBody<{
        serviceId?: string;
        serviceTitle?: string;
        customerName?: string;
        customerContact?: string;
        customerPhone?: string;
        urgency?: 'normal' | 'express' | 'vip';
        description?: string;
        payWithCoins?: boolean;
      }>(request);

      const customerName = cleanText(body.customerName, 100);
      const customerContact = cleanText(body.customerContact, 180);
      const phoneSource = body.customerPhone || customerContact.split('|')[0] || '';
      const phoneVal = validateIranianMobileDetailed(phoneSource);

      if (!customerName) {
        return json({ error: 'نام و نام خانوادگی الزامی است.' }, 400);
      }
      if (!phoneVal.isValid) {
        return json({ error: phoneVal.error || 'شماره تماس معتبر الزامی است.' }, 400);
      }

      const service = await sbSelectOne<DbServiceRow>(
        env,
        'services',
        `id=eq.${pgVal(cleanText(body.serviceId, 80))}`
      );
      if (!service) {
        return json({ error: 'خدمت انتخاب‌شده معتبر نیست.' }, 400);
      }

      // Server-side authoritative pricing calculation
      const urgency: 'normal' | 'express' | 'vip' =
        body.urgency === 'express' || body.urgency === 'vip' ? body.urgency : 'normal';
      const multiplier = urgency === 'vip' ? 1.5 : urgency === 'express' ? 1.25 : 1.0;
      const discount = Math.max(0, Math.min(90, Number(service.discount_percent || 0)));
      const effectiveBase = Math.round(Number(service.starting_price) * (1 - discount / 100));
      const calculatedPrice = Math.round(effectiveBase * multiplier);

      let paidWithCoins = false;
      let coinsSpent = 0;
      let paymentStatus: 'unpaid' | 'pending_review' | 'paid' = 'unpaid';

      if (body.payWithCoins) {
        if (!auth) {
          return json({ error: 'برای پرداخت با کوین لطفاً وارد حساب کاربری خود شوید.' }, 401);
        }
        const settings = await getSiteSettings(env);
        if (!settings.coinSystem.enabled && !auth.user.coin_enabled && auth.user.role !== 'admin') {
          return json({ error: 'سامانه پرداخت با کوین برای حساب شما فعال نیست.' }, 403);
        }
        const unitCoinPrice = Math.max(1000, Number(settings.coinSystem.unitPriceToman || 500000));
        const requiredCoins = Math.max(1, Math.ceil(calculatedPrice / unitCoinPrice));
        const verifiedBalance = await ensureValidCoinBalance(env, auth.user);

        if (verifiedBalance < requiredCoins) {
          return json(
            { error: `موجودی کوین شما کافی نیست. مورد نیاز: ${requiredCoins} کوین، موجودی فعلی: ${verifiedBalance} کوین.` },
            400
          );
        }

        const nextBalance = verifiedBalance - requiredCoins;
        const signed = await updateUserCoinsSigned(env, auth.user.id, nextBalance);
        paidWithCoins = true;
        coinsSpent = requiredCoins;
        paymentStatus = 'paid';

        await sbInsert(env, 'coin_transactions', {
          id: generateId('ctx'),
          user_id: auth.user.id,
          username: auth.user.username,
          user_full_name: auth.user.full_name,
          type: 'order_payment',
          amount: -requiredCoins,
          balance_after: signed.coins,
          price_toman: calculatedPrice,
          signature: signed.signature,
          description: `پرداخت سفارش ${service.title}`,
          status: 'completed',
          created_at: new Date().toISOString(),
        });
      }

      const trackingCode = generateTrackingCode();
      const [created] = await sbInsert<DbOrderRow>(env, 'orders', {
        id: generateId('ord'),
        tracking_code: trackingCode,
        service_id: service.id,
        service_title: service.title,
        customer_name: customerName,
        customer_contact: customerContact || phoneVal.normalized,
        urgency,
        calculated_price: calculatedPrice,
        paid_with_coins: paidWithCoins,
        coins_spent: coinsSpent,
        payment_status: paymentStatus,
        description: cleanText(body.description, 2000) || null,
        status: 'pending',
        user_id: auth?.user.id || null,
        created_at: new Date().toISOString(),
      });

      return json({ order: mapOrderRow(created) }, 201);
    }

    if (pathname === '/api/admin/orders' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const body = await readJsonBody<{
        serviceId?: string;
        serviceTitle?: string;
        customerName?: string;
        customerContact?: string;
        urgency?: 'normal' | 'express' | 'vip';
        calculatedPrice?: number;
        description?: string;
        status?: 'pending' | 'in_progress' | 'completed' | 'cancelled';
      }>(request);

      const [created] = await sbInsert<DbOrderRow>(env, 'orders', {
        id: generateId('ord'),
        tracking_code: generateTrackingCode(),
        service_id: cleanText(body.serviceId, 80) || 'custom',
        service_title: cleanText(body.serviceTitle, 160) || 'سفارش اختصاصی',
        customer_name: cleanText(body.customerName, 100),
        customer_contact: cleanText(body.customerContact, 160),
        urgency: body.urgency === 'express' || body.urgency === 'vip' ? body.urgency : 'normal',
        calculated_price: Math.max(0, Math.round(Number(body.calculatedPrice || 0))),
        paid_with_coins: false,
        coins_spent: 0,
        payment_status: 'unpaid',
        description: cleanText(body.description, 2000) || null,
        status: body.status || 'pending',
        created_at: new Date().toISOString(),
      });

      return json({ order: mapOrderRow(created) }, 201);
    }

    const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
    if (orderStatusMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const orderId = decodeURIComponent(orderStatusMatch[1]);
      const body = await readJsonBody<{ status?: DbOrderRow['status'] }>(request);
      if (!['pending', 'in_progress', 'completed', 'cancelled'].includes(String(body.status))) {
        return json({ error: 'وضعیت سفارش نامعتبر است.' }, 400);
      }

      const patch: Record<string, unknown> = { status: body.status };
      if (body.status === 'completed') patch.completed_at = new Date().toISOString();
      const [updated] = await sbUpdate<DbOrderRow>(env, 'orders', `id=eq.${pgVal(orderId)}`, patch);
      if (!updated) return json({ error: 'سفارش یافت نشد.' }, 404);
      return json({ order: mapOrderRow(updated) });
    }

    const orderNoteMatch = pathname.match(/^\/api\/orders\/([^/]+)\/note$/);
    if (orderNoteMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const orderId = decodeURIComponent(orderNoteMatch[1]);
      const body = await readJsonBody<{ adminNote?: string; deliveryLink?: string }>(request);
      const [updated] = await sbUpdate<DbOrderRow>(env, 'orders', `id=eq.${pgVal(orderId)}`, {
        admin_note: cleanText(body.adminNote, 1500) || null,
        delivery_link: cleanText(body.deliveryLink, 500) || null,
      });
      if (!updated) return json({ error: 'سفارش یافت نشد.' }, 404);
      return json({ order: mapOrderRow(updated) });
    }

    const orderDeleteMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (orderDeleteMatch && method === 'DELETE') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const orderId = decodeURIComponent(orderDeleteMatch[1]);
      await sbDelete(env, 'orders', `id=eq.${pgVal(orderId)}`);
      return json({ ok: true });
    }

    // ------------------------------------------------------------------------
    // 5. DEDICATED CARD-TO-CARD PAYMENTS & PAYMENT HISTORY
    // ------------------------------------------------------------------------
    if (pathname === '/api/payments/card-to-card' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth) {
        return json({ error: 'برای ثبت رسید پرداخت لطفاً ابتدا وارد حساب کاربری خود شوید.' }, 401);
      }

      const body = await readJsonBody<{
        purpose?: 'coin_topup' | 'order_payment' | 'direct_payment';
        packageId?: string;
        coins?: number;
        orderId?: string;
        amountToman?: number;
        cardLast4?: string;
        referenceCode?: string;
        note?: string;
        receiptFileId?: string;
        receiptUrl?: string;
        receiptMimeType?: string;
        receiptFileName?: string;
      }>(request);

      const purpose = body.purpose;
      if (purpose !== 'coin_topup' && purpose !== 'order_payment' && purpose !== 'direct_payment') {
        return json({ error: 'نوع پرداخت انتخاب‌شده معتبر نیست.' }, 400);
      }

      const receiptFileId = cleanText(body.receiptFileId, 128);
      if (!isValidDriveFileId(receiptFileId)) {
        return json({ error: 'تصویر رسید پرداخت الزامی است. لطفاً ابتدا رسید را بارگذاری نمایید.' }, 400);
      }

      // Strictly enforce internal proxy path (never trust external/Drive URLs)
      const safeReceiptUrl = `/api/media/${receiptFileId}`;

      const settings = await getSiteSettings(env);
      let verifiedAmountToman = 0;
      let packageId: string | null = null;
      let coinsRequested: number | null = null;
      let orderId: string | null = null;
      let orderTrackingCode: string | null = null;

      if (purpose === 'coin_topup') {
        if (body.packageId) {
          const pkg = (settings.coinSystem.packages || []).find(
            (p) => p.id === body.packageId && p.isActive !== false
          );
          if (!pkg) {
            return json({ error: 'بسته کوین انتخاب‌شده یافت نشد یا غیرفعال است.' }, 400);
          }
          packageId = pkg.id;
          coinsRequested = Math.max(1, Math.floor(Number(pkg.coins)));
          verifiedAmountToman = Math.max(1000, Math.round(Number(pkg.priceToman)));
        } else {
          const customCoins = Math.floor(Number(body.coins || 0));
          if (customCoins < 1 || customCoins > 10000) {
            return json({ error: 'تعداد کوین درخواستی نامعتبر است.' }, 400);
          }
          const matchedTier = (settings.coinSystem.packages || []).find(
            (p) => p.coins === customCoins && p.isActive !== false
          );
          coinsRequested = customCoins;
          verifiedAmountToman = matchedTier
            ? Math.round(Number(matchedTier.priceToman))
            : customCoins * Math.max(1000, Number(settings.coinSystem.unitPriceToman || 500000));
        }
      } else if (purpose === 'order_payment') {
        const targetOrderId = cleanText(body.orderId, 80);
        if (!targetOrderId) {
          return json({ error: 'انتخاب سفارش برای ثبت پرداخت الزامی است.' }, 400);
        }
        const order = await sbSelectOne<DbOrderRow>(env, 'orders', `id=eq.${pgVal(targetOrderId)}`);
        if (!order) {
          return json({ error: 'سفارش مورد نظر یافت نشد.' }, 404);
        }
        if (auth.user.role !== 'admin' && order.user_id && order.user_id !== auth.user.id) {
          return json({ error: 'شما مجاز به ثبت پرداخت برای این سفارش نیستید.' }, 403);
        }
        orderId = order.id;
        orderTrackingCode = order.tracking_code;
        // Allow user to pay full or partial (e.g. 50% deposit) if positive, defaulting to order price
        const requestedAmt = Math.round(Number(body.amountToman || 0));
        verifiedAmountToman = requestedAmt >= 10000 ? requestedAmt : Math.round(Number(order.calculated_price));
      } else {
        const directAmt = Math.round(Number(body.amountToman || 0));
        if (directAmt < 10000 || directAmt > 5000000000) {
          return json({ error: 'مبلغ پرداخت مستقیم باید حداقل ۱۰,۰۰۰ تومان باشد.' }, 400);
        }
        verifiedAmountToman = directAmt;
      }

      const cardLast4Raw = cleanText(body.cardLast4, 10).replace(/\D/g, '').slice(0, 4);
      const trackingCode = generateTrackingCode('PAY');

      const [created] = await sbInsert<DbPaymentRequestRow>(env, 'payment_requests', {
        id: generateId('pay'),
        tracking_code: trackingCode,
        user_id: auth.user.id,
        username: auth.user.username,
        user_full_name: auth.user.full_name,
        purpose,
        amount_toman: verifiedAmountToman,
        package_id: packageId,
        coins_requested: coinsRequested,
        order_id: orderId,
        order_tracking_code: orderTrackingCode,
        card_last4: cardLast4Raw || null,
        reference_code: cleanText(body.referenceCode, 60) || null,
        note: cleanText(body.note, 500) || null,
        receipt_file_id: receiptFileId,
        receipt_url: safeReceiptUrl,
        receipt_mime_type: cleanText(body.receiptMimeType, 80) || 'image/webp',
        receipt_file_name: cleanText(body.receiptFileName, 140) || 'receipt.webp',
        status: 'pending',
        created_at: new Date().toISOString(),
      });

      if (orderId) {
        await sbUpdate(env, 'orders', `id=eq.${pgVal(orderId)}`, {
          payment_status: 'pending_review',
        }).catch(() => {});
      }

      return json(
        {
          ok: true,
          message: `رسید پرداخت شما با کد پیگیری ${trackingCode} ثبت شد و پس از بررسی مدیریت تایید خواهد شد.`,
          payment: mapPaymentRequestRow(created),
        },
        201
      );
    }

    if (pathname === '/api/payments/history' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth) {
        return json({ error: 'برای مشاهده تاریخچه پرداخت‌ها لطفاً وارد حساب کاربری خود شوید.' }, 401);
      }

      const wantAll = url.searchParams.get('all') === 'true' && auth.user.role === 'admin';
      const query = wantAll
        ? 'order=created_at.desc'
        : `user_id=eq.${pgVal(auth.user.id)}&order=created_at.desc`;
      const rows = await sbSelect<DbPaymentRequestRow>(env, 'payment_requests', query);

      return json({
        payments: rows.map(mapPaymentRequestRow),
      });
    }

    if (pathname === '/api/admin/payments' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') {
        return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      }

      const statusFilter = url.searchParams.get('status');
      const filter =
        statusFilter && ['pending', 'approved', 'rejected'].includes(statusFilter)
          ? `status=eq.${pgVal(statusFilter)}&order=created_at.desc`
          : 'order=created_at.desc';

      const rows = await sbSelect<DbPaymentRequestRow>(env, 'payment_requests', filter);
      return json({
        payments: rows.map(mapPaymentRequestRow),
      });
    }

    const resolvePaymentMatch = pathname.match(/^\/api\/admin\/payments\/([^/]+)\/resolve$/);
    if (resolvePaymentMatch && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') {
        return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      }

      const paymentId = decodeURIComponent(resolvePaymentMatch[1]);
      const body = await readJsonBody<{
        action?: 'approve' | 'reject';
        approve?: boolean;
        adminNote?: string;
      }>(request);

      const action: 'approve' | 'reject' =
        body.action === 'approve' || body.action === 'reject'
          ? body.action
          : body.approve
          ? 'approve'
          : 'reject';

      const payment = await sbSelectOne<DbPaymentRequestRow>(
        env,
        'payment_requests',
        `id=eq.${pgVal(paymentId)}`
      );
      if (!payment) {
        return json({ error: 'رکورد پرداخت یافت نشد.' }, 404);
      }
      if (payment.status !== 'pending') {
        return json({ error: 'این درخواست پرداخت قبلاً بررسی و تعیین تکلیف شده است.' }, 409);
      }

      const adminNote = cleanText(body.adminNote, 600);
      const nextStatus = action === 'approve' ? 'approved' : 'rejected';
      const nowIso = new Date().toISOString();

      const [updatedPayment] = await sbUpdate<DbPaymentRequestRow>(
        env,
        'payment_requests',
        `id=eq.${pgVal(paymentId)}`,
        {
          status: nextStatus,
          admin_note: adminNote || null,
          resolved_by: auth.user.username,
          resolved_at: nowIso,
        }
      );

      let message =
        action === 'approve'
          ? 'پرداخت کارت‌به‌کارت با موفقیت تایید شد.'
          : 'درخواست پرداخت رد شد و نتیجه به کاربر نمایش داده می‌شود.';

      if (action === 'approve') {
        if (payment.purpose === 'coin_topup' && payment.coins_requested && payment.coins_requested > 0) {
          const targetUser = await sbSelectOne<DbUserRow>(
            env,
            'users',
            `id=eq.${pgVal(payment.user_id)}`
          );
          if (targetUser) {
            const currentCoins = await ensureValidCoinBalance(env, targetUser);
            const nextCoins = currentCoins + Number(payment.coins_requested);
            const signed = await updateUserCoinsSigned(env, targetUser.id, nextCoins);

            await sbInsert(env, 'coin_transactions', {
              id: generateId('ctx'),
              user_id: targetUser.id,
              username: targetUser.username,
              user_full_name: targetUser.full_name,
              type: 'purchase_topup',
              amount: Number(payment.coins_requested),
              balance_after: signed.coins,
              price_toman: payment.amount_toman,
              package_id: payment.package_id,
              signature: signed.signature,
              description: `شارژ کیف پول از طریق کارت‌به‌کارت (${payment.tracking_code})`,
              note: adminNote || payment.note || 'تاییدشده توسط مدیریت',
              status: 'completed',
              created_at: nowIso,
            });
            message = `پرداخت تایید شد و ${payment.coins_requested} کوین با امضای امنیتی HMAC به کیف پول کاربر اضافه گردید.`;
          }
        } else if (payment.purpose === 'order_payment' && payment.order_id) {
          await sbUpdate(env, 'orders', `id=eq.${pgVal(payment.order_id)}`, {
            payment_status: 'paid',
          }).catch(() => {});
          message = 'پرداخت سفارش تایید شد و وضعیت مالی سفارش به «پرداخت‌شده» تغییر یافت.';
        }
      } else if (payment.purpose === 'order_payment' && payment.order_id) {
        await sbUpdate(env, 'orders', `id=eq.${pgVal(payment.order_id)}`, {
          payment_status: 'unpaid',
        }).catch(() => {});
      }

      return json({
        ok: true,
        message,
        payment: mapPaymentRequestRow(updatedPayment || { ...payment, status: nextStatus }),
      });
    }

    // Legacy online gateway route: disabled by default in zero-cost architecture
    if (pathname === '/api/payment/initiate' && method === 'POST') {
      const settings = await getSiteSettings(env);
      if (!settings.paymentGateway.onlineEnabled) {
        return json(
          {
            error:
              'درگاه پرداخت آنلاین در حال حاضر غیرفعال است. لطفاً از صفحه اختصاصی «پرداخت کارت‌به‌کارت» استفاده فرمایید.',
          },
          400
        );
      }
      return json(
        {
          error:
            'درگاه آنلاین نیاز به پیکربندی روی سرور ایران دارد. لطفاً از بخش پرداخت کارت‌به‌کارت استفاده کنید.',
        },
        503
      );
    }

    // ------------------------------------------------------------------------
    // 6. COINS & ADMIN COIN MANAGEMENT
    // ------------------------------------------------------------------------
    if (pathname === '/api/coins/transactions' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth) return json({ error: 'احراز هویت الزامی است.' }, 401);

      const wantAll = url.searchParams.get('all') === 'true' && auth.user.role === 'admin';
      const query = wantAll
        ? 'order=created_at.desc'
        : `user_id=eq.${pgVal(auth.user.id)}&order=created_at.desc`;
      const rows = await sbSelect<DbCoinTxRow>(env, 'coin_transactions', query);
      return json({ transactions: rows.map(mapCoinTxRow) });
    }

    if (pathname === '/api/coins/topup-request' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth) return json({ error: 'احراز هویت الزامی است.' }, 401);

      const body = await readJsonBody<{ packageId?: string; coins?: number; note?: string }>(request);
      const settings = await getSiteSettings(env);

      let coins = 0;
      let priceToman = 0;
      if (body.packageId) {
        const pkg = (settings.coinSystem.packages || []).find((p) => p.id === body.packageId);
        if (!pkg) return json({ error: 'بسته انتخاب‌شده یافت نشد.' }, 400);
        coins = pkg.coins;
        priceToman = pkg.priceToman;
      } else {
        coins = Math.floor(Number(body.coins || 0));
        if (coins < 1) return json({ error: 'تعداد کوین نامعتبر است.' }, 400);
        priceToman = coins * Math.max(1000, Number(settings.coinSystem.unitPriceToman || 500000));
      }

      const [tx] = await sbInsert<DbCoinTxRow>(env, 'coin_transactions', {
        id: generateId('ctx'),
        user_id: auth.user.id,
        username: auth.user.username,
        user_full_name: auth.user.full_name,
        type: 'topup_request',
        amount: coins,
        price_toman: priceToman,
        package_id: body.packageId || null,
        description: `درخواست شارژ ${coins} کوین`,
        note: cleanText(body.note, 400) || null,
        status: 'pending',
        created_at: new Date().toISOString(),
      });

      return json({
        message: 'درخواست شارژ کوین ثبت شد. پیشنهاد می‌شود رسید واریزی را در بخش «پرداخت کارت‌به‌کارت» ارسال کنید.',
        transaction: mapCoinTxRow(tx),
      }, 201);
    }

    if (pathname === '/api/admin/coins/grant' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const body = await readJsonBody<{ userId?: string; amount?: number; note?: string }>(request);
      const amount = Math.floor(Number(body.amount || 0));
      if (!body.userId || amount === 0) {
        return json({ error: 'کاربر و مقدار غیرصفر کوین الزامی است.' }, 400);
      }

      const target = await sbSelectOne<DbUserRow>(env, 'users', `id=eq.${pgVal(body.userId)}`);
      if (!target) return json({ error: 'کاربر یافت نشد.' }, 404);

      const currentCoins = await ensureValidCoinBalance(env, target);
      const nextCoins = Math.max(0, currentCoins + amount);
      const signed = await updateUserCoinsSigned(env, target.id, nextCoins);

      await sbInsert(env, 'coin_transactions', {
        id: generateId('ctx'),
        user_id: target.id,
        username: target.username,
        user_full_name: target.full_name,
        type: amount > 0 ? 'admin_grant' : 'admin_deduct',
        amount,
        balance_after: signed.coins,
        signature: signed.signature,
        description: amount > 0 ? 'اعطای مستقیم کوین توسط مدیریت' : 'کسر کوین توسط مدیریت',
        note: cleanText(body.note, 400) || null,
        status: 'completed',
        created_at: new Date().toISOString(),
      });

      return json({
        ok: true,
        coins: signed.coins,
        message: `موجودی کوین ${target.full_name} با موفقیت به ${signed.coins} کوین بروزرسانی شد.`,
      });
    }

    const resolveCoinReqMatch = pathname.match(/^\/api\/admin\/coins\/requests\/([^/]+)\/resolve$/);
    if (resolveCoinReqMatch && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const txId = decodeURIComponent(resolveCoinReqMatch[1]);
      const body = await readJsonBody<{ approve?: boolean }>(request);
      const tx = await sbSelectOne<DbCoinTxRow>(env, 'coin_transactions', `id=eq.${pgVal(txId)}`);
      if (!tx) return json({ error: 'تراکنش یافت نشد.' }, 404);
      if (tx.status !== 'pending') return json({ error: 'این درخواست قبلاً بررسی شده است.' }, 409);

      if (body.approve) {
        const target = await sbSelectOne<DbUserRow>(env, 'users', `id=eq.${pgVal(tx.user_id)}`);
        if (target) {
          const currentCoins = await ensureValidCoinBalance(env, target);
          const signed = await updateUserCoinsSigned(env, target.id, currentCoins + Number(tx.amount));
          await sbUpdate(env, 'coin_transactions', `id=eq.${pgVal(txId)}`, {
            status: 'completed',
            balance_after: signed.coins,
            signature: signed.signature,
          });
        }
        return json({ ok: true, message: 'درخواست تایید و کوین به کیف پول کاربر اضافه شد.' });
      } else {
        await sbUpdate(env, 'coin_transactions', `id=eq.${pgVal(txId)}`, { status: 'rejected' });
        return json({ ok: true, message: 'درخواست شارژ کوین رد شد.' });
      }
    }

    const userCoinAccessMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/coin-access$/);
    if (userCoinAccessMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const userId = decodeURIComponent(userCoinAccessMatch[1]);
      const body = await readJsonBody<{ enabled?: boolean }>(request);
      const enabled = Boolean(body.enabled);
      await sbUpdate(env, 'users', `id=eq.${pgVal(userId)}`, { coin_enabled: enabled });
      return json({ ok: true, enabled, message: `دسترسی کوین کاربر ${enabled ? 'فعال' : 'غیرفعال'} شد.` });
    }

    const userCodeAccessMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/code-access$/);
    if (userCodeAccessMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const userId = decodeURIComponent(userCodeAccessMatch[1]);
      const body = await readJsonBody<{ enabled?: boolean }>(request);
      const enabled = Boolean(body.enabled);
      await sbUpdate(env, 'users', `id=eq.${pgVal(userId)}`, { code_widget_enabled: enabled });
      return json({
        ok: true,
        enabled,
        message: `مجوز ارسال کد تعاملی برای کاربر ${enabled ? 'فعال' : 'غیرفعال'} شد.`,
      });
    }

    // ------------------------------------------------------------------------
    // 7. CHAT SYSTEM (Preserves Live HTML/CSS/JS Code Widgets + Media Proxy)
    // ------------------------------------------------------------------------
    if (pathname === '/api/chat/threads' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      const contactQuery = cleanText(url.searchParams.get('contact'), 60);

      if (auth?.user.role === 'admin') {
        const threads = await loadThreadsWithMessages(env, '');
        return json({ threads });
      }

      if (auth) {
        const threads = await loadThreadsWithMessages(env, `user_id=eq.${pgVal(auth.user.id)}`);
        return json({ threads });
      }

      if (contactQuery) {
        const norm = normalizeIranianPhone(contactQuery);
        if (norm.length === 11) {
          const threads = await loadThreadsWithMessages(
            env,
            `customer_contact=ilike.${pgVal(`*${norm}*`)}`
          );
          return json({ threads });
        }
      }

      return json({ threads: [] });
    }

    const singleThreadMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)$/);
    if (singleThreadMatch && method === 'GET') {
      const auth = await resolveAuth(request, env);
      const threadId = decodeURIComponent(singleThreadMatch[1]);
      const threadRow = await sbSelectOne<DbChatThreadRow>(
        env,
        'chat_threads',
        `id=eq.${pgVal(threadId)}`
      );
      if (!threadRow) return json({ error: 'گفت‌وگو یافت نشد.' }, 404);

      if (auth?.user.role !== 'admin') {
        if (threadRow.user_id && (!auth || auth.user.id !== threadRow.user_id)) {
          return json({ error: 'شما مجاز به مشاهده این گفت‌وگو نیستید.' }, 403);
        }
      }

      if (auth?.user.role === 'admin' && threadRow.unread_by_admin > 0) {
        await sbUpdate(env, 'chat_threads', `id=eq.${pgVal(threadId)}`, { unread_by_admin: 0 }).catch(() => {});
        threadRow.unread_by_admin = 0;
      } else if (auth && auth.user.role !== 'admin' && threadRow.unread_by_user > 0) {
        await sbUpdate(env, 'chat_threads', `id=eq.${pgVal(threadId)}`, { unread_by_user: 0 }).catch(() => {});
        threadRow.unread_by_user = 0;
      }

      const msgs = await sbSelect<DbChatMessageRow>(
        env,
        'chat_messages',
        `thread_id=eq.${pgVal(threadId)}&order=timestamp.asc`
      );
      return json({ thread: mapChatThreadRow(threadRow, msgs) });
    }

    if (singleThreadMatch && method === 'DELETE') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const threadId = decodeURIComponent(singleThreadMatch[1]);
      await sbDelete(env, 'chat_threads', `id=eq.${pgVal(threadId)}`);
      return json({ ok: true });
    }

    if (pathname === '/api/chat/threads' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      const body = await readJsonBody<{
        userId?: string;
        customerName?: string;
        customerContact?: string;
        customerPhone?: string;
        subject?: string;
        orderId?: string;
        orderTitle?: string;
        initialMessage?: string;
        attachments?: ChatAttachment[];
      }>(request);

      const isAdminSender = auth?.user.role === 'admin';
      const customerName = cleanText(body.customerName || auth?.user.full_name, 100);
      const customerContact = cleanText(body.customerContact || body.customerPhone || auth?.user.phone, 180);
      const subject = cleanText(body.subject, 200) || 'درخواست و گفت‌وگوی جدید';
      const initialText = cleanText(body.initialMessage, 4000);
      const safeAttachments = Array.isArray(body.attachments)
        ? body.attachments.filter((a) => a && typeof a.url === 'string' && a.url.startsWith('/api/media/'))
        : [];

      if (!customerName || !customerContact) {
        return json({ error: 'نام و اطلاعات تماس الزامی است.' }, 400);
      }
      if (!initialText && safeAttachments.length === 0) {
        return json({ error: 'متن پیام یا فایل پیوست الزامی است.' }, 400);
      }

      const nowIso = new Date().toISOString();
      const threadId = generateId('thr');
      const [createdThread] = await sbInsert<DbChatThreadRow>(env, 'chat_threads', {
        id: threadId,
        user_id: isAdminSender ? body.userId || null : auth?.user.id || null,
        customer_name: customerName,
        customer_contact: customerContact,
        subject,
        order_id: cleanText(body.orderId, 80) || null,
        order_title: cleanText(body.orderTitle, 180) || null,
        status: 'open',
        allow_user_code: false,
        unread_by_admin: isAdminSender ? 0 : 1,
        unread_by_user: isAdminSender ? 1 : 0,
        created_at: nowIso,
        updated_at: nowIso,
      });

      const [createdMsg] = await sbInsert<DbChatMessageRow>(env, 'chat_messages', {
        id: generateId('msg'),
        thread_id: threadId,
        sender_role: isAdminSender ? 'admin' : 'user',
        sender_name: isAdminSender ? 'مدیریت استودیو' : customerName,
        text: initialText,
        attachments: safeAttachments,
        code_widget: null,
        read: false,
        timestamp: nowIso,
      });

      return json({ thread: mapChatThreadRow(createdThread, [createdMsg]) }, 201);
    }

    const threadMsgMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)\/messages$/);
    if (threadMsgMatch && method === 'POST') {
      const auth = await resolveAuth(request, env);
      const threadId = decodeURIComponent(threadMsgMatch[1]);
      const threadRow = await sbSelectOne<DbChatThreadRow>(
        env,
        'chat_threads',
        `id=eq.${pgVal(threadId)}`
      );
      if (!threadRow) return json({ error: 'گفت‌وگو یافت نشد.' }, 404);

      const isAdminSender = auth?.user.role === 'admin';
      if (!isAdminSender && threadRow.user_id && (!auth || auth.user.id !== threadRow.user_id)) {
        return json({ error: 'شما مجاز به ارسال پیام در این گفت‌وگو نیستید.' }, 403);
      }
      if (!isAdminSender && threadRow.status === 'closed') {
        return json({ error: 'این گفت‌وگو توسط مدیریت بسته شده است.' }, 400);
      }

      const body = await readJsonBody<{
        text?: string;
        attachments?: ChatAttachment[];
        codeWidget?: { title?: string; html?: string; css?: string; js?: string };
      }>(request);

      const text = cleanText(body.text, 4000);
      const safeAttachments = Array.isArray(body.attachments)
        ? body.attachments.filter((a) => a && typeof a.url === 'string' && a.url.startsWith('/api/media/'))
        : [];

      let validatedWidget: ReturnType<typeof sanitizeAndValidateCodeWidget>['widget'] | null = null;
      if (body.codeWidget) {
        const allowed = canUserSendCodeWidget({
          role: isAdminSender ? 'admin' : auth ? 'client' : 'guest',
          threadAllowUserCode: Boolean(threadRow.allow_user_code),
          userCodeWidgetEnabled: Boolean(auth?.user.code_widget_enabled),
        });
        if (!allowed) {
          return json(
            { error: 'امکان ارسال کد تعاملی در این گفت‌وگو فقط برای مدیریت یا کاربران دارای مجوز فعال است.' },
            403
          );
        }
        const check = sanitizeAndValidateCodeWidget(body.codeWidget);
        if (!check.valid || !check.widget) {
          return json({ error: check.error || 'ساختار کد ارسالی معتبر نیست.' }, 400);
        }
        validatedWidget = check.widget;
      }

      if (!text && safeAttachments.length === 0 && !validatedWidget) {
        return json({ error: 'پیام نمی‌تواند خالی باشد.' }, 400);
      }

      const nowIso = new Date().toISOString();
      await sbInsert<DbChatMessageRow>(env, 'chat_messages', {
        id: generateId('msg'),
        thread_id: threadId,
        sender_role: isAdminSender ? 'admin' : 'user',
        sender_name: isAdminSender
          ? 'مدیریت استودیو'
          : auth?.user.full_name || threadRow.customer_name,
        text: text || (validatedWidget ? `📊 ${validatedWidget.title || 'خروجی تعاملی استودیو'}` : ''),
        attachments: safeAttachments,
        code_widget: validatedWidget,
        read: false,
        timestamp: nowIso,
      });

      const [updatedThread] = await sbUpdate<DbChatThreadRow>(
        env,
        'chat_threads',
        `id=eq.${pgVal(threadId)}`,
        {
          updated_at: nowIso,
          unread_by_admin: isAdminSender ? 0 : (threadRow.unread_by_admin || 0) + 1,
          unread_by_user: isAdminSender ? (threadRow.unread_by_user || 0) + 1 : 0,
        }
      );

      const msgs = await sbSelect<DbChatMessageRow>(
        env,
        'chat_messages',
        `thread_id=eq.${pgVal(threadId)}&order=timestamp.asc`
      );
      return json({ thread: mapChatThreadRow(updatedThread || threadRow, msgs) }, 201);
    }

    const threadStatusMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)\/status$/);
    if (threadStatusMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const threadId = decodeURIComponent(threadStatusMatch[1]);
      const body = await readJsonBody<{ status?: 'open' | 'closed' }>(request);
      const nextStatus = body.status === 'closed' ? 'closed' : 'open';
      await sbUpdate(env, 'chat_threads', `id=eq.${pgVal(threadId)}`, { status: nextStatus });
      return json({ ok: true, status: nextStatus });
    }

    const threadCodeAccessMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)\/code-access$/);
    if (threadCodeAccessMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const threadId = decodeURIComponent(threadCodeAccessMatch[1]);
      const body = await readJsonBody<{ allowUserCode?: boolean }>(request);
      const allowUserCode = Boolean(body.allowUserCode);
      await sbUpdate(env, 'chat_threads', `id=eq.${pgVal(threadId)}`, {
        allow_user_code: allowUserCode,
      });
      return json({
        ok: true,
        allowUserCode,
        message: allowUserCode
          ? 'ارسال کد تعاملی برای کاربر در این گفت‌وگو فعال شد.'
          : 'ارسال کد تعاملی برای کاربر غیرفعال شد.',
      });
    }

    // ------------------------------------------------------------------------
    // 8. TESTIMONIALS
    // ------------------------------------------------------------------------
    if (pathname === '/api/testimonials' && method === 'GET') {
      const rows = await sbSelect<DbTestimonialRow>(
        env,
        'testimonials',
        'status=eq.approved&order=created_at.desc'
      );
      return json({ testimonials: rows.map(mapTestimonialRow) });
    }

    if (pathname === '/api/testimonials' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      const body = await readJsonBody<{
        name?: string;
        role?: string;
        company?: string;
        service?: string;
        category?: '3d' | 'branding' | 'web';
        outcome?: string;
        rating?: number;
        quote?: string;
        orderId?: string;
        trackingCode?: string;
      }>(request);

      const name = cleanText(body.name || auth?.user.full_name, 80);
      const quote = cleanText(body.quote, 1200);
      if (!name || !quote) {
        return json({ error: 'نام و متن تجربه/نظر الزامی است.' }, 400);
      }

      const [created] = await sbInsert<DbTestimonialRow>(env, 'testimonials', {
        id: generateId('tst'),
        category: body.category === 'web' || body.category === 'branding' ? body.category : '3d',
        name,
        role: cleanText(body.role, 80) || 'کارفرما',
        company: cleanText(body.company, 100) || 'سفارش اختصاصی',
        service: cleanText(body.service, 140) || 'خدمات استودیو کانسپت',
        outcome: cleanText(body.outcome, 240) || 'تحویل با کیفیت بالا',
        rating: Math.max(1, Math.min(5, Math.round(Number(body.rating || 5)))),
        date: new Date().toLocaleDateString('fa-IR'),
        quote,
        status: 'pending',
        verified: Boolean(body.orderId),
        user_id: auth?.user.id || null,
        order_id: cleanText(body.orderId, 80) || null,
        tracking_code: cleanText(body.trackingCode, 40) || null,
        created_at: new Date().toISOString(),
      });

      return json(
        {
          message: 'نظر شما ثبت شد و پس از تایید مدیریت در سایت منتشر خواهد شد.',
          testimonial: mapTestimonialRow(created),
        },
        201
      );
    }

    if (pathname === '/api/admin/testimonials' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const rows = await sbSelect<DbTestimonialRow>(env, 'testimonials', 'order=created_at.desc');
      return json({
        testimonials: rows.map(mapTestimonialRow),
        stats: {
          total: rows.length,
          approved: rows.filter((r) => r.status === 'approved').length,
          pending: rows.filter((r) => r.status === 'pending').length,
          rejected: rows.filter((r) => r.status === 'rejected').length,
        },
      });
    }

    if (pathname === '/api/admin/testimonials' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const body = await readJsonBody<{
        name?: string;
        role?: string;
        company?: string;
        service?: string;
        category?: '3d' | 'branding' | 'web';
        outcome?: string;
        rating?: number;
        quote?: string;
      }>(request);

      const [created] = await sbInsert<DbTestimonialRow>(env, 'testimonials', {
        id: generateId('tst'),
        category: body.category === 'web' || body.category === 'branding' ? body.category : '3d',
        name: cleanText(body.name, 80),
        role: cleanText(body.role, 80) || 'کارفرما',
        company: cleanText(body.company, 100) || 'برند همکار',
        service: cleanText(body.service, 140) || 'خدمات استودیو کانسپت',
        outcome: cleanText(body.outcome, 240) || 'تحویل با کیفیت سینمایی',
        rating: Math.max(1, Math.min(5, Math.round(Number(body.rating || 5)))),
        date: new Date().toLocaleDateString('fa-IR'),
        quote: cleanText(body.quote, 1200),
        status: 'approved',
        verified: true,
        created_at: new Date().toISOString(),
      });
      return json({ testimonial: mapTestimonialRow(created), message: 'نظر در سایت منتشر شد.' }, 201);
    }

    const adminTestiStatusMatch = pathname.match(/^\/api\/admin\/testimonials\/([^/]+)\/status$/);
    if (adminTestiStatusMatch && method === 'PATCH') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const id = decodeURIComponent(adminTestiStatusMatch[1]);
      const body = await readJsonBody<{ status?: 'approved' | 'rejected' | 'pending' }>(request);
      const nextStatus = body.status === 'approved' || body.status === 'rejected' ? body.status : 'pending';
      await sbUpdate(env, 'testimonials', `id=eq.${pgVal(id)}`, { status: nextStatus });
      return json({ ok: true, message: 'وضعیت نظر بروزرسانی شد.' });
    }

    const adminTestiDeleteMatch = pathname.match(/^\/api\/admin\/testimonials\/([^/]+)$/);
    if (adminTestiDeleteMatch && method === 'DELETE') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const id = decodeURIComponent(adminTestiDeleteMatch[1]);
      await sbDelete(env, 'testimonials', `id=eq.${pgVal(id)}`);
      return json({ ok: true, message: 'نظر حذف شد.' });
    }

    // ------------------------------------------------------------------------
    // 9. ADMIN USERS, STATS, PASSWORD & BACKUP
    // ------------------------------------------------------------------------
    if (pathname === '/api/admin/users' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);
      const [users, orders] = await Promise.all([
        sbSelect<DbUserRow>(env, 'users', 'order=created_at.desc'),
        sbSelect<Pick<DbOrderRow, 'user_id' | 'calculated_price' | 'status'>>(
          env,
          'orders',
          'select=user_id,calculated_price,status'
        ),
      ]);

      const enriched = users.map((u) => {
        const userOrders = orders.filter((o) => o.user_id === u.id);
        return {
          ...mapUserToProfile(u),
          ordersCount: userOrders.length,
          totalSpent: userOrders
            .filter((o) => o.status !== 'cancelled')
            .reduce((sum, o) => sum + Number(o.calculated_price || 0), 0),
        };
      });

      return json({ users: enriched });
    }

    if (pathname === '/api/admin/stats' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const [orders, users, payments] = await Promise.all([
        sbSelect<Pick<DbOrderRow, 'status' | 'calculated_price'>>(env, 'orders', 'select=status,calculated_price'),
        sbSelect<Pick<DbUserRow, 'coins'>>(env, 'users', 'select=coins'),
        sbSelect<Pick<DbPaymentRequestRow, 'status'>>(env, 'payment_requests', 'select=status'),
      ]);

      return json({
        totalOrders: orders.length,
        totalRevenue: orders
          .filter((o) => o.status !== 'cancelled')
          .reduce((sum, o) => sum + Number(o.calculated_price || 0), 0),
        completedRevenue: orders
          .filter((o) => o.status === 'completed')
          .reduce((sum, o) => sum + Number(o.calculated_price || 0), 0),
        totalUsers: users.length,
        pendingOrders: orders.filter((o) => o.status === 'pending').length,
        inProgressOrders: orders.filter((o) => o.status === 'in_progress').length,
        completedOrders: orders.filter((o) => o.status === 'completed').length,
        cancelledOrders: orders.filter((o) => o.status === 'cancelled').length,
        totalMintedCoins: users.reduce((sum, u) => sum + Number(u.coins || 0), 0),
        pendingTopupRequests: payments.filter((p) => p.status === 'pending').length,
      });
    }

    if (pathname === '/api/admin/change-password' && method === 'PUT') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const body = await readJsonBody<{ newPassword?: string; newUsername?: string }>(request);
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return json({ error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.' }, 400);
      }

      const { salt, hash } = await hashPasswordPBKDF2(newPassword);
      const patch: Record<string, unknown> = { password_hash: hash, salt };
      if (body.newUsername && cleanText(body.newUsername, 40).length >= 3) {
        patch.username = cleanText(body.newUsername, 40).toLowerCase();
      }
      await sbUpdate(env, 'users', `id=eq.${pgVal(auth.user.id)}`, patch);
      return json({ ok: true, message: 'مشخصات امنیتی مدیر بروزرسانی شد.' });
    }

    if (pathname === '/api/admin/backup' && method === 'GET') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const [services, settings, orders, coinTransactions, paymentRequests, testimonials] =
        await Promise.all([
          sbSelect(env, 'services', 'order=sort_order.asc'),
          getSiteSettings(env),
          sbSelect(env, 'orders', 'order=created_at.desc'),
          sbSelect(env, 'coin_transactions', 'order=created_at.desc'),
          sbSelect(env, 'payment_requests', 'order=created_at.desc'),
          sbSelect(env, 'testimonials', 'order=created_at.desc'),
        ]);

      return json(
        {
          exportedAt: new Date().toISOString(),
          version: 'cloudflare-supabase-v1',
          settings,
          services,
          orders,
          coinTransactions,
          paymentRequests,
          testimonials,
        },
        200,
        {
          'Content-Disposition': `attachment; filename="concept-studio-backup-${new Date()
            .toISOString()
            .slice(0, 10)}.json"`,
        }
      );
    }

    if (pathname === '/api/admin/backup/restore' && method === 'POST') {
      const auth = await resolveAuth(request, env);
      if (!auth || auth.user.role !== 'admin') return json({ error: 'دسترسی مدیریت الزامی است.' }, 403);

      const body = await readJsonBody<{ settings?: Record<string, unknown> }>(request);
      if (body.settings && typeof body.settings === 'object') {
        const s = body.settings as Record<string, unknown>;
        await sbUpsert(
          env,
          'settings',
          {
            id: 'main',
            show_prices: s.showPrices !== false,
            telegram_url: String(s.telegramUrl || ''),
            bale_url: String(s.baleUrl || ''),
            coin_system: s.coinSystem || {},
            promo_banner: s.promoBanner || {},
            payment_gateway: s.paymentGateway || {},
            updated_at: new Date().toISOString(),
          },
          'id'
        );
      }
      return json({ ok: true, message: 'تنظیمات پشتیبان با موفقیت بازگردانی شد.' });
    }

    return json({ error: `مسیر API یافت نشد: ${method} ${pathname}` }, 404);
  } catch (err) {
    if (err instanceof SupabaseError) {
      return json(
        { error: 'خطای ارتباط با پایگاه داده Supabase.', details: err.message },
        err.status >= 400 && err.status < 600 ? err.status : 500
      );
    }
    return json(
      { error: err instanceof Error ? err.message : 'خطای داخلی سرور' },
      500
    );
  }
}
