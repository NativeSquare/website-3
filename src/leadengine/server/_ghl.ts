// The agency's own B2B sub-account in GoHighLevel, kept in step with the built-in Sales CRM (table prospects).
//   Config: platform_settings.ghl_b2b = { location_id, location_name, pipeline_id, pipeline_name, stages, stage_map, … }
//   Token:  account_secrets.ghl_pit on the agency's own account row (service role only, never sent to the browser).
// Two directions:
//   push  (a prospect saved here → contact + opportunity in GHL, same stage)      api/accounts  b2b_push
//   pull  (opportunities in the chosen pipeline → prospects here)                 api/accounts  b2b_pull, and the 3-hourly cron
// Pull rules: a row is matched by GHL opportunity id, then by email / phone. A stage or status changed in GHL after our last sync
// wins (that is the point: move a card in GHL and the CRM follows). Blank fields are filled, never overwritten.
import type { admin } from './_shared.js';

type SB = ReturnType<typeof admin>;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const GHL_API = 'https://services.leadconnectorhq.com';
const VERSION = '2021-07-28';

import type { ProspectStatus } from './_prospects.js';

export type GhlStage = { id: string; name: string };
export type GhlPipeline = { id: string; name: string; stages: GhlStage[] };
export type B2BConfig = {
  location_id?: string;
  location_name?: string;
  pipeline_id?: string;
  pipeline_name?: string;
  stages?: GhlStage[];
  /** GHL stage id → our status. Stages left out keep the row's current status. */
  stage_map?: Record<string, ProspectStatus>;
  connected_at?: string;
  connected_by?: string | null;
  last_pull_at?: string;
  last_pull?: string;
  last_error?: string | null;
};

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

export async function ghl<T = Json>(pit: string, path: string, init: { method?: string; body?: Json } = {}): Promise<T> {
  const r = await fetch(`${GHL_API}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${pit}`, Version: VERSION, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const json = (await r.json().catch(() => ({}))) as Json;
  if (!r.ok) {
    const why = Array.isArray(json.message) ? json.message.join(', ') : json.message ?? json.error ?? `HTTP ${r.status}`;
    throw new Error(`GHL said ${r.status}: ${why}`);
  }
  return json as T;
}

/** The agency's own row (category Agency): where the B2B token and location live. */
export async function agencyAccount(sb: SB): Promise<{ id: string; name: string; ghl: Json } | null> {
  const { data } = await sb.from('accounts').select('id,name,ghl').eq('category', 'Agency').is('archived_at', null).order('created_at').limit(1).maybeSingle();
  return (data as { id: string; name: string; ghl: Json } | null) ?? null;
}
export async function loadConfig(sb: SB): Promise<B2BConfig> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'ghl_b2b').maybeSingle();
  return ((data?.value ?? {}) as B2BConfig) ?? {};
}
export async function saveConfig(sb: SB, patch: Partial<B2BConfig>): Promise<B2BConfig> {
  const cur = await loadConfig(sb);
  const next = { ...cur, ...patch };
  const { error } = await sb.from('platform_settings').upsert({ key: 'ghl_b2b', value: next });
  if (error) throw new Error(error.message);
  return next;
}
/** The private integration token for the agency's sub-account, or null when GHL is not connected. */
export async function loadPit(sb: SB): Promise<{ pit: string; agencyId: string } | null> {
  const agency = await agencyAccount(sb);
  if (!agency) return null;
  const { data } = await sb.from('account_secrets').select('ghl_pit').eq('account_id', agency.id).maybeSingle();
  const pit = str((data as Json | null)?.ghl_pit);
  return pit ? { pit, agencyId: agency.id } : null;
}

export async function verifyLocation(pit: string, locationId: string): Promise<string | null> {
  const j = await ghl<{ location?: { name?: string }; name?: string }>(pit, `/locations/${encodeURIComponent(locationId)}`);
  return j.location?.name ?? j.name ?? null;
}
export async function listPipelines(pit: string, locationId: string): Promise<GhlPipeline[]> {
  const j = await ghl<{ pipelines?: Array<{ id: string; name: string; stages?: GhlStage[] }> }>(pit, `/opportunities/pipelines?locationId=${encodeURIComponent(locationId)}`);
  return (j.pipelines ?? []).map((p) => ({ id: p.id, name: p.name, stages: (p.stages ?? []).map((s) => ({ id: s.id, name: s.name })) }));
}

/** A sensible first stage map from stage names, so the connect sheet starts filled in. */
export function guessStageMap(stages: GhlStage[]): Record<string, ProspectStatus> {
  const out: Record<string, ProspectStatus> = {};
  for (const s of stages) {
    const n = s.name.toLowerCase();
    const pick: ProspectStatus | null =
      /won|closed|signed|client|member|paid/.test(n) ? 'won'
      : /lost|dead|unqualified|not now|declin/.test(n) ? (/not now/.test(n) ? 'not_now' : 'lost')
      : /no.?show/.test(n) ? 'no_show'
      : /pitch|proposal|offer/.test(n) ? 'pitched'
      : /follow/.test(n) ? 'follow_up'
      : /book|call|appoint|demo|consult/.test(n) ? 'call_booked'
      : /contact|conversation|replied|engaged/.test(n) ? 'contacted'
      : /new|lead|enquir|applic|inbound/.test(n) ? 'new'
      : null;
    if (pick) out[s.id] = pick;
  }
  return out;
}

type Opp = {
  id: string; name?: string; monetaryValue?: number; pipelineId?: string; pipelineStageId?: string; status?: string;
  contact?: { id?: string; name?: string; email?: string; phone?: string; companyName?: string };
  contactId?: string; createdAt?: string; updatedAt?: string; lastStatusChangeAt?: string; lastStageChangeAt?: string;
};
async function fetchOpportunities(pit: string, locationId: string, pipelineId: string): Promise<Opp[]> {
  const all: Opp[] = [];
  for (let page = 1; page <= 30; page++) {
    const j = await ghl<{ opportunities?: Opp[]; meta?: { nextPage?: number | null } }>(pit, `/opportunities/search?location_id=${encodeURIComponent(locationId)}&pipeline_id=${encodeURIComponent(pipelineId)}&limit=100&page=${page}`);
    const batch = (j.opportunities ?? []).filter((o) => !o.pipelineId || o.pipelineId === pipelineId);
    all.push(...batch);
    if (!j.meta?.nextPage || !batch.length) break;
  }
  return all;
}

const norm = (s: string | null | undefined) => str(s).toLowerCase();
const digits = (s: string | null | undefined) => str(s).replace(/\D/g, '').replace(/^44/, '0');

/** GHL opportunity → our status. Won / lost come from the opportunity status; everything else from the stage map. */
function statusFor(o: Opp, map: Record<string, ProspectStatus>, current: ProspectStatus | null): ProspectStatus | null {
  const s = (o.status ?? 'open').toLowerCase();
  if (s === 'won') return 'won';
  if (s === 'lost' || s === 'abandoned') return current === 'not_now' ? 'not_now' : 'lost';
  const mapped = o.pipelineStageId ? map[o.pipelineStageId] : undefined;
  if (mapped && !['won', 'lost', 'not_now'].includes(mapped)) return mapped;
  return mapped ?? null;
}

/** GHL → prospects. Returns what happened in one line for the toast / cron log. */
export async function pullProspects(sb: SB): Promise<{ added: number; updated: number; total: number; message: string }> {
  const cfg = await loadConfig(sb);
  const tok = await loadPit(sb);
  if (!tok || !cfg.location_id) throw new Error('GHL is not connected (Settings → Connections)');
  if (!cfg.pipeline_id) throw new Error('Pick the pipeline first (Sales CRM → GHL)');
  const opps = await fetchOpportunities(tok.pit, cfg.location_id, cfg.pipeline_id);
  const { data: rows } = await sb.from('prospects').select('*');
  const existing = (rows ?? []) as Json[];
  const byOpp = new Map(existing.filter((p) => p.ghl_opportunity_id).map((p) => [p.ghl_opportunity_id as string, p]));
  const byEmail = new Map(existing.filter((p) => p.email && !p.ghl_opportunity_id).map((p) => [norm(p.email), p]));
  const byPhone = new Map(existing.filter((p) => p.phone && !p.ghl_opportunity_id).map((p) => [digits(p.phone), p]));
  const map = cfg.stage_map ?? {};
  const now = new Date().toISOString();
  let added = 0, updated = 0;
  for (const o of opps) {
    const c = o.contact ?? {};
    const email = str(c.email) || null, phone = str(c.phone) || null;
    const found = byOpp.get(o.id) ?? (email && byEmail.get(norm(email))) ?? (phone && byPhone.get(digits(phone))) ?? null;
    const contactName = str(c.name) || null;
    const bizName = str(c.companyName) || str(o.name) || contactName || 'Unnamed';
    if (found) {
      const patch: Json = {};
      if (!found.ghl_opportunity_id) patch.ghl_opportunity_id = o.id;
      if (!found.ghl_contact_id && (c.id || o.contactId)) patch.ghl_contact_id = c.id ?? o.contactId;
      if (!found.email && email) patch.email = email;
      if (!found.phone && phone) patch.phone = phone;
      if (!found.contact_name && contactName) patch.contact_name = contactName;
      if (!(Number(found.value_gbp) > 0) && Number(o.monetaryValue) > 0) patch.value_gbp = Number(o.monetaryValue);
      // GHL changed after we last synced (or we never synced this row): its stage / status wins.
      const ghlChanged = !found.ghl_synced_at || [o.updatedAt, o.lastStatusChangeAt, o.lastStageChangeAt].some((t) => t && t > found.ghl_synced_at);
      if (ghlChanged) {
        const st = statusFor(o, map, found.status as ProspectStatus);
        if (st && st !== found.status) {
          patch.status = st;
          if (st === 'won' && !found.won_at) patch.won_at = now;
          if ((st === 'lost' || st === 'not_now') && !found.lost_at) patch.lost_at = now;
        }
      }
      if (o.pipelineStageId && o.pipelineStageId !== found.ghl_stage) patch.ghl_stage = o.pipelineStageId;
      patch.ghl_synced_at = now;
      const { error } = await sb.from('prospects').update(patch).eq('id', found.id);
      if (error) throw new Error(error.message);
      if (patch.status) {
        await sb.from('prospect_notes').insert({ prospect_id: found.id, kind: 'status', body: `${found.status} → ${patch.status} (moved in GHL)` });
        updated++;
      }
    } else {
      const st = statusFor(o, map, null) ?? 'new';
      const row: Json = {
        name: bizName, contact_name: contactName, email, phone, source: 'ghl', status: st,
        value_gbp: Number(o.monetaryValue) > 0 ? Number(o.monetaryValue) : 0,
        won_at: st === 'won' ? o.lastStatusChangeAt ?? now : null, lost_at: st === 'lost' || st === 'not_now' ? o.lastStatusChangeAt ?? now : null,
        ghl_contact_id: c.id ?? o.contactId ?? null, ghl_opportunity_id: o.id, ghl_stage: o.pipelineStageId ?? null, ghl_synced_at: now,
        created_at: o.createdAt ?? now,
      };
      const { data: ins, error } = await sb.from('prospects').insert(row).select('id').single();
      if (error) throw new Error(error.message);
      await sb.from('prospect_notes').insert({ prospect_id: ins.id, kind: 'system', body: `Pulled from GHL (${cfg.pipeline_name ?? 'pipeline'})` });
      added++;
    }
  }
  const message = `GHL: ${opps.length} in ${cfg.pipeline_name ?? 'the pipeline'} · ${added} new · ${updated} moved`;
  await saveConfig(sb, { last_pull_at: now, last_pull: message, last_error: null });
  return { added, updated, total: opps.length, message };
}

/** prospects → GHL: the contact (upsert by email / phone) and the opportunity in the chosen pipeline at the stage that matches our status. */
export async function pushProspect(sb: SB, prospectId: string): Promise<{ contact_id: string | null; opportunity_id: string | null; message: string }> {
  const cfg = await loadConfig(sb);
  const tok = await loadPit(sb);
  if (!tok || !cfg.location_id || !cfg.pipeline_id) return { contact_id: null, opportunity_id: null, message: 'GHL not connected' };
  const { data: p } = await sb.from('prospects').select('*').eq('id', prospectId).maybeSingle();
  if (!p) throw new Error('No such prospect');
  const row = p as Json;
  const [first, ...rest] = str(row.contact_name || row.name).split(/\s+/);
  const contactBody: Json = { locationId: cfg.location_id, firstName: first || row.name, lastName: rest.join(' ') || undefined, companyName: row.name, source: 'Sales CRM' };
  if (row.email) contactBody.email = row.email;
  if (row.phone) contactBody.phone = row.phone;
  let contactId: string | null = row.ghl_contact_id ?? null;
  if (row.email || row.phone || !contactId) {
    const c = await ghl<{ contact?: { id?: string } }>(tok.pit, '/contacts/upsert', { method: 'POST', body: contactBody });
    contactId = c.contact?.id ?? contactId;
  }
  if (!contactId) throw new Error('GHL did not return a contact id');
  const status = row.status as ProspectStatus;
  const ghlStatus = status === 'won' ? 'won' : status === 'lost' || status === 'not_now' ? 'lost' : 'open';
  const map = cfg.stage_map ?? {};
  const stageId = Object.entries(map).find(([, s]) => s === status)?.[0] ?? row.ghl_stage ?? cfg.stages?.[0]?.id ?? null;
  const oppBody: Json = { name: row.name, status: ghlStatus, monetaryValue: Number(row.value_gbp) || 0 };
  if (stageId) oppBody.pipelineStageId = stageId;
  let oppId: string | null = row.ghl_opportunity_id ?? null;
  if (oppId) {
    await ghl(tok.pit, `/opportunities/${encodeURIComponent(oppId)}`, { method: 'PUT', body: oppBody });
  } else {
    const o = await ghl<{ opportunity?: { id?: string } }>(tok.pit, '/opportunities/', { method: 'POST', body: { ...oppBody, pipelineId: cfg.pipeline_id, locationId: cfg.location_id, contactId } });
    oppId = o.opportunity?.id ?? null;
  }
  const { error } = await sb.from('prospects').update({ ghl_contact_id: contactId, ghl_opportunity_id: oppId, ghl_stage: stageId, ghl_synced_at: new Date().toISOString() }).eq('id', prospectId);
  if (error) throw new Error(error.message);
  return { contact_id: contactId, opportunity_id: oppId, message: `Sent to GHL${cfg.pipeline_name ? ` · ${cfg.pipeline_name}` : ''}` };
}
