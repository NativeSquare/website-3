// Inbound lead webhook, one per client. POST /api/lead with `Authorization: Bearer <account webhook_secret>` and a JSON body like
// { "name": "...", "phone": "...", "email": "...", "ad_id": "<meta ad id>", "ad_name": "...", "campaign": "...", "adset": "...", "form": "...",
//   "page": "<landing url>", "interest": "...", "value_gbp": 497, "answers": [{"q":"...","a":"..."}], "utm": {...} }
// The legacy LEAD_WEBHOOK_SECRET still works and maps to the LeadEngine account (optionally `account: "<slug>"` in the body).
// An unknown ad_id gets a stub `ads` row (name from ad_name, campaign, adset) so attribution works before the Meta sync has run.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, body, sendPush } from './_shared.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ ok: false, error: 'No secret' });
  const sb = admin();
  const b = body(req);
  // Which client? Their own secret first; the shared legacy secret resolves by slug (default LeadEngine).
  let { data: acc } = await sb.from('accounts').select('id,name,slug,plan').eq('webhook_secret', token).maybeSingle();
  if (!acc && process.env.LEAD_WEBHOOK_SECRET && token === process.env.LEAD_WEBHOOK_SECRET) {
    const slug = String(b.account ?? 'leadengine');
    acc = (await sb.from('accounts').select('id,name,slug,plan').eq('slug', slug).maybeSingle()).data;
  }
  if (!acc) return res.status(401).json({ ok: false, error: 'Bad secret' });
  const account_id = acc.id as string;
  const name = String(b.name ?? b.full_name ?? `${b.first_name ?? ''} ${b.last_name ?? ''}`).trim();
  if (!name) return res.status(400).json({ ok: false, error: 'name required' });
  const ad_id = b.ad_id ? String(b.ad_id) : null;
  if (ad_id) {
    const { data: known } = await sb.from('ads').select('id').eq('id', ad_id).maybeSingle();
    if (!known) await sb.from('ads').insert({ id: ad_id, account_id, name: String(b.ad_name ?? ad_id), campaign: String(b.campaign ?? ''), adset: String(b.adset ?? ''), status: 'active', objective: 'leads', swatch: '#FF3100', hook: '' });
  }
  // le_campaign_id: the campaigns table uuid (migration 0013). Validate format then verify ownership.
  let campaign_id: string | null = null;
  const leCampaignId = b.le_campaign_id ? String(b.le_campaign_id) : null;
  if (leCampaignId && /^[a-z0-9]{20,40}$/.test(leCampaignId)) {
    try {
      const { data: campCheck } = await sb.from('campaigns').select('id').eq('id', leCampaignId).eq('account_id', account_id).maybeSingle();
      if (campCheck) campaign_id = campCheck.id as string;
    } catch { /* 42P01: migration not applied, ignore */ }
  } else if (!leCampaignId) {
    try {
      const { data: primary } = await sb.from('campaigns').select('id').eq('account_id', account_id).eq('is_primary', true).maybeSingle();
      if (primary) campaign_id = primary.id as string;
    } catch { /* 42P01: migration not applied, ignore */ }
  }

  const leadBase = {
    account_id,
    name,
    email: b.email ? String(b.email) : null,
    phone: b.phone ? String(b.phone) : null,
    source: ad_id ? 'meta_ad' : String(b.source ?? 'website'),
    ad_id,
    status: 'new',
    owner_id: null,
    interest: b.interest ? String(b.interest) : null,
    value_gbp: Number(b.value_gbp) || 0,
    meta: { campaign: b.campaign, adset: b.adset, form: b.form, page: b.page, answers: Array.isArray(b.answers) ? b.answers : undefined, utm: b.utm && typeof b.utm === 'object' ? b.utm : undefined },
  };
  const lead = campaign_id ? { ...leadBase, campaign_id } : leadBase;
  // Same phone or email within 30 days for this client = the same person.
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  let existing: { id: string } | null = null;
  if (lead.phone) existing = (await sb.from('leads').select('id').eq('account_id', account_id).eq('phone', lead.phone).gte('created_at', since).maybeSingle()).data;
  if (!existing && lead.email) existing = (await sb.from('leads').select('id').eq('account_id', account_id).ilike('email', lead.email).gte('created_at', since).maybeSingle()).data;
  if (existing) {
    await sb.from('notes').insert({ account_id, lead_id: existing.id, kind: 'system', body: `Submitted again${lead.meta.form ? ` via ${lead.meta.form}` : ''}` });
    return res.status(200).json({ ok: true, id: existing.id, duplicate: true });
  }
  const { data, error } = await sb.from('leads').insert(lead).select('id').single();
  if (error) return res.status(500).json({ ok: false, error: error.message });
  const { data: ad } = ad_id ? await sb.from('ads').select('name').eq('id', ad_id).maybeSingle() : { data: null };
  const { data: st } = await sb.from('account_settings').select('notify_new_lead').eq('account_id', account_id).maybeSingle();
  if (st?.notify_new_lead !== false) {
    await sendPush(sb, { title: `New lead · ${name}`, body: `${acc.name} · ${ad?.name ?? lead.source}${lead.interest ? ` · ${lead.interest}` : ''}`, url: `/c/${acc.slug}/leads?lead=${data.id}`, tag: `lead-${data.id}` }, account_id);
  }
  await audit(sb, { account_id, action: 'lead.created', entity: 'lead', entity_id: data.id, data: { source: lead.source, ad_id } });
  return res.status(200).json({ ok: true, id: data.id });
}
