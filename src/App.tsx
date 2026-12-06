import React, { useState, useEffect, Suspense } from 'react';
import { TopBar } from './components/TopBar';
import { PromoHeaderBanner } from './components/PromoHeaderBanner';
import { HeroSection } from './components/HeroSection';
import { StudioHighlights } from './components/StudioHighlights';
import { ServicesSection } from './components/ServicesSection';
import { AuthModal } from './components/AuthModal';
import { Footer } from './components/Footer';
import { CustomInteractiveCursor } from './components/CustomInteractiveCursor';
import { ServiceItem, CoinSystemSettings, PromoBannerSettings } from './types';
import { studioServices } from './data/services';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { apiFetch as fetch } from './utils/offlineApiBridge';
import { lazyWithRetry } from './utils/lazyWithRetry';

const ThreeHeroCanvas = lazyWithRetry(() =>
  import('./components/ThreeHeroCanvas').then((m) => ({ default: m.ThreeHeroCanvas }))
);
const QuickEstimatorSection = lazyWithRetry(() =>
  import('./components/QuickEstimatorSection').then((m) => ({ default: m.QuickEstimatorSection }))
);
const WorkflowStepsSection = lazyWithRetry(() =>
  import('./components/WorkflowStepsSection').then((m) => ({ default: m.WorkflowStepsSection }))
);
const TrustAndGuaranteesSection = lazyWithRetry(() =>
  import('./components/TrustAndGuaranteesSection').then((m) => ({ default: m.TrustAndGuaranteesSection }))
);
const ClientTestimonialsSection = lazyWithRetry(() =>
  import('./components/ClientTestimonialsSection').then((m) => ({ default: m.ClientTestimonialsSection }))
);
const SeoFaqSection = lazyWithRetry(() =>
  import('./components/SeoFaqSection').then((m) => ({ default: m.SeoFaqSection }))
);
const OrderModal = lazyWithRetry(() =>
  import('./components/OrderModal').then((m) => ({ default: m.OrderModal }))
);
const AdminPanel = lazyWithRetry(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const UserPanelPage = lazyWithRetry(() =>
  import('./components/UserPanelPage').then((m) => ({ default: m.UserPanelPage }))
);
const UserChatModal = lazyWithRetry(() =>
  import('./components/UserChatModal').then((m) => ({ default: m.UserChatModal }))
);

const INITIAL_COIN_SYSTEM: CoinSystemSettings = {
  enabled: false,
  coinName: 'کوین استودیو',
  coinSymbol: 'CSC',
  activeDesign: 'royal_crest',
  unitPriceToman: 500000,
  packages: [
    {
      id: 'pkg_1',
      title: 'تک‌کوین پایه استودیو',
      coins: 1,
      priceToman: 500000,
      designId: 'royal_crest',
      badge: 'نرخ پایه ۱ کوین',
      isActive: true,
    },
    {
      id: 'pkg_2',
      title: 'بسته نقره‌ای سایبر (۵ کوین)',
      coins: 5,
      priceToman: 2350000,
      designId: 'cyber_hex',
      badge: 'طرح آماده ۱ — اقتصادی',
      isActive: true,
    },
    {
      id: 'pkg_3',
      title: 'بسته طلایی سولار (۱۰ کوین)',
      coins: 10,
      priceToman: 4500000,
      designId: 'solar_nova',
      badge: 'طرح آماده ۲ — محبوب‌ترین',
      isActive: true,
    },
    {
      id: 'pkg_4',
      title: 'بسته امپریال VIP (۲۵ کوین)',
      coins: 25,
      priceToman: 10500000,
      designId: 'imperial_shield',
      badge: 'طرح آماده ۳ — سازمانی',
      isActive: true,
    },
  ],
};

const INITIAL_PROMO_BANNER: PromoBannerSettings = {
  enabled: false,
  text: 'حراج ویژه فصل: تا ۲۰٪ تخفیف روی پکیج‌های طراحی هویت بصری و پلتفرم‌های دیجیتال نسل بعدی!',
  badgeText: 'پیشنهاد ویژه',
  stickyOnScroll: true,
  linkHash: '#services',
};

function AppContent() {
  const { isLight } = useTheme();
  const { isAdminPanelOpen } = useAuth();
  const [services, setServices] = useState<ServiceItem[]>(studioServices);
  const [showPrices, setShowPrices] = useState<boolean>(true);
  const [telegramUrl, setTelegramUrl] = useState<string>('https://t.me/concept_studio');
  const [baleUrl, setBaleUrl] = useState<string>('');
  const [coinSystem, setCoinSystem] = useState<CoinSystemSettings>(INITIAL_COIN_SYSTEM);
  const [promoBanner, setPromoBanner] = useState<PromoBannerSettings>(INITIAL_PROMO_BANNER);
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isServicesLoading, setIsServicesLoading] = useState(false);
  const [mountGalaxyCanvas, setMountGalaxyCanvas] = useState(false);

  // بررسی اینکه آیا در یک صفحه مستقل (/?page=panel) باز شده است یا خیر
  const [activePageView, setActivePageView] = useState<'home' | 'user_panel' | 'admin_panel'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('page') === 'panel') {
        return params.get('mode') === 'admin' ? 'admin_panel' : 'user_panel';
      }
    }
    return 'home';
  });

  // وضعیت مودال گفت‌وگوی آنلاین کاربران
  const [isChatModalOpen, setIsChatModalOpen] = useState(false);
  const [chatInitialOrderId, setChatInitialOrderId] = useState<string | undefined>(undefined);
  const [chatInitialOrderTitle, setChatInitialOrderTitle] = useState<string | undefined>(undefined);

  // بخش پیش‌فرض پنل کاربری (برای ورود مستقیم به پرداخت کارت‌به‌کارت یا تاریخچه پرداخت‌ها)
  const [userPanelInitialSection, setUserPanelInitialSection] = useState<
    'wallet' | 'card_to_card' | 'payment_history' | 'orders' | 'transactions' | 'profile'
  >('wallet');
  const [userPanelInitialOrderId, setUserPanelInitialOrderId] = useState<string | undefined>(undefined);

  const openUserPanelSection = (
    section: 'wallet' | 'card_to_card' | 'payment_history' | 'orders' | 'transactions' | 'profile' = 'wallet',
    orderId?: string
  ) => {
    setUserPanelInitialSection(section);
    setUserPanelInitialOrderId(orderId);
    setActivePageView('user_panel');
  };

  // دریافت لیست خدمات، قیمت‌ها، تنظیمات ضرب سکه و تیتر تبلیغاتی از سرور
  const fetchServices = async () => {
    try {
      const res = await fetch('/api/services');
      if (res.ok) {
        const data = await res.json();
        if (data.services && data.services.length > 0) {
          setServices(data.services);
        }
        if (typeof data.showPrices === 'boolean') {
          setShowPrices(data.showPrices);
        }
        if (typeof data.telegramUrl === 'string') {
          setTelegramUrl(data.telegramUrl);
        }
        if (typeof data.baleUrl === 'string') {
          setBaleUrl(data.baleUrl);
        }
        if (data.coinSystem) {
          setCoinSystem(data.coinSystem);
        }
        if (data.promoBanner) {
          setPromoBanner(data.promoBanner);
        }
        if (data.settings) {
          if (typeof data.settings.telegramUrl === 'string') {
            setTelegramUrl(data.settings.telegramUrl);
          }
          if (typeof data.settings.baleUrl === 'string') {
            setBaleUrl(data.settings.baleUrl);
          }
          if (data.settings.coinSystem) {
            setCoinSystem(data.settings.coinSystem);
          }
          if (data.settings.promoBanner) {
            setPromoBanner(data.settings.promoBanner);
          }
        }
      }
    } catch {
      // استفاده از لیست پیش‌فرض در صورت عدم پاسخ سرور
    } finally {
      setIsServicesLoading(false);
    }
  };

  useEffect(() => {
    fetchServices();
    // پس‌زمینه سه‌بعدی بلافاصله بعد از رندر اولیه رابط کاربری بارگذاری می‌شود تا لود صفحه بدون هیچ مکث یا فریز انجام شود
    const timer = setTimeout(() => setMountGalaxyCanvas(true), 60);
    return () => clearTimeout(timer);
  }, []);

  const handleOpenOrder = (service: ServiceItem) => {
    setSelectedService(service);
    setIsOrderModalOpen(true);
  };

  const handleCloseOrderModal = () => {
    setIsOrderModalOpen(false);
    setSelectedService(null);
  };

  const handleOpenChat = (orderId?: string, orderTitle?: string) => {
    setChatInitialOrderId(orderId);
    setChatInitialOrderTitle(orderTitle);
    setIsChatModalOpen(true);
  };

  // اگر صفحه مستقل پنل مدیریت باز شده باشد
  if (activePageView === 'admin_panel') {
    return (
      <>
        <CustomInteractiveCursor />
        <Suspense fallback={null}>
          <AdminPanel
            isFullPage={true}
            onServicePriceUpdated={fetchServices}
            onExitFullPage={() => {
              if (window.location.search.includes('page=panel')) {
                window.history.pushState({}, '', window.location.pathname || './');
              }
              setActivePageView('home');
            }}
          />
        </Suspense>
        <AuthModal />
      </>
    );
  }

  // اگر صفحه مستقل پنل کاربری و کیف پول کوین باز شده باشد
  if (activePageView === 'user_panel') {
    return (
      <>
        <CustomInteractiveCursor />
        <Suspense fallback={null}>
          <UserPanelPage
            coinSystem={coinSystem}
            initialSection={userPanelInitialSection}
            initialOrderId={userPanelInitialOrderId}
            onBackToSite={() => {
              if (window.location.search.includes('page=panel')) {
                window.history.pushState({}, '', window.location.pathname || './');
              }
              setUserPanelInitialOrderId(undefined);
              setActivePageView('home');
            }}
            onOpenChat={handleOpenChat}
            onOpenAdminFullPage={() => setActivePageView('admin_panel')}
          />
          {isChatModalOpen && (
            <UserChatModal
              isOpen={isChatModalOpen}
              onClose={() => {
                setIsChatModalOpen(false);
                setChatInitialOrderId(undefined);
                setChatInitialOrderTitle(undefined);
              }}
              initialOrderId={chatInitialOrderId}
              initialOrderTitle={chatInitialOrderTitle}
            />
          )}
          {isAdminPanelOpen && <AdminPanel onServicePriceUpdated={fetchServices} />}
        </Suspense>
        <AuthModal />
      </>
    );
  }

  return (
    <div
      className={`min-h-screen relative overflow-x-clip transition-colors duration-500 ${
        isLight
          ? 'bg-[#F8FAFC] text-slate-900 selection:bg-emerald-500/20 selection:text-emerald-900'
          : 'bg-[#03070A] text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-200'
      }`}
    >
      {/* نشانگر تعاملی سفارشی دایره‌ای موس (فقط در دستگاه‌های دارای موس دسکتاپ) */}
      <CustomInteractiveCursor />

      {/* پس‌زمینه منظومه شمسی سه‌بعدی و سحابی کیهانی پایدار در کل اسکرول (Three.js 3D Solar System & Emerald Nebula Canvas) */}
      {mountGalaxyCanvas && (
        <Suspense fallback={null}>
          <ThreeHeroCanvas />
        </Suspense>
      )}

      {/* نورهای اتمسفریک سحابی زمردی و فیروزه‌ای در پس‌زمینه برای جان بخشیدن به عمق کهکشان */}
      <div
        className={`fixed top-0 left-1/2 -translate-x-1/2 w-[850px] h-[520px] pointer-events-none z-0 transition-opacity duration-500 ${
          isLight
            ? 'bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.10)_0%,rgba(14,165,233,0.06)_45%,transparent_75%)]'
            : 'bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.12)_0%,rgba(5,150,105,0.05)_40%,transparent_75%)]'
        }`}
        aria-hidden="true"
      />

      {/* کانتینر اصلی صفحه با فواصل بهینه‌شده */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-14">
        {/* نوار بالای صفحه */}
        <TopBar
          onOpenChat={() => handleOpenChat()}
          onOpenOrderModal={() => handleOpenOrder(services[0] || studioServices[0])}
          onOpenUserPanel={() => openUserPanelSection('wallet')}
          onOpenPaymentHistory={() => openUserPanelSection('payment_history')}
          coinSystem={coinSystem}
          telegramUrl={telegramUrl}
          baleUrl={baleUrl}
        />

        {/* تیتر تبلیغاتی زیر هدر (قابل کنترل از پنل همراه با حالت چسبان یا غیراستیکی در اسکرول) */}
        <PromoHeaderBanner promo={promoBanner} />

        {/* بخش اصلی معرفی استودیو */}
        <main>
          <HeroSection
            onOpenOrderModal={() => handleOpenOrder(services[0] || studioServices[0])}
            onOpenChat={() => handleOpenChat()}
          />

          {/* چهار اصل تمایز استودیو */}
          <StudioHighlights />

          {/* بخش جامع خدمات تخصصی */}
          <ServicesSection
            services={services}
            showPrices={showPrices}
            isLoading={isServicesLoading}
            onSelectService={handleOpenOrder}
            onOpenChatForService={(srv) => handleOpenChat(undefined, srv.title)}
            onOpenGeneralChat={() => handleOpenChat(undefined, 'پروژه ترکیبی / سفارشی / ترجمه و دوبله')}
          />

          {/* بخش‌های پایین صفحه به‌صورت تنبل و موازی بارگذاری می‌شوند تا بدون تاخیر زنجیره‌ای بلافاصله در دسترس باشند */}
          {/* ابزار محاسبه‌گر برخط پیش‌فاکتور و تخمین سرمایه‌گذاری برای تسریع در فروش */}
          <Suspense fallback={<div id="estimator" className="min-h-[240px]" aria-hidden="true" />}>
            <QuickEstimatorSection
              services={services}
              coinSystem={coinSystem}
              onSelectServiceAndOrder={(srv) => handleOpenOrder(srv)}
              onOpenChat={(orderId, topic) => handleOpenChat(orderId, topic)}
            />
          </Suspense>

          {/* مسیر شفاف ۴ مرحله‌ای از ثبت اولیه تا تحویل سورس */}
          <Suspense fallback={<div id="workflow" className="min-h-[200px]" aria-hidden="true" />}>
            <WorkflowStepsSection
              onOpenOrderModal={() => handleOpenOrder(services[0] || studioServices[0])}
              onOpenChat={() => handleOpenChat()}
            />
          </Suspense>

          {/* بخش ۶ تضمین رسمی، بازگشت وجه ۱۰۰٪، ۲ دور ادیت رایگان و حفظ محرمانگی */}
          <Suspense fallback={<div id="guarantees" className="min-h-[200px]" aria-hidden="true" />}>
            <TrustAndGuaranteesSection
              onOpenOrderModal={() => handleOpenOrder(services[0] || studioServices[0])}
              onOpenChat={() => handleOpenChat()}
            />
          </Suspense>

          {/* نظرات مستند و تاییدشده کارفرمایان همراه با نتایج واقعی بیزینس */}
          <Suspense fallback={<div id="testimonials" className="min-h-[200px]" aria-hidden="true" />}>
            <ClientTestimonialsSection />
          </Suspense>

          {/* بخش سوالات متداول و راهنمای جامع (منطبق با اسکیماهای سئو FAQPage) */}
          <Suspense fallback={<div id="faq" className="min-h-[160px]" aria-hidden="true" />}>
            <SeoFaqSection onOpenChat={() => handleOpenChat()} />
          </Suspense>
        </main>

        {/* فوتر حرفه‌ای همراه با لینک‌های تلگرام و گروه بله */}
        <Footer
          onOpenChat={() => handleOpenChat()}
          telegramUrl={telegramUrl}
          baleUrl={baleUrl}
        />
      </div>

      {/* دکمه شناور گفت‌وگو و پشتیبانی مستقیم با ابعاد بزرگ‌تر جهت لمس آسان در موبایل */}
      <aside aria-label="دکمه شناور گفت‌وگو" className="fixed bottom-4 left-4 sm:bottom-5 sm:left-5 z-40">
        <button
          onClick={() => handleOpenChat()}
          data-cursor-text="چت"
          title="گفت‌وگو و پشتیبانی مستقیم با مدیریت"
          className={`btn-shimmer group relative flex items-center gap-2.5 px-4 sm:px-5 py-3 min-h-[50px] rounded-full border transition-all duration-300 transform hover:-translate-y-0.5 hover:scale-[1.03] active:scale-95 ${
            isLight
              ? 'bg-white/95 hover:bg-emerald-50/60 border-emerald-500/60 hover:border-emerald-500 text-slate-900 shadow-[0_10px_30px_rgba(15,23,42,0.14)] hover:shadow-[0_14px_35px_rgba(16,185,129,0.25)]'
              : 'bg-slate-900/95 hover:bg-slate-850 border-emerald-500/50 hover:border-emerald-400 text-white shadow-[0_8px_30px_rgba(0,0,0,0.65)] hover:shadow-[0_10px_35px_rgba(16,185,129,0.35)]'
          }`}
        >
          <div
            className={`relative flex items-center justify-center w-8 h-8 rounded-full ${
              isLight ? 'bg-emerald-500/15 text-emerald-600' : 'bg-emerald-500/20 text-emerald-400'
            }`}
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span
              className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981] animate-pulse"
            />
          </div>
          <div className="text-right">
            <span
              className={`block text-xs sm:text-sm font-black transition-colors ${
                isLight
                  ? 'text-slate-900 group-hover:text-sky-700'
                  : 'text-white group-hover:text-cyan-200'
              }`}
            >
              گفت‌وگو و استعلام
            </span>
            <span
              className={`block text-[10px] font-bold ${
                isLight ? 'text-sky-700' : 'text-cyan-300/90'
              }`}
            >
              پاسخگویی مستقیم مدیریت
            </span>
          </div>
        </button>
      </aside>

      {/* مودال ثبت سفارش و استعلام */}
      {isOrderModalOpen && (
        <Suspense fallback={null}>
          <OrderModal
            initialService={selectedService}
            services={services}
            showPrices={showPrices}
            coinSystem={coinSystem}
            onOpenUserPanel={() => openUserPanelSection('wallet')}
            onClose={handleCloseOrderModal}
            onOpenCardToCardForOrder={(orderId) => {
              handleCloseOrderModal();
              openUserPanelSection('card_to_card', orderId);
            }}
            onOpenChatForOrder={(orderId, orderTitle) => {
              handleCloseOrderModal();
              handleOpenChat(orderId, orderTitle);
            }}
          />
        </Suspense>
      )}

      {/* مودال گفت‌وگوی زنده و پشتیبانی کاربران */}
      {isChatModalOpen && (
        <Suspense fallback={null}>
          <UserChatModal
            isOpen={isChatModalOpen}
            onClose={() => {
              setIsChatModalOpen(false);
              setChatInitialOrderId(undefined);
              setChatInitialOrderTitle(undefined);
            }}
            initialOrderId={chatInitialOrderId}
            initialOrderTitle={chatInitialOrderTitle}
          />
        </Suspense>
      )}

      {/* مودال احراز هویت (ورود و ثبت‌نام) - همیشه در دسترس برای باز شدن در ۰ میلی‌ثانیه */}
      <AuthModal />

      {/* پنل مدیریت ادمین */}
      {isAdminPanelOpen && (
        <Suspense fallback={null}>
          <AdminPanel onServicePriceUpdated={fetchServices} />
        </Suspense>
      )}
    </div>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#04070D] text-slate-100 flex flex-col items-center justify-center p-6 text-center"
        >
          <div className="max-w-md w-full p-6 rounded-3xl bg-[#0B101E] border border-cyan-500/30 shadow-2xl space-y-4">
            <h1 className="text-lg font-black text-cyan-300">استودیو دیزاین کانسپت</h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              در بارگذاری یکی از اجزای نمایشی خطایی رخ داد. با نوسازی صفحه، برنامه به حالت عادی بازمی‌گردد.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition-all"
            >
              بارگذاری مجدد صفحه
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
