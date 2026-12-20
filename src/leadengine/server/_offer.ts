// THE ONE FILE that says who the agency is and what it sells to a client. Everything else reads from here: the API (Stripe
// products and prices, emails, notes), the app (plan pickers, the onboarding pay screen) and the template brand folder.
// Edit this file to make the system yours (skill: .claude/skills/setup). Structural data only, no imports, so it compiles under
// both tsconfigs (app + Vercel functions) exactly like api/_golive.ts.

/** The agency running this system (not a client). */
export const AGENCY = {
  name: 'LeadEngine',
  shortName: 'LeadEngine',
  /** Default sender for transactional email when RESEND_FROM is not set. The domain must be verified in Resend. */
  email: 'hello@leadengine.co.uk',
  /** One line on the Stripe product and in the welcome email footer. */
  description: 'The full lead system installed in your business: ads, booking agent, lead management, feedback loop.',
  /** Colours the API uses where it has no browser (the welcome email). Keep them in step with brands/<slug>/brand.ts. */
  colours: { ink: '#201E1F', accent: '#FF3102', page: '#FAF7F1' },
};

export const CURRENCY = 'gbp';

/** The paid trial a new client starts on. Set amount_pence to 0 to run a free trial (Stripe checkout is then skipped). */
export const TRIAL = {
  id: 'test-drive',
  label: '£1 Test Drive',
  /** The trial without the price, for status pills and sentences ("Test Drive ends Friday"). */
  shortLabel: 'Test Drive',
  amount_pence: 100,
  days: 7,
  /** Onboarding pay screen copy. */
  eyebrow: '£1 Test Drive · live in 24 hours',
  title: '£1 for the week.',
  sub: 'Everything installed, live within 24 hours of go-ahead, for seven days. No contract, no catch.',
  payButton: 'Pay £1 with Stripe',
  todayLabel: '£1',
  /** What the Stripe line item and the receipt say. */
  description: 'Seven days of LeadEngine installed in your business. Ads, booking agent, lead management, feedback loop.',
  /** The four parts of the offer, as listed on the pay screen. */
  parts: [
    { t: 'Ads', s: 'Proven creative for your kind of business, in your colours, bringing in qualified enquiries.' },
    { t: 'Booking agent', s: 'Every enquiry answered within 60 seconds and booked into your diary.' },
    { t: 'Lead management', s: 'Your portal: every enquiry, every stage, one screen.' },
    { t: 'Feedback loop', s: "What worked this week makes next week's leads better." },
  ],
};

/** What the agency sells after the trial. `monthly` in pounds; `legacy` rows stay readable for old clients but are hidden from pickers. */
export type ClientPlan = { id: string; label: string; monthly: number; band: string; legacy?: boolean };
export const CLIENT_PLANS: ClientPlan[] = [
  { id: TRIAL.id, label: TRIAL.label, monthly: 0, band: `${TRIAL.days} days` },
  { id: 'engine-397', label: 'Engine 1.0 · £397/mo (ad budget to £1,000)', monthly: 397, band: 'up to £1,000' },
  { id: 'engine-697', label: 'Engine 2.0 · £697/mo (£1,000 to £2,500)', monthly: 697, band: '£1,000 to £2,500' },
  { id: 'engine-897', label: 'Engine 3.0 · £897/mo (£2,500 to £5,000)', monthly: 897, band: '£2,500 to £5,000' },
  { id: 'bespoke', label: 'Bespoke · quoted (£5,000+ or multi-location)', monthly: 0, band: '£5,000+' },
  { id: 'engine-497', label: 'Engine · £497/mo (Nov draft)', monthly: 497, band: 'to £500', legacy: true },
  { id: 'engine-597', label: 'Engine · £597/mo (Nov draft)', monthly: 597, band: '£500 to £1,000', legacy: true },
  { id: 'engine-797', label: 'Engine · £797/mo (Nov draft)', monthly: 797, band: '£1,000 to £2,500', legacy: true },
  { id: 'engine-pct', label: 'Engine · 30% of ad spend (Nov draft)', monthly: 0, band: '£2,500+', legacy: true },
];

/** Monthly ad budget → plan, asked on the pay screen. `plan: null` = bespoke, agreed by hand. Legacy ids keep old links working. */
export type Budget = { id: string; label: string; short: string; plan: string | null; legacy?: boolean };
export const BUDGETS: Budget[] = [
  { id: 'to-1000', label: 'Up to £1,000 a month', short: 'Up to £1,000', plan: 'engine-397' },
  { id: '1000-2500', label: '£1,000 to £2,500', short: '£1,000 to £2,500', plan: 'engine-697' },
  { id: '2500-5000', label: '£2,500 to £5,000', short: '£2,500 to £5,000', plan: 'engine-897' },
  { id: '5000-plus', label: 'More than £5,000', short: 'More than £5,000', plan: null },
  { id: 'to-500', label: 'Up to £500 a month', short: 'Up to £500', plan: 'engine-397', legacy: true },
  { id: '500-1000', label: '£500 to £1,000', short: '£500 to £1,000', plan: 'engine-397', legacy: true },
  { id: '2500-plus', label: 'More than £2,500', short: 'More than £2,500', plan: 'engine-897', legacy: true },
];

/** The plans Stripe `setup` creates: every current paid tier, by lookup key. */
export const STRIPE_PLANS = CLIENT_PLANS.filter((p) => !p.legacy && p.monthly > 0).map((p) => ({ id: p.id, name: p.label.split(' (')[0].replace(/ · £[\d,]+\/mo/, '') + (p.band ? ` · ${p.band}` : ''), amount: p.monthly * 100 }));

/** The plans offered in pickers: current tiers only, plus the legacy one a client is already on. */
export const pickablePlans = (current?: string | null) => CLIENT_PLANS.filter((p) => !p.legacy || p.id === current);
export const planLabel = (id: string | null | undefined) => CLIENT_PLANS.find((p) => p.id === id)?.label ?? id ?? '—';
/** "Engine 1.0 · £397/mo": the label without the band in brackets, for tight spaces. */
export const planShort = (id: string | null | undefined) => planLabel(id).split(' (')[0];
export const isLegacyPlan = (id: string | null | undefined) => !!CLIENT_PLANS.find((p) => p.id === id)?.legacy;
export const planMonthly = (id: string | null | undefined) => CLIENT_PLANS.find((p) => p.id === id)?.monthly ?? 0;
export const budgetMonthly = (b: Budget) => (b.plan ? planMonthly(b.plan) : null);
