/**
 * Default Settings & First-Boot Admin Seeding for Cloudflare Pages Functions
 */

import type {
  SiteSettings,
  CoinSystemSettings,
  PromoBannerSettings,
  PaymentGatewaySettings,
} from '../../src/types/index.ts';
import type { PagesEnv, DbSettingsRow, DbUserRow } from './types.ts';
import { sbSelect, sbInsert, sbUpsert } from './supabase.ts';
import { hashPasswordPBKDF2, computeCoinSignatureHMAC } from './crypto.ts';

export const DEFAULT_COIN_SYSTEM: CoinSystemSettings = {
  enabled: false,
  coinName: 'کوین استودیو',
  coinSymbol: 'CSC',
  activeDesign: 'royal_crest',
  unitPriceToman: 500000,
  packages: [
    {
      id: 'pkg_1',
      coins: 1,
      coinAmount: 1,
      priceToman: 500000,
      title: 'تک‌کوین پایه استودیو',
      subtitle: 'معادل پایه هر ۱ واحد سکه استودیو',
      badge: 'نرخ پایه ۱ کوین',
      designId: 'royal_crest',
      isActive: true,
    },
    {
      id: 'pkg_2',
      coins: 5,
      coinAmount: 5,
      priceToman: 2350000,
      title: 'بسته نقره‌ای سایبر (۵ کوین)',
      subtitle: 'طرح آماده ۱ — اقتصادی ویژه سفارش‌های گرافیک و تیزر',
      badge: 'طرح آماده ۱ — اقتصادی',
      designId: 'cyber_hex',
      isActive: true,
    },
    {
      id: 'pkg_3',
      coins: 10,
      coinAmount: 10,
      priceToman: 4500000,
      title: 'بسته طلایی سولار (۱۰ کوین)',
      subtitle: 'طرح آماده ۲ — ۱۰٪ ارزش بیشتر برای پروژه‌های سه‌بعدی و موشن',
      badge: 'طرح آماده ۲ — محبوب‌ترین',
      designId: 'solar_nova',
      popular: true,
      isActive: true,
    },
    {
      id: 'pkg_4',
      coins: 25,
      coinAmount: 25,
      priceToman: 10500000,
      title: 'بسته امپریال VIP (۲۵ کوین)',
      subtitle: 'طرح آماده ۳ — تخفیف سازمانی + اولویت بررسی VIP',
      badge: 'طرح آماده ۳ — سازمانی',
      designId: 'imperial_shield',
      isActive: true,
    },
  ],
};

export const DEFAULT_PROMO_BANNER: PromoBannerSettings = {
  enabled: false,
  text: 'حراج ویژه فصل: تا ۲۰٪ تخفیف روی پکیج‌های طراحی هویت بصری و پلتفرم‌های دیجیتال نسل بعدی!',
  badgeText: 'پیشنهاد ویژه',
  stickyOnScroll: true,
  linkText: 'مشاهده خدمات',
  linkUrl: '#services',
  linkHash: '#services',
};

export const DEFAULT_PAYMENT_GATEWAY: PaymentGatewaySettings = {
  onlineEnabled: false,
  activeProvider: 'zarinpal',
  sandboxMode: false,
  zarinpalMerchantId: '',
  zibalMerchantId: '',
  customPaymentUrl: '',
  cardToCardEnabled: true,
  cardNumber: '',
  shebaNumber: 'IR240130100000000057446210',
  cardHolderName: 'مدیریت استودیو دیزاین کانسپت',
  bankName: 'بانک ملت / سامان',
  paymentInstruction:
    'لطفاً مبلغ مورد نظر را به شماره شبا یا شماره کارت زیر واریز کرده و تصویر رسید پرداخت را در صفحه اختصاصی کارت‌به‌کارت بارگذاری نمایید. وضعیت تایید از بخش «تاریخچه پرداخت‌ها» قابل پیگیری است.',
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  showPrices: true,
  telegramUrl: 'https://t.me/concept_studio',
  baleUrl: '',
  coinSystem: DEFAULT_COIN_SYSTEM,
  promoBanner: DEFAULT_PROMO_BANNER,
  paymentGateway: DEFAULT_PAYMENT_GATEWAY,
};

export function normalizeSiteSettings(row?: DbSettingsRow | null): SiteSettings {
  if (!row) return JSON.parse(JSON.stringify(DEFAULT_SITE_SETTINGS));
  return {
    showPrices: row.show_prices !== false,
    telegramUrl: typeof row.telegram_url === 'string' ? row.telegram_url : DEFAULT_SITE_SETTINGS.telegramUrl,
    baleUrl: typeof row.bale_url === 'string' ? row.bale_url : '',
    coinSystem: {
      ...DEFAULT_COIN_SYSTEM,
      ...(row.coin_system || {}),
      packages:
        Array.isArray(row.coin_system?.packages) && row.coin_system.packages.length > 0
          ? row.coin_system.packages
          : DEFAULT_COIN_SYSTEM.packages,
    },
    promoBanner: {
      ...DEFAULT_PROMO_BANNER,
      ...(row.promo_banner || {}),
    },
    paymentGateway: {
      ...DEFAULT_PAYMENT_GATEWAY,
      ...(row.payment_gateway || {}),
      shebaNumber: row.payment_gateway?.shebaNumber || DEFAULT_PAYMENT_GATEWAY.shebaNumber,
    },
  };
}

export async function getSiteSettings(env: PagesEnv): Promise<SiteSettings> {
  const rows = await sbSelect<DbSettingsRow>(env, 'settings', 'id=eq.main&limit=1');
  if (rows.length > 0) {
    return normalizeSiteSettings(rows[0]);
  }
  await sbUpsert(env, 'settings', {
    id: 'main',
    show_prices: DEFAULT_SITE_SETTINGS.showPrices,
    telegram_url: DEFAULT_SITE_SETTINGS.telegramUrl,
    bale_url: DEFAULT_SITE_SETTINGS.baleUrl,
    coin_system: DEFAULT_SITE_SETTINGS.coinSystem,
    promo_banner: DEFAULT_SITE_SETTINGS.promoBanner,
    payment_gateway: DEFAULT_SITE_SETTINGS.paymentGateway,
  });
  return JSON.parse(JSON.stringify(DEFAULT_SITE_SETTINGS));
}

/**
 * Ensure initial admin account (`admin` / `admin123`) is automatically seeded
 * ONLY when the `users` table is completely empty on first boot.
 */
export async function ensureInitialAdminSeeded(env: PagesEnv): Promise<void> {
  const existing = await sbSelect<Pick<DbUserRow, 'id'>>(env, 'users', 'select=id&limit=1');
  if (existing.length > 0) return;

  const { salt, hash } = await hashPasswordPBKDF2('admin123');
  const hmacSecret = env.COIN_HMAC_SECRET || 'concept_studio_fallback_secret';
  const adminId = 'admin-1';
  const initialCoins = 500;
  const coinSignature = await computeCoinSignatureHMAC(adminId, initialCoins, hmacSecret);

  try {
    await sbInsert(env, 'users', {
      id: adminId,
      username: 'admin',
      password_hash: hash,
      salt,
      full_name: 'مدیر ارشد استودیو',
      phone: '09120000000',
      role: 'admin',
      coins: initialCoins,
      coin_signature: coinSignature,
      coin_enabled: true,
      code_widget_enabled: true,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Ignore race condition if another concurrent request seeded admin first
  }
}
