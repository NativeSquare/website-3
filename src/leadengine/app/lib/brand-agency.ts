// The template brand: a neutral starting point that the setup skill (.claude/skills/setup) rewrites for YOUR agency: name, logos,
// colours, fonts, contact details. The agency's name, trial and plans come from api/_offer.ts so the API and the app always agree.
// Clients are rows in `accounts`, not brand folders: their name, logo and colours come from the database at runtime.
import type { BrandInfo, ClassDef, DemoConfig, Plan } from './brand-types';
import type { TeamMember } from './types';
import { AGENCY, CLIENT_PLANS, TRIAL } from '../../server/_offer';

const PAID = CLIENT_PLANS.filter((p) => !p.legacy && p.monthly > 0);

export const PLANS: Plan[] = [
  { id: TRIAL.id, name: `${TRIAL.label} · ${TRIAL.days} days`, kind: 'intro', monthly: 0, oneOff: TRIAL.amount_pence / 100, weeks: Math.max(1, Math.round(TRIAL.days / 7)) },
  ...PAID.map((p) => ({ id: p.id, name: p.label, kind: 'membership' as const, monthly: p.monthly, oneOff: 0 })),
];

export const CLASSES: readonly ClassDef[] = [
  { name: 'Intro call', energy: 'Medium' },
  { name: 'Onboarding call', energy: 'Medium' },
];

export const BRAND: BrandInfo = {
  slug: 'agency',
  name: AGENCY.name,
  shortName: AGENCY.shortName,
  appName: `${AGENCY.name} · Clients`,
  tagline: 'Leads in. Booked in.',
  offerNoun: 'intro call',
  logoMark: '/app/icons/ns-tile.svg',
  logoPrimary: '/app/icons/ns-tile.svg',
  colours: {
    ink: '#060504',
    brand: '#060504',
    brandDark: '#000000',
    accent: '#0083F5',
    page: '#FDFCFC',
    tint: '#E5F2FE',
  },
  font: 'Inter', // must match the Google Fonts link in meta.json
  display: { font: 'Inter', weight: 800, weight2: 700, uppercase: false, tracking: '-.02em' },
  website: 'https://example.com',
  address: 'United Kingdom',
  phone: '',
  mobile: '',
  email: AGENCY.email,
  whatsapp: '', // your WhatsApp Business number, digits only; Settings can override
  currency: 'GBP',
  countryCode: '44',
  timezone: 'Europe/London',
  defaultPlanId: PAID[0]?.id ?? TRIAL.id,
  openingHours: 'Mon–Fri, 9am to 6pm',
  features: { leaderboard: false },
  statusLabels: {
    contacted: { hint: 'Replied on WhatsApp' },
    booked: { label: 'Call booked', short: 'Call', hint: 'Intro or onboarding call in the diary' },
    attended: { label: 'Call done', short: 'Done' },
    offer_made: { label: `${TRIAL.shortLabel} offered`, short: 'Offered', hint: `The ${TRIAL.label} has been pitched` },
    intro_offer: { label: `On the ${TRIAL.label}`, short: TRIAL.shortLabel, hint: 'Trial running' },
    joined: { label: 'Paying client', short: 'Client', hint: 'On a monthly plan' },
    credits: { label: 'One-off build', short: 'Build', hint: 'Not used', hidden: true },
  },
  bookingTypes: {
    free_class: { label: 'Intro call', minutes: 15 },
    tour: { label: 'Onboarding call', minutes: 30 },
    pt_consult: { label: 'Strategy call', minutes: 30 },
    phone_call: { label: 'Phone call', minutes: 15 },
  },
};

const T = '2026-01-01T09:00:00.000Z';
const team: TeamMember[] = [
  { id: 't-owner', name: 'Owner', role: 'owner', colour: '#2563EB', email: BRAND.email, phone: '', avatar_url: null, auth_user_id: null, active: true, created_at: T, account_id: null, platform_role: 'owner' },
];

/** Demo mode = no Supabase connected yet. Nothing is invented: no sample people, no sample ads. Connect the database to see data. */
export const DEMO: DemoConfig = {
  label: 'Demo mode: no database connected yet. Run the setup skill to connect Supabase and this notice disappears.',
  seed: 20260101,
  team,
  leadOwners: ['t-owner'],
  coachIds: ['t-owner'],
  ads: [],
  modelLeads: false,
  organic: { days: 0, perDay: 0, sources: ['website'] },
  memberBase: { count: 0, plans: PAID.map((p) => p.id), from: [30, 120] },
  plans: { join: PAID.map((p) => p.id), intro: [TRIAL.id], credits: [], upgradeTo: PAID[0]?.id ?? TRIAL.id },
  outcomes: { join: 0.2, intro: 0.4, credits: 0, followUp: 0.15, notNow: 0.1, lost: 0.1 },
  bookingMix: [['free_class', 60], ['tour', 30], ['phone_call', 10]],
  slots: { class: [9, 10, 11, 14, 15, 16], tour: [9.5, 11.5, 14.5, 16.5] },
  notes: {
    contact: ['Replied on WhatsApp', 'Sent the trial link', 'Asked what the trial covers'],
    attended: ['Call done, keen to start', 'Call done, wants to see the ads first'],
    unqualified: ['Not a local service business', 'Outside the area we cover'],
    thinking: ['Thinking about it, check back Friday', 'Talking to their business partner first'],
    joinedIntro: 'Started the',
    introUpgraded: `${TRIAL.shortLabel} finished → paying client`,
    introLapsed: `${TRIAL.shortLabel} finished, did not continue`,
  },
  attribution: { form: 'Website funnel' },
  simulate: { names: ['Ruby Thompson', 'Noah Bennett', 'Ava Mitchell', 'Leo Harrison'], interest: 'Roofing · Guildford', form: 'Website funnel' },
};
