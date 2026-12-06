-- =============================================================================
-- CONCEPT STUDIO — PostgreSQL / Supabase Production Schema
-- Zero-Cost, Iran-Accessible Serverless Architecture
-- Run this entire script inside Supabase SQL Editor (safe & idempotent).
-- =============================================================================
-- NOTE ON INITIAL ADMIN ACCOUNT:
-- The Cloudflare Pages Functions backend (`functions/api/[[route]].ts`)
-- automatically checks if the `users` table is empty on first boot/login and
-- seeds the initial admin account:
--   username: admin
--   password: admin123  (hashed via Web Standard PBKDF2-SHA256, 100k iterations,
--                        16-byte random salt + HMAC-SHA256 coin wallet signature)
-- Please change the admin password immediately after your first login from
-- Admin Panel -> Settings -> Change Admin Password.
-- =============================================================================

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('admin', 'client')),
  coins INTEGER NOT NULL DEFAULT 0,
  coin_signature TEXT,
  coin_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  code_widget_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_phone ON users (phone);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

-- 2. SESSIONS (Persistent Bearer Token Auth)
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'client')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

-- 3. SERVICES
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  detailed_description TEXT,
  category TEXT NOT NULL,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  starting_price BIGINT NOT NULL DEFAULT 0,
  delivery_time TEXT NOT NULL DEFAULT '',
  delivery_note TEXT,
  popular BOOLEAN NOT NULL DEFAULT FALSE,
  deliverables JSONB NOT NULL DEFAULT '[]'::jsonb,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  featured_tag TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_services_sort ON services (sort_order, number);

-- 4. SETTINGS (Single Row: id = 'main')
CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  show_prices BOOLEAN NOT NULL DEFAULT TRUE,
  telegram_url TEXT NOT NULL DEFAULT 'https://t.me/concept_studio',
  bale_url TEXT NOT NULL DEFAULT '',
  coin_system JSONB NOT NULL DEFAULT '{}'::jsonb,
  promo_banner JSONB NOT NULL DEFAULT '{}'::jsonb,
  payment_gateway JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. ORDERS
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  tracking_code TEXT UNIQUE NOT NULL,
  service_id TEXT NOT NULL,
  service_title TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_contact TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'express', 'vip')),
  calculated_price BIGINT NOT NULL DEFAULT 0,
  paid_with_coins BOOLEAN NOT NULL DEFAULT FALSE,
  coins_spent INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending_review', 'paid')),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  admin_note TEXT,
  delivery_link TEXT,
  user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_tracking_code ON orders (tracking_code);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);

-- 6. COIN TRANSACTIONS
CREATE TABLE IF NOT EXISTS coin_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  user_full_name TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER,
  price_toman BIGINT,
  package_id TEXT,
  signature TEXT,
  description TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'pending', 'rejected', 'approved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coin_tx_user_id ON coin_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_coin_tx_status ON coin_transactions (status);
CREATE INDEX IF NOT EXISTS idx_coin_tx_created_at ON coin_transactions (created_at DESC);

-- 7. PAYMENT REQUESTS (Card-to-Card Receipt Verification)
-- NOTE: Stores ONLY metadata + Google Drive fileId + internal proxy path `/api/media/{fileId}`.
-- NEVER stores Base64 image blobs in Supabase.
CREATE TABLE IF NOT EXISTS payment_requests (
  id TEXT PRIMARY KEY,
  tracking_code TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  user_full_name TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('coin_topup', 'order_payment', 'direct_payment')),
  amount_toman BIGINT NOT NULL,
  package_id TEXT,
  coins_requested INTEGER,
  order_id TEXT,
  order_tracking_code TEXT,
  card_last4 TEXT,
  reference_code TEXT,
  note TEXT,
  receipt_file_id TEXT NOT NULL,
  receipt_url TEXT NOT NULL,
  receipt_mime_type TEXT,
  receipt_file_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note TEXT,
  resolved_by TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payment_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payment_requests (status);
CREATE INDEX IF NOT EXISTS idx_payments_created_at ON payment_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payment_requests (order_id);

-- 8. CHAT THREADS
CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  customer_name TEXT NOT NULL,
  customer_contact TEXT NOT NULL,
  subject TEXT NOT NULL,
  order_id TEXT,
  order_title TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  allow_user_code BOOLEAN NOT NULL DEFAULT FALSE,
  unread_by_admin INTEGER NOT NULL DEFAULT 0,
  unread_by_user INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_threads_user_id ON chat_threads (user_id);
CREATE INDEX IF NOT EXISTS idx_chat_threads_updated_at ON chat_threads (updated_at DESC);

-- 9. CHAT MESSAGES
-- Attachments store `/api/media/{fileId}` proxy URLs (zero Base64 in PostgreSQL).
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('admin', 'user')),
  sender_name TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  code_widget JSONB,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_id ON chat_messages (thread_id, timestamp ASC);

-- 10. TESTIMONIALS
CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT '3d' CHECK (category IN ('3d', 'branding', 'web')),
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT '',
  avatar_color TEXT,
  initials TEXT,
  outcome TEXT NOT NULL DEFAULT '',
  rating INTEGER NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
  date TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  user_id TEXT,
  order_id TEXT,
  tracking_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_testimonials_status ON testimonials (status, created_at DESC);

-- 11. LOGIN RATE LIMIT TRACKING
CREATE TABLE IF NOT EXISTS login_attempts (
  identifier TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ
);

-- =============================================================================
-- DEFAULT SEED DATA (Idempotent: safe to re-run)
-- =============================================================================

INSERT INTO settings (
  id,
  show_prices,
  telegram_url,
  bale_url,
  coin_system,
  promo_banner,
  payment_gateway
) VALUES (
  'main',
  TRUE,
  'https://t.me/concept_studio',
  '',
  '{
    "enabled": false,
    "coinName": "کوین استودیو",
    "coinSymbol": "CSC",
    "activeDesign": "royal_crest",
    "unitPriceToman": 500000,
    "packages": [
      {
        "id": "pkg_1",
        "coins": 1,
        "coinAmount": 1,
        "priceToman": 500000,
        "title": "تک‌کوین پایه استودیو",
        "subtitle": "معادل پایه هر ۱ واحد سکه استودیو",
        "badge": "نرخ پایه ۱ کوین",
        "designId": "royal_crest",
        "isActive": true
      },
      {
        "id": "pkg_2",
        "coins": 5,
        "coinAmount": 5,
        "priceToman": 2350000,
        "title": "بسته نقره‌ای سایبر (۵ کوین)",
        "subtitle": "طرح آماده ۱ — اقتصادی ویژه سفارش‌های گرافیک و تیزر",
        "badge": "طرح آماده ۱ — اقتصادی",
        "designId": "cyber_hex",
        "isActive": true
      },
      {
        "id": "pkg_3",
        "coins": 10,
        "coinAmount": 10,
        "priceToman": 4500000,
        "title": "بسته طلایی سولار (۱۰ کوین)",
        "subtitle": "طرح آماده ۲ — ۱۰٪ ارزش بیشتر برای پروژه‌های سه‌بعدی و موشن",
        "badge": "طرح آماده ۲ — محبوب‌ترین",
        "designId": "solar_nova",
        "popular": true,
        "isActive": true
      },
      {
        "id": "pkg_4",
        "coins": 25,
        "coinAmount": 25,
        "priceToman": 10500000,
        "title": "بسته امپریال VIP (۲۵ کوین)",
        "subtitle": "طرح آماده ۳ — تخفیف سازمانی + اولویت بررسی VIP",
        "badge": "طرح آماده ۳ — سازمانی",
        "designId": "imperial_shield",
        "isActive": true
      }
    ]
  }'::jsonb,
  '{
    "enabled": false,
    "text": "حراج ویژه فصل: تا ۲۰٪ تخفیف روی پکیج‌های طراحی هویت بصری و پلتفرم‌های دیجیتال نسل بعدی!",
    "badgeText": "پیشنهاد ویژه",
    "stickyOnScroll": true,
    "linkText": "مشاهده خدمات",
    "linkUrl": "#services",
    "linkHash": "#services"
  }'::jsonb,
  '{
    "onlineEnabled": false,
    "activeProvider": "zarinpal",
    "sandboxMode": false,
    "zarinpalMerchantId": "",
    "zibalMerchantId": "",
    "customPaymentUrl": "",
    "cardToCardEnabled": true,
    "cardNumber": "",
    "shebaNumber": "IR240130100000000057446210",
    "cardHolderName": "مدیریت استودیو دیزاین کانسپت",
    "bankName": "بانک ملت / سامان",
    "paymentInstruction": "لطفاً مبلغ مورد نظر را به شماره شبا یا شماره کارت زیر واریز کرده و تصویر رسید پرداخت را در صفحه اختصاصی کارت‌به‌کارت بارگذاری نمایید. وضعیت تایید از بخش «تاریخچه پرداخت‌ها» قابل پیگیری است."
  }'::jsonb
) ON CONFLICT (id) DO NOTHING;

-- Seed 10 Default Studio Services
INSERT INTO services (
  id, number, title, subtitle, description, detailed_description,
  category, tags, starting_price, delivery_time, delivery_note,
  popular, deliverables, discount_percent, is_active, sort_order
) VALUES
  (
    'photo-design', '01',
    'طراحی عکس و کامپوزیت حرفه‌ای',
    'Photo Design & Visual Art',
    'تبدیل تصاویر محصول و برند شما به آثاری لوکس با وضوح 8K و نورپردازی سینمایی؛ نمایش واقعی ارزش محصول و چند برابر کردن تاثیرگذاری آن با نمایش حرفه‌ای و بهینه.',
    'تصویر، ویترین اصلی برند شماست. هدف این خدمت اغراق یا تبلیغات غیرواقعی نیست؛ بلکه نمایش واقعی ارزش محصول و چند برابر کردن تاثیرگذاری آن با نمایشی حرفه‌ای و بهینه است.',
    'design',
    '["نمایش واقعی ارزش محصول","تاثیرگذاری حداکثری","تصاویر با وضوح 8K","جلب اعتماد قطعی"]'::jsonb,
    3800000, 'معمولاً ۲ تا ۳ روز کاری',
    'زمان تحویل ممکن است بسته به حجم و جزئیات تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["فایل لایه‌باز PSD جهت استفاده آزاد در آینده","خروجی باکیفیت TIFF و JPG بدون افت کیفیت","۲ دور اصلاح و ویرایش رایگان بر اساس بازخورد شما","حق استفاده تجاری و تبلیغاتی نامحدود"]'::jsonb,
    0, TRUE, 1
  ),
  (
    'video-editing', '02',
    'ساخت و ادیت ویدیوی سینمایی',
    'Cinematic Video & Motion',
    'تولید تیزرهای ویدئویی با استاندارد رنگ و جلوه‌های سینمایی؛ نمایش واقعی ارزش اثر و روایت جذاب استانداردهای کیفی محصول در بالاترین سطح بصری.',
    'ویدیو مهم‌ترین رسانه برای بازتاب کیفیت و اصالت یک برند است. خروجی این خدمت، تیزری هیجان‌انگیز، خوش‌ریتم و چشم‌نواز است.',
    'video_audio',
    '["اصلاح رنگ سینمایی DaVinci","نمایش واقعی ارزش و اصالت","موشن‌گرافیک سه‌بعدی","صداگذاری پرکشش"]'::jsonb,
    7500000, 'معمولاً ۲ تا ۴ روز کاری',
    'زمان تحویل ممکن است با توجه به سناریو و زمان تدوین تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    TRUE,
    '["خروجی 4K UHD بهینه برای یوتیوب، اینستاگرام و وب‌سایت","طراحی صدا و موسیقی ارجینال متناسب با ریتم اثر","تیتراژ اختصاصی، زیرنویس پویا و کاور تبلیغاتی"]'::jsonb,
    0, TRUE, 2
  ),
  (
    'post-banner-design', '03',
    'طراحی پست و بنر تبلیغاتی',
    'Ad Creatives & Social Media Kits',
    'طراحی کاورها و بنرهای تبلیغاتی با رویکرد ارائه شفاف پیام؛ نمایش واقعی ارزش پیشنهادی برند شما در همان نگاه اول و ایجاد تمایز بصری ماندگار.',
    'هر پیامی برای اثرگذاری نیاز به بستری اصیل دارد. ما با چیدمان اصولی تیترها، هارمونی رنگ هدفمند و رعایت اصول بازاریابی بصری، بنرهایی خلق می‌کنیم که ارزش واقعی محصول شما را شفاف به نگاه مخاطب برسانند.',
    'design',
    '["نمایش واقعی ارزش پیشنهادی","انتقال سریع و شفاف پیام","قالب یکپارچه پست و استوری","جلوه حرفه‌ای و اصیل برند"]'::jsonb,
    2200000, 'معمولاً ۱ تا ۲ روز کاری',
    'زمان تحویل بسته به تعداد اسلایدها ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["ابعاد بهینه‌شده برای استوری، پست و بنرهای همسان وب","فایل سورس لایه‌باز PSD برای استفاده در کمپین‌های بعدی","راهنمای رنگ و تایپوگرافی اختصاصی برند شما"]'::jsonb,
    0, TRUE, 3
  ),
  (
    'product-3d-commercial', '04',
    'طراحی تصاویر تبلیغاتی محصولات',
    'Commercial 3D & Product Renders',
    'خلق صحنه‌های سه‌بعدی دقیق از محصولات با کیفیتی فراتر از عکاسی سنتی؛ نمایش واقعی ارزش، ظرافت متریال و جزییات ساخت کالا از ایده‌آل‌ترین زوایا.',
    'بدون هزینه‌های سنگین آتلیه و دکوراسیون، محصول شما در مدرن‌ترین محیط‌ها و از ایده‌آل‌ترین زوایا جلوه‌گری می‌کند.',
    'design',
    '["رندر سه‌بعدی با کیفیت عکس واقعی","نمایش ۳۶۰ درجه محصول","نمایش واقعی ارزش و جزییات","موکاپ بسته‌بندی اختصاصی"]'::jsonb,
    6000000, 'معمولاً ۲ تا ۳ روز کاری',
    'زمان تحویل با توجه به پیچیدگی مدل‌سازی و متریال ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    TRUE,
    '["تصاویر باکیفیت از زاویه‌های کلیدی و زوایای ۳۶۰ درجه","نسخه پس‌زمینه شفاف (PNG) برای سایت و بنرها","فایل‌های با رزولوشن فوق‌العاده بالا مناسب چاپ کاتالوگ و بیلبورد"]'::jsonb,
    0, TRUE, 4
  ),
  (
    'social-media-growth', '05',
    'تولید محتوا برای شبکه اجتماعی',
    'Full Social Media Strategy & Production',
    'تولید محتوای ویدئویی منسجم و اصیل؛ روایتگری مستمر و نمایش واقعی ارزش‌ها، قابلیت‌ها و نقاط تمایز برند شما برای مخاطبان وفادار.',
    'حضور موفق در شبکه‌های اجتماعی نیازمند اصالت و نمایش واقعی قابلیت‌هاست. شما صاحب تقویمی منسجم و ریلزهایی با سناریوی درگیرکننده می‌شوید.',
    'video_audio',
    '["نمایش واقعی ارزش‌های برند","ریلزهای استاندارد و پرمحتوا","تقویم انتشار منظم","روایتگری اصیل کسب‌وکار"]'::jsonb,
    12000000, 'برنامه دوره‌ای و منظم',
    'زمان‌بندی طبق تقویم محتوایی ماهانه تنظیم می‌شود، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["برنامه استراتژیک و تقویم محتوایی ۳۰ روزه","۱۲ ریلز کاملاً ادیت‌شده، موزیکال و آماده انتشار","متن کپشن حرفه‌ای و هشتگ‌های اختصاصی جهت اکسپلور"]'::jsonb,
    0, TRUE, 5
  ),
  (
    'voice-synthesis-audio', '06',
    'تبدیل متن به صدا و تولید محتوای صوتی',
    'AI Voice Synthesis & Studio Audio',
    'تولید محتوای صوتی و گویندگی با بیانی گرم و کاریزماتیک؛ رساندن شفاف صدا و نمایش واقعی ارزش پیام شما به گوش مخاطبان.',
    'صدا نیمی از تأثیرگذاری یک اثر را تشکیل می‌دهد. با این خدمت، محتواهای تبلیغاتی یا آموزشی شما صدایی رسا، جذاب و معتمد پیدا می‌کنند.',
    'video_audio',
    '["صدای گوینده کاریزماتیک","دوبله و ترجمه ویدیو","کیفیت استودیویی بدون نویز","نمایش رسا و واقعی ارزش پیام"]'::jsonb,
    3200000, 'معمولاً ۲۴ تا ۴۸ ساعت',
    'زمان تحویل بسته به تعداد دقایق متن ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["فایل صوتی استودیویی و پرقدرت (WAV و MP3)","هماهنگ‌سازی زمان‌بندی کلمات با تصاویر ویدیو","تنظیم افکت‌ها و موسیقی پس‌زمینه با تناسب دقیق"]'::jsonb,
    0, TRUE, 6
  ),
  (
    'luxury-web-development', '07',
    'طراحی سایت و لندینگ پیج اختصاصی',
    'Next-Gen Web & High-Speed Development',
    'راه‌اندازی وب‌سایتی فوق‌سریع و منحصربه‌فرد؛ نمایش واقعی ارزش، هویت بصری و اعتبار برند شما در بستری مدرن با تجربه کاربری روان و متمایز.',
    'وب‌سایت شما دفتر مرکزی دیجیتال و ویترین دائمی برند در دنیای اینترنت است. ما وب‌سایتی چشم‌نواز و مدرن بر پایه به‌روزترین تکنولوژی‌های روز دنیا می‌سازیم.',
    'dev_automation',
    '["سرعت لود زیر ۱ ثانیه","طراحی لوکس و اختصاصی","نمایش واقعی ارزش برند در وب","معماری مدرن و بهینه‌سازی گوگل"]'::jsonb,
    18000000, 'معمولاً ۵ تا ۱۰ روز کاری',
    'زمان تحویل بسته به تعداد صفحات و امکانات فنی ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    TRUE,
    '["تحویل کامل سورس کد اختصاصی بدون وابستگی","نمایش بی‌نقص و ریسپانسیو روی همه موبایل‌ها و کامپیوترها","داشبورد مدیریتی روان و فارسی برای تغییر سریع قیمت‌ها و متون","پشتیبانی فنی اختصاصی و پایداری عملکرد بدون قطعی"]'::jsonb,
    0, TRUE, 7
  ),
  (
    'business-automation', '08',
    'اتوماسیون و خودکار سازی کسب و کار ها',
    'Smart AI Workflow & System Integration',
    'اتصال هوشمند سیستم‌ها و پاسخگویی خودکار ۲۴ ساعته؛ ثبت دقیق سفارش‌ها، حذف خطاهای انسانی و ارج نهادن به زمان ارزشمند مشتریان و مدیریت.',
    'به جای اتلاف وقت در انجام امور تکراری، سیستمی منظم و خودکار پاسخگوی لحظه‌ای مشتریان خواهد بود.',
    'dev_automation',
    '["پاسخگویی آنی ۲۴ ساعته","ثبت بدون خطای درخواست‌ها","احترام به زمان ارزشمند مشتری","دقت بالا و بازدهی حداکثری"]'::jsonb,
    14000000, 'معمولاً ۳ تا ۷ روز کاری',
    'زمان استقرار متناسب با فرآیندهای کسب‌وکار ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["پایپ‌لاین کامل اتوماسیون ۲۴/۷ با معماری پایدار و بدون قطعی","آموزش سریع و جامع ویدیویی ویژه مدیریت و پرسنل","پنل گزارش‌گیری هوشمند برای رصد لحظه‌ای عملکرد سیستم"]'::jsonb,
    0, TRUE, 8
  ),
  (
    'digital-products-creation', '09',
    'ساخت و انتشار محصولات دیجیتال',
    'Digital Assets, Templates & UI Kits',
    'ساماندهی دانش و ایده‌های تخصصی در قالب محصولات دیجیتال استاندارد؛ نمایش واقعی ارزش تخصص شما با بسته‌بندی گرافیکی شایسته و بین‌المللی.',
    'یک بار تولید کنید و بی‌نهایت بار با افتخار عرضه نمایید؛ این قدرت واقعی دارایی‌های دیجیتال است.',
    'dev_automation',
    '["نمایش واقعی ارزش تخصص","استاندارد کیفی بین‌المللی","کیت‌های طراحی لوکس و آماده","ارائه شایسته دارایی‌های دیجیتال"]'::jsonb,
    9500000, 'معمولاً ۳ تا ۶ روز کاری',
    'زمان تحویل بسته به تعداد آیتم‌های پکیج ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    FALSE,
    '["فایل کامل محصول دیجیتال با استانداردهای بین‌المللی","کاورهای تبلیغاتی و بسته‌بندی گرافیکی حرفه‌ای","صفحه معرفی اختصاصی جهت شروع سریع بازاریابی و فروش"]'::jsonb,
    0, TRUE, 9
  ),
  (
    'custom-app-development', '10',
    'طراحی اپ‌های اختصاصی برای خودتان',
    'Custom Mobile & Web App Creation',
    'توسعه اپلیکیشن‌های اختصاصی مدرن؛ نمایش واقعی ارزش و توانمندی خدمات شما در گوشی هوشمند کاربران، با تجربه کاربری لذت‌بخش و ارتباط مستقیم و پایدار.',
    'با داشتن یک اپلیکیشن اختصاصی، مخاطبان شما در هر لحظه کیفیتی هم‌تراز برندهای پیشرو را لمس می‌کنند.',
    'dev_automation',
    '["اپلیکیشن موبایل اختصاصی","نمایش واقعی ارزش خدمات","ارتباط مستقیم و پایدار","استاندارد کیفی کلاس جهانی"]'::jsonb,
    22000000, 'معمولاً ۷ تا ۱۴ روز کاری',
    'زمان تحویل با توجه به ماژول‌های اپلیکیشن ممکن است تغییر کند، اما ما سعی می‌کنیم که در زمان خیلی سریع پروژه رو با حفظ کیفیت عالی به شما تحویل بدیم.',
    TRUE,
    '["نسخه نصبی موبایل و نسخه تحت وب اختصاصی برند شما","داشبورد جامع مدیریت سفارش‌ها، محصولات و مشتریان","سورس کد کامل، راهنمای انتشار در مارکت‌ها و پشتیبانی فنی"]'::jsonb,
    0, TRUE, 10
  )
ON CONFLICT (id) DO NOTHING;

-- Seed 3 Default Approved Testimonials
INSERT INTO testimonials (
  id, category, name, role, company, service, outcome, rating, date, quote, status, verified, tracking_code
) VALUES
  (
    't1', '3d', 'مهندس آرش کاظمی', 'مدیرعامل', 'هلدینگ ساختمانی آتیه‌سازان',
    'رندرینگ سه‌بعدی معماری و تیزر پرزنتیشن',
    'افزایش ۳ برابری پیش‌فروش واحدهای لوکس در ماه اول کمپین',
    5, 'پاییز ۱۴۰۳',
    'کیفیت نورپردازی و جزئیات متریال‌ها در رندرهای سه‌بعدی کانسپت استودیو در سطحی بود که سرمایه‌گذاران ما تصور می‌کردند فیلم‌برداری واقعی از پروژه تکمیل‌شده است. تحویل دقیقاً طبق زمان‌بندی انجام شد.',
    'approved', TRUE, 'STD-894120'
  ),
  (
    't2', 'web', 'دکتر سارا احمدی', 'موسس و مدیر برند', 'کلینیک تخصصی زیبایی اورانوس',
    'طراحی وب‌سایت اختصاصی و هویت بصری',
    'رشد ۲۱۰٪ رزرو نوبت آنلاین و سرعت لود زیر ۱ ثانیه',
    5, 'زمستان ۱۴۰۳',
    'قبل از همکاری با استودیو کانسپت، سایت قبلی ما کند بود و هیچ حسی از یک برند لوکس منتقل نمی‌کرد. طراحی جدید نه‌تنها از نظر بصری خیره‌کننده است، بلکه فرآیند نوبت‌دهی و جذب مراجعین را کاملاً خودکار کرده است.',
    'approved', TRUE, 'STD-753914'
  ),
  (
    't3', '3d', 'امیرحسین رضایی', 'مدیر مارکتینگ', 'برند ساعت و جواهرات رویال کرون',
    'تیزر تبلیغاتی سینمایی و موشن گرافیک VFX',
    'بیش از ۱.۴ میلیون بازدید ارگانیک و نرخ تعامل بی‌سابقه در اینستاگرام',
    5, 'زمستان ۱۴۰۳',
    'جلوه‌های ویژه بصری و صداگذاری سینمایی که تیم کانسپت روی تیزر محصول جدیدمان پیاده کرد، دقیقاً همان حس قدرت و پرستیژی بود که سال‌ها به دنبالش بودیم. قطعاً در تمام کمپین‌های بعدی کنارشان خواهیم بود.',
    'approved', TRUE, 'STD-612048'
  )
ON CONFLICT (id) DO NOTHING;
