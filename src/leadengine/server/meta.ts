// Pulls every campaign, ad set and ad in a client's ad account + daily ad insights from the Meta Marketing API into `meta_campaigns`,
// `meta_adsets`, `ads` and `ad_insights_daily`. Runs on the Vercel cron (every 3h) or from the "Sync" button.
// POST {action:'meta_status', level:'campaign'|'adset'|'ad', id, accountId, on} (staff) switches one object on or off in Meta: the Ads
// view switch at every level. {action:'ad_status', adId, …} is the older ad-only form and still works.
import type { VercelRequest, VercelResponse } from './vercel.js';
import { admin, audit, authorise, body, canAccess } from './_shared.js';
import { loadConfig, pullProspects } from './_ghl.js';

const API = 'https://graph.facebook.com/v21.0';
// Raw counts only; CPM, CTR, frequency and every cost-per are worked out in the app (src/lib/ad-columns.ts) so any period adds up.
const FIELDS = 'date_start,ad_id,spend,impressions,clicks,reach,inline_link_clicks,unique_clicks,actions,video_thruplay_watched_actions,video_play_actions';
const LEAD_PRIORITY = ['lead', 'offsite_conversion.fb_pixel_lead', 'onsite_conversion.lead_grouped', 'onsite_conversion.messaging_conversation_started_7d'];

type AdRow = { id: string; name: string; status: string; effective_status: string; created_time: string; updated_time: string; campaign_id?: string; adset_id?: string; campaign: { name: string; objective?: string }; adset: { name: string }; creative?: { thumbnail_url?: string; body?: string; title?: string } };
type CampaignRow = { id: string; name: string; status: string; effective_status: string; objective?: string; bid_strategy?: string; daily_budget?: string; lifetime_budget?: string; budget_remaining?: string; start_time?: string; stop_time?: string; created_time?: string; updated_time?: string };
type AdsetRow = { id: string; name: string; status: string; effective_status: string; campaign_id: string; optimization_goal?: string; billing_event?: string; bid_strategy?: string; daily_budget?: string; lifetime_budget?: string; start_time?: string; end_time?: string; targeting?: Record<string, unknown>; created_time?: string; updated_time?: string };
type Act = Array<{ action_type: string; value: string }>;
type InsightRow = { date_start: string; ad_id: string; spend: string; impressions: string; clicks: string; reach?: string; inline_link_clicks?: string; unique_clicks?: string; actions?: Act; video_thruplay_watched_actions?: Act; video_play_actions?: Act };
type Level = 'campaign' | 'adset' | 'ad';

async function fetchAll<T>(url: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = url;
  while (next) {
    const r = await fetch(next);
    const json = (await r.json()) as { data?: T[]; paging?: { next?: string }; error?: { message: string } };
    if (json.error) throw new Error(json.error.message);
    out.push(...(json.data ?? []));
    next = json.paging?.next ?? null;
  }
  return out;
}
// Meta effective_status → CRM status. Review / processing states are still live objects, not ended ones.
const mapStatus = (s: string): 'active' | 'paused' | 'ended' =>
  ['ACTIVE', 'PENDING_REVIEW', 'PREAPPROVED', 'IN_PROCESS', 'WITH_ISSUES', 'PENDING_BILLING_INFO'].includes(s) ? 'active'
  : ['PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED'].includes(s) ? 'paused'
  : 'ended';
const pence = (v?: string | number | null) => (v === undefined || v === null || v === '' ? null : Number(v) || 0);
const own = (s?: string) => (s === 'ACTIVE' ? 'ACTIVE' : 'PAUSED');
const SWATCHES = ['#0540f2', '#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#f59e0b', '#ef4444', '#10b981'];
const TABLE: Record<Level, string> = { campaign: 'meta_campaigns', adset: 'meta_adsets', ad: 'ads' };
const WORD: Record<Level, string> = { campaign: 'campaign', adset: 'ad set', ad: 'ad' };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const auth = await authorise(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return res.status(400).json({ ok: false, error: 'META_ACCESS_TOKEN not set' });
  const sb = admin();
  const b = req.method === 'POST' ? body(req) : {};
  // Staff: switch one campaign, ad set or ad on or off (Sam, 9 and 10 Dec 2026). The same Graph call Ads Manager's toggle makes, then
  // Meta's effective status is read back for the object AND everything under it, so every row shows what will actually run.
  if (req.method === 'POST' && (b.action === 'meta_status' || b.action === 'ad_status')) {
    if (!auth.isStaff || auth.cron) return res.status(403).json({ ok: false, error: 'Staff only' });
    const level: Level = b.action === 'ad_status' ? 'ad' : b.level === 'campaign' || b.level === 'adset' ? b.level : 'ad';
    const id = String(b.id ?? b.adId ?? ''), accountId = String(b.accountId ?? ''), on = !!b.on;
    const { data: row } = await sb.from(TABLE[level]).select('id,name,status').eq('id', id).eq('account_id', accountId).maybeSingle();
    if (!row) return res.status(404).json({ ok: false, error: `${WORD[level][0].toUpperCase()}${WORD[level].slice(1)} not found for this client` });
    if (row.status === 'ended') return res.status(409).json({ ok: false, error: `This ${WORD[level]} has ended in Meta (archived, deleted or rejected). It cannot be switched back on from here.` });
    const name = row.name as string;
    // The client's launch campaign goes live through the Launch tab (owner only: it starts the trial clock and the checklist). Once it
    // has been live, it can be paused and resumed from here like any other campaign, and the Launch tab is kept in step.
    const lc = level === 'campaign' ? await launchFor(sb, accountId, id) : null;
    if (lc && on && lc.camp.status !== 'ACTIVE' && !lc.camp.live_at) return res.status(409).json({ ok: false, error: `${name} is ${await accountName(sb, accountId)}'s launch campaign and has not gone live yet. Use Go live on the Campaign tab so the trial and the checklist start properly.` });
    const want = on ? 'ACTIVE' : 'PAUSED';
    const w = (await (await fetch(`${API}/${id}`, { method: 'POST', body: new URLSearchParams({ status: want, access_token: token }) })).json()) as { success?: boolean; error?: { message: string } };
    if (w.error) return res.status(502).json({ ok: false, error: `Meta said: ${w.error.message}` });
    const back = (await (await fetch(`${API}/${id}?fields=status,effective_status&access_token=${token}`)).json()) as { status?: string; effective_status?: string };
    const eff = back.effective_status ?? want;
    const status = mapStatus(eff);
    const now = new Date().toISOString();
    await sb.from(TABLE[level]).update({ status, own_status: back.status ?? want, effective_status: eff, updated_at: now }).eq('id', id);
    // Everything underneath follows (an ad inside a paused campaign reads CAMPAIGN_PAUSED). Read it back rather than guess.
    const children: Array<{ level: Level; id: string; status: string; own_status: string; effective_status: string }> = [];
    try {
      type Kid = { id: string; status: string; effective_status: string };
      const kids: Array<[Level, Kid[]]> = [];
      if (level === 'campaign') kids.push(['adset', await fetchAll<Kid>(`${API}/${id}/adsets?fields=id,status,effective_status&limit=200&access_token=${token}`)]);
      if (level !== 'ad') kids.push(['ad', await fetchAll<Kid>(`${API}/${id}/ads?fields=id,status,effective_status&limit=500&access_token=${token}`)]);
      for (const [lv, list] of kids) {
        await Promise.all(list.map(async (k) => {
          const st = mapStatus(k.effective_status);
          await sb.from(TABLE[lv]).update({ status: st, own_status: own(k.status), effective_status: k.effective_status, updated_at: now }).eq('id', k.id).eq('account_id', accountId);
          children.push({ level: lv, id: k.id, status: st, own_status: own(k.status), effective_status: k.effective_status });
        }));
      }
    } catch { /* the next sync catches up */ }
    if (lc) await mirrorLaunch(sb, lc, want);
    const inside = level === 'campaign' ? `${children.filter((c) => c.level === 'adset').length} ad set${children.filter((c) => c.level === 'adset').length === 1 ? '' : 's'} and ${children.filter((c) => c.level === 'ad').length} ad${children.filter((c) => c.level === 'ad').length === 1 ? '' : 's'}` : level === 'adset' ? `${children.length} ad${children.length === 1 ? '' : 's'}` : '';
    const message = !on ? `${name} is off.${inside ? ` Its ${inside} stop.` : ''}`
      : eff === 'CAMPAIGN_PAUSED' || eff === 'ADSET_PAUSED' ? `${name} is switched on, but its ${eff === 'CAMPAIGN_PAUSED' ? 'campaign' : 'ad set'} is paused, so it will not run until that goes live.`
      : eff === 'PENDING_REVIEW' || eff === 'IN_PROCESS' || eff === 'PREAPPROVED' ? `${name} is on and with Meta for review.`
      : eff === 'DISAPPROVED' || eff === 'WITH_ISSUES' ? `${name} is on, but Meta has an issue with it (${eff.toLowerCase().replace('_', ' ')}). Check it in Ads Manager.`
      : `${name} is on.${level !== 'ad' && children.length ? ` ${children.filter((c) => c.level === 'ad' && c.status === 'active').length} of its ads will run.` : ''}`;
    const title = level === 'ad' ? 'Ad' : level === 'adset' ? 'Ad set' : 'Campaign';
    await sb.from('account_notes').insert({ account_id: accountId, author_id: auth.memberId, kind: 'system', body: `${title} ${on ? 'on' : 'off'} · ${name}` });
    await audit(sb, { account_id: accountId, actor_id: auth.memberId, actor_email: auth.email, action: `${level}.${on ? 'on' : 'off'}`, entity: level, entity_id: id, data: { effective_status: eff, children: children.length } });
    return res.status(200).json({ ok: true, level, id, status, own_status: back.status ?? want, effective_status: eff, children, message });
  }
  // Which clients: one (button in a client area) or every client with an ad account (cron).
  let q = sb.from('accounts').select('id,slug,name,meta,status').neq('status', 'churned');
  if (b.accountId) q = q.eq('id', String(b.accountId));
  const { data: accounts } = await q;
  const targets = (accounts ?? []).filter((a) => (a.meta as { ad_account_id?: string })?.ad_account_id && canAccess(auth, a.id as string));
  const results: string[] = [];
  const errors: string[] = [];
  if (!targets.length && !auth.cron) return res.status(200).json({ ok: true, message: b.accountId ? 'No ad account connected for this client yet' : 'No clients with an ad account' });
  for (const acc of targets) {
    try {
      const r = await syncAccount(sb, token, acc.id as string, String((acc.meta as { ad_account_id: string }).ad_account_id));
      results.push(`${acc.name}: ${r.campaigns} campaign${r.campaigns === 1 ? '' : 's'} · ${r.adsets} ad set${r.adsets === 1 ? '' : 's'} · ${r.ads} ads · ${r.days} ad-days${r.orphans ? ` · ${r.orphans} deleted ad${r.orphans === 1 ? '' : 's'} skipped` : ''}`);
    } catch (e) {
      errors.push(`${acc.name}: ${(e as Error).message}`);
    }
  }
  if (auth.cron && !b.accountId) {
    try {
      const cfg = await loadConfig(sb);
      if (cfg.pipeline_id) results.push((await pullProspects(sb)).message);
    } catch (e) {
      errors.push(`GHL: ${(e as Error).message}`);
    }
  }
  return res.status(errors.length && !results.length ? 500 : 200).json({ ok: !errors.length, message: [...results, ...errors].join(' | ') });
}

type Json = Record<string, unknown>;
type LaunchHit = { campaignRow: string | null; launch: Json; camp: { campaign_id?: string; status?: string; live_at?: string } & Json; accountId: string };
/** The app's own launch record for this Meta campaign, if it is one: the campaigns table (0013) first, then accounts.launch. */
async function launchFor(sb: ReturnType<typeof admin>, accountId: string, metaCampaignId: string): Promise<LaunchHit | null> {
  try {
    const { data } = await sb.from('campaigns').select('id,launch').eq('account_id', accountId).or(`meta_campaign_id.eq.${metaCampaignId},launch->campaign->>campaign_id.eq.${metaCampaignId}`).limit(1).maybeSingle();
    if (data) return { campaignRow: data.id as string, launch: (data.launch ?? {}) as Json, camp: (((data.launch ?? {}) as Json).campaign ?? {}) as LaunchHit['camp'], accountId };
  } catch { /* table missing on an older install */ }
  const { data: acc } = await sb.from('accounts').select('launch').eq('id', accountId).maybeSingle();
  const launch = (acc?.launch ?? {}) as Json;
  const camp = (launch.campaign ?? {}) as LaunchHit['camp'];
  return camp.campaign_id === metaCampaignId ? { campaignRow: null, launch, camp, accountId } : null;
}
/** Keep the Launch tab honest after a switch here: same status words it writes itself (ACTIVE | PAUSED, live_at once). */
async function mirrorLaunch(sb: ReturnType<typeof admin>, hit: LaunchHit, want: 'ACTIVE' | 'PAUSED') {
  const next = { ...hit.camp, status: want, ...(want === 'ACTIVE' ? { live_at: hit.camp.live_at ?? new Date().toISOString() } : {}) };
  try {
    if (hit.campaignRow) await sb.rpc('campaign_launch_merge', { p_campaign: hit.campaignRow, p_patch: { campaign: next } });
    else await sb.from('accounts').update({ launch: { ...hit.launch, campaign: next } }).eq('id', hit.accountId);
  } catch { /* cosmetic: the Launch tab's Check now re-reads Meta anyway */ }
}
async function accountName(sb: ReturnType<typeof admin>, accountId: string) {
  const { data } = await sb.from('accounts').select('name').eq('id', accountId).maybeSingle();
  return (data?.name as string) ?? 'this client';
}

async function syncAccount(sb: ReturnType<typeof admin>, token: string, accountId: string, actRaw: string) {
  const act = actRaw.startsWith('act_') ? actRaw : `act_${actRaw}`;
  // META_SINCE=YYYY-MM-DD ignores everything before that day (LeadEngine: spend before 13 Nov 2026 is not ours to count).
  const floor = /^\d{4}-\d{2}-\d{2}$/.test(process.env.META_SINCE ?? '') ? (process.env.META_SINCE as string) : '';
  const ninety = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const since = floor && floor > ninety ? floor : ninety;
  const until = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const [campaigns, adsets, ads] = await Promise.all([
    fetchAll<CampaignRow>(`${API}/${act}/campaigns?fields=id,name,status,effective_status,objective,bid_strategy,daily_budget,lifetime_budget,budget_remaining,start_time,stop_time,created_time,updated_time&limit=200&access_token=${token}`),
    fetchAll<AdsetRow>(`${API}/${act}/adsets?fields=id,name,status,effective_status,campaign_id,optimization_goal,billing_event,bid_strategy,daily_budget,lifetime_budget,start_time,end_time,targeting,created_time,updated_time&limit=200&access_token=${token}`),
    fetchAll<AdRow>(`${API}/${act}/ads?fields=id,name,status,effective_status,created_time,updated_time,campaign_id,adset_id,campaign{name,objective},adset{name},creative{thumbnail_url,body,title}&limit=200&access_token=${token}`),
  ]);
  const live = floor ? ads.filter((a) => (a.updated_time ?? a.created_time) >= floor || a.effective_status === 'ACTIVE') : ads;
  const rows = live.map((a, i) => ({
    id: a.id,
    account_id: accountId,
    name: a.name,
    campaign: a.campaign?.name ?? '',
    adset: a.adset?.name ?? '',
    campaign_id: a.campaign_id ?? null,
    adset_id: a.adset_id ?? null,
    status: mapStatus(a.effective_status),
    own_status: own(a.status),
    effective_status: a.effective_status,
    objective: /LEAD/i.test(a.campaign?.objective ?? '') ? 'leads' : /MESSAG/i.test(a.campaign?.objective ?? '') ? 'messages' : 'traffic',
    thumbnail_url: a.creative?.thumbnail_url ?? null,
    swatch: SWATCHES[i % SWATCHES.length],
    hook: (a.creative?.body ?? a.creative?.title ?? '').split('\n')[0].slice(0, 140),
    started_at: a.created_time,
    updated_at: a.updated_time,
  }));
  // Campaigns and ad sets: the ones our kept ads sit in, plus anything active or touched since the floor (a built, empty campaign counts).
  const keepCamp = new Set(rows.map((r) => r.campaign_id).filter(Boolean) as string[]);
  const keepSet = new Set(rows.map((r) => r.adset_id).filter(Boolean) as string[]);
  const recent = (o: { updated_time?: string; created_time?: string; effective_status: string }) => !floor || (o.updated_time ?? o.created_time ?? '') >= floor || o.effective_status === 'ACTIVE';
  const campRows = campaigns.filter((c) => keepCamp.has(c.id) || recent(c)).map((c) => ({
    id: c.id, account_id: accountId, name: c.name, status: mapStatus(c.effective_status), own_status: own(c.status), effective_status: c.effective_status,
    objective: c.objective ?? null, bid_strategy: c.bid_strategy ?? null, daily_budget_pence: pence(c.daily_budget), lifetime_budget_pence: pence(c.lifetime_budget), budget_remaining_pence: pence(c.budget_remaining),
    start_time: c.start_time ?? null, stop_time: c.stop_time ?? null, created_time: c.created_time ?? null, updated_time: c.updated_time ?? null, updated_at: now,
  }));
  const campIds = new Set(campRows.map((c) => c.id));
  const setRows = adsets.filter((s) => (keepSet.has(s.id) || recent(s)) && campIds.has(s.campaign_id)).map((s) => {
    const t = (s.targeting ?? {}) as Record<string, unknown>;
    return {
      id: s.id, account_id: accountId, campaign_id: s.campaign_id, name: s.name, status: mapStatus(s.effective_status), own_status: own(s.status), effective_status: s.effective_status,
      optimization_goal: s.optimization_goal ?? null, billing_event: s.billing_event ?? null, bid_strategy: s.bid_strategy ?? null, daily_budget_pence: pence(s.daily_budget), lifetime_budget_pence: pence(s.lifetime_budget),
      start_time: s.start_time ?? null, end_time: s.end_time ?? null,
      targeting: { geo_locations: t.geo_locations ?? null, age_min: t.age_min ?? null, age_max: t.age_max ?? null, genders: t.genders ?? null, publisher_platforms: t.publisher_platforms ?? null },
      created_time: s.created_time ?? null, updated_time: s.updated_time ?? null, updated_at: now,
    };
  });
  if (campRows.length) { const { error } = await sb.from('meta_campaigns').upsert(campRows); if (error) throw new Error(error.message); }
  if (setRows.length) { const { error } = await sb.from('meta_adsets').upsert(setRows); if (error) throw new Error(error.message); }
  if (rows.length) {
    const { error } = await sb.from('ads').upsert(rows);
    if (error) throw new Error(error.message);
  }
  // Deleted or archived ads vanish from /ads but keep their daily numbers in /insights; without a parent row the upsert fails on the
  // foreign key and the whole account's sync stops. Keep insights only for ads we know (just upserted, or already in the table).
  const { data: known } = await sb.from('ads').select('id').eq('account_id', accountId);
  const knownIds = new Set<string>([...(known ?? []).map((r) => r.id as string), ...rows.map((r) => r.id)]);
  const ins = await fetchAll<InsightRow>(`${API}/${act}/insights?level=ad&time_increment=1&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}&fields=${FIELDS}&limit=500&access_token=${token}`);
  const orphans = new Set(ins.filter((r) => !knownIds.has(r.ad_id)).map((r) => r.ad_id));
  const insights = ins.filter((r) => (!floor || r.date_start >= floor) && knownIds.has(r.ad_id)).map((r) => {
    let leads = 0;
    for (const t of LEAD_PRIORITY) {
      const hit = r.actions?.find((a) => a.action_type === t);
      if (hit) {
        leads = Number(hit.value) || 0;
        break;
      }
    }
    const actions: Record<string, number> = {};
    for (const a of r.actions ?? []) actions[a.action_type] = Number(a.value) || 0;
    const first = (xs?: Act) => Number(xs?.[0]?.value) || 0;
    // Everything beyond the four core numbers lives in `extra` (migration 0016) so the Ads tables can show any column.
    const extra = {
      reach: Number(r.reach) || 0, link_clicks: Number(r.inline_link_clicks) || 0, unique_clicks: Number(r.unique_clicks) || 0,
      thruplays: first(r.video_thruplay_watched_actions), video_views: first(r.video_play_actions),
      landing_page_views: actions.landing_page_view ?? 0, post_engagement: actions.post_engagement ?? 0,
      conversations: actions['onsite_conversion.messaging_conversation_started_7d'] ?? 0, actions,
    };
    return { ad_id: r.ad_id, account_id: accountId, date: r.date_start, spend: Number(r.spend) || 0, impressions: Number(r.impressions) || 0, clicks: Number(r.clicks) || 0, leads, extra };
  });
  for (let i = 0; i < insights.length; i += 500) {
    const { error } = await sb.from('ad_insights_daily').upsert(insights.slice(i, i + 500), { onConflict: 'ad_id,date' });
    if (error) throw new Error(error.message);
  }
  await sb.from('account_settings').upsert({ account_id: accountId, last_ad_sync: now }, { onConflict: 'account_id' });
  return { campaigns: campRows.length, adsets: setRows.length, ads: rows.length, days: insights.length, orphans: orphans.size };
}
