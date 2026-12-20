import { BRAND } from './brand';
import type { CheckItem, ManualTick } from '../../server/_golive';
import { TRIAL } from './offer';
// ---------- Leads ----------
export type LeadStatus =
  | 'new'
  | 'contacted'
  | 'booked'
  | 'rescheduled'
  | 'no_show'
  | 'attended'
  | 'offer_made'
  | 'follow_up'
  | 'joined'
  | 'intro_offer'
  | 'credits'
  | 'not_now'
  | 'ghosted'
  | 'lost'
  | 'unqualified';

/** open = in the pipeline · won = signed up · lost = counts against close rate · out = closed, not counted. */
export type StatusGroup = 'open' | 'won' | 'lost' | 'out';

export type LeadSource = 'meta_ad' | 'instagram' | 'website' | 'google' | 'walk_in' | 'referral' | 'other';

export type Lead = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  ad_id: string | null; // Meta ad that generated them (attribution)
  status: LeadStatus;
  owner_id: string | null;
  interest: string | null; // class / goal they mentioned
  value_gbp: number; // expected monthly value if they join
  joined_at: string | null;
  lost_at: string | null;
  member_id: string | null; // filled when converted to a member
  meta: { campaign?: string; adset?: string; form?: string; page?: string; answers?: Array<{ q: string; a: string }> } | null;
  /** Which campaign (campaigns.id uuid) generated this lead. null = primary / pre-0013. */
  campaign_id: string | null;
  created_at: string;
  updated_at: string;
};

export type NoteKind = 'note' | 'status' | 'owner' | 'system';
export type Note = { id: string; lead_id: string; author_id: string | null; kind: NoteKind; body: string; created_at: string };

// ---------- Bookings (free class / tour / consult, linked to a lead) ----------
export type BookingType = 'free_class' | 'tour' | 'pt_consult' | 'phone_call';
export type BookingStatus = 'scheduled' | 'attended' | 'no_show' | 'cancelled';
export type Booking = {
  id: string;
  lead_id: string;
  type: BookingType;
  class_name: string | null;
  at: string;
  duration_min: number;
  coach_id: string | null;
  status: BookingStatus;
  created_at: string;
};

// ---------- Members ----------
export type MemberStatus = 'active' | 'paused' | 'cancelled';
export type Member = {
  id: string;
  lead_id: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  plan_id: string;
  mrr_gbp: number; // monthly recurring (0 for intro offers / credits)
  one_off_gbp: number; // what they paid up front (intro offer, credits)
  status: MemberStatus;
  started_at: string;
  cancelled_at: string | null;
  ad_id: string | null;
  source: LeadSource;
  owner_id: string | null;
  last_visit_at: string | null;
  visits_30d: number;
  created_at: string;
};

// ---------- Ads (Meta) ----------
export type AdStatus = 'active' | 'paused' | 'ended';
export type Ad = {
  id: string; // Meta ad id
  name: string;
  campaign: string;
  adset: string;
  /** Migration 0018: the Meta ids of the ad's campaign and ad set, so the Ads view can show the three levels. Null on rows synced before it. */
  campaign_id?: string | null;
  adset_id?: string | null;
  status: AdStatus;
  /** Migration 0017: the ad's own on/off in Meta (what the switch shows) and Meta's raw delivery state (why it is or is not running). */
  own_status?: 'ACTIVE' | 'PAUSED' | null;
  effective_status?: string | null;
  objective: 'leads' | 'traffic' | 'messages';
  thumbnail_url: string | null;
  swatch: string; // fallback colour when there is no thumbnail
  hook: string; // first line of the ad copy
  started_at: string;
  updated_at: string;
};
/** A Meta campaign (migration 0018). Budgets are pence; CBO campaigns carry the budget, ABO ones leave it to their ad sets. */
export type MetaCampaign = {
  id: string; account_id: string; name: string; status: AdStatus; own_status?: 'ACTIVE' | 'PAUSED' | null; effective_status?: string | null;
  objective?: string | null; bid_strategy?: string | null; daily_budget_pence?: number | null; lifetime_budget_pence?: number | null; budget_remaining_pence?: number | null;
  start_time?: string | null; stop_time?: string | null; created_time?: string | null; updated_time?: string | null;
};
/** A Meta ad set (migration 0018). `targeting` is the trimmed Meta object: geo_locations, age_min, age_max, genders, publisher_platforms. */
export type MetaAdset = {
  id: string; account_id: string; campaign_id: string; name: string; status: AdStatus; own_status?: 'ACTIVE' | 'PAUSED' | null; effective_status?: string | null;
  optimization_goal?: string | null; billing_event?: string | null; bid_strategy?: string | null; daily_budget_pence?: number | null; lifetime_budget_pence?: number | null;
  start_time?: string | null; end_time?: string | null; targeting?: Record<string, unknown> | null; created_time?: string | null; updated_time?: string | null;
};
/** One ad, one day. `extra` (migration 0016) = everything else Meta reports: reach, link_clicks, unique_clicks, thruplays, video_views,
 *  landing_page_views, post_engagement, conversations, plus `actions` (every action type → count). See lib/ad-columns.ts. */
export type AdInsightDay = { ad_id: string; date: string; spend: number; impressions: number; clicks: number; leads: number; extra?: Record<string, number | Record<string, number>> };

// ---------- Team ----------
export type TeamRole = 'owner' | 'manager' | 'front_desk' | 'coach';
export type TeamMember = {
  id: string;
  name: string;
  role: TeamRole;
  colour: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  auth_user_id: string | null;
  active: boolean;
  created_at: string;
  /** null = LeadEngine staff (platform_role set); otherwise the client account this person belongs to */
  account_id: string | null;
  platform_role: PlatformRole | null;
};
export type PlatformRole = 'owner' | 'ops' | 'setter';

// ---------- Clients (accounts) ----------
export type AccountStatus = 'onboarding' | 'trial' | 'trial_ended' | 'paid' | 'paused' | 'churned';
/** great is only ever set by hand (Very healthy); the rules suggest good / watch / risk. */
export type AccountHealth = 'great' | 'good' | 'watch' | 'risk';
export type Account = {
  id: string;
  slug: string;
  name: string;
  status: AccountStatus;
  category: string | null;
  trade: string | null;
  area: string | null;
  website: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  whatsapp_number: string | null;
  brand: { colour?: string; colour2?: string; logo_url?: string; logo_dark_url?: string; logo_file_id?: string; font?: string; voice?: string; tagline?: string };
  profile: { who?: string; offer?: string; target?: string; why?: string; proof?: string; voice?: string; rules?: string; links?: string; price_anchor?: string; hours?: string; answers_phone?: string; address?: string; postcode?: string; town?: string; region?: string; radius_miles?: number; lat?: number; lng?: number };
  meta: { ad_account_id?: string; page_id?: string; page_url?: string; pixel_id?: string; access_granted_at?: string };
  drive: { drive_id?: string; url?: string; root?: string; profile?: string; profile_doc?: string; brand?: string; raw?: string; inbox?: string; research?: string; scripts?: string; output?: string; approved?: string; reports?: string };
  plan: string | null;
  owner_id: string | null;
  onboarding_token: string;
  /** Key for the client's ad approval page, /review/<token>. */
  review_token: string | null;
  webhook_secret: string;
  go_live_at: string | null;
  trial_starts_at: string | null;
  trial_ends_at: string | null;
  paid_from: string | null;
  churned_at: string | null;
  churn_reason: string | null;
  mrr_gbp: number;
  stripe_customer_id: string | null;
  /** Stripe's view of this client (api/_stripe.ts): customer, the £1, the card, the subscription. */
  billing: {
    customer_id?: string; mode?: 'test' | 'live'; checkout_session_id?: string; checkout_started_at?: string;
    trial_paid_at?: string; trial_via?: 'stripe' | 'manual'; trial_amount?: number; trial_payment_intent?: string | null;
    payment_method?: { id: string; brand: string | null; last4: string | null; exp: string | null } | null;
    subscription_id?: string; subscription_status?: string; price_id?: string | null; plan_id?: string | null; amount?: number; interval?: string;
    current_period_end?: string | null; cancel_at_period_end?: boolean; canceled_at?: string | null;
  };
  next_review_at: string | null;
  /** Manual health flag (legacy). Health is now computed (lib/health.ts); a person can override it in health_override. */
  health: AccountHealth | null;
  /** A person's override of the computed health: kept beside the suggestion, shown as "overridden by X". */
  health_override: { level: AccountHealth; by: string | null; by_name?: string | null; at: string; reason: string | null } | null;
  /** Cost-per-lead target (£) for the Health rule; blank = the Settings default. */
  target_cpl_gbp: number | null;
  /** Demo data (sample clients): Demo badge, out of MRR / Home to-dos / totals. */
  is_demo: boolean;
  /** Test account: archived, hidden from lists and totals unless "Show test" is on. */
  is_test: boolean;
  ghl: { location_id?: string; location_name?: string; calendar_id?: string; connected_at?: string; verified_at?: string };
  /** The launch pipeline state (api/launch.ts): Meta check, Drive scan, ad copy, landing page, campaign ids. */
  launch: LaunchState;
  created_at: string;
  updated_at: string;
};
export type LaunchState = {
  meta?: { checked_at: string; account_name?: string; currency?: string; account_status?: number; business?: string | null; pixels?: { id: string; name: string }[]; pixel_name?: string | null; page_name?: string; warnings?: string[]; ok?: boolean };
  scan?: { at?: string; images?: number; videos?: number; docs?: number; other?: number; files?: { id: string; name: string; mime: string; size: number; modified: string | null; folder: string; kind: string }[]; transcripts?: Record<string, string>; notes?: string; picks?: string[] };
  copy?: { bodies: string[]; titles: string[]; descriptions: string[]; updated_at?: string; by?: string | null };
  landing?: {
    eyebrow?: string; headline?: string; headline_accent?: string; sub?: string; bullets?: string[]; proof?: string; reassure?: string; reviews_score?: string; reviews_count?: string;
    cta?: string; questions?: LandingQuestion[]; form_title?: string; form_hint?: string; thanks?: string; thanks_title?: string; thanks_body?: string; whatsapp_prefill?: string;
    hero_file_id?: string; status?: 'draft' | 'live'; url?: string; updated_at?: string;
  };
  /** The offer we run for this client: the input to Generate (landing page + ad copy). */
  offer?: { name?: string; headline?: string; price?: string; guarantee?: string; includes?: string[]; audience?: string; proof?: string; cta?: string; tone?: string; notes?: string; updated_at?: string };
  generated_at?: string; generated_model?: string; offer_summary?: string;
  crm?: { tested_at?: string };
  campaign?: { campaign_id?: string; name?: string; adset_id?: string; adset_name?: string; daily_budget_pence?: number; status?: 'PAUSED' | 'ACTIVE'; created_at?: string; live_at?: string; ads?: Record<string, string>; link?: string; features?: string[]; targeting?: { radius: number; ageMin: number; ageMax: number; where: string }; optimisation?: string };
  /** The Status tab (go-live checklist). `items` = the last server-side check (api/launch `check`: Meta, the live page, UTMs on every
   *  ad); `manual` = rows ticked by hand or from chat (api/launch `check_mark`, runner `<slug> done <key>`). */
  checks?: { at?: string; by?: string | null; items?: CheckItem[]; manual?: Record<string, ManualTick> };
};
export type LandingQuestion = { q: string; hint?: string; options: { label: string; emoji?: string }[] };
export type CreativeKind = 'static' | 'video';
export type CreativeStatus = 'draft' | 'approved' | 'rejected' | 'published';
/** What the client said on their review link. null = not answered (or not sent yet). */
export type ClientDecision = 'approved' | 'changes';
/** One static or video made for a client. The file lives in Drive (05 Creative output, moved to 06 Approved on approval). */
export type Creative = {
  id: string; account_id: string; kind: CreativeKind; name: string; format: string | null; width: number | null; height: number | null; duration_s: number | null;
  drive_file_id: string | null; drive_folder: 'output' | 'approved'; thumb: string | null; headline: string | null; status: CreativeStatus;
  meta: { image_hash?: string; video_id?: string; thumb_hash?: string; creative_id?: string; ad_id?: string; ad_name?: string; cards?: { drive_file_id: string; name?: string; image_hash?: string }[] }; // cards = a carousel: one creative, several images in order
  notes: string | null; created_by: string | null; created_at: string; updated_at: string;
  sent_to_client_at: string | null; client_status: ClientDecision | null; client_feedback: string | null; client_reviewed_at: string | null; client_reviewed_by: string | null;
  /** Which campaign (campaigns.id uuid) this creative belongs to. null = primary / pre-0013. */
  campaign_id: string | null;
  /** Library template this creative was built from (templates.id), null when none. */
  template_id?: string | null;
};
export const CREATIVE_STATUS: Record<CreativeStatus, { label: string; pill: string }> = {
  draft: { label: 'Draft', pill: 'bg-stone-100 text-stone-700 ring-stone-200' },
  approved: { label: 'Approved', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  rejected: { label: 'Rejected', pill: 'bg-red-50 text-red-700 ring-red-200' },
  published: { label: 'In Ads Manager', pill: 'bg-sky-50 text-sky-800 ring-sky-200' },
};
/** The client lifecycle, in pipeline order. `portal` is the word the client sees for it. */
export const ACCOUNT_STATUS: Record<AccountStatus, { label: string; portal: string; pill: string; dot: string; bar: string }> = {
  onboarding: { label: 'Onboarding', portal: 'Getting set up', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' },
  trial: { label: `Live (${TRIAL.shortLabel})`, portal: `${TRIAL.shortLabel}`, pill: 'bg-orange-50 text-orange-800 ring-orange-200', dot: 'bg-orange-500', bar: 'bg-orange-500' },
  trial_ended: { label: `Live · ${TRIAL.shortLabel} ended`, portal: `${TRIAL.shortLabel} finished`, pill: 'bg-violet-50 text-violet-800 ring-violet-200', dot: 'bg-violet-500', bar: 'bg-violet-500' },
  paid: { label: 'Paid', portal: 'Live', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  paused: { label: 'Paused', portal: 'Paused', pill: 'bg-stone-100 text-stone-700 ring-stone-200', dot: 'bg-stone-400', bar: 'bg-stone-400' },
  churned: { label: 'Churned', portal: 'Closed', pill: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500', bar: 'bg-red-500' },
};
export const ACCOUNT_STATUS_ORDER: AccountStatus[] = ['onboarding', 'trial', 'trial_ended', 'paid', 'paused', 'churned'];
export const statusOrder = (s: AccountStatus) => ACCOUNT_STATUS_ORDER.indexOf(s);
/** Two boards (Sam, 17 Nov 2026): Onboarding (status `onboarding`, ticking steps) and Clients (everyone who has been live). A client moves
 *  from the first to the second when the last step is ticked. These are the filter pills on the Clients board. */
export type ClientFilter = 'live' | 'trial' | 'paid' | 'inactive' | 'all';
export const CLIENT_FILTERS: Record<ClientFilter, { label: string; statuses: AccountStatus[]; empty: string }> = {
  live: { label: 'Live', statuses: ['trial', 'trial_ended', 'paid'], empty: 'No live clients yet. Tick the last onboarding step and they land here.' },
  trial: { label: `${TRIAL.shortLabel}`, statuses: ['trial', 'trial_ended'], empty: `No ${TRIAL.shortLabel} running.` },
  paid: { label: 'Paid', statuses: ['paid'], empty: 'Nobody paying yet.' },
  inactive: { label: 'Inactive', statuses: ['paused', 'churned'], empty: 'Nobody paused or churned.' },
  all: { label: 'All', statuses: ['trial', 'trial_ended', 'paid', 'paused', 'churned'], empty: 'No clients past onboarding yet.' },
};
export const CLIENT_FILTER_ORDER: ClientFilter[] = ['live', 'trial', 'paid', 'inactive', 'all'];
/** When the client went live: the Test Drive start, or the first paid day for someone who skipped the trial. */
export const liveSince = (a: Pick<Account, 'go_live_at' | 'trial_starts_at' | 'paid_from'>): string | null => a.go_live_at ?? a.trial_starts_at ?? a.paid_from ?? null;
export const isClientAccount = (a: Account) => a.category !== 'Agency'; // the agency's own row is category Agency
/** Clients that count: not the agency row, not demo data, not an archived test account. Use for MRR, totals and Home to-dos. */
export const countsAsClient = (a: Account) => isClientAccount(a) && !a.is_demo && !a.is_test;
export const HEALTH: Record<AccountHealth, { label: string; pill: string; dot: string }> = {
  great: { label: 'Very healthy', pill: 'bg-emerald-100 text-emerald-900 ring-emerald-300', dot: 'bg-emerald-600' },
  good: { label: 'Healthy', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500' },
  watch: { label: 'Watch', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
  risk: { label: 'At risk', pill: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500' },
};
export const TRIAL_DAYS = 7;
/** Where a Test Drive is: day n of 7, days left, when it ends. Null when no trial has started. */
export function trialInfo(a: Pick<Account, 'trial_starts_at' | 'trial_ends_at'>, now = Date.now()): { day: number; total: number; daysLeft: number; ends: string; over: boolean; pct: number } | null {
  if (!a.trial_starts_at) return null;
  const start = new Date(a.trial_starts_at).getTime();
  const end = a.trial_ends_at ? new Date(a.trial_ends_at).getTime() : start + TRIAL_DAYS * 86400000;
  const total = Math.max(1, Math.round((end - start) / 86400000));
  const day = Math.min(total, Math.max(1, Math.floor((now - start) / 86400000) + 1));
  const daysLeft = Math.max(0, Math.ceil((end - now) / 86400000));
  return { day, total, daysLeft, ends: new Date(end).toISOString(), over: now >= end, pct: Math.min(100, Math.max(0, Math.round((100 * (now - start)) / (end - start)))) };
}
export type AccountNoteKind = 'note' | 'call' | 'whatsapp' | 'email' | 'review' | 'status' | 'system';
export type AccountNote = { id: string; account_id: string; author_id: string | null; kind: AccountNoteKind; body: string; pinned: boolean; created_at: string };
export const NOTE_KINDS: { key: AccountNoteKind; label: string }[] = [
  { key: 'note', label: 'Note' },
  { key: 'call', label: 'Call' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'email', label: 'Email' },
  { key: 'review', label: 'Review' },
];
export type PageKind = 'test-drive' | 'lead-form' | 'qualifier' | 'article' | 'booking' | 'other';
export const PAGE_KINDS: { key: PageKind; label: string }[] = [
  { key: 'test-drive', label: `${TRIAL.shortLabel} page` },
  { key: 'lead-form', label: 'Lead form' },
  { key: 'qualifier', label: 'Qualifier' },
  { key: 'article', label: 'Article' },
  { key: 'booking', label: 'Booking' },
  { key: 'other', label: 'Other' },
];
export type PageStatus = 'draft' | 'live' | 'off';
export type AccountPage = { id: string; account_id: string; name: string; url: string; kind: PageKind; status: PageStatus; notes: string | null; created_at: string; updated_at: string };
export type PageStats = { page_id: string; account_id: string; leads_total: number; leads_7d: number; last_lead_at: string | null };
export type AccountSettings = Settings & { account_id: string; last_ad_sync?: string | null };
export type AccountStats = { account_id: string; leads_30d: number; booked_30d: number; spend_30d: number; last_lead_at: string | null; steps_done: number; steps_total: number; leads_7d: number; booked_7d: number; spend_7d: number; live_ads: number; last_note_at: string | null; leads_total: number; ad_leads_30d: number; approved_creatives: number; creatives_total: number };
// ---------- Payments: the ledger behind "how many payments, how much, since when" (migration 0007) ----------
export type PaymentKind = 'trial' | 'subscription' | 'one_off' | 'refund';
export type PaymentStatus = 'paid' | 'failed' | 'pending' | 'refunded';
export type PaymentMethod = 'stripe' | 'bank' | 'cash' | 'other';
export type Payment = {
  id: string;
  account_id: string;
  kind: PaymentKind;
  status: PaymentStatus;
  amount_pence: number;
  currency: string;
  description: string | null;
  method: PaymentMethod;
  paid_at: string;
  period_start: string | null;
  period_end: string | null;
  stripe_ref: string | null;
  stripe_customer_id: string | null;
  recorded_by: string | null;
  created_at: string;
};
export const PAYMENT_KINDS: { key: PaymentKind; label: string; pill: string }[] = [
  { key: 'trial', label: `${TRIAL.label}`, pill: 'bg-orange-50 text-orange-800 ring-orange-200' },
  { key: 'subscription', label: 'Monthly', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  { key: 'one_off', label: 'One-off', pill: 'bg-sky-50 text-sky-800 ring-sky-200' },
  { key: 'refund', label: 'Refund', pill: 'bg-red-50 text-red-800 ring-red-200' },
];
export const paymentKind = (k: PaymentKind) => PAYMENT_KINDS.find((x) => x.key === k) ?? PAYMENT_KINDS[1];
export const PAYMENT_METHODS: { key: PaymentMethod; label: string }[] = [
  { key: 'stripe', label: 'Stripe' },
  { key: 'bank', label: 'Bank transfer' },
  { key: 'cash', label: 'Cash' },
  { key: 'other', label: 'Other' },
];
export type Money = { count: number; total: number; month: number; last: Payment | null; first: Payment | null; failed: number };
/** One client's money from the ledger: paid rows count, refunds come off the total, failures are flagged. Amounts in pounds. */
export function moneyOf(rows: Payment[], now = new Date()): Money {
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let count = 0, total = 0, month = 0, failed = 0;
  let last: Payment | null = null, first: Payment | null = null;
  for (const p of rows) {
    if (p.status === 'failed') { failed++; continue; }
    if (p.status !== 'paid' && p.status !== 'refunded') continue;
    const sign = p.kind === 'refund' ? -1 : 1;
    const pounds = (sign * p.amount_pence) / 100;
    total += pounds;
    if (p.paid_at.slice(0, 7) === ym) month += pounds;
    if (p.kind !== 'refund') {
      count++;
      if (!last || p.paid_at > last.paid_at) last = p;
      if (!first || p.paid_at < first.paid_at) first = p;
    }
  }
  return { count, total, month, last, first, failed };
}

export type OnboardingStep = { id?: string; account_id: string; key: string; title: string; side: 'client' | 'team'; sort: number; status: 'todo' | 'done' | 'skipped'; due_at?: string | null; completed_at: string | null; completed_by?: string | null; hint?: string | null; data: Record<string, unknown> };
/** The default checklist new clients start with (Settings → Onboarding template). */
export type TemplateStep = { key: string; title: string; side: 'client' | 'team'; sort: number; hint: string | null; active: boolean; updated_at?: string };
/** Client-side steps with their own screen on the client's link. Any other client step is a confirm card showing the hint. */
export const BUILT_IN_CLIENT_STEPS = ['business', 'area', 'offer', 'why', 'brand', 'contact', 'assets'];
export const stepSort = (a: { sort: number }, b: { sort: number }) => a.sort - b.sort;
export type Invite = { id: string; email: string; name: string | null; account_id: string | null; platform_role: PlatformRole | null; role: TeamRole; token: string; invited_by: string | null; accepted_at: string | null; created_at: string };
export type AuditEntry = { id?: number; account_id: string | null; actor_id?: string | null; actor_email?: string | null; action: string; entity?: string | null; entity_id?: string | null; data?: unknown; at?: string };

export type Settings = {
  whatsapp_number: string;
  notify_new_lead: boolean;
  notify_booking_reminder: boolean;
  notify_no_show: boolean;
  reminder_minutes: number;
};

export const DEFAULT_SETTINGS: Settings = {
  whatsapp_number: '',
  notify_new_lead: true,
  notify_booking_reminder: true,
  notify_no_show: true,
  reminder_minutes: 60,
};

// ---------- Status metadata ----------
export type StatusMeta = {
  key: LeadStatus;
  label: string;
  short: string;
  group: StatusGroup;
  hint: string;
  pill: string;
  dot: string;
  row: string;
  accent: string;
  hidden?: boolean; // brand can hide a status from pickers/filters (e.g. Uplift sells no fixed courses)
};

const BASE_STATUSES: StatusMeta[] = [
  { key: 'new', label: 'New', short: 'New', group: 'open', hint: 'Just came in, nobody has spoken to them yet', pill: 'bg-stone-100 text-stone-700 ring-stone-200', dot: 'bg-stone-400', row: 'bg-white hover:bg-stone-50', accent: '#a8a29e' },
  { key: 'contacted', label: 'Contacted', short: 'Contacted', group: 'open', hint: 'Messaged or called, nothing booked yet', pill: 'bg-stone-100 text-stone-800 ring-stone-300', dot: 'bg-stone-500', row: 'bg-stone-50 hover:bg-stone-100', accent: '#78716c' },
  { key: 'booked', label: 'Booked in', short: 'Booked', group: 'open', hint: 'Free class, tour or consult in the diary', pill: 'bg-sky-50 text-sky-800 ring-sky-200', dot: 'bg-sky-500', row: 'bg-sky-50/70 hover:bg-sky-100', accent: '#0ea5e9' },
  { key: 'rescheduled', label: 'Rescheduled', short: 'Resched.', group: 'open', hint: 'Booking moved to a new time', pill: 'bg-indigo-50 text-indigo-800 ring-indigo-200', dot: 'bg-indigo-500', row: 'bg-indigo-50/70 hover:bg-indigo-100', accent: '#6366f1' },
  { key: 'no_show', label: 'No show', short: 'No show', group: 'open', hint: 'Missed their booking, chase to rebook', pill: 'bg-orange-50 text-orange-800 ring-orange-200', dot: 'bg-orange-500', row: 'bg-orange-50/80 hover:bg-orange-100', accent: '#f97316' },
  { key: 'attended', label: 'Attended', short: 'Attended', group: 'open', hint: 'Came in for their session, not signed up yet', pill: 'bg-teal-50 text-teal-800 ring-teal-200', dot: 'bg-teal-500', row: 'bg-teal-50/70 hover:bg-teal-100', accent: '#14b8a6' },
  { key: 'offer_made', label: 'Offer made', short: 'Offer', group: 'open', hint: 'Membership or intro offer pitched', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', row: 'bg-amber-50/70 hover:bg-amber-100', accent: '#f59e0b' },
  { key: 'follow_up', label: 'Follow up', short: 'Follow up', group: 'open', hint: 'Chasing a decision', pill: 'bg-amber-100 text-amber-900 ring-amber-300', dot: 'bg-amber-600', row: 'bg-amber-100/60 hover:bg-amber-100', accent: '#d97706' },
  { key: 'joined', label: 'Joined · member', short: 'Joined', group: 'won', hint: 'Signed up to a membership', pill: 'bg-emerald-100 text-emerald-900 ring-emerald-300', dot: 'bg-emerald-600', row: 'bg-emerald-50 hover:bg-emerald-100', accent: '#059669' },
  { key: 'intro_offer', label: 'Joined · intro offer', short: 'Intro', group: 'won', hint: 'Bought the 2 or 4 week intro', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', row: 'bg-emerald-50/80 hover:bg-emerald-100', accent: '#10b981' },
  { key: 'credits', label: 'Bought credits', short: 'Credits', group: 'won', hint: 'Class credits, not a membership yet', pill: 'bg-lime-50 text-lime-800 ring-lime-200', dot: 'bg-lime-500', row: 'bg-lime-50/80 hover:bg-lime-100', accent: '#84cc16' },
  { key: 'not_now', label: 'Not now', short: 'Not now', group: 'lost', hint: 'Timing is off, nurture and revisit', pill: 'bg-stone-200 text-stone-700 ring-stone-300', dot: 'bg-stone-500', row: 'bg-stone-100 hover:bg-stone-200/70', accent: '#78716c' },
  { key: 'ghosted', label: 'Ghosted', short: 'Ghosted', group: 'lost', hint: 'Went quiet after the offer', pill: 'bg-rose-50 text-rose-800 ring-rose-200', dot: 'bg-rose-400', row: 'bg-rose-50/80 hover:bg-rose-100', accent: '#fb7185' },
  { key: 'lost', label: 'Lost', short: 'Lost', group: 'lost', hint: 'Said no', pill: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500', row: 'bg-red-50/80 hover:bg-red-100', accent: '#ef4444' },
  { key: 'unqualified', label: 'Unqualified', short: 'Unqual.', group: 'out', hint: 'Not a fit (left out of close rate)', pill: 'bg-stone-200 text-stone-600 ring-stone-300', dot: 'bg-stone-400', row: 'bg-stone-100 hover:bg-stone-200/70', accent: '#a8a29e' },
];

const ALL_STATUSES: StatusMeta[] = BASE_STATUSES.map((s) => ({ ...s, ...(BRAND.statusLabels?.[s.key] ?? {}) }));
/** Statuses offered in pickers and filters. Hidden ones still resolve through statusMeta() for old leads. */
export const STATUSES: StatusMeta[] = ALL_STATUSES.filter((s) => !s.hidden);
/** Rewrite the status labels in place for the selected client (see lib/vocab.ts). */
export function applyStatusLabels(overrides: Partial<Record<LeadStatus, { label?: string; short?: string; hint?: string; hidden?: boolean }>>) {
  const next = BASE_STATUSES.map((s) => ({ ...s, ...(overrides[s.key] ?? {}) }));
  ALL_STATUSES.splice(0, ALL_STATUSES.length, ...next);
  STATUSES.splice(0, STATUSES.length, ...next.filter((s) => !s.hidden));
}

export const DISPLAY_GROUPS: { key: 'open' | 'won' | 'lost'; label: string }[] = [
  { key: 'open', label: 'Pipeline' },
  { key: 'won', label: 'Signed up' },
  { key: 'lost', label: 'Closed · lost' },
];
export const displayGroup = (g: StatusGroup): 'open' | 'won' | 'lost' => (g === 'out' ? 'lost' : g);
export const statusMeta = (s: LeadStatus): StatusMeta => ALL_STATUSES.find((x) => x.key === s) ?? ALL_STATUSES[0];
export const groupOf = (s: LeadStatus): StatusGroup => statusMeta(s).group;
export const isOpen = (s: LeadStatus) => groupOf(s) === 'open';
export const isWon = (s: LeadStatus) => groupOf(s) === 'won';
export const isLost = (s: LeadStatus) => groupOf(s) === 'lost';

export const SOURCES: { key: LeadSource; label: string }[] = [
  { key: 'meta_ad', label: 'Meta ad' },
  { key: 'instagram', label: 'Instagram DM' },
  { key: 'website', label: 'Website' },
  { key: 'google', label: 'Google' },
  { key: 'walk_in', label: 'Walk-in' },
  { key: 'referral', label: 'Referral' },
  { key: 'other', label: 'Other' },
];
export const sourceLabel = (s: LeadSource) => SOURCES.find((x) => x.key === s)?.label ?? s;

const BASE_BOOKING_TYPES: { key: BookingType; label: string; minutes: number }[] = [
  { key: 'free_class', label: 'Free class', minutes: 60 },
  { key: 'tour', label: 'Gym tour', minutes: 30 },
  { key: 'pt_consult', label: 'PT consult', minutes: 45 },
  { key: 'phone_call', label: 'Phone call', minutes: 15 },
];
export const BOOKING_TYPES = BASE_BOOKING_TYPES.map((b) => ({ ...b, ...(BRAND.bookingTypes?.[b.key] ?? {}) }));
export function applyBookingTypes(overrides: Partial<Record<BookingType, { label?: string; minutes?: number }>>) {
  BOOKING_TYPES.splice(0, BOOKING_TYPES.length, ...BASE_BOOKING_TYPES.map((b) => ({ ...b, ...(overrides[b.key] ?? {}) })));
}
export const bookingTypeMinutes = (t: BookingType) => BOOKING_TYPES.find((x) => x.key === t)?.minutes ?? 30;
export const bookingTypeLabel = (t: BookingType) => BOOKING_TYPES.find((x) => x.key === t)?.label ?? t;

export const ROLES: { key: TeamRole; label: string }[] = [
  { key: 'owner', label: 'Owner' },
  { key: 'manager', label: 'Manager' },
  { key: 'front_desk', label: 'Front desk' },
  { key: 'coach', label: 'Coach' },
];
export const roleLabel = (r: TeamRole) => ROLES.find((x) => x.key === r)?.label ?? r;

const BASE_MEMBER_STATUS: Record<MemberStatus, { label: string; pill: string }> = {
  active: { label: 'Active', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  paused: { label: 'Paused', pill: 'bg-amber-50 text-amber-800 ring-amber-200' },
  cancelled: { label: 'Cancelled', pill: 'bg-stone-100 text-stone-600 ring-stone-200' },
};
export const MEMBER_STATUS: Record<MemberStatus, { label: string; pill: string }> = { ...BASE_MEMBER_STATUS };
export function applyMemberStatusLabels(labels: Partial<Record<MemberStatus, string>>) {
  for (const k of Object.keys(BASE_MEMBER_STATUS) as MemberStatus[]) MEMBER_STATUS[k] = { ...BASE_MEMBER_STATUS[k], label: labels[k] ?? BASE_MEMBER_STATUS[k].label };
}

// ---------- Campaigns (migration 0013) ----------
/** A campaign add-on. Every campaign is a Funnel; WhatsApp and Scheduling are opt-in. */
export type CampaignAddon = 'whatsapp' | 'scheduling';
/** Human-readable label for a set of add-ons. */
export const addonLabel = (addons: CampaignAddon[]): string => {
  const hasW = addons.includes('whatsapp');
  const hasS = addons.includes('scheduling');
  if (hasW && hasS) return 'Funnel + WhatsApp + Scheduling';
  if (hasW) return 'Funnel + WhatsApp';
  if (hasS) return 'Funnel + Scheduling';
  return 'Funnel';
};
export type CampaignStatus = 'in_build' | 'live' | 'paused' | 'archived';
export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; pill: string }> = {
  in_build: { label: 'In build', pill: 'bg-amber-50 text-amber-800 ring-amber-200' },
  live:     { label: 'Live',     pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  paused:   { label: 'Paused',   pill: 'bg-stone-100 text-stone-700 ring-stone-200' },
  archived: { label: 'Archived', pill: 'bg-stone-100 text-stone-500 ring-stone-200' },
};
/** One campaign under a client (campaigns table, migration 0013). The launch JSONB mirrors the same
 *  shape as accounts.launch; for the primary campaign the two stay in sync via campaign_launch_merge. */
export type Campaign = {
  id: string;
  account_id: string;
  name: string;
  slug: string;
  is_primary: boolean;
  status: CampaignStatus;
  /** Funnel add-ons chosen for this campaign. Empty array = Funnel only. */
  addons: CampaignAddon[];
  launch: LaunchState;
  /** Meta's numeric campaign id (what was formerly called campaign_id in accounts.launch.campaign). */
  meta_campaign_id: string | null;
  scheduling_url: string | null;
  /** Library template this page was built from (templates.id), null when hand-built. */
  template_id?: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Library (migration 0014): what Claude builds from ----------
export type TemplateKind = 'landing' | 'video' | 'static' | 'copy' | 'other';
export type TemplateStatus = 'active' | 'retired';
export const TEMPLATE_KIND: Record<TemplateKind, { label: string; plural: string; pill: string }> = {
  landing: { label: 'Landing page', plural: 'Landing pages', pill: 'bg-sky-50 text-sky-800 ring-sky-200' },
  video: { label: 'Video ad', plural: 'Video ads', pill: 'bg-violet-50 text-violet-800 ring-violet-200' },
  static: { label: 'Static ad', plural: 'Static ads', pill: 'bg-amber-50 text-amber-800 ring-amber-200' },
  copy: { label: 'Copy', plural: 'Copy', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  other: { label: 'Other', plural: 'Other', pill: 'bg-stone-100 text-stone-700 ring-stone-200' },
};
export const TEMPLATE_KINDS: TemplateKind[] = ['landing', 'video', 'static', 'copy', 'other'];
/** One thing Claude built that Sam said to keep ("store this as a template"). spec = the structured recipe, source = where the
 *  code or file lives, preview = a small JPEG data URL. Retired rows stay (Sam: "we don't like that one any more"). */
export type Template = {
  id: string;
  kind: TemplateKind;
  name: string;
  summary: string | null;
  tags: string[];
  status: TemplateStatus;
  spec: Record<string, unknown>;
  source: string | null;
  preview: string | null;
  preview_url: string | null;
  /** The template's own Drive folder (01 Agency OS / Templates / <kind> / <name>), migration 0016. */
  drive_folder_id: string | null;
  drive_url: string | null;
  from_account_id: string | null;
  from_campaign_id: string | null;
  from_creative_id: string | null;
  notes: string | null;
  verdict: string | null;
  retired_at: string | null;
  retired_by: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

/** One row on the Status board. ok: true = connected, false = broken or missing, null = not applicable yet. */
export type { CheckItem, GoLiveItem, ManualTick } from '../../server/_golive';
