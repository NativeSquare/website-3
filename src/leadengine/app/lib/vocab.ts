// Words follow the client. Default = customers (works for every local business); fitness = members + MRR; medical = patients.
// `applyVocab(account)` is called whenever a client is selected and rewrites the shared label tables in place
// (STATUSES / BOOKING_TYPES are imported as constants all over the app, so we mutate rather than replace).
import { BRAND } from './brand';
import type { Account, BookingType, LeadStatus, MemberStatus } from './types';
import { applyStatusLabels, applyBookingTypes, applyMemberStatusLabels } from './types';

export type Vocab = {
  kind: 'agency' | 'fitness' | 'local' | 'medical';
  one: string; // "member" | "job" | "patient" | "customer"
  many: string; // "Members" | "Jobs" | "Patients" | "Customers"
  wonTile: string; // dark tile heading
  valueTile: string; // dark tile second line
  newStat: string; // "New members" | "Jobs won"
  costPer: string; // "Cost per member" | "Cost per job"
  upfront: string; // "Up-front sales" | "Revenue"
  upfrontSub: string;
  bookingNoun: string; // what you book them in for
  recurring: boolean; // true = memberships / retainers (MRR, visits); false = one-off jobs
  person: string; // "Member" | "Customer" | "Patient" | "Client"
  deal: string; // "Membership" | "Job" | "Treatment" | "Plan"
  winVerb: string; // "Sign up" | "Mark won" | "Book treatment"
  memberStatus: Partial<Record<MemberStatus, string>>;
  statusLabels: Partial<Record<LeadStatus, { label?: string; short?: string; hint?: string; hidden?: boolean }>>;
  bookingTypes: Partial<Record<BookingType, { label?: string; minutes?: number }>>;
};

const LOCAL_STATUSES: Vocab['statusLabels'] = {
  contacted: { hint: 'Spoken to or messaged' },
  booked: { label: 'Booked in', short: 'Booked', hint: 'Survey, visit or appointment on the calendar' },
  attended: { label: 'Visited', short: 'Visited', hint: 'Survey or appointment done, no decision yet' },
  offer_made: { label: 'Quote sent', short: 'Quote', hint: 'Price given, waiting on them' },
  follow_up: { label: 'Chasing', short: 'Chasing', hint: 'Chasing a decision' },
  joined: { label: 'Won', short: 'Won', hint: 'Job booked and paid' },
  intro_offer: { hidden: true },
  credits: { hidden: true },
};

export const VOCABS: Record<Vocab['kind'], Vocab> = {
  agency: {
    kind: 'agency', recurring: true, person: 'Client', deal: 'Plan', winVerb: 'Sign up', memberStatus: {}, one: 'client', many: 'Clients', wonTile: 'Paying clients', valueTile: 'Monthly recurring', newStat: 'New clients', costPer: 'Cost per client', upfront: 'One-off revenue', upfrontSub: 'builds + test drives', bookingNoun: 'call',
    statusLabels: BRAND.statusLabels ?? {}, bookingTypes: BRAND.bookingTypes ?? {},
  },
  fitness: {
    kind: 'fitness', recurring: true, person: 'Member', deal: 'Membership', winVerb: 'Sign up', memberStatus: {}, one: 'member', many: 'Members', wonTile: 'Active members', valueTile: 'Monthly recurring', newStat: 'New members', costPer: 'Cost per member', upfront: 'Up-front sales', upfrontSub: 'intro offers + credits', bookingNoun: 'free class',
    statusLabels: {}, bookingTypes: {},
  },
  local: {
    kind: 'local', recurring: false, person: 'Customer', deal: 'Job', winVerb: 'Mark won', memberStatus: { active: 'Won', paused: 'On hold', cancelled: 'Cancelled' }, one: 'customer', many: 'Customers', wonTile: 'Customers won', valueTile: 'Revenue', newStat: 'New customers', costPer: 'Cost per customer', upfront: 'Revenue', upfrontSub: 'jobs won this period', bookingNoun: 'home visit',
    statusLabels: LOCAL_STATUSES,
    bookingTypes: { free_class: { label: 'Survey', minutes: 60 }, tour: { label: 'Site visit', minutes: 45 }, pt_consult: { label: 'Consultation', minutes: 45 }, phone_call: { label: 'Phone call', minutes: 15 } },
  },
  medical: {
    kind: 'medical', recurring: false, person: 'Patient', deal: 'Treatment', winVerb: 'Book treatment', memberStatus: { active: 'In treatment', paused: 'On hold', cancelled: 'Cancelled' }, one: 'patient', many: 'Patients', wonTile: 'Patients won', valueTile: 'Revenue', newStat: 'New patients', costPer: 'Cost per patient', upfront: 'Revenue', upfrontSub: 'treatments this period', bookingNoun: 'consultation',
    statusLabels: { ...LOCAL_STATUSES, booked: { label: 'Appointment booked', short: 'Booked', hint: 'Consultation on the calendar' }, attended: { label: 'Seen', short: 'Seen', hint: 'Consultation done, no decision yet' }, offer_made: { label: 'Plan sent', short: 'Plan', hint: 'Treatment plan and price given' }, joined: { label: 'Patient', short: 'Patient', hint: 'Treatment booked and paid' } },
    bookingTypes: { free_class: { label: 'Consultation', minutes: 30 }, tour: { label: 'Practice visit', minutes: 30 }, pt_consult: { label: 'Assessment', minutes: 45 }, phone_call: { label: 'Phone call', minutes: 15 } },
  },
};

export const vocabFor = (a: Account | null): Vocab => {
  if (!a || a.slug === 'leadengine' || a.category === 'Agency') return VOCABS.agency;
  const c = (a.category ?? '').toLowerCase();
  if (c.startsWith('fitness')) return VOCABS.fitness;
  if (c.startsWith('medical')) return VOCABS.medical;
  return VOCABS.local;
};

/** The live vocabulary: components read `VOCAB.*` at render time. */
export const VOCAB: Vocab = { ...VOCABS.agency };
export function applyVocab(a: Account | null) {
  const v = vocabFor(a);
  Object.assign(VOCAB, v);
  applyStatusLabels(v.statusLabels);
  applyBookingTypes(v.bookingTypes);
  applyMemberStatusLabels(v.memberStatus);
}
