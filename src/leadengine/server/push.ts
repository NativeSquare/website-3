// Push jobs. POST /api/push with Bearer CRON_SECRET (or a team JWT):
//   { "job": "reminders" }  → booking reminders for sessions starting within the configured lead time
//   { "job": "no_shows" }   → sessions that are 2h past and still "scheduled" (someone needs to mark them)
//   { "job": "test", "title": "...", "body": "..." } → send to every device
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, authorise, sendPush } from './_shared.js';
import { AGENCY } from './_offer.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as { job?: string; title?: string; body?: string };
  const sb = admin();
  // Settings are per client now; the jobs run across all of them with each client's own switches.
  const { data: sts } = await sb.from('account_settings').select('*');
  const byAcc = new Map((sts ?? []).map((x) => [x.account_id as string, x]));
  const st = { notify_booking_reminder: (sts ?? []).some((x) => x.notify_booking_reminder !== false), notify_no_show: (sts ?? []).some((x) => x.notify_no_show !== false) };
  const minutes = Math.max(60, ...(sts ?? []).map((x) => Number(x.reminder_minutes ?? 60)));
  const now = Date.now();
  let sent = 0;
  if (b.job === 'test') {
    // Staff only: this is the one job that may reach every device.
    if (!auth.isStaff) return res.status(403).json({ ok: false, error: 'Staff only' });
    const r = await sendPush(sb, { title: b.title ?? AGENCY.name, body: b.body ?? 'Test notification', url: '/' });
    return res.status(200).json({ ok: true, message: `Sent to ${r.sent} devices` });
  }
  // Every push below goes to the booking's own account only. A client must never see another client's bookings.
  if (b.job === 'reminders' && st?.notify_booking_reminder !== false) {
    const { data: bookings } = await sb
      .from('bookings')
      .select('id,at,class_name,type,lead_id,reminded_at,account_id')
      .eq('status', 'scheduled')
      .is('reminded_at', null)
      .gte('at', new Date(now - 5 * 60000).toISOString())
      .lte('at', new Date(now + minutes * 60000).toISOString());
    for (const bk of bookings ?? []) {
      const { data: lead } = await sb.from('leads').select('name').eq('id', bk.lead_id).maybeSingle();
      const time = new Date(bk.at as string).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Chicago' });
      const acct = byAcc.get(bk.account_id as string);
      if (acct?.notify_booking_reminder === false) continue;
      if (new Date(bk.at as string).getTime() > now + Number(acct?.reminder_minutes ?? 60) * 60000) continue; // this client's own lead time
      await sendPush(sb, { title: `${lead?.name ?? 'Booking'} · ${time}`, body: `${bk.class_name ?? String(bk.type).replace('_', ' ')} coming up`, url: `/calendar?lead=${bk.lead_id}`, tag: `b-${bk.id}` }, bk.account_id as string);
      await sb.from('bookings').update({ reminded_at: new Date().toISOString() }).eq('id', bk.id);
      sent++;
    }
  }
  if (b.job === 'no_shows' && st?.notify_no_show !== false) {
    const { data: bookings } = await sb
      .from('bookings')
      .select('id,at,lead_id,no_show_nudged_at,account_id')
      .eq('status', 'scheduled')
      .is('no_show_nudged_at', null)
      .lte('at', new Date(now - 2 * 3600000).toISOString())
      .gte('at', new Date(now - 24 * 3600000).toISOString());
    for (const bk of bookings ?? []) {
      if (byAcc.get(bk.account_id as string)?.notify_no_show === false) continue;
      const { data: lead } = await sb.from('leads').select('name').eq('id', bk.lead_id).maybeSingle();
      await sendPush(sb, { title: `Did ${lead?.name ?? 'they'} turn up?`, body: 'Mark the booking attended or no-show', url: `/calendar?lead=${bk.lead_id}`, tag: `ns-${bk.id}` }, bk.account_id as string);
      await sb.from('bookings').update({ no_show_nudged_at: new Date().toISOString() }).eq('id', bk.id);
      sent++;
    }
  }
  return res.status(200).json({ ok: true, message: `${sent} notifications` });
}
