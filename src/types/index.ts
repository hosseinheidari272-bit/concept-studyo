export type ServiceCategory = 'all' | 'design' | 'video_audio' | 'dev_automation';

export type CoinDesignId = 'royal_crest' | 'cyber_hex' | 'solar_nova' | 'imperial_shield';

export interface CoinPackageItem {
  id: string;
  coins: number;
  coinAmount?: number;
  priceToman: number;
  title: string;
  subtitle?: string;
  badge?: string;
  designId: CoinDesignId;
  popular?: boolean;
  isActive?: boolean;
}

export interface CoinSystemSettings {
  enabled: boolean;
  coinName: string;
  coinSymbol?: string;
  activeDesign: CoinDesignId;
  unitPriceToman: number;
  packages: CoinPackageItem[];
}

export interface PromoBannerSettings {
  enabled: boolean;
  text: string;
  badgeText?: string;
  stickyOnScroll: boolean;
  linkText?: string;
  linkUrl?: string;
  linkHash?: string;
}

export type PaymentGatewayProvider = 'zarinpal' | 'zibal' | 'custom_link';

export interface PaymentGatewaySettings {
  onlineEnabled: boolean;
  activeProvider: PaymentGatewayProvider;
  sandboxMode: boolean;
  zarinpalMerchantId: string;
  zibalMerchantId: string;
  customPaymentUrl: string;
  cardToCardEnabled: boolean;
  cardNumber: string;
  shebaNumber: string;
  cardHolderName: string;
  bankName: string;
  paymentInstruction: string;
}

export interface SiteSettings {
  showPrices: boolean;
  telegramUrl: string;
  baleUrl: string;
  allowUserChatCodeGlobal?: boolean;
  coinSystem: CoinSystemSettings;
  promoBanner: PromoBannerSettings;
  paymentGateway: PaymentGatewaySettings;
}

export interface CoinTransaction {
  id: string;
  userId: string;
  username: string;
  userFullName?: string;
  fullName?: string;
  type: 'mint_grant' | 'admin_grant' | 'purchase_topup' | 'topup_request' | 'order_payment' | 'admin_deduct' | 'spend';
  amount: number;
  coins?: number;
  balanceAfter?: number;
  priceToman?: number;
  amountToman?: number;
  packageId?: string;
  signature?: string;
  description?: string;
  note?: string;
  status: 'completed' | 'pending' | 'rejected' | 'approved';
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  description: string;
  detailedDescription?: string;
  category: ServiceCategory;
  tags: string[];
  startingPrice: number;
  basePriceToman?: number;
  deliveryTime: string;
  deliveryNote?: string;
  popular?: boolean;
  deliverables: string[];
  discountPercent?: number;
  isActive?: boolean;
  featuredTag?: string;
}

export interface UserProfile {
  id: string;
  username: string;
  fullName: string;
  phone?: string;
  role: 'admin' | 'client';
  coins?: number;
  coinEnabled?: boolean;
  codeWidgetEnabled?: boolean;
  ordersCount?: number;
  totalSpent?: number;
  notes?: string;
  createdAt?: string;
}

export type UserItem = UserProfile;

export interface OrderItem {
  id: string;
  trackingCode: string;
  serviceId: string;
  serviceTitle: string;
  customerName: string;
  customerContact: string;
  urgency?: 'normal' | 'express' | 'vip';
  priority?: 'normal' | 'express' | 'vip';
  calculatedPrice: number;
  estimatedTotalToman?: number;
  quantity?: number;
  paymentMethod?: string;
  paymentStatus?: 'unpaid' | 'pending_review' | 'paid';
  paidWithCoins?: boolean;
  coinsSpent?: number;
  description?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  adminNote?: string;
  deliveryLink?: string;
  deliveryFileUrl?: string;
  userId?: string;
  createdAt: string;
  completedAt?: string;
}

export type PaymentPurpose = 'coin_topup' | 'order_payment' | 'direct_payment';
export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequestItem {
  id: string;
  trackingCode: string;
  userId: string;
  username: string;
  userFullName: string;
  purpose: PaymentPurpose;
  amountToman: number;
  packageId?: string;
  coinsRequested?: number;
  orderId?: string;
  orderTrackingCode?: string;
  cardLast4?: string;
  referenceCode?: string;
  note?: string;
  receiptFileId: string;
  receiptUrl: string;
  receiptMimeType?: string;
  receiptFileName?: string;
  status: PaymentRequestStatus;
  adminNote?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface AdminStats {
  totalOrders: number;
  totalRevenue: number;
  completedRevenue: number;
  totalUsers: number;
  pendingOrders: number;
  inProgressOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  totalMintedCoins?: number;
  pendingTopupRequests?: number;
}

export interface ChatAttachment {
  id?: string;
  fileId?: string;
  url: string;
  type: 'image' | 'video' | 'audio' | 'file';
  name: string;
  size?: number;
  mimeType?: string;
}

export interface ChatCodeWidget {
  id?: string;
  title?: string;
  html: string;
  css?: string;
  js?: string;
}

export interface ChatMessage {
  id: string;
  sender?: 'admin' | 'user';
  senderRole?: 'admin' | 'user';
  senderName: string;
  text: string;
  attachment?: ChatAttachment;
  attachments?: ChatAttachment[];
  codeWidget?: ChatCodeWidget;
  timestamp?: string;
  createdAt?: string;
  read?: boolean;
}

export interface ChatThread {
  id: string;
  userId?: string;
  customerName: string;
  customerContact: string;
  subject: string;
  orderId?: string;
  orderTitle?: string;
  relatedOrderId?: string;
  status: 'open' | 'closed';
  allowUserCode?: boolean;
  unreadByAdmin: number;
  unreadByUser: number;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface TestimonialItem {
  id: string;
  category: '3d' | 'branding' | 'web';
  name: string;
  role: string;
  company: string;
  service: string;
  avatarColor?: string;
  initials?: string;
  outcome: string;
  rating: number; // 1-5
  date?: string;
  quote: string;
  verified?: boolean;
  verifiedCode?: string;
  status?: 'pending' | 'approved' | 'rejected';
  userId?: string;
  orderId?: string;
  trackingCode?: string;
  createdAt?: string;
}
