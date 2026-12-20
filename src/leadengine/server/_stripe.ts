// Stripe over plain fetch (no SDK): form-encoded requests, a signature check for webhooks, and the LeadEngine billing moves
// (customer, $1 Test Drive checkout, subscription) that both the public onboarding and the staff API use.
// Env: STRIPE_SECRET_KEY (sk_test_… first, sk_live_… when Sam says), STRIPE_WEBHOOK_SECRET (from `setup`). Price ids live in
// platform_settings.stripe { trial_price_id, plans: { 'engine-497': 'price_…', … } } written by `setup`.
// MODEL (Sam, 16 Nov 2026: "an automatic subscription"): Checkout in SUBSCRIPTION mode with a 7-day trial and a one-off $1 line, so
// they pay $1 today, the card is saved, and the plan bills itself from day 8 unless cancelled. Without a fixed plan (the 30% tier) it
// falls back to a $1 PAYMENT-mode checkout with the card saved and staff start the subscription by hand.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VercelRequest } from './vercel.js';
import type { admin } from './_shared.js';
import { audit } from './_shared.js';
import { AGENCY, CURRENCY, TRIAL } from './_offer.js';

type SB = ReturnType<typeof admin>;
type Acc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const stripeReady = () => !!process.env.STRIPE_SECRET_KEY;
export const stripeMode = () => (process.env.STRIPE_SECRET_KEY?.startsWith('sk_live') ? 'live' : 'test');

/** Nested params the way Stripe wants them: line_items[0][price]=… */
function encode(params: Json, prefix = '', out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? encode(x as Json, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === 'object') encode(v as Json, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe<T = Json>(path: string, params: Json = {}, method: 'POST' | 'GET' | 'DELETE' = 'POST'): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('Stripe is not connected yet (STRIPE_SECRET_KEY)');
  const body = encode(params);
  const url = `https://api.stripe.com${path}${method === 'GET' && body.toString() ? `?${body}` : ''}`;
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': '2024-06-20' }, body: method === 'GET' ? undefined : body });
  const j = (await r.json().catch(() => ({}))) as Json;
  if (!r.ok) throw new Error(`Stripe: ${j.error?.message ?? r.status}`);
  return j as T;
}

export function readRawBody(req: VercelRequest): Promise<string> {
  return Promise.resolve(typeof req.body === 'string' ? req.body : '');
}

/** Stripe-Signature: t=…,v1=… → HMAC-SHA256 of "t.payload" with the endpoint secret, within five minutes. */
export function verifySignature(payload: string, header: string | undefined, secret: string, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t), v1 = parts.v1;
  if (!t || !v1 || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  return expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}

const note = (sb: SB, accountId: string, text: string) => sb.from('account_notes').insert({ account_id: accountId, author_id: null, kind: 'system', body: text });
const money = (pence: number) => `$${(pence / 100).toLocaleString('en-US', { minimumFractionDigits: pence % 100 ? 2 : 0 })}`;

export async function stripeSettings(sb: SB): Promise<{ trial_price_id?: string; plans?: Record<string, string>; product_id?: string; webhook_id?: string }> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'stripe').maybeSingle();
  return (data?.value ?? {}) as Json;
}

/** One Stripe customer per client, made on first use. */
export async function ensureCustomer(sb: SB, acc: Acc): Promise<string> {
  const billing = { ...((acc.billing ?? {}) as Json) };
  const existing = billing.customer_id ?? acc.stripe_customer_id;
  if (existing) return existing as string;
  const c = await stripe('/v1/customers', { email: acc.contact_email ?? undefined, name: acc.name, phone: acc.contact_phone ?? undefined, description: `${acc.name} · ${acc.trade ?? ''}`.trim(), metadata: { account_id: acc.id, slug: acc.slug, contact_name: acc.contact_name ?? '' } });
  billing.customer_id = c.id;
  billing.mode = stripeMode();
  await sb.from('accounts').update({ billing, stripe_customer_id: c.id }).eq('id', acc.id);
  await audit(sb, { account_id: acc.id, action: 'stripe.customer_created', data: { customer: c.id, mode: stripeMode() } });
  acc.billing = billing;
  return c.id as string;
}

export const TRIAL_DAYS = TRIAL.days;
/** Checkout for the $1 Test Drive. With a plan: $1 today + the plan on a 7-day trial (bills itself from day 8). Without one (the 30%
 *  tier, or no price set up yet): $1 today with the card saved, and staff start the plan later. */
export async function trialCheckoutUrl(sb: SB, acc: Acc, origin: string, planId?: string | null): Promise<string> {
  const customer = await ensureCustomer(sb, acc);
  const settings = await stripeSettings(sb);
  const planPrice = planId ? settings.plans?.[planId] : undefined;
  const pound = settings.trial_price_id ? { price: settings.trial_price_id, quantity: 1 } : { quantity: 1, price_data: { currency: CURRENCY, unit_amount: TRIAL.amount_pence, product_data: { name: TRIAL.label, description: TRIAL.description } } };
  const common = {
    customer,
    client_reference_id: acc.id,
    metadata: { account_id: acc.id, kind: TRIAL.id, plan_id: planId ?? '' },
    success_url: `${origin}/onboard/${acc.onboarding_token}?paid=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/onboard/${acc.onboarding_token}?paid=0`,
  };
  const s = planPrice
    ? await stripe('/v1/checkout/sessions', {
        ...common,
        mode: 'subscription',
        line_items: [{ price: planPrice, quantity: 1 }, pound],
        subscription_data: { trial_period_days: TRIAL_DAYS, description: `${AGENCY.name} · ${acc.name}`, metadata: { account_id: acc.id, plan_id: planId } },
        payment_method_collection: 'always',
        custom_text: { submit: { message: `${TRIAL.todayLabel} today. Your plan starts on day ${TRIAL_DAYS + 1} and bills monthly from then. Cancel any time before that and you pay nothing more. No contract.` } },
      })
    : await stripe('/v1/checkout/sessions', {
        ...common,
        mode: 'payment',
        line_items: [pound],
        payment_intent_data: { setup_future_usage: 'off_session', description: `${TRIAL.label} · ${acc.name}`, metadata: { account_id: acc.id, kind: TRIAL.id } },
        custom_text: { submit: { message: 'Your card is saved for if you choose to carry on after the week. Nothing more is charged unless you say so. No contract.' } },
      });
  await sb.from('accounts').update({ billing: { ...(acc.billing ?? {}), customer_id: customer, checkout_session_id: s.id, checkout_started_at: new Date().toISOString(), checkout_mode: planPrice ? 'subscription' : 'payment', plan_id: planId ?? (acc.billing ?? {}).plan_id ?? null }, ...(planId ? { plan: planId } : {}) }).eq('id', acc.id);
  return s.url as string;
}

/** A paid Checkout Session (from the return URL or the webhook) → the Test Drive is paid, card on file, step ticked. Idempotent. */
export async function applyTrialPayment(sb: SB, acc: Acc, session: Json): Promise<Acc> {
  const billing = { ...((acc.billing ?? {}) as Json) };
  if (billing.trial_paid_at) return acc;
  if (session.payment_status !== 'paid') return acc;
  const pi = typeof session.payment_intent === 'string' ? await stripe(`/v1/payment_intents/${session.payment_intent}`, { expand: ['payment_method'] }, 'GET') : session.payment_intent;
  let pm = pi?.payment_method && typeof pi.payment_method === 'object' ? pi.payment_method : pi?.payment_method ? await stripe(`/v1/payment_methods/${pi.payment_method}`, {}, 'GET') : null;
  // Subscription-mode checkout: the card sits on the subscription, and the plan is already on its 7-day trial.
  const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  let sub: Json | null = null;
  if (subId) {
    sub = await stripe(`/v1/subscriptions/${subId}`, { expand: ['default_payment_method'] }, 'GET');
    if (!pm && sub?.default_payment_method && typeof sub.default_payment_method === 'object') pm = sub.default_payment_method;
  }
  const now = new Date().toISOString();
  Object.assign(billing, {
    customer_id: session.customer ?? billing.customer_id,
    trial_paid_at: now,
    trial_via: 'stripe',
    trial_amount: session.amount_total ?? TRIAL.amount_pence,
    trial_payment_intent: pi?.id ?? session.payment_intent ?? null,
    payment_method: pm ? { id: pm.id, brand: pm.card?.brand ?? null, last4: pm.card?.last4 ?? null, exp: pm.card ? `${pm.card.exp_month}/${pm.card.exp_year}` : null } : billing.payment_method ?? null,
  });
  if (pm?.id && session.customer) await stripe(`/v1/customers/${session.customer}`, { invoice_settings: { default_payment_method: pm.id } }).catch(() => undefined);
  await sb.from('accounts').update({ billing, stripe_customer_id: session.customer ?? acc.stripe_customer_id ?? null, plan: acc.plan ?? TRIAL.id }).eq('id', acc.id);
  await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: 'payment', title: `${TRIAL.label} paid`, side: 'client', sort: 15, status: 'done', completed_at: now }, { onConflict: 'account_id,key' });
  // Ledger: a payment-mode checkout has no invoice, so the $1 is written here. In subscription mode it sits on the first invoice and invoice.paid records it.
  if (!subId && Number(session.amount_total) > 0) await recordPayment(sb, { account_id: acc.id, kind: 'trial', status: 'paid', amount_pence: Number(session.amount_total), currency: session.currency ?? CURRENCY, description: TRIAL.label, method: 'stripe', paid_at: now, stripe_ref: pi?.id ?? session.payment_intent ?? session.id, stripe_customer_id: session.customer ?? null, raw: { checkout_session: session.id } });
  await note(sb, acc.id, `${TRIAL.label} paid via Stripe${pm?.card ? ` · ${pm.card.brand} ****${pm.card.last4} saved` : ''}${sub ? ` · plan starts on day ${TRIAL_DAYS + 1} automatically` : ''} (${stripeMode()} mode)`);
  await audit(sb, { account_id: acc.id, action: 'stripe.trial_paid', data: { session: session.id, amount: session.amount_total, subscription: subId ?? null } });
  let fresh: Acc = { ...acc, billing };
  if (sub) fresh = await applySubscription(sb, fresh, sub, session.metadata?.plan_id || undefined);
  return fresh;
}

/** Sam converts a client: the monthly plan, charged to the card saved at the $1 checkout. */
export async function startSubscription(sb: SB, acc: Acc, planId: string): Promise<Acc> {
  const settings = await stripeSettings(sb);
  const price = settings.plans?.[planId];
  if (!price) throw new Error(`No Stripe price for plan ${planId}. Run Stripe setup first.`);
  const customer = await ensureCustomer(sb, acc);
  const pm = (acc.billing ?? {}).payment_method?.id;
  const sub = await stripe('/v1/subscriptions', { customer, items: [{ price }], default_payment_method: pm ?? undefined, payment_behavior: 'error_if_incomplete', collection_method: 'charge_automatically', metadata: { account_id: acc.id, plan_id: planId }, expand: ['latest_invoice'] });
  return applySubscription(sb, acc, sub, planId);
}

/** Mirror a Stripe subscription onto the account (from `startSubscription`, `sync`, or the webhook). */
export async function applySubscription(sb: SB, acc: Acc, sub: Json, planIdHint?: string): Promise<Acc> {
  const billing = { ...((acc.billing ?? {}) as Json) };
  const item = sub.items?.data?.[0];
  const pence = Number(item?.price?.unit_amount ?? 0) * Number(item?.quantity ?? 1);
  const settings = await stripeSettings(sb);
  const planId = planIdHint ?? sub.metadata?.plan_id ?? Object.entries(settings.plans ?? {}).find(([, p]) => p === item?.price?.id)?.[0] ?? billing.plan_id ?? null;
  const before = billing.subscription_status;
  Object.assign(billing, {
    subscription_id: sub.id,
    subscription_status: sub.status,
    price_id: item?.price?.id ?? null,
    plan_id: planId,
    amount: pence,
    interval: item?.price?.recurring?.interval ?? 'month',
    current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null,
    cancel_at_period_end: !!sub.cancel_at_period_end,
    canceled_at: sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : null,
  });
  const billingNow = ['active', 'past_due'].includes(sub.status);
  const ended = ['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status);
  const patch: Json = { billing };
  if (planId) patch.plan = planId;
  if (billingNow) { patch.mrr_gbp = pence / 100; if (!acc.paid_from) patch.paid_from = new Date().toISOString(); }
  else if (ended) patch.mrr_gbp = 0;
  // The account's own lifecycle follows the money: trialing → paid when the plan starts billing, cancelled → trial ended / churned.
  const changed = before !== sub.status;
  if (changed && billingNow && ['onboarding', 'trial', 'trial_ended'].includes(acc.status)) patch.status = 'paid';
  if (changed && ended && acc.status === 'paid') { patch.status = 'churned'; patch.churned_at = new Date().toISOString(); patch.churn_reason = acc.churn_reason ?? 'Stripe subscription cancelled'; }
  if (changed && ended && acc.status === 'trial') patch.status = 'trial_ended';
  await sb.from('accounts').update(patch).eq('id', acc.id);
  if (changed) {
    const line = `Stripe subscription ${sub.status}${pence ? ` · ${money(pence)}/${billing.interval}` : ''}${sub.status === 'trialing' && billing.current_period_end ? ` · bills from ${new Date(billing.current_period_end).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}` : ''}${sub.cancel_at_period_end ? ' · cancels at period end' : ''}`;
    await sb.from('account_notes').insert({ account_id: acc.id, author_id: null, kind: patch.status ? 'status' : 'system', body: patch.status ? `${line} → ${patch.status}` : line });
    await audit(sb, { account_id: acc.id, action: `stripe.subscription_${sub.status}`, data: { subscription: sub.id, amount: pence, plan: planId, status: patch.status ?? null } });
  }
  return { ...acc, ...patch };
}

/** Find the account a Stripe object belongs to: metadata first, then the customer id, then the payer's email (a Stripe payment link
 *  sent by hand creates its own customer; onboarding tells the client to use the same email they paid with). An email match is
 *  remembered on the account so the next event is a direct hit. */
export async function accountForStripe(sb: SB, obj: Json): Promise<Acc | null> {
  const id = obj.metadata?.account_id ?? obj.subscription_details?.metadata?.account_id ?? obj.lines?.data?.[0]?.metadata?.account_id;
  if (id) {
    const { data } = await sb.from('accounts').select('*').eq('id', id).maybeSingle();
    if (data) return data;
  }
  const customer: string | null = typeof obj.customer === 'string' ? obj.customer : obj.customer?.id ?? null;
  if (customer) {
    const { data } = await sb.from('accounts').select('*').eq('stripe_customer_id', customer).maybeSingle();
    if (data) return data;
  }
  // A payer staff matched by hand on the Payments page (their checkout email or customer differs from the client's own).
  if (customer) {
    const { data } = await sb.from('accounts').select('*').contains('billing', { pay_aliases: { customers: [customer] } }).limit(1);
    if (data?.[0]) return data[0];
  }
  let email: string | null = obj.customer_email ?? obj.customer_details?.email ?? obj.receipt_email ?? obj.billing_details?.email ?? null;
  if (email) {
    const { data } = await sb.from('accounts').select('*').contains('billing', { pay_aliases: { emails: [email.trim().toLowerCase()] } }).limit(1);
    if (data?.[0]) return data[0];
  }
  if (!email && customer) email = (await stripe<Json>(`/v1/customers/${customer}`, {}, 'GET').catch(() => ({}) as Json)).email ?? null;
  if (!email) return null;
  const { data: matches } = await sb.from('accounts').select('*').ilike('contact_email', email.trim()).neq('status', 'churned').order('created_at', { ascending: false });
  const acc = (matches ?? []).find((a) => !a.stripe_customer_id) ?? matches?.[0] ?? null;
  if (!acc) return null;
  if (customer && !acc.stripe_customer_id) {
    const billing = { ...((acc.billing ?? {}) as Json), customer_id: customer, mode: stripeMode() };
    await sb.from('accounts').update({ stripe_customer_id: customer, billing }).eq('id', acc.id);
    await note(sb, acc.id, `Stripe customer ${customer} matched to this client by email (${email})`);
    await audit(sb, { account_id: acc.id, action: 'stripe.customer_matched', data: { customer, email } });
    acc.stripe_customer_id = customer;
    acc.billing = billing;
  }
  return acc;
}

// ── The ledger (payments table, migration 0007) ─────────────────────────────────────────────────────────────────────────
export type PaymentRow = { account_id: string; kind: 'trial' | 'subscription' | 'one_off' | 'refund'; status: 'paid' | 'failed' | 'pending' | 'refunded'; amount_pence: number; currency?: string; description?: string | null; method?: 'stripe' | 'bank' | 'cash' | 'other'; paid_at: string; period_start?: string | null; period_end?: string | null; stripe_ref?: string | null; stripe_customer_id?: string | null; recorded_by?: string | null; raw?: Json | null };
/** One row per Stripe object, keyed by `stripe_ref`, so webhook retries and re-syncs land on the same row. Returns true when new. */
export async function recordPayment(sb: SB, row: PaymentRow): Promise<boolean> {
  if (row.stripe_ref) {
    const { data: have } = await sb.from('payments').select('id,status').eq('stripe_ref', row.stripe_ref).maybeSingle();
    if (have) {
      if (have.status !== row.status) await sb.from('payments').update({ status: row.status, amount_pence: row.amount_pence, paid_at: row.paid_at, description: row.description ?? undefined, raw: row.raw ?? undefined }).eq('id', have.id);
      return false;
    }
  }
  const { error } = await sb.from('payments').insert({ currency: 'usd', method: 'stripe', ...row });
  if (error) throw new Error(error.message);
  return true;
}
const ts = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);
/** A Stripe invoice → ledger row. The first invoice of a Test Drive subscription is the $1 (the plan is on trial), so it is kind `trial`. */
export async function recordInvoice(sb: SB, acc: Acc, inv: Json, status: 'paid' | 'failed' = 'paid'): Promise<boolean> {
  const amount = Number(status === 'paid' ? inv.amount_paid : inv.amount_due) || 0;
  if (status === 'paid' && amount <= 0) return false;
  const line = inv.lines?.data?.[0];
  const trial = inv.billing_reason === 'subscription_create' && amount <= TRIAL.amount_pence;
  const name = line?.price?.nickname ?? line?.description ?? null;
  return recordPayment(sb, {
    account_id: acc.id, kind: trial ? 'trial' : 'subscription', status, amount_pence: amount, currency: inv.currency ?? CURRENCY,
    description: trial ? TRIAL.label : name ?? 'Monthly plan', method: 'stripe',
    paid_at: ts(inv.status_transitions?.paid_at) ?? ts(inv.created) ?? new Date().toISOString(),
    period_start: ts(line?.period?.start), period_end: ts(line?.period?.end),
    stripe_ref: inv.id, stripe_customer_id: typeof inv.customer === 'string' ? inv.customer : inv.customer?.id ?? null,
    raw: { invoice: inv.id, number: inv.number ?? null, billing_reason: inv.billing_reason ?? null, subscription: inv.subscription ?? null, hosted: inv.hosted_invoice_url ?? null },
  });
}
/** A standalone charge (payment-mode checkout, a payment link with no subscription) → ledger row; its refunds → refund rows. */
export async function recordCharge(sb: SB, acc: Acc, ch: Json): Promise<number> {
  let n = 0;
  if (!ch.invoice && ch.paid && ch.status === 'succeeded' && Number(ch.amount) > 0) {
    const trial = Number(ch.amount) <= TRIAL.amount_pence;
    if (await recordPayment(sb, { account_id: acc.id, kind: trial ? 'trial' : 'one_off', status: 'paid', amount_pence: Number(ch.amount), currency: ch.currency ?? CURRENCY, description: trial ? TRIAL.label : ch.description ?? 'Payment', method: 'stripe', paid_at: ts(ch.created) ?? new Date().toISOString(), stripe_ref: ch.payment_intent ?? ch.id, stripe_customer_id: typeof ch.customer === 'string' ? ch.customer : null, raw: { charge: ch.id, receipt: ch.receipt_url ?? null } })) n++;
  }
  for (const r of ch.refunds?.data ?? []) {
    if (r.status && r.status !== 'succeeded') continue;
    if (await recordPayment(sb, { account_id: acc.id, kind: 'refund', status: 'paid', amount_pence: Number(r.amount), currency: r.currency ?? ch.currency ?? 'gbp', description: `Refund${r.reason ? ` · ${String(r.reason).replace(/_/g, ' ')}` : ''}`, method: 'stripe', paid_at: ts(r.created) ?? new Date().toISOString(), stripe_ref: r.id, stripe_customer_id: typeof ch.customer === 'string' ? ch.customer : null, raw: { charge: ch.id, refund: r.id } })) n++;
  }
  return n;
}
/** Everything Stripe holds for this customer → the ledger (and the subscription → the account). For payment links sent by hand. */
export async function syncLedger(sb: SB, acc: Acc): Promise<{ added: number; customer: string | null }> {
  let customer: string | null = (acc.billing ?? {}).customer_id ?? acc.stripe_customer_id ?? null;
  if (!customer && acc.contact_email) {
    const found = await stripe('/v1/customers', { email: acc.contact_email, limit: 3 }, 'GET');
    customer = found.data?.[0]?.id ?? null;
    if (customer) {
      const billing = { ...((acc.billing ?? {}) as Json), customer_id: customer, mode: stripeMode() };
      await sb.from('accounts').update({ stripe_customer_id: customer, billing }).eq('id', acc.id);
      await note(sb, acc.id, `Stripe customer ${customer} found by email (${acc.contact_email})`);
      acc.stripe_customer_id = customer;
      acc.billing = billing;
    }
  }
  if (!customer) return { added: 0, customer: null };
  let added = 0;
  const invoices = await stripe('/v1/invoices', { customer, limit: 100, expand: ['data.lines'] }, 'GET');
  for (const inv of invoices.data ?? []) {
    if (inv.status === 'paid') { if (await recordInvoice(sb, acc, inv, 'paid')) added++; }
    else if (inv.status === 'open' && inv.attempt_count > 0) { if (await recordInvoice(sb, acc, inv, 'failed')) added++; }
  }
  const charges = await stripe('/v1/charges', { customer, limit: 100 }, 'GET');
  for (const ch of charges.data ?? []) added += await recordCharge(sb, acc, ch);
  const subs = await stripe('/v1/subscriptions', { customer, status: 'all', limit: 3 }, 'GET');
  const sub = (subs.data ?? []).sort((a: Json, b: Json) => Number(b.created) - Number(a.created))[0];
  if (sub) await applySubscription(sb, acc, sub);
  const { data: trialRow } = await sb.from('payments').select('paid_at').eq('account_id', acc.id).eq('kind', 'trial').eq('status', 'paid').order('paid_at').limit(1).maybeSingle();
  if (trialRow && !(acc.billing ?? {}).trial_paid_at) {
    const billing = { ...((acc.billing ?? {}) as Json), trial_paid_at: trialRow.paid_at, trial_via: 'stripe', trial_amount: 100 };
    await sb.from('accounts').update({ billing, plan: acc.plan ?? TRIAL.id }).eq('id', acc.id);
    await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: 'payment', title: `${TRIAL.label} paid`, side: 'client', sort: 15, status: 'done', completed_at: trialRow.paid_at }, { onConflict: 'account_id,key' });
  }
  return { added, customer };
}

// ── The payment log (Payments page, migration 0015) ─────────────────────────────────────────────────────────────────────
// Every charge Stripe holds, not only the ones under a known customer. A charge we can pin on a client becomes a ledger row; one we
// cannot waits in `payments_unmatched` until staff pick the client. Reads only (charges, invoices), so a restricted read key works.
const lower = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null);
const custId = (ch: Json): string | null => (typeof ch.customer === 'string' ? ch.customer : ch.customer?.id ?? null);
const payerEmail = (ch: Json): string | null => lower(ch.billing_details?.email) ?? lower(ch.receipt_email) ?? lower(ch.customer?.email);
const refOf = (ch: Json): string => (typeof ch.invoice === 'string' ? ch.invoice : ch.invoice?.id) ?? ch.payment_intent ?? ch.id;
type Aliases = { customers?: string[]; emails?: string[] };

/** Write one Stripe charge (and its invoice or refunds) to the ledger under this client. Returns the rows added. */
async function ledgerCharge(sb: SB, acc: Acc, ch: Json, haveInvoice = false): Promise<number> {
  let n = 0;
  const invId = typeof ch.invoice === 'string' ? ch.invoice : ch.invoice?.id;
  if (invId && !haveInvoice) {
    const inv = await stripe(`/v1/invoices/${invId}`, { expand: ['lines'] }, 'GET');
    if (await recordInvoice(sb, acc, inv, 'paid')) n++;
  }
  // recordCharge files the customer id as a string; the log expands the customer, so flatten it first.
  n += await recordCharge(sb, acc, { ...ch, customer: custId(ch) });
  return n;
}

export async function syncPaymentLog(sb: SB, days = 400, budgetMs = 45000): Promise<{ seen: number; added: number; unmatched: number; partial: boolean }> {
  const started = Date.now();
  const have = new Set<string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await sb.from('payments').select('stripe_ref').not('stripe_ref', 'is', null).range(from, from + 999);
    for (const r of data ?? []) have.add(r.stripe_ref as string);
    if ((data ?? []).length < 1000) break;
  }
  const { data: accs } = await sb.from('accounts').select('*').neq('category', 'Agency');
  const byId = new Map<string, Acc>(), byCustomer = new Map<string, Acc>(), byEmail = new Map<string, Acc>();
  // Churned clients last, so a live client with the same email wins.
  for (const a of [...(accs ?? [])].sort((x, y) => Number(x.status === 'churned') - Number(y.status === 'churned'))) {
    byId.set(a.id, a);
    const al = ((a.billing ?? {}).pay_aliases ?? {}) as Aliases;
    for (const c of [a.stripe_customer_id, (a.billing ?? {}).customer_id, ...(al.customers ?? [])]) if (c && !byCustomer.has(c)) byCustomer.set(c, a);
    for (const e of [lower(a.contact_email), ...(al.emails ?? []).map(lower)]) if (e && !byEmail.has(e)) byEmail.set(e, a);
  }
  const since = Math.floor((Date.now() - days * 86400000) / 1000);
  let seen = 0, added = 0, partial = false, after: string | undefined;
  const waiting: Json[] = [];
  const cleared: string[] = [];
  for (let page = 0; page < 40; page++) {
    const list = await stripe('/v1/charges', { limit: 100, created: { gte: since }, starting_after: after, expand: ['data.customer', 'data.refunds'] }, 'GET');
    for (const ch of list.data ?? []) {
      if (!ch.paid || ch.status !== 'succeeded' || Number(ch.amount) <= 0) continue;
      seen++;
      const ref = refOf(ch);
      const customer = custId(ch), email = payerEmail(ch);
      const acc = byId.get(ch.metadata?.account_id) ?? (customer ? byCustomer.get(customer) : undefined) ?? (email ? byEmail.get(email) : undefined);
      if (acc) {
        const refunds = (ch.refunds?.data ?? []).some((r: Json) => !have.has(r.id));
        if (!have.has(ref) || refunds) {
          added += await ledgerCharge(sb, acc, ch, have.has(ref));
          have.add(ref);
        }
        if (customer && !acc.stripe_customer_id && !(acc.billing ?? {}).customer_id) {
          acc.billing = { ...((acc.billing ?? {}) as Json), customer_id: customer, mode: stripeMode() };
          acc.stripe_customer_id = customer;
          await sb.from('accounts').update({ stripe_customer_id: customer, billing: acc.billing }).eq('id', acc.id);
          await note(sb, acc.id, `Stripe customer ${customer} matched to this client by email (${email ?? 'payment log'})`);
        }
        cleared.push(ref);
      } else if (!have.has(ref)) {
        waiting.push({
          stripe_ref: ref, charge_id: ch.id, amount_pence: Number(ch.amount) - Number(ch.amount_refunded ?? 0), currency: ch.currency ?? CURRENCY,
          description: ch.description ?? ch.calculated_statement_descriptor ?? null, payer_email: email, payer_name: ch.billing_details?.name ?? ch.customer?.name ?? null,
          stripe_customer_id: customer, paid_at: ts(ch.created) ?? new Date().toISOString(), refunded: !!ch.refunded, raw: { charge: ch.id, receipt: ch.receipt_url ?? null, invoice: typeof ch.invoice === 'string' ? ch.invoice : null },
        });
      } else cleared.push(ref);
    }
    if (!list.has_more || !(list.data ?? []).length) break;
    after = list.data[list.data.length - 1].id;
    if (Date.now() - started > budgetMs) { partial = true; break; }
  }
  // Upsert leaves `dismissed_at` alone, so a payment marked "not a client" stays hidden after the next sync.
  for (let i = 0; i < waiting.length; i += 200) {
    const { error } = await sb.from('payments_unmatched').upsert(waiting.slice(i, i + 200), { onConflict: 'stripe_ref' });
    if (error) throw new Error(error.message);
  }
  for (let i = 0; i < cleared.length; i += 200) await sb.from('payments_unmatched').delete().in('stripe_ref', cleared.slice(i, i + 200));
  await sb.from('platform_settings').upsert({ key: 'payment_log', value: { synced_at: new Date().toISOString(), seen, added, unmatched: waiting.length, partial, mode: stripeMode() }, updated_at: new Date().toISOString() });
  return { seen, added, unmatched: waiting.length, partial };
}

/** Staff pick the client for a payment Stripe could not place. The payer is remembered on the client (billing.pay_aliases), and any
 *  other waiting payment from the same payer follows it. Returns how many payments moved. */
export async function matchUnmatched(sb: SB, ref: string, acc: Acc): Promise<{ moved: number; pence: number }> {
  const { data: first } = await sb.from('payments_unmatched').select('*').eq('stripe_ref', ref).maybeSingle();
  if (!first) throw new Error('That payment is no longer waiting. Refresh the page.');
  const email = lower(first.payer_email), customer: string | null = first.stripe_customer_id ?? null;
  let rows: Json[] = [first];
  if (customer || email) {
    const ors = [customer ? `stripe_customer_id.eq.${customer}` : null, email ? `payer_email.eq.${email}` : null].filter(Boolean).join(',');
    const { data: same } = await sb.from('payments_unmatched').select('*').or(ors).neq('stripe_ref', ref);
    rows = rows.concat(same ?? []);
  }
  let pence = 0;
  for (const row of rows) {
    let done = false;
    if (stripeReady() && row.charge_id) {
      try {
        await ledgerCharge(sb, acc, await stripe(`/v1/charges/${row.charge_id}`, { expand: ['refunds'] }, 'GET'));
        done = true;
      } catch { /* fall through to the stored copy */ }
    }
    if (!done) await recordPayment(sb, { account_id: acc.id, kind: row.amount_pence <= TRIAL.amount_pence ? 'trial' : 'one_off', status: 'paid', amount_pence: row.amount_pence, currency: row.currency, description: row.description ?? 'Payment', method: 'stripe', paid_at: row.paid_at, stripe_ref: row.stripe_ref, stripe_customer_id: row.stripe_customer_id, raw: row.raw });
    await sb.from('payments_unmatched').delete().eq('stripe_ref', row.stripe_ref);
    pence += Number(row.amount_pence) || 0;
  }
  const billing = { ...((acc.billing ?? {}) as Json) };
  const al = { customers: [...((billing.pay_aliases?.customers ?? []) as string[])], emails: [...((billing.pay_aliases?.emails ?? []) as string[])] };
  if (customer && customer !== acc.stripe_customer_id && !al.customers.includes(customer)) al.customers.push(customer);
  if (email && email !== lower(acc.contact_email) && !al.emails.includes(email)) al.emails.push(email);
  billing.pay_aliases = al;
  const patch: Json = { billing };
  if (customer && !acc.stripe_customer_id && !billing.customer_id) { patch.stripe_customer_id = customer; billing.customer_id = customer; billing.mode = stripeMode(); }
  await sb.from('accounts').update(patch).eq('id', acc.id);
  // The first payment a client ever makes is their trial: tick it the same way a Stripe sync does.
  const { data: trialRow } = await sb.from('payments').select('paid_at').eq('account_id', acc.id).eq('kind', 'trial').eq('status', 'paid').order('paid_at').limit(1).maybeSingle();
  if (trialRow && !billing.trial_paid_at) {
    await sb.from('accounts').update({ billing: { ...billing, trial_paid_at: trialRow.paid_at, trial_via: 'stripe', trial_amount: TRIAL.amount_pence }, plan: acc.plan ?? TRIAL.id }).eq('id', acc.id);
    await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: 'payment', title: `${TRIAL.label} paid`, side: 'client', sort: 15, status: 'done', completed_at: trialRow.paid_at }, { onConflict: 'account_id,key' });
  }
  await note(sb, acc.id, `${rows.length} Stripe payment${rows.length === 1 ? '' : 's'} matched to this client by hand · ${money(pence)}${email ? ` · paid as ${email}` : ''}`);
  return { moved: rows.length, pence };
}
