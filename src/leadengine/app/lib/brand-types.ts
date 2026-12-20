// The contract every brand folder (brands/<slug>/) fulfils. One brand = one business running this CRM.
import type { Ad, AdInsightDay, BookingType, LeadSource, LeadStatus, TeamMember } from './types';

export type PlanKind = 'membership' | 'intro' | 'credits';
export type Plan = { id: string; name: string; kind: PlanKind; monthly: number; oneOff: number; weeks?: number };
export type ClassDef = { name: string; energy: 'High' | 'Medium' | 'Low' };

export type BrandInfo = {
  slug: string;
  name: string;
  shortName: string; // "Sweat CRM": home-screen name
  appName: string;
  tagline: string;
  logoMark: string; // for dark surfaces (app bar, funnel brand bar)
  logoPrimary: string;
  /** Optional: the landing page an ad sends traffic to, with its attribution. Default is the kit's own /book?ad_id= funnel. */
  funnelLink?: (ad: { id: string; name: string; campaign: string; adset: string }) => string;
  /** What a lead is being booked in for, in copy: "free class" (gyms, default) or "intro call", "consultation"… */
  offerNoun?: string;
  colours: { ink: string; brand: string; brandDark: string; accent: string; page: string; tint: string };
  font: string; // UI + body font (Google Fonts, loaded from meta.json)
  display?: { font: string; weight: number; weight2: number; uppercase: boolean; tracking: string }; // funnel headlines; defaults to the UI font, 900, uppercase
  website: string;
  /** Optional shared landing-page domain: <client>.<pageDomain>/start serves that client's page (e.g. pages.youragency.com). */
  pageDomain?: string;
  address: string;
  phone: string;
  mobile: string;
  email: string;
  whatsapp: string; // default WhatsApp Business number; Settings can override
  bookingApp?: string;
  currency: 'USD';
  countryCode: string;
  timezone: string;
  defaultPlanId: string;
  openingHours: string;
  /** Rename pipeline statuses for this business (e.g. "intro offer" → "block"). */
  statusLabels?: Partial<Record<LeadStatus, { label?: string; short?: string; hint?: string; hidden?: boolean }>>;
  /** Per-business switches. leaderboard: off for a one-owner gym (Uplift, Nov 2026). */
  features?: { leaderboard?: boolean };
  bookingTypes?: Partial<Record<BookingType, { label?: string; minutes?: number }>>;
};

/** A modelled ad: daily spend is generated relative to today. */
export type AdModel = { base: number; cpl: number; cpm: number; ctr: number; days: number; stopDaysAgo: number | null };
type AdBase = Omit<Ad, 'started_at' | 'updated_at'> & { classes: string[] };
export type AdSeed =
  | (AdBase & { model: AdModel; real?: undefined })
  /** A real ad: daily spend/impressions/clicks straight from Meta. Leads are modelled at `cpl` unless Meta reported them. */
  | (AdBase & { real: AdInsightDay[]; cpl: number; started_at: string; updated_at: string; model?: undefined });

export type DemoConfig = {
  label: string;
  seed: number;
  team: TeamMember[];
  leadOwners: string[]; // weighted: repeat an id to give them more leads
  coachIds: string[]; // who takes sessions / consults
  ads: AdSeed[];
  organic: { days: number; perDay: number; sources: LeadSource[] };
  memberBase: { count: number; plans: string[]; from: [number, number] }; // members who joined before any lead record, days ago range
  plans: { join: string[]; intro: string[]; credits: string[]; upgradeTo: string };
  /** After an attended session + offer: weights for join / intro / credits / follow-up / not now / lost (rest ghost). */
  outcomes: { join: number; intro: number; credits: number; followUp: number; notNow: number; lost: number };
  bookingMix: Array<[BookingType, number]>;
  slots: { class: number[]; tour: number[] };
  notes: { contact: string[]; attended: string[]; unqualified: string[]; thinking: string[]; joinedIntro: string; introLapsed: string; introUpgraded: string };
  attribution: { form?: string; page?: string };
  /** false = never invent CRM leads from ad spend or Meta's lead counts (LeadEngine: real ads, no sample people). */
  modelLeads?: boolean;
  simulate: { names: string[]; interest: string; form: string };
};

export type QOption = { label: string; icon?: string; image?: string; note?: string; classes?: string[]; hours?: [number, number] | 'weekend'; tag?: string; disqualify?: boolean };
export type Question = { id: string; title: string; short: string; hint?: string; columns?: 2 | 3; options: QOption[] };

export type FunnelConfig = {
  landing: { eyebrow: string; headline: string; headlineAccent: string; heroImage: string; heroAlt: string; heroBadge: { icon: string; text: string }; quizNote: string; reassure: string; trust: string };
  questions: Question[];
  form: { title: string; hint: string; fineprint: string; briefLabel: string; button: string };
  processing: { title: string; lines: string[]; ms: number };
  calendar: {
    title: string;
    titleWithName: string;
    hint: string;
    daysAhead: number;
    button: string;
    bonus: { eyebrow: string; title: string; text: string } | null;
    pickedLabel: string;
    allLabel: string;
    unit: [string, string]; // "class" / "classes"
    meetLine: string; // {first}
    slotMeta: string; // {coach} {min} {energy}
    summaryMeta: string;
    showSpaces: boolean; // "2 left" chips make sense for classes, not for a 1-to-1 consultation
  };
  /** What a funnel booking is in the CRM. */
  booking: { type: BookingType; durationMin: number; label: string; formName: string; icsName: string };
  confirmation: {
    title: string;
    body: string;
    prefill: string;
    buttonLabel: string;
    whenLine: string; // {class} {coach}
    reminder: string;
    whatHappensTitle: string;
    whatHappens: Array<{ title: string; text: string }>;
    bringTitle: string;
    bring: string[];
    faqTitle: string;
    faqs: Array<{ q: string; a: string }>;
  };
  ui: { tapDelay: number; haptics: boolean; confetti: boolean };
  footer: string;
};

export type WeekTemplate = Record<number, Array<{ time: string; cls: string; coach: string }>>;

export type BrandDef = { BRAND: BrandInfo; PLANS: Plan[]; CLASSES: readonly ClassDef[]; DEMO: DemoConfig; FUNNEL: FunnelConfig; WEEK: WeekTemplate };
