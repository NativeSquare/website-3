// Stripe for LeadEngine. PUBLIC (token from the onboarding link): checkout → the $1 Test Drive Checkout URL; verify → confirms the
// session on return and marks the trial paid. STAFF: setup (product, prices, webhook endpoint → platform_settings.stripe; returns the
// webhook secret ONCE for the Vercel env), status, convert (monthly subscription on the saved card), cancel / resume (at period end),
// sync (re-read the subscription), mark_paid ($1 taken off Stripe), portal (customer billing portal link). Webhooks: api/stripe-webhook.ts.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body } from './_shared.js';
import { applySubscription, applyTrialPayment, ensureCustomer, startSubscription, stripe, stripeMode, stripeReady, stripeSettings, trialCheckoutUrl } from './_stripe.js';
import { AGENCY, BUDGETS, CURRENCY, STRIPE_PLANS, TRIAL } from './_offer.js';

// Budgets, plans and the trial live in api/_offer.ts (THE one file to edit for a new agency). Over the top band or multi-location is
// Bespoke: no fixed price, staff agree the fee and start the subscription by hand. Legacy budget ids stay accepted for old links.
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const originOf = (req: VercelRequest) => String(req.headers.origin ?? '') || process.env.APP_URL || `https://${String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')}`;
const note = (sb: ReturnType<typeof admin>, accountId: string, text: string, authorId: string | null = null) => sb.from('account_notes').insert({ account_id: accountId, author_id: authorId, kind: 'system', body: text });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const b = body(req);
  const sb = admin();
  const origin = originOf(req);
  try {
    // ── public, keyed by the onboarding token ──
    if (b.action === 'checkout' || b.action === 'verify') {
      const token = String(b.token ?? '');
      if (!/^[a-f0-9]{16,64}$/.test(token)) return res.status(400).json({ ok: false, error: 'Bad link' });
      const { data: acc } = await sb.from('accounts').select('*').eq('onboarding_token', token).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'This link is not valid any more' });
      if (!stripeReady()) return res.status(503).json({ ok: false, error: 'Payments are not switched on yet' });
      if (b.action === 'checkout') {
        if ((acc.billing ?? {}).trial_paid_at) return res.status(200).json({ ok: true, paid: true });
        const budget = BUDGETS.find((x) => x.id === String(b.budget ?? ''));
        if (!budget) return res.status(400).json({ ok: false, error: 'Pick your ad budget first' });
        await sb.from('accounts').update({ profile: { ...(acc.profile ?? {}), ad_budget: budget.label } }).eq('id', acc.id);
        if (!budget.plan) await sb.from('account_notes').insert({ account_id: acc.id, author_id: null, kind: 'system', body: `Ad budget ${budget.label}: Bespoke tier, so no plan was attached at checkout. Agree the fee and start the subscription from Money.` });
        return res.status(200).json({ ok: true, url: await trialCheckoutUrl(sb, acc, origin, budget.plan) });
      }
      const sid = String(b.session_id ?? '');
      if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) return res.status(400).json({ ok: false, error: 'Bad session' });
      const session = await stripe(`/v1/checkout/sessions/${sid}`, { expand: ['payment_intent.payment_method'] }, 'GET');
      if (session.metadata?.account_id !== acc.id && session.client_reference_id !== acc.id) return res.status(403).json({ ok: false, error: 'That payment is not for this account' });
      const fresh = await applyTrialPayment(sb, acc, session);
      return res.status(200).json({ ok: true, paid: !!(fresh.billing ?? {}).trial_paid_at, status: session.payment_status });
    }

    // ── staff ──
    const auth = await authorise(req);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
    if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
    if (b.action === 'status') return res.status(200).json({ ok: true, ready: stripeReady(), mode: stripeMode(), settings: await stripeSettings(sb) });
    if (b.action === 'setup') {
      if (!stripeReady()) return res.status(503).json({ ok: false, error: 'Set STRIPE_SECRET_KEY on Vercel first' });
      const out = await setup(sb, origin);
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'stripe.setup', data: { mode: stripeMode(), plans: out.settings.plans } });
      return res.status(200).json({ ok: true, ...out, message: `Stripe ${stripeMode()} set up` });
    }
    const accountId = String(b.accountId ?? '');
    const { data: acc } = await sb.from('accounts').select('*').eq('id', accountId).maybeSingle();
    if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
    const billing = (acc.billing ?? {}) as Json;
    if (b.action === 'mark_paid') {
      const now = new Date().toISOString();
      const next = { ...billing, trial_paid_at: billing.trial_paid_at ?? now, trial_via: billing.trial_via ?? 'manual', trial_amount: billing.trial_amount ?? 100 };
      await sb.from('accounts').update({ billing: next, plan: acc.plan ?? 'test-drive' }).eq('id', acc.id);
      await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: 'payment', title: `${TRIAL.label} paid`, side: 'client', sort: 15, status: 'done', completed_at: now, completed_by: auth.memberId }, { onConflict: 'account_id,key' });
      await note(sb, acc.id, `${TRIAL.label} marked as paid off Stripe${b.note ? ` · ${String(b.note).slice(0, 120)}` : ''}`, auth.memberId);
      await audit(sb, { account_id: acc.id, actor_id: auth.memberId, actor_email: auth.email, action: 'stripe.trial_marked_paid' });
      return res.status(200).json({ ok: true, message: '$1 marked as paid' });
    }
    if (!stripeReady()) return res.status(503).json({ ok: false, error: 'Stripe is not connected yet (STRIPE_SECRET_KEY)' });
    if (b.action === 'convert') {
      const fresh = await startSubscription(sb, acc, String(b.planId ?? ''));
      await audit(sb, { account_id: acc.id, actor_id: auth.memberId, actor_email: auth.email, action: 'stripe.convert', data: { plan: b.planId } });
      return res.status(200).json({ ok: true, account: fresh, message: 'Subscription started' });
    }
    if (b.action === 'cancel' || b.action === 'resume') {
      if (!billing.subscription_id) return res.status(400).json({ ok: false, error: 'No subscription' });
      const sub = await stripe(`/v1/subscriptions/${billing.subscription_id}`, { cancel_at_period_end: b.action === 'cancel' });
      await applySubscription(sb, acc, sub);
      await note(sb, acc.id, b.action === 'cancel' ? 'Subscription set to cancel at the end of the period' : 'Subscription cancellation removed', auth.memberId);
      return res.status(200).json({ ok: true, message: b.action === 'cancel' ? 'Cancels at the end of the period' : 'Subscription keeps running' });
    }
    if (b.action === 'sync') {
      let sub: Json | null = null;
      if (billing.subscription_id) sub = await stripe(`/v1/subscriptions/${billing.subscription_id}`, {}, 'GET');
      else if (billing.customer_id ?? acc.stripe_customer_id) {
        const list = await stripe('/v1/subscriptions', { customer: billing.customer_id ?? acc.stripe_customer_id, status: 'all', limit: 1 }, 'GET');
        sub = list.data?.[0] ?? null;
      }
      if (!sub) return res.status(200).json({ ok: true, message: 'No subscription in Stripe' });
      await applySubscription(sb, acc, sub);
      return res.status(200).json({ ok: true, message: `Subscription ${sub.status}` });
    }
    if (b.action === 'portal') {
      const customer = await ensureCustomer(sb, acc);
      const p = await stripe('/v1/billing_portal/sessions', { customer, return_url: `${origin}/c/${acc.slug}` });
      return res.status(200).json({ ok: true, url: p.url });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}

/** Product, the three monthly prices, the $1 price and the webhook endpoint. Finds before it creates, so it can run again. */
async function setup(sb: ReturnType<typeof admin>, origin: string) {
  const settings = await stripeSettings(sb);
  let product = settings.product_id;
  if (!product) {
    const found = await stripe('/v1/products/search', { query: `name:'${AGENCY.name.replace(/'/g, "\\'")}' AND active:'true'`, limit: 1 }, 'GET').catch(() => ({ data: [] }));
    product = found.data?.[0]?.id ?? (await stripe('/v1/products', { name: AGENCY.name, description: AGENCY.description })).id;
  }
  const plans: Record<string, string> = { ...(settings.plans ?? {}) };
  for (const pl of STRIPE_PLANS) {
    if (plans[pl.id]) continue;
    const found = await stripe('/v1/prices', { lookup_keys: [pl.id], limit: 1 }, 'GET');
    const price = found.data?.[0] ?? (await stripe('/v1/prices', { product, currency: CURRENCY, unit_amount: pl.amount, recurring: { interval: 'month' }, lookup_key: pl.id, nickname: pl.name, metadata: { plan_id: pl.id } }));
    plans[pl.id] = price.id;
  }
  let trial = settings.trial_price_id;
  if (!trial) {
    const found = await stripe('/v1/prices', { lookup_keys: [TRIAL.id], limit: 1 }, 'GET');
    trial = (found.data?.[0] ?? (await stripe('/v1/prices', { product, currency: CURRENCY, unit_amount: TRIAL.amount_pence, lookup_key: TRIAL.id, nickname: TRIAL.label }))).id;
  }
  let webhook = settings.webhook_id;
  let webhook_secret: string | null = null;
  if (!webhook) {
    const w = await stripe('/v1/webhook_endpoints', { url: `${origin}/api/stripe-webhook`, description: `${AGENCY.name} app`, enabled_events: ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.trial_will_end', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded'] });
    webhook = w.id;
    webhook_secret = w.secret;
  }
  const value = { ...settings, product_id: product, plans, trial_price_id: trial, webhook_id: webhook, mode: stripeMode(), setup_at: new Date().toISOString() };
  await sb.from('platform_settings').upsert({ key: 'stripe', value });
  return { settings: value, webhook_secret };
}
