// Launch readiness: ONE checklist per client, worked out from data, and the one stage it implies.
// Used by the app (Readiness card, Launch button, Clients list) and by the API (stage changes, migration preview).
// Pure functions only: no imports with side effects, so the API and scripts can share it.
import type { Account, AccountStats, LaunchState, OnboardingStep, Payment } from './types';

import { MIN_APPROVED_CREATIVES } from '../../server/_golive';
import { TRIAL } from './offer';
export { MIN_APPROVED_CREATIVES };

export type ReadinessKey = 'ad_account' | 'page_pixel' | 'offer_copy' | 'landing' | 'creatives' | 'routing' | 'trial_paid' | 'client_form';
export type WaitingOn = 'us' | 'client';
export type ReadinessItem = {
  key: ReadinessKey;
  /** Plain English, shown as the row label. */
  label: string;
  done: boolean;
  waitingOn: WaitingOn;
  /** One line on what the data shows ("act_123 verified 18 Nov", "1 of 3 approved"). */
  detail: string;
  /** Tab on the client record that fixes it (appended to /clients/<slug>). */
  fix: 'setup' | 'copy' | 'page' | 'creatives' | 'money';
  /** auto = detected from data. manual = recorded by a person (who / when shown). */
  source: 'auto' | 'manual';
  by?: string | null;
  at?: string | null;
};
export type Readiness = {
  items: ReadinessItem[];
  done: number;
  total: number;
  /** Every item done: the client can be launched. */
  ready: boolean;
  missing: ReadinessItem[];
};

export type ReadinessInput = {
  account: Pick<Account, 'meta' | 'launch' | 'billing' | 'profile'>;
  steps: Pick<OnboardingStep, 'key' | 'side' | 'status' | 'title'>[];
  /** approved = status approved or published; made = every creative for this client. */
  creatives: { approved: number; made: number };
  payments: Pick<Payment, 'kind' | 'status' | 'paid_at' | 'method' | 'recorded_by'>[];
  /** Result of fetching the public landing page config. null / undefined = not checked, the item then trusts launch.landing.status. */
  landingReachable?: boolean | null;
};

const short = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) : '');

export function readiness(input: ReadinessInput): Readiness {
  const { account: a, steps, creatives, payments } = input;
  const L = a.launch ?? {};
  const M = a.meta ?? {};
  const items: ReadinessItem[] = [];

  // 1. Ad account connected: id saved AND verified against Meta (launch.meta.checked_at from meta_connect).
  {
    const id = (M.ad_account_id ?? '').trim();
    const verified = !!id && !!L.meta?.checked_at && L.meta?.ok !== false;
    items.push({
      key: 'ad_account', label: 'Ad account connected', done: verified, waitingOn: 'us', fix: 'setup', source: 'auto', at: L.meta?.checked_at ?? null,
      detail: !id ? 'No ad account ID saved' : verified ? `${id} verified ${short(L.meta?.checked_at)}` : `${id} saved, not verified yet`,
    });
  }
  // 2. Facebook page and pixel.
  {
    const page = (M.page_id ?? '').trim(), pixel = (M.pixel_id ?? '').trim();
    const done = !!page && !!pixel;
    items.push({
      key: 'page_pixel', label: 'Facebook page and pixel connected', done, waitingOn: 'us', fix: 'setup', source: 'auto',
      detail: done ? `Page ${page} · pixel ${pixel}` : !page && !pixel ? 'No page ID or pixel ID' : !page ? 'Pixel saved, no page ID' : 'Page saved, no pixel ID',
    });
  }
  // 3. Offer and copy saved: an offer (Launch offer or the one the client typed at onboarding) and at least one generated body.
  {
    const offer = (L.offer?.name || L.offer?.headline || a.profile?.offer || '').trim();
    const bodies = L.copy?.bodies?.length ?? 0;
    const done = !!offer && bodies > 0;
    items.push({
      key: 'offer_copy', label: 'Offer and ad copy saved', done, waitingOn: 'us', fix: 'copy', source: 'auto', at: L.copy?.updated_at ?? null,
      detail: done ? `"${offer.slice(0, 40)}" · ${bodies} ad ${bodies === 1 ? 'body' : 'bodies'}` : !offer ? 'No offer saved' : 'Offer saved, no ad copy written',
    });
  }
  // 4. Landing page live at /go/<slug> (and reachable when we checked).
  {
    const live = L.landing?.status === 'live';
    const reach = input.landingReachable;
    const done = live && reach !== false;
    items.push({
      key: 'landing', label: 'Landing page published', done, waitingOn: 'us', fix: 'page', source: 'auto', at: L.landing?.updated_at ?? null,
      detail: !L.landing ? 'No landing page yet' : !live ? 'Saved as draft' : reach === false ? 'Marked live but the page did not load' : reach === true ? `Live, loads OK (${short(L.landing?.updated_at)})` : `Live (${short(L.landing?.updated_at)})`,
    });
  }
  // 5. Creatives approved.
  {
    const n = creatives.approved;
    items.push({
      key: 'creatives', label: `At least ${MIN_APPROVED_CREATIVES} creatives approved`, done: n >= MIN_APPROVED_CREATIVES, waitingOn: 'us', fix: 'creatives', source: 'auto',
      detail: `${n} of ${MIN_APPROVED_CREATIVES} approved${creatives.made ? ` (${creatives.made} made)` : ''}`,
    });
  }
  // 6. Lead routing tested: a TEST lead went through the funnel into the CRM.
  {
    const at = L.crm?.tested_at ?? null;
    items.push({ key: 'routing', label: 'Lead routing tested', done: !!at, waitingOn: 'us', fix: 'setup', source: 'auto', at, detail: at ? `Test lead received ${short(at)}` : 'No test lead sent yet' });
  }
  // 7. $1 Test Drive paid: Stripe (billing.trial_paid_at) or a paid ledger row of kind trial (a bank transfer recorded by staff counts, and shows who).
  {
    const stripeAt = a.billing?.trial_paid_at ?? null;
    const row = payments.filter((p) => p.kind === 'trial' && p.status === 'paid').sort((x, y) => x.paid_at.localeCompare(y.paid_at))[0];
    const done = !!stripeAt || !!row;
    const manual = !stripeAt && !!row && row.method !== 'stripe';
    items.push({
      key: 'trial_paid', label: `${TRIAL.label} paid`, done, waitingOn: 'client', fix: 'money', source: manual ? 'manual' : 'auto',
      at: stripeAt ?? row?.paid_at ?? null, by: manual ? row?.recorded_by ?? null : null,
      detail: stripeAt ? `Paid by card ${short(stripeAt)}` : row ? `Recorded as ${row.method} ${short(row.paid_at)}` : 'Not paid yet',
    });
  }
  // 8. Client onboarding form: every client-side step done or skipped (payment is item 7).
  {
    const client = steps.filter((s) => s.side === 'client' && s.key !== 'payment');
    const left = client.filter((s) => s.status === 'todo');
    const done = client.length > 0 && left.length === 0;
    items.push({
      key: 'client_form', label: 'Client onboarding form completed', done, waitingOn: 'client', fix: 'setup', source: 'auto',
      detail: !client.length ? 'No onboarding checklist' : done ? `${client.length} of ${client.length} screens done` : `${client.length - left.length} of ${client.length} screens · left: ${left.map((s) => s.title).join(', ')}`,
    });
  }

  const done = items.filter((i) => i.done).length;
  return { items, done, total: items.length, ready: done === items.length, missing: items.filter((i) => !i.done) };
}

/** Readiness for a client on a list, from the platform-level data the store already holds (every client's steps, account_stats, payments). */
export function readinessFromStats(a: Account, steps: Pick<OnboardingStep, 'key' | 'side' | 'status' | 'title'>[], stat: Pick<AccountStats, 'approved_creatives' | 'creatives_total'> | undefined, payments: ReadinessInput['payments']): Readiness {
  return readiness({ account: a, steps, creatives: { approved: stat?.approved_creatives ?? 0, made: stat?.creatives_total ?? 0 }, payments });
}

/** Campaign-level readiness: same eight items but campaign.launch is used for the launch-derived items
 *  (offer_copy, landing, routing, creatives). Account-level items (ad_account, page_pixel, trial_paid,
 *  client_form) always come from the account. Used when migration 0013 is applied and a campaign is selected. */
export function campaignReadiness(
  account: ReadinessInput['account'],
  campaign: { launch: LaunchState },
  steps: ReadinessInput['steps'],
  creatives: ReadinessInput['creatives'],
  payments: ReadinessInput['payments'],
  landingReachable?: boolean | null,
): Readiness {
  // Merge campaign launch data onto the account view: campaign-specific keys override.
  const merged: ReadinessInput['account'] = { ...account, launch: { ...account.launch, ...campaign.launch } };
  return readiness({ account: merged, steps, creatives, payments, landingReachable });
}

// ---------- Stage: one per client, set by the system ----------
/** The six stages. Storage stays `accounts.status`: trial and trial_ended both display as Live (the Test Drive clock and the "ended" badge come from trialInfo). */
export type Stage = 'onboarding' | 'ready' | 'live' | 'paid' | 'paused' | 'churned';
export const STAGE: Record<Stage, { label: string; portal: string; pill: string; dot: string; bar: string }> = {
  onboarding: { label: 'Onboarding', portal: 'Getting set up', pill: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' },
  ready: { label: 'Ready to launch', portal: 'Nearly there', pill: 'bg-sky-50 text-sky-800 ring-sky-200', dot: 'bg-sky-500', bar: 'bg-sky-500' },
  live: { label: `Live (${TRIAL.shortLabel})`, portal: `${TRIAL.shortLabel}`, pill: 'bg-orange-50 text-orange-800 ring-orange-200', dot: 'bg-orange-500', bar: 'bg-orange-500' },
  paid: { label: 'Paid', portal: 'Live', pill: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  paused: { label: 'Paused', portal: 'Paused', pill: 'bg-stone-100 text-stone-700 ring-stone-200', dot: 'bg-stone-400', bar: 'bg-stone-400' },
  churned: { label: 'Churned', portal: 'Closed', pill: 'bg-red-50 text-red-800 ring-red-200', dot: 'bg-red-500', bar: 'bg-red-500' },
};
export const STAGE_ORDER: Stage[] = ['onboarding', 'ready', 'live', 'paid', 'paused', 'churned'];
/** DB status → display stage. 'ready' is a new status value (migration 0010). */
export function stageOf(status: Account['status'] | 'ready'): Stage {
  if (status === 'trial' || status === 'trial_ended') return 'live';
  return status as Stage;
}
/** The stage a client shows: Ready to launch is derived (still onboarding, checklist complete), everything else is the stored status. */
export const displayStage = (a: Pick<Account, 'status'>, r: Pick<Readiness, 'ready'>): Stage => (a.status === 'onboarding' && r.ready ? 'ready' : stageOf(a.status));
/** Badge shown next to a Live stage when the 7 days are up and nothing has been decided (status trial_ended, or trial with the clock over). */
export function stageBadge(a: Pick<Account, 'status' | 'trial_starts_at' | 'trial_ends_at'>, now = Date.now()): string | null {
  if (a.status === 'trial_ended') return `${TRIAL.shortLabel} ended, deciding`;
  if (a.status === 'trial' && a.trial_ends_at && new Date(a.trial_ends_at).getTime() <= now) return `${TRIAL.shortLabel} ended, deciding`;
  return null;
}

export type StageVerdict = {
  stage: Stage;
  /** Why the data says so, in one line. */
  reason: string;
  /** Set when the stored status disagrees with the data (e.g. Paid by hand with nothing launched or paid). */
  conflict: string | null;
};
/** What the data says a client's stage is. Paused and Churned are human decisions and are kept. Paid needs a subscription payment,
 *  Live needs a launched campaign, Ready needs a green checklist. */
export function deriveStage(a: Pick<Account, 'status' | 'launch' | 'billing'>, r: Readiness, payments: Pick<Payment, 'kind' | 'status'>[]): StageVerdict {
  const current = stageOf(a.status);
  if (a.status === 'churned') return { stage: 'churned', reason: 'Churned by hand', conflict: null };
  if (a.status === 'paused') return { stage: 'paused', reason: 'Paused by hand', conflict: null };
  const subPaid = payments.some((p) => p.kind === 'subscription' && p.status === 'paid') || ['active', 'past_due', 'trialing'].includes(a.billing?.subscription_status ?? '') && !!a.billing?.amount;
  const launched = !!a.launch?.campaign?.live_at || a.launch?.campaign?.status === 'ACTIVE';
  let stage: Stage, reason: string;
  if (subPaid) { stage = 'paid'; reason = 'Subscription paying in Stripe'; }
  else if (launched) { stage = 'live'; reason = `Campaign launched ${short(a.launch?.campaign?.live_at)}`; }
  else if (r.ready) { stage = 'ready'; reason = 'Checklist complete, not launched'; }
  else { stage = 'onboarding'; reason = `${r.done} of ${r.total} checklist items done`; }
  const conflict = stage === current ? null : `Status says ${STAGE[current].label}, data says ${STAGE[stage].label}`;
  return { stage, reason, conflict };
}

// ---------- Dates: one "Client since", one "Paying since", months active ----------
export type ClientDates = {
  clientSince: string;
  clientSinceFrom: 'first payment' | 'created';
  payingSince: string | null;
  payingSinceFrom: 'first subscription payment' | 'paid from (set by hand)' | null;
  monthsActive: number;
  /** Paying since earlier than Client since, or similar: shown, never silently rewritten. */
  conflict: string | null;
};
export function clientDates(a: Pick<Account, 'created_at' | 'paid_from'>, payments: Pick<Payment, 'kind' | 'status' | 'paid_at'>[], now = new Date()): ClientDates {
  const paid = payments.filter((p) => p.status === 'paid' && p.kind !== 'refund').sort((x, y) => x.paid_at.localeCompare(y.paid_at));
  const firstAny = paid[0]?.paid_at ?? null;
  const firstSub = paid.find((p) => p.kind === 'subscription')?.paid_at ?? null;
  const clientSince = firstAny ?? a.created_at;
  const payingSince = firstSub ?? a.paid_from ?? null;
  const months = Math.max(0, (now.getFullYear() - new Date(clientSince).getFullYear()) * 12 + now.getMonth() - new Date(clientSince).getMonth() - (now.getDate() < new Date(clientSince).getDate() ? 1 : 0));
  const conflict = payingSince && new Date(payingSince) < new Date(clientSince) ? `Paying since (${short(payingSince)}) is before Client since (${short(clientSince)})` : null;
  return { clientSince, clientSinceFrom: firstAny ? 'first payment' : 'created', payingSince, payingSinceFrom: firstSub ? 'first subscription payment' : payingSince ? 'paid from (set by hand)' : null, monthsActive: months, conflict };
}

/** When this client next pays. Stripe's subscription says so when there is one; otherwise, for a paying client, a month on from the
 *  last subscription payment in the ledger (an estimate, flagged). null = nothing due (not paying, cancelled, or no payment yet). */
export function nextPayment(a: Pick<Account, 'status' | 'billing'>, payments: Pick<Payment, 'kind' | 'status' | 'paid_at'>[], now = new Date()): { date: string; estimated: boolean; overdue: boolean } | null {
  const b = a.billing ?? {};
  const live = !!b.subscription_id && !['canceled', 'incomplete_expired', 'unpaid'].includes(b.subscription_status ?? '');
  if (live && b.current_period_end) return b.cancel_at_period_end ? null : { date: b.current_period_end, estimated: false, overdue: false };
  if (a.status !== 'paid') return null;
  const last = payments.filter((p) => p.status === 'paid' && p.kind === 'subscription').map((p) => p.paid_at).sort().pop();
  if (!last) return null;
  const d = new Date(last);
  const day = d.getDate();
  d.setMonth(d.getMonth() + 1);
  if (d.getDate() !== day) d.setDate(0); // 31 Jan → 28 Feb, not 3 Mar
  return { date: d.toISOString(), estimated: true, overdue: d.getTime() < now.getTime() };
}
