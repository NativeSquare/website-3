// The payments ledger, staff only. Stripe writes its own rows through the webhook; these are the human and backfill moves.
// POST { action: "record", accountId, amount (pounds), kind, method, paid_at?, description? } → a payment taken off Stripe (bank, cash).
//   A `trial` row also marks the £1 Test Drive paid on the account and ticks the payment step.
// POST { action: "delete", id } → removes a row that was typed in by hand (Stripe rows are left alone: a sync would bring them back).
// POST { action: "sync", accountId } → pulls this client's invoices, charges, refunds and subscription from Stripe into the ledger.
//   Finds the Stripe customer by the client's email when we have no id (payment links sent by hand create their own customer).
// POST { action: "log", refresh? } → the Payments page: what is waiting for a client, what was ignored, when Stripe was last read.
//   Reads Stripe again when the last read is over an hour old (or refresh: true): every charge, matched to a client or left waiting.
// POST { action: "match", ref, accountId } → a waiting payment (and the same payer's others) goes to that client, payer remembered.
// POST { action: "dismiss" | "restore", ref } → "not a client payment": hidden from the waiting list, and back again.
// POST { action: "sync_all" } → the same for every client past onboarding that has a Stripe customer or an email (capped at 60).
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body } from './_shared.js';
import { matchUnmatched, stripeMode, stripeReady, syncLedger, syncPaymentLog } from './_stripe.js';
import { TRIAL } from './_offer.js';

const KINDS = ['trial', 'subscription', 'one_off', 'refund'] as const;
const METHODS = ['stripe', 'bank', 'cash', 'other'] as const;
const money = (pounds: number) => `£${pounds.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(pounds) ? 0 : 2, maximumFractionDigits: 2 })}`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
  const b = body(req);
  const sb = admin();
  try {
    if (b.action === 'record') {
      const accountId = String(b.accountId ?? '');
      const { data: acc } = await sb.from('accounts').select('*').eq('id', accountId).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'No such client' });
      const pounds = Number(b.amount);
      if (!isFinite(pounds) || pounds <= 0) return res.status(400).json({ ok: false, error: 'Amount must be more than £0' });
      const kind = (KINDS as readonly string[]).includes(String(b.kind)) ? (String(b.kind) as (typeof KINDS)[number]) : 'one_off';
      const method = (METHODS as readonly string[]).includes(String(b.method)) ? (String(b.method) as (typeof METHODS)[number]) : 'bank';
      const paidAt = b.paid_at && !isNaN(new Date(String(b.paid_at)).getTime()) ? new Date(String(b.paid_at)).toISOString() : new Date().toISOString();
      const description = b.description ? String(b.description).slice(0, 160) : null;
      const row = { account_id: acc.id, kind, status: 'paid', amount_pence: Math.round(pounds * 100), currency: 'gbp', description, method, paid_at: paidAt, recorded_by: auth.memberId, raw: { via: 'staff' } };
      const { data: ins, error } = await sb.from('payments').insert(row).select('id').single();
      if (error) throw new Error(error.message);
      if (kind === 'trial' && !(acc.billing ?? {}).trial_paid_at) {
        await sb.from('accounts').update({ billing: { ...(acc.billing ?? {}), trial_paid_at: paidAt, trial_via: 'manual', trial_amount: Math.round(pounds * 100) }, plan: acc.plan ?? 'test-drive' }).eq('id', acc.id);
        await sb.from('onboarding_steps').upsert({ account_id: acc.id, key: 'payment', title: `${TRIAL.label} paid`, side: 'client', sort: 15, status: 'done', completed_at: paidAt, completed_by: auth.memberId }, { onConflict: 'account_id,key' });
      }
      const label = METHODS.includes(method) ? { stripe: 'Stripe', bank: 'bank transfer', cash: 'cash', other: 'other' }[method] : method;
      await sb.from('account_notes').insert({ account_id: acc.id, author_id: auth.memberId, kind: 'system', body: `${kind === 'refund' ? 'Refund' : 'Payment'} recorded · ${money(pounds)} · ${label}${description ? ` · ${description}` : ''}` });
      await audit(sb, { account_id: acc.id, actor_id: auth.memberId, actor_email: auth.email, action: 'payment.recorded', entity: 'payment', entity_id: ins.id, data: { kind, method, amount_pence: row.amount_pence } });
      return res.status(200).json({ ok: true, id: ins.id, message: `${money(pounds)} recorded` });
    }
    if (b.action === 'delete') {
      const id = String(b.id ?? '');
      const { data: p } = await sb.from('payments').select('id,account_id,method,amount_pence,stripe_ref').eq('id', id).maybeSingle();
      if (!p) return res.status(404).json({ ok: false, error: 'No such payment' });
      if (p.stripe_ref) return res.status(400).json({ ok: false, error: 'That payment came from Stripe. Refund it in Stripe and the ledger follows.' });
      await sb.from('payments').delete().eq('id', id);
      await audit(sb, { account_id: p.account_id, actor_id: auth.memberId, actor_email: auth.email, action: 'payment.deleted', entity: 'payment', entity_id: id, data: { amount_pence: p.amount_pence } });
      return res.status(200).json({ ok: true, message: 'Payment removed' });
    }
    if (b.action === 'sync' || b.action === 'sync_all') {
      if (!stripeReady()) return res.status(503).json({ ok: false, error: 'Stripe is not connected yet (STRIPE_SECRET_KEY)' });
      let q = sb.from('accounts').select('*').neq('status', 'onboarding').neq('category', 'Agency');
      if (b.action === 'sync') q = sb.from('accounts').select('*').eq('id', String(b.accountId ?? ''));
      const { data: accs } = await q.order('created_at').limit(60);
      if (!accs?.length) return res.status(404).json({ ok: false, error: 'No such client' });
      let added = 0, matched = 0;
      const errors: string[] = [];
      for (const acc of accs) {
        if (!acc.stripe_customer_id && !(acc.billing ?? {}).customer_id && !acc.contact_email) continue;
        try {
          const r = await syncLedger(sb, acc);
          added += r.added;
          if (r.customer) matched++;
        } catch (e) {
          errors.push(`${acc.name}: ${(e as Error).message}`);
        }
      }
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'payments.synced', data: { clients: accs.length, matched, added, errors } });
      const msg = b.action === 'sync' ? (matched ? `${added} new payment${added === 1 ? '' : 's'} from Stripe` : 'No Stripe customer found for this email') : `${matched} of ${accs.length} clients matched in Stripe · ${added} new payment${added === 1 ? '' : 's'}`;
      return res.status(200).json({ ok: true, added, matched, errors, message: errors.length ? `${msg} · ${errors.length} error${errors.length === 1 ? '' : 's'}` : msg });
    }
    if (b.action === 'log') {
      const { data: setting } = await sb.from('platform_settings').select('value').eq('key', 'payment_log').maybeSingle();
      let meta = (setting?.value ?? {}) as { synced_at?: string; seen?: number; added?: number; partial?: boolean; mode?: string };
      let message: string | undefined, syncError: string | undefined;
      const stale = !meta.synced_at || Date.now() - new Date(meta.synced_at).getTime() > 3600000 || meta.mode !== stripeMode();
      if (stripeReady() && (b.refresh || stale)) {
        try {
          const r = await syncPaymentLog(sb);
          meta = { synced_at: new Date().toISOString(), ...r, mode: stripeMode() };
          if (b.refresh) {
            message = `${r.seen} Stripe payment${r.seen === 1 ? '' : 's'} read · ${r.added} new on clients · ${r.unmatched} waiting for a client${r.partial ? ' · more to read, sync again' : ''}`;
            await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: 'payments.log_synced', data: r });
          }
        } catch (e) {
          syncError = (e as Error).message; // stale beats broken: still show what we have
        }
      }
      const { data: rows, error } = await sb.from('payments_unmatched').select('stripe_ref,amount_pence,currency,description,payer_email,payer_name,paid_at,refunded,dismissed_at,raw').order('paid_at', { ascending: false }).limit(1000);
      if (error) return res.status(200).json({ ok: true, stripe: stripeReady(), mode: stripeReady() ? stripeMode() : null, synced_at: null, waiting: [], ignored: [], setup: 'Run the latest database update (migration 0015) to switch the payment log on.' });
      const tidy = (r: Record<string, unknown>) => ({ ...r, receipt: (r.raw as { receipt?: string } | null)?.receipt ?? null, raw: undefined });
      return res.status(200).json({ ok: true, stripe: stripeReady(), mode: stripeReady() ? stripeMode() : null, synced_at: meta.synced_at ?? null, partial: !!meta.partial, waiting: (rows ?? []).filter((r) => !r.dismissed_at).map(tidy), ignored: (rows ?? []).filter((r) => r.dismissed_at).map(tidy), message, syncError });
    }
    if (b.action === 'match') {
      const { data: acc } = await sb.from('accounts').select('*').eq('id', String(b.accountId ?? '')).maybeSingle();
      if (!acc) return res.status(404).json({ ok: false, error: 'Pick a client first' });
      const r = await matchUnmatched(sb, String(b.ref ?? ''), acc);
      await audit(sb, { account_id: acc.id, actor_id: auth.memberId, actor_email: auth.email, action: 'payment.matched', entity: 'payment', entity_id: String(b.ref), data: r });
      return res.status(200).json({ ok: true, ...r, message: `${money(r.pence / 100)} matched to ${acc.name}${r.moved > 1 ? ` · ${r.moved} payments from the same payer` : ''}` });
    }
    if (b.action === 'dismiss' || b.action === 'restore') {
      const { error } = await sb.from('payments_unmatched').update({ dismissed_at: b.action === 'dismiss' ? new Date().toISOString() : null }).eq('stripe_ref', String(b.ref ?? ''));
      if (error) throw new Error(error.message);
      await audit(sb, { actor_id: auth.memberId, actor_email: auth.email, action: `payment.${b.action}ed`, entity: 'payment', entity_id: String(b.ref) });
      return res.status(200).json({ ok: true, message: b.action === 'dismiss' ? 'Marked as not a client payment' : 'Back in the waiting list' });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: (e as Error).message });
  }
}
