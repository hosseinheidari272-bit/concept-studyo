/**
 * Cloudflare Pages Functions Types & PostgreSQL Row Mappers
 * Self-contained types (no @cloudflare/workers-types required).
 */

import type {
  CoinSystemSettings,
  PromoBannerSettings,
  PaymentGatewaySettings,
  ServiceItem,
  OrderItem,
  UserProfile,
  CoinTransaction,
  ChatThread,
  ChatMessage,
  ChatAttachment,
  ChatCodeWidget,
  TestimonialItem,
} from '../../src/types/index.ts';

export interface PagesEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  COIN_HMAC_SECRET: string;
  GAS_DRIVE_URL: string;
  GAS_DRIVE_SECRET: string;
  APP_URL?: string;
}

export interface PagesContext {
  request: Request;
  env: PagesEnv;
  params: Record<string, string | string[]>;
  waitUntil: (promise: Promise<unknown>) => void;
  next: () => Promise<Response>;
}

export interface DbUserRow {
  id: string;
  username: string;
  password_hash: string;
  salt: string;
  full_name: string;
  phone: string | null;
  role: 'admin' | 'client';
  coins: number;
  coin_signature: string | null;
  coin_enabled: boolean;
  code_widget_enabled: boolean;
  notes: string | null;
  created_at: string;
}

export interface DbSessionRow {
  token: string;
  user_id: string;
  username: string;
  full_name: string;
  phone: string | null;
  role: 'admin' | 'client';
  created_at: string;
  expires_at: string;
}

export interface DbServiceRow {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  description: string;
  detailed_description: string | null;
  category: ServiceItem['category'];
  tags: string[];
  starting_price: number;
  delivery_time: string;
  delivery_note: string | null;
  popular: boolean;
  deliverables: string[];
  discount_percent: number;
  is_active: boolean;
  featured_tag: string | null;
  sort_order: number;
}

export interface DbSettingsRow {
  id: string;
  show_prices: boolean;
  telegram_url: string;
  bale_url: string;
  coin_system: CoinSystemSettings;
  promo_banner: PromoBannerSettings;
  payment_gateway: PaymentGatewaySettings;
  updated_at?: string;
}

export interface DbOrderRow {
  id: string;
  tracking_code: string;
  service_id: string;
  service_title: string;
  customer_name: string;
  customer_contact: string;
  urgency: 'normal' | 'express' | 'vip';
  calculated_price: number;
  paid_with_coins: boolean;
  coins_spent: number;
  payment_status: 'unpaid' | 'pending_review' | 'paid';
  description: string | null;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  admin_note: string | null;
  delivery_link: string | null;
  user_id: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface DbCoinTxRow {
  id: string;
  user_id: string;
  username: string;
  user_full_name: string;
  type: CoinTransaction['type'];
  amount: number;
  balance_after: number | null;
  price_toman: number | null;
  package_id: string | null;
  signature: string | null;
  description: string | null;
  note: string | null;
  status: CoinTransaction['status'];
  created_at: string;
}

export interface DbPaymentRequestRow {
  id: string;
  tracking_code: string;
  user_id: string;
  username: string;
  user_full_name: string;
  purpose: 'coin_topup' | 'order_payment' | 'direct_payment';
  amount_toman: number;
  package_id: string | null;
  coins_requested: number | null;
  order_id: string | null;
  order_tracking_code: string | null;
  card_last4: string | null;
  reference_code: string | null;
  note: string | null;
  receipt_file_id: string;
  receipt_url: string;
  receipt_mime_type: string | null;
  receipt_file_name: string | null;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface DbChatThreadRow {
  id: string;
  user_id: string | null;
  customer_name: string;
  customer_contact: string;
  subject: string;
  order_id: string | null;
  order_title: string | null;
  status: 'open' | 'closed';
  allow_user_code: boolean;
  unread_by_admin: number;
  unread_by_user: number;
  created_at: string;
  updated_at: string;
}

export interface DbChatMessageRow {
  id: string;
  thread_id: string;
  sender_role: 'admin' | 'user';
  sender_name: string;
  text: string;
  attachments: ChatAttachment[];
  code_widget: ChatCodeWidget | null;
  read: boolean;
  timestamp: string;
}

export interface DbTestimonialRow {
  id: string;
  category: '3d' | 'branding' | 'web';
  name: string;
  role: string;
  company: string;
  service: string;
  avatar_color: string | null;
  initials: string | null;
  outcome: string;
  rating: number;
  date: string;
  quote: string;
  status: 'pending' | 'approved' | 'rejected';
  verified: boolean;
  user_id: string | null;
  order_id: string | null;
  tracking_code: string | null;
  created_at: string;
}

export interface DbLoginAttemptRow {
  identifier: string;
  failed_count: number;
  first_attempt_at: string;
  locked_until: string | null;
}

export function mapUserToProfile(row: DbUserRow): UserProfile {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    phone: row.phone || undefined,
    role: row.role,
    coins: Math.max(0, Number(row.coins || 0)),
    coinEnabled: Boolean(row.coin_enabled),
    codeWidgetEnabled: Boolean(row.code_widget_enabled),
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

export function mapServiceRow(row: DbServiceRow): ServiceItem {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    detailedDescription: row.detailed_description || undefined,
    category: row.category,
    tags: Array.isArray(row.tags) ? row.tags : [],
    startingPrice: Number(row.starting_price || 0),
    deliveryTime: row.delivery_time,
    deliveryNote: row.delivery_note || undefined,
    popular: Boolean(row.popular),
    deliverables: Array.isArray(row.deliverables) ? row.deliverables : [],
    discountPercent: Number(row.discount_percent || 0),
    isActive: row.is_active !== false,
    featuredTag: row.featured_tag || undefined,
  };
}

export function mapOrderRow(row: DbOrderRow): OrderItem & { paymentStatus?: 'unpaid' | 'pending_review' | 'paid' } {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    serviceId: row.service_id,
    serviceTitle: row.service_title,
    customerName: row.customer_name,
    customerContact: row.customer_contact,
    urgency: row.urgency,
    calculatedPrice: Number(row.calculated_price || 0),
    paidWithCoins: Boolean(row.paid_with_coins),
    coinsSpent: Number(row.coins_spent || 0),
    paymentStatus: row.payment_status || 'unpaid',
    description: row.description || undefined,
    status: row.status,
    adminNote: row.admin_note || undefined,
    deliveryLink: row.delivery_link || undefined,
    userId: row.user_id || undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at || undefined,
  };
}

export function mapCoinTxRow(row: DbCoinTxRow): CoinTransaction {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    userFullName: row.user_full_name,
    type: row.type,
    amount: Number(row.amount || 0),
    balanceAfter: row.balance_after !== null ? Number(row.balance_after) : undefined,
    priceToman: row.price_toman !== null ? Number(row.price_toman) : undefined,
    packageId: row.package_id || undefined,
    signature: row.signature || undefined,
    description: row.description || undefined,
    note: row.note || undefined,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function mapPaymentRequestRow(row: DbPaymentRequestRow) {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    userId: row.user_id,
    username: row.username,
    userFullName: row.user_full_name,
    purpose: row.purpose,
    amountToman: Number(row.amount_toman || 0),
    packageId: row.package_id || undefined,
    coinsRequested: row.coins_requested !== null ? Number(row.coins_requested) : undefined,
    orderId: row.order_id || undefined,
    orderTrackingCode: row.order_tracking_code || undefined,
    cardLast4: row.card_last4 || undefined,
    referenceCode: row.reference_code || undefined,
    note: row.note || undefined,
    receiptFileId: row.receipt_file_id,
    receiptUrl: row.receipt_url,
    receiptMimeType: row.receipt_mime_type || undefined,
    receiptFileName: row.receipt_file_name || undefined,
    status: row.status,
    adminNote: row.admin_note || undefined,
    resolvedBy: row.resolved_by || undefined,
    resolvedAt: row.resolved_at || undefined,
    createdAt: row.created_at,
  };
}

export function mapChatMessageRow(row: DbChatMessageRow): ChatMessage {
  return {
    id: row.id,
    senderRole: row.sender_role,
    sender: row.sender_role,
    senderName: row.sender_name,
    text: row.text,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    codeWidget: row.code_widget || undefined,
    timestamp: row.timestamp,
    createdAt: row.timestamp,
    read: Boolean(row.read),
  };
}

export function mapChatThreadRow(row: DbChatThreadRow, messages: DbChatMessageRow[]): ChatThread {
  return {
    id: row.id,
    userId: row.user_id || undefined,
    customerName: row.customer_name,
    customerContact: row.customer_contact,
    subject: row.subject,
    orderId: row.order_id || undefined,
    orderTitle: row.order_title || undefined,
    status: row.status,
    allowUserCode: Boolean(row.allow_user_code),
    unreadByAdmin: Number(row.unread_by_admin || 0),
    unreadByUser: Number(row.unread_by_user || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messages: messages.map(mapChatMessageRow),
  };
}

export function mapTestimonialRow(row: DbTestimonialRow): TestimonialItem {
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    role: row.role,
    company: row.company,
    service: row.service,
    avatarColor: row.avatar_color || undefined,
    initials: row.initials || undefined,
    outcome: row.outcome,
    rating: Number(row.rating || 5),
    date: row.date,
    quote: row.quote,
    status: row.status,
    verified: Boolean(row.verified),
    verifiedCode: row.tracking_code || undefined,
    userId: row.user_id || undefined,
    orderId: row.order_id || undefined,
    trackingCode: row.tracking_code || undefined,
    createdAt: row.created_at,
  };
}
