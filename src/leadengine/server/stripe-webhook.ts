// Stripe → us. Signature-checked, de-duplicated by event id (stripe_events), then: a completed checkout marks the Test Drive paid (the
// first checkout for an account is its $1, with or without our metadata, so Stripe payment links Sam sends by hand count too),
// subscription events mirror onto accounts.billing (+ mrr_gbp, status), paid invoices and standalone charges become ledger rows in
// `payments`, failed invoices become failed rows + health = risk, refunds become refund rows. Raw body is needed for the signature.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin } from './_shared.js';
import { accountForStripe, applySubscription, applyTrialPayment, readRawBody, recordCharge, recordInvoice, stripe, verifySignature } from './_stripe.js';
import { TRIAL } from './_offer.js';

export const config = { api: { bodyParser: false } };
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ ok: false, error: 'STRIPE_WEBHOOK_SECRET not set' });
  const raw = await readRawBody(req);
  if (!verifySignature(raw, req.headers['stripe-signature'] as string | undefined, secret)) return res.status(400).json({ ok: false, error: 'Bad signature' });
  const event = JSON.parse(raw) as Json;
  const sb = admin();
  const { error: dup } = await sb.from('stripe_events').insert({ id: event.id, type: event.type });
  if (dup) return res.status(200).json({ ok: true, duplicate: true });
  const obj = (event.data?.object ?? {}) as Json;
  try {
    const acc = await accountForStripe(sb, obj);
    if (!acc) return res.status(200).json({ ok: true, ignored: 'no account for this object' });
    await sb.from('stripe_events').update({ account_id: acc.id }).eq('id', event.id);
    const note = (text: string) => sb.from('account_notes').insert({ account_id: acc.id, author_id: null, kind: 'system', body: text });
    const gbp = (pence: number) => `$${(pence / 100).toLocaleString('en-US', { minimumFractionDigits: pence % 100 ? 2 : 0 })}`;
    switch (event.type) {
      case 'checkout.session.completed': {
        const firstCheckout = !(acc.billing ?? {}).trial_paid_at;
        if (obj.metadata?.kind === 'test-drive' || firstCheckout) await applyTrialPayment(sb, acc, obj);
        else if (obj.mode === 'subscription' && obj.subscription) await applySubscription(sb, acc, await stripe(`/v1/subscriptions/${obj.subscription}`, {}, 'GET'));
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await applySubscription(sb, acc, obj);
        break;
      case 'customer.subscription.trial_will_end':
        await note(`${TRIAL.shortLabel} ends in 3 days: the plan bills itself on ${obj.trial_end ? new Date(obj.trial_end * 1000).toLocaleDateString('en-US', { day: 'numeric', month: 'short' }) : 'day 8'} unless cancelled`);
        await sb.from('accounts').update({ next_review_at: new Date().toISOString().slice(0, 10) }).eq('id', acc.id);
        break;
      case 'invoice.paid': {
        const inv = obj.lines?.data ? obj : await stripe(`/v1/invoices/${obj.id}`, { expand: ['lines'] }, 'GET');
        const added = await recordInvoice(sb, acc, inv, 'paid');
        if (added && Number(inv.amount_paid) > 0) await note(`Payment received · ${gbp(Number(inv.amount_paid))}${inv.number ? ` · invoice ${inv.number}` : ''}`);
        // A subscription we have not seen (started from a payment link) comes along with its first invoice.
        const subId = typeof inv.subscription === 'string' ? inv.subscription : inv.subscription?.id;
        if (subId && (acc.billing ?? {}).subscription_id !== subId) await applySubscription(sb, acc, await stripe(`/v1/subscriptions/${subId}`, {}, 'GET'));
        break;
      }
      case 'invoice.payment_failed':
        await recordInvoice(sb, acc, obj, 'failed');
        await note(`Stripe payment FAILED · ${gbp(Number(obj.amount_due ?? 0))} · ${obj.last_finalization_error?.message ?? obj.billing_reason ?? ''}`.trim());
        await sb.from('accounts').update({ health: 'risk' }).eq('id', acc.id);
        break;
      case 'charge.refunded': {
        const n = await recordCharge(sb, acc, obj);
        if (n) await note(`Refund issued · ${gbp(Number(obj.amount_refunded ?? 0))}`);
        break;
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message }); // Stripe retries on 5xx
  }
}
