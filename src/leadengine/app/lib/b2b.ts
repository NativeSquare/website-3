// B2B dashboard: the agency's own numbers in three groups (acquisition, agency, fulfilment), for any date range,
// each tile coloured against a target. Pure functions only: the page loads rows, this file does the sums.
//
// Where each group reads from:
//   acquisition = the agency's OWN account (the `Agency` row): its leads, booked calls and ad spend, plus the payments ledger.
//   agency      = the client list (accounts) and the payments ledger.
//   fulfilment  = every client account's leads, bookings, customers and ad spend, added together.
//
// TODO (Sam, 3 Dec 2026): lifetime months, lifetime value and average order value should read the full Payment Log once it
// is fed in. Today they read the `payments` table, which only holds Stripe rows and payments typed in by hand.
import type { Account, AdInsightDay, Booking, Lead, Member, Payment } from './types';
import { inRange, safeDiv, tally, type Range } from './metrics';

// ---------- date ranges ----------
export type B2BPeriod = 'mtd' | '7d' | '30d' | 'last_month' | 'ytd' | 'all' | 'custom';
export const B2B_PERIODS: { key: B2BPeriod; label: string }[] = [
  { key: 'mtd', label: 'Month to date' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'last_month', label: 'Last month' },
  { key: 'ytd', label: 'Year to date' },
  { key: 'all', label: 'Lifetime' },
  { key: 'custom', label: 'Custom' },
];
const parseDay = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
/** Calendar arithmetic (local midnights), the same rule lib/metrics uses. A custom range includes its end day. */
export function b2bRange(p: B2BPeriod, now = new Date(), custom?: { from: string; to: string }): Range {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const daysAgo = (n: number) => new Date(y, m, d - n).getTime();
  if (p === 'all') return { from: 0, to: Infinity };
  if (p === '7d') return { from: daysAgo(6), to: Infinity };
  if (p === '30d') return { from: daysAgo(29), to: Infinity };
  if (p === 'ytd') return { from: new Date(y, 0, 1).getTime(), to: Infinity };
  if (p === 'last_month') return { from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime() };
  if (p === 'custom') {
    const f = custom ? parseDay(custom.from) : null;
    const t = custom ? parseDay(custom.to) : null;
    if (f && t && t.getTime() >= f.getTime()) return { from: f.getTime(), to: new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime() };
  }
  return { from: new Date(y, m, 1).getTime(), to: Infinity };
}
/** Days of the range that have happened so far. null for Lifetime (no start to pace from). */
export function elapsedDays(r: Range, now = new Date()): number | null {
  if (r.from === 0) return null;
  const end = Math.min(r.to, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime());
  return Math.max(1, Math.round((end - r.from) / 86400000));
}

// ---------- the tiles ----------
export type B2BGroup = 'acquisition' | 'agency' | 'fulfilment';
export type Fmt = 'gbp' | 'gbp2' | 'num' | 'pct' | 'x' | 'months' | 'signed';
/** flow = adds up over time, so its target is per month and paced to the range · rate = a ratio or a level, compared as it is. */
export type MetricDef = { key: string; group: B2BGroup; label: string; fmt: Fmt; dir: 'up' | 'down' | null; kind: 'flow' | 'rate'; hint: string };
export const B2B_GROUPS: { key: B2BGroup; label: string; sub: string }[] = [
  { key: 'acquisition', label: 'Acquisition', sub: 'Your own ads and sales' },
  { key: 'agency', label: 'Agency', sub: 'Clients, churn and what a client is worth' },
  { key: 'fulfilment', label: 'Fulfilment', sub: 'Results across every client' },
];
export const B2B_METRICS: MetricDef[] = [
  // Acquisition
  { key: 'ad_spend', group: 'acquisition', label: 'Ad spend', fmt: 'gbp', dir: null, kind: 'flow', hint: 'Your own ad account' },
  { key: 'leads', group: 'acquisition', label: 'Leads', fmt: 'num', dir: 'up', kind: 'flow', hint: 'New leads into your pipeline' },
  { key: 'cpl', group: 'acquisition', label: 'Cost per lead', fmt: 'gbp2', dir: 'down', kind: 'rate', hint: 'Ad spend ÷ ad leads' },
  { key: 'bookings', group: 'acquisition', label: 'Calls booked', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Booked sales calls' },
  { key: 'cost_per_booking', group: 'acquisition', label: 'Cost per booking', fmt: 'gbp2', dir: 'down', kind: 'rate', hint: 'Ad spend ÷ calls booked' },
  { key: 'show_rate', group: 'acquisition', label: 'Show rate', fmt: 'pct', dir: 'up', kind: 'rate', hint: 'Calls attended ÷ calls booked' },
  { key: 'new_clients', group: 'acquisition', label: 'New clients', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Started paying in this range' },
  { key: 'close_rate', group: 'acquisition', label: 'Close rate', fmt: 'pct', dir: 'up', kind: 'rate', hint: 'New clients ÷ calls attended' },
  { key: 'cost_per_customer', group: 'acquisition', label: 'Cost per customer', fmt: 'gbp', dir: 'down', kind: 'rate', hint: 'Ad spend ÷ new clients' },
  { key: 'new_revenue', group: 'acquisition', label: 'New revenue', fmt: 'gbp', dir: 'up', kind: 'flow', hint: 'Paid by clients won in this range' },
  { key: 'cash_collected', group: 'acquisition', label: 'Cash collected', fmt: 'gbp', dir: 'up', kind: 'flow', hint: 'Every payment in this range, less refunds' },
  { key: 'roas', group: 'acquisition', label: 'Return on ad spend', fmt: 'x', dir: 'up', kind: 'rate', hint: 'New revenue ÷ ad spend' },
  // Agency
  { key: 'total_clients', group: 'agency', label: 'Total clients', fmt: 'num', dir: 'up', kind: 'rate', hint: 'Paying clients at the end of this range' },
  { key: 'churned_clients', group: 'agency', label: 'Churned clients', fmt: 'num', dir: 'down', kind: 'flow', hint: 'Left in this range' },
  { key: 'churn_pct', group: 'agency', label: 'Churn', fmt: 'pct', dir: 'down', kind: 'rate', hint: 'Churned ÷ clients at the start' },
  { key: 'net_clients', group: 'agency', label: 'Net clients', fmt: 'signed', dir: 'up', kind: 'flow', hint: 'New clients minus churned' },
  { key: 'mrr', group: 'agency', label: 'Monthly recurring', fmt: 'gbp', dir: 'up', kind: 'rate', hint: 'Monthly fees from paying clients today' },
  { key: 'aov', group: 'agency', label: 'Average order value', fmt: 'gbp', dir: 'up', kind: 'rate', hint: 'Cash collected ÷ clients who paid' },
  { key: 'ltv', group: 'agency', label: 'Lifetime value', fmt: 'gbp', dir: 'up', kind: 'rate', hint: 'All-time cash ÷ clients who ever paid' },
  { key: 'lifetime_months', group: 'agency', label: 'Lifetime months', fmt: 'months', dir: 'up', kind: 'rate', hint: 'Average months a client has paid for' },
  // Fulfilment
  { key: 'client_spend_total', group: 'fulfilment', label: 'Total client spend', fmt: 'gbp', dir: null, kind: 'flow', hint: 'Ad spend across every client' },
  { key: 'client_spend_avg', group: 'fulfilment', label: 'Average client spend', fmt: 'gbp', dir: null, kind: 'flow', hint: 'Per client with ads running' },
  { key: 'client_leads_total', group: 'fulfilment', label: 'Total leads', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Leads generated for clients' },
  { key: 'leads_per_client', group: 'fulfilment', label: 'Leads per client', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Per client with ads running' },
  { key: 'client_cpl', group: 'fulfilment', label: 'Average cost per lead', fmt: 'gbp2', dir: 'down', kind: 'rate', hint: 'Client spend ÷ client ad leads' },
  { key: 'client_bookings', group: 'fulfilment', label: 'Booked appointments', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Appointments booked for clients' },
  { key: 'client_cost_per_booking', group: 'fulfilment', label: 'Cost per booked appointment', fmt: 'gbp2', dir: 'down', kind: 'rate', hint: 'Client spend ÷ appointments booked' },
  { key: 'client_revenue', group: 'fulfilment', label: 'Client revenue', fmt: 'gbp', dir: 'up', kind: 'flow', hint: 'Sales your clients logged from leads' },
  { key: 'client_customers', group: 'fulfilment', label: 'Client customers', fmt: 'num', dir: 'up', kind: 'flow', hint: 'Leads your clients turned into customers' },
  { key: 'client_cost_per_customer', group: 'fulfilment', label: 'Cost per customer', fmt: 'gbp', dir: 'down', kind: 'rate', hint: 'Client spend ÷ client customers' },
];
export const metricDef = (key: string) => B2B_METRICS.find((m) => m.key === key);

// ---------- rows the page loads once (every account, slim columns) ----------
export type B2BLead = Pick<Lead, 'id' | 'name' | 'email' | 'source' | 'ad_id' | 'status' | 'owner_id' | 'joined_at' | 'lost_at' | 'created_at'> & { account_id: string };
export type B2BBooking = Pick<Booking, 'id' | 'lead_id' | 'at' | 'status'> & { account_id: string };
export type B2BMember = Pick<Member, 'id' | 'started_at' | 'mrr_gbp' | 'one_off_gbp' | 'ad_id' | 'owner_id'> & { account_id: string };
export type B2BInsight = AdInsightDay & { account_id: string };
export type B2BRows = { leads: B2BLead[]; bookings: B2BBooking[]; members: B2BMember[]; insights: B2BInsight[] };
export const EMPTY_ROWS: B2BRows = { leads: [], bookings: [], members: [], insights: [] };

export type B2BValues = Record<string, number | null>;

const paidRow = (p: Payment) => p.status === 'paid' || p.status === 'refunded';
const pounds = (p: Payment) => ((p.kind === 'refund' ? -1 : 1) * p.amount_pence) / 100;
/** The day a client became a paying client: paid_from, else their first real payment (the $1 trial does not count). */
export function saleDate(a: Pick<Account, 'paid_from'>, pays: Payment[]): string | null {
  if (a.paid_from) return a.paid_from;
  let first: string | null = null;
  for (const p of pays) if (p.status === 'paid' && p.kind !== 'refund' && p.kind !== 'trial' && (!first || p.paid_at < first)) first = p.paid_at;
  return first;
}

/** Every tile's value for one range. `agency` is the agency's own account row; `clients` are the accounts that count as clients. */
export function computeB2B(d: { range: Range; now?: Date; agency: Account | null; clients: Account[]; payments: Payment[]; rows: B2BRows; mrrOf: (a: Account) => number }): B2BValues {
  const { range: r, agency, clients, rows } = d;
  const now = d.now ?? new Date();
  const inP = inRange(r);
  const end = Math.min(r.to, now.getTime() + 1);
  const clientIds = new Set(clients.map((c) => c.id));
  const payments = d.payments.filter((p) => clientIds.has(p.account_id) && paidRow(p));
  const payOf = new Map<string, Payment[]>();
  for (const p of payments) payOf.set(p.account_id, [...(payOf.get(p.account_id) ?? []), p]);

  // ---- acquisition: the agency's own pipeline and ad account ----
  const own = (x: { account_id: string }) => !!agency && x.account_id === agency.id;
  const a = tally(r, rows.leads.filter(own) as unknown as Lead[], rows.bookings.filter(own) as unknown as Booking[], [], rows.insights.filter(own));
  const sale = new Map(clients.map((c) => [c.id, saleDate(c, payOf.get(c.id) ?? [])]));
  const won = clients.filter((c) => inP(sale.get(c.id)));
  const wonIds = new Set(won.map((c) => c.id));
  const inPays = payments.filter((p) => inP(p.paid_at));
  const cash = inPays.reduce((s, p) => s + pounds(p), 0);
  const newRevenue = inPays.filter((p) => wonIds.has(p.account_id)).reduce((s, p) => s + pounds(p), 0);
  const hasAds = !!agency && rows.insights.some(own);
  const spend = hasAds ? a.spend : null;

  // ---- agency: the client list ----
  const t = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : null);
  const activeAt = (c: Account, at: number) => {
    const s = t(sale.get(c.id));
    if (s === null || s >= at) return false;
    const ch = t(c.churned_at) ?? (c.status === 'churned' ? t(c.updated_at) : null);
    return ch === null || ch >= at;
  };
  const churned = clients.filter((c) => sale.get(c.id) && (c.churned_at ? inP(c.churned_at) : c.status === 'churned' && inP(c.updated_at)));
  const atStart = r.from === 0 ? 0 : clients.filter((c) => activeAt(c, r.from)).length;
  const churnBase = r.from === 0 ? clients.filter((c) => sale.get(c.id)).length : atStart + won.length;
  const payers = new Set(inPays.filter((p) => p.kind !== 'refund' && p.kind !== 'trial').map((p) => p.account_id));
  const everPaid = [...payOf.entries()].filter(([, ps]) => ps.some((p) => p.kind !== 'refund' && p.kind !== 'trial'));
  const allCash = payments.reduce((s, p) => s + pounds(p), 0);
  const monthsPaid = everPaid.map(([, ps]) => new Set(ps.filter((p) => p.kind !== 'refund' && p.kind !== 'trial').map((p) => p.paid_at.slice(0, 7))).size);

  // ---- fulfilment: every client's numbers, added together ----
  const isClient = (x: { account_id: string }) => clientIds.has(x.account_id);
  const f = tally(r, rows.leads.filter(isClient) as unknown as Lead[], rows.bookings.filter(isClient) as unknown as Booking[], rows.members.filter(isClient) as unknown as Member[], rows.insights.filter(isClient));
  const inD = (date: string) => inP(`${date}T12:00:00`);
  const running = new Set<string>();
  for (const i of rows.insights) if (isClient(i) && i.spend > 0 && inD(i.date)) running.add(i.account_id);
  for (const l of rows.leads) if (isClient(l) && inP(l.created_at)) running.add(l.account_id);
  const anyClientData = running.size > 0;
  const fSpend = anyClientData ? f.spend : null;
  const customers = Math.max(f.newMembers, f.joined);

  const div = (x: number | null, y: number) => (x === null ? null : safeDiv(x, y));
  return {
    ad_spend: spend,
    leads: agency ? a.leads : null,
    cpl: div(spend, a.adLeads || a.metaLeads),
    bookings: agency ? a.booked : null,
    cost_per_booking: div(spend, a.booked),
    show_rate: safeDiv(a.attended, a.attended + a.noShow),
    new_clients: won.length,
    close_rate: safeDiv(won.length, a.attended),
    cost_per_customer: div(spend, won.length),
    new_revenue: newRevenue,
    cash_collected: cash,
    roas: spend ? newRevenue / spend : null,

    total_clients: clients.filter((c) => activeAt(c, end)).length,
    churned_clients: churned.length,
    churn_pct: safeDiv(churned.length, churnBase),
    net_clients: won.length - churned.length,
    mrr: clients.filter((c) => activeAt(c, now.getTime() + 1)).reduce((s, c) => s + d.mrrOf(c), 0),
    aov: safeDiv(cash, payers.size),
    ltv: safeDiv(allCash, everPaid.length),
    lifetime_months: monthsPaid.length ? monthsPaid.reduce((s, n) => s + n, 0) / monthsPaid.length : null,

    client_spend_total: fSpend,
    client_spend_avg: div(fSpend, running.size),
    client_leads_total: anyClientData ? f.leads : null,
    leads_per_client: anyClientData ? f.leads / running.size : null,
    client_cpl: div(fSpend, f.adLeads || f.metaLeads),
    client_bookings: anyClientData ? f.booked : null,
    client_cost_per_booking: div(fSpend, f.booked),
    client_revenue: anyClientData ? f.mrrAdded + f.oneOffAdded : null,
    client_customers: anyClientData ? customers : null,
    client_cost_per_customer: div(fSpend, customers),
  };
}

// ---------- targets and colours ----------
export type Targets = Record<string, number>;
export type Tone = 'green' | 'amber' | 'red' | 'none';
/** How far off target counts as "close": within 20% is amber, further is red, on target or better is green. */
export const TOLERANCE = 0.2;
/** The number this tile should be at for the range: a monthly target paced to the days elapsed, or the target as it is. */
export function targetFor(def: MetricDef, target: number | undefined, r: Range, now = new Date()): number | null {
  if (target === undefined || !isFinite(target)) return null;
  if (def.kind === 'rate') return target;
  const days = elapsedDays(r, now);
  if (days === null) return null;
  // Month to date paces against this month's real length; other ranges use an average month.
  const d0 = new Date(r.from);
  const wholeMonth = d0.getDate() === 1 && r.to === Infinity && d0.getMonth() === now.getMonth() && d0.getFullYear() === now.getFullYear();
  const monthDays = wholeMonth ? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() : 30.44;
  return (target * days) / monthDays;
}
export function toneOf(def: MetricDef, value: number | null, goal: number | null): Tone {
  if (!def.dir || value === null || goal === null || !isFinite(value)) return 'none';
  if (def.dir === 'up') {
    if (value >= goal) return 'green';
    return value >= goal * (1 - TOLERANCE) ? 'amber' : 'red';
  }
  if (value <= goal) return 'green';
  return value <= goal * (1 + TOLERANCE) ? 'amber' : 'red';
}

// ---------- sample numbers (the "Sample data" switch: shows the layout and colours before real data exists) ----------
export function sampleValues(r: Range, now = new Date()): B2BValues {
  const days = elapsedDays(r, now) ?? 540;
  const k = days / 30.44;
  const n = (perMonth: number) => Math.round(perMonth * k);
  const spend = n(2400), leads = n(86), booked = n(31), won = Math.max(0, n(5)), churned = n(2);
  const cSpend = n(41500), cLeads = n(1680), cBooked = n(590), cCust = n(212);
  return {
    ad_spend: spend, leads, cpl: leads ? spend / leads : null, bookings: booked, cost_per_booking: booked ? spend / booked : null, show_rate: 0.71,
    new_clients: won, close_rate: 0.23, cost_per_customer: won ? spend / won : null, new_revenue: won * 1450, cash_collected: n(38200), roas: spend ? (won * 1450) / spend : null,
    total_clients: 34, churned_clients: churned, churn_pct: churned / 33, net_clients: won - churned, mrr: 36900, aov: 1085, ltv: 8140, lifetime_months: 7.5,
    client_spend_total: cSpend, client_spend_avg: cSpend / 34, client_leads_total: cLeads, leads_per_client: cLeads / 34, client_cpl: cLeads ? cSpend / cLeads : null,
    client_bookings: cBooked, client_cost_per_booking: cBooked ? cSpend / cBooked : null, client_revenue: n(318000), client_customers: cCust, client_cost_per_customer: cCust ? cSpend / cCust : null,
  };
}
export const SAMPLE_TARGETS: Targets = {
  leads: 80, cpl: 30, bookings: 30, cost_per_booking: 70, show_rate: 0.75, new_clients: 6, close_rate: 0.25, cost_per_customer: 450, new_revenue: 9000, cash_collected: 36000, roas: 3,
  total_clients: 35, churned_clients: 2, churn_pct: 0.05, net_clients: 4, mrr: 40000, aov: 1000, ltv: 8000, lifetime_months: 8,
  client_leads_total: 1500, leads_per_client: 45, client_cpl: 25, client_bookings: 600, client_cost_per_booking: 75, client_revenue: 300000, client_customers: 200, client_cost_per_customer: 220,
};
