// The go-live checklist: ONE list, shared by the app (Status tab) and the API (`check`, `check_mark`, `golive`, and the Mac runner
// through them). Sam, 2 Dec 2026: "just checkboxes of things that need to get done… ads live would be the final one". Every row is
// derived from data; the rows that need Meta or a live fetch read the last server check (launch.checks.items); anything the system
// cannot see can be ticked by hand (launch.checks.manual, written by `check_mark`). Pure functions, structural types only, so this
// file compiles under both tsconfigs and never pulls browser code into a Vercel function.
export const MIN_APPROVED_CREATIVES = 3;

/** One server-side check row (api/launch `check`). */
export type CheckItem = { key: string; label: string; ok: boolean | null; detail: string; link?: string | null; at?: string };
/** A checklist row ticked by a person (in the app or from chat via the runner) rather than verified by the system. */
export type ManualTick = { at: string; by?: string | null; note?: string };
/** One row of the go-live checklist: `auto` is what the system can see (true / false / null = cannot tell), `done` folds in a manual tick. */
export type GoLiveItem = { key: GoLiveKey; label: string; done: boolean; auto: boolean | null; manual?: ManualTick; detail: string; link?: string | null; at?: string };

/** The checklist, in the order the work happens. The last key is the finish line. */
export const GO_LIVE_KEYS = ['ad_account', 'page_pixel', 'offer', 'copy', 'landing', 'pixel_on_page', 'handoff', 'routing', 'creatives', 'campaign', 'ads_utm', 'ads_review', 'ads_live'] as const;
export type GoLiveKey = (typeof GO_LIVE_KEYS)[number];

type Launch = {
  meta?: { checked_at?: string; ok?: boolean; account_name?: string; page_name?: string; pixel_name?: string | null } | null;
  landing?: { headline?: string; status?: string; questions?: unknown[]; url?: string } | null;
  copy?: { bodies?: string[]; titles?: string[]; descriptions?: string[]; updated_at?: string } | null;
  offer?: { name?: string; headline?: string; price?: string } | null;
  crm?: { tested_at?: string } | null;
  campaign?: { campaign_id?: string; name?: string; status?: string; live_at?: string; ads?: Record<string, string>; link?: string } | null;
  checks?: { at?: string; by?: string | null; items?: CheckItem[]; manual?: Record<string, ManualTick> } | null;
};
export type ChecksInput = {
  account: { slug: string; meta?: { ad_account_id?: string; page_id?: string; pixel_id?: string } | null; launch?: Launch | null; whatsapp_number?: string | null; contact_phone?: string | null; ghl?: { location_id?: string | null; location_name?: string | null } | null };
  campaign?: { id: string; slug: string; is_primary: boolean; addons?: string[] | null; scheduling_url?: string | null; launch?: Launch | null } | null;
  creatives: { campaign_id?: string | null; status: string; client_status?: string | null }[];
  ads: { id: string; status: string }[];
  origin: string;
};

const short = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const strip = (u: string) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');

export function goLiveChecks(i: ChecksInput): GoLiveItem[] {
  const a = i.account;
  const camp = i.campaign ?? null;
  const L: Launch = { ...(a.launch ?? {}), ...(camp?.launch ?? {}) };
  const M = a.meta ?? {};
  const C = L.campaign;
  const base = `/clients/${a.slug}`;
  // The page the ads point at: a bespoke page saved as landing.url (e.g. a client's own funnel), else the app's /go/ page.
  const goUrl = camp && !camp.is_primary ? `${i.origin}/go/${a.slug}/${camp.slug}` : `${i.origin}/go/${a.slug}`;
  const pageUrl = L.landing?.url || goUrl;
  const mine = camp ? i.creatives.filter((c) => c.campaign_id === camp.id || (!c.campaign_id && camp.is_primary)) : i.creatives;
  const approved = mine.filter((c) => c.status === 'approved' || c.status === 'published');
  const adIds = Object.values(C?.ads ?? {});
  const liveAds = i.ads.filter((x) => adIds.includes(x.id) && x.status === 'active');
  const isLive = C?.status === 'ACTIVE';
  const addons = camp?.addons ?? [];
  const wa = a.whatsapp_number || a.contact_phone || '';
  const checks = L.checks ?? {};
  const srv = new Map<string, CheckItem>((checks.items ?? []).map((x) => [x.key, x]));
  const at = checks.at;
  const manual = checks.manual ?? {};
  const bodies = L.copy?.bodies?.length ?? 0;
  const offer = L.offer?.headline || L.offer?.name || '';

  const rows: Omit<GoLiveItem, 'done' | 'manual'>[] = [];
  const row = (key: GoLiveKey, label: string, auto: boolean | null, detail: string, link?: string | null, from?: CheckItem) => rows.push({ key, label, auto, detail, link: link ?? null, at: from ? at : undefined });

  // 1. Ad account: saved here, and Meta says it is active (last check).
  const sMeta = srv.get('meta_account');
  row('ad_account', 'Ad account connected',
    !M.ad_account_id ? false : sMeta ? sMeta.ok : (L.meta?.checked_at && L.meta?.ok !== false ? true : null),
    !M.ad_account_id ? 'No ad account saved' : sMeta ? sMeta.detail : L.meta?.checked_at ? `${M.ad_account_id}${L.meta?.account_name ? ` · ${L.meta.account_name}` : ''} · verified ${short(L.meta.checked_at)}` : `${M.ad_account_id} saved · press Check now to confirm with Meta`,
    null, sMeta);
  // 2. Page + pixel ids
  row('page_pixel', 'Facebook page and pixel connected', !!M.page_id && !!M.pixel_id,
    M.page_id && M.pixel_id ? `Page ${L.meta?.page_name ?? M.page_id} · pixel ${L.meta?.pixel_name ?? M.pixel_id}` : !M.page_id && !M.pixel_id ? 'No page or pixel id saved' : !M.page_id ? 'Pixel saved, no page id' : 'Page saved, no pixel id',
    null);
  // 3. Offer
  row('offer', 'Offer agreed', !!offer, offer ? `"${offer.slice(0, 80)}"${L.offer?.price ? ` · ${L.offer.price}` : ''}` : 'No offer saved yet', `${base}/campaign`);
  // 4. Ad copy
  row('copy', 'Ad copy written', bodies > 0, bodies ? `${bodies} primary text${bodies === 1 ? '' : 's'} · ${L.copy?.titles?.length ?? 0} headlines` : 'No ad copy saved yet', `${base}/campaign`);
  // 5. Landing page live (local status; the last check adds whether it actually loads clean)
  const sPage = srv.get('page_loads');
  const landingLive = L.landing?.status === 'live';
  row('landing', 'Landing page live',
    !L.landing?.headline ? false : sPage ? sPage.ok : landingLive,
    !L.landing?.headline ? 'No page yet' : sPage ? sPage.detail : landingLive ? `Live · ${strip(pageUrl)} · press Check now to confirm it loads` : `Draft · ${strip(pageUrl)} · not set live yet`,
    pageUrl, sPage);
  // 6. Pixel firing on the page
  const sPix = srv.get('pixel_fired');
  row('pixel_on_page', 'Pixel firing on the page', !M.pixel_id ? false : sPix ? sPix.ok : null,
    !M.pixel_id ? 'No pixel id, the page cannot fire events' : sPix ? sPix.detail : 'PageView on load, Lead on submit · press Check now to confirm with Meta',
    pageUrl, sPix);
  // 7. Hand-off
  row('handoff', addons.includes('scheduling') ? 'Hand-off set: booking link and WhatsApp' : 'Hand-off set: WhatsApp',
    addons.includes('scheduling') ? !!camp?.scheduling_url && (!addons.includes('whatsapp') || !!wa) : !!wa,
    [addons.includes('scheduling') ? (camp?.scheduling_url ? `Booking → ${strip(camp.scheduling_url)}` : 'Scheduling on, no booking link') : null, wa ? `WhatsApp ${wa}` : 'No WhatsApp number on file'].filter(Boolean).join(' · '),
    `${base}/settings`);
  // 8. Lead routing
  row('routing', 'Lead routing tested', !!L.crm?.tested_at,
    L.crm?.tested_at ? `Test lead landed ${short(L.crm.tested_at)}${a.ghl?.location_id ? ` · GHL ${a.ghl.location_name ?? a.ghl.location_id}` : ''}` : 'No test lead sent yet',
    null);
  // 9. Creatives
  row('creatives', `Creatives approved (${MIN_APPROVED_CREATIVES} needed)`, approved.length >= MIN_APPROVED_CREATIVES,
    `${approved.length} approved · ${approved.filter((c) => c.client_status === 'approved').length} client-approved · ${mine.length} made`,
    `${base}/campaign`);
  // 10. Campaign built in Ads Manager (paused is fine here; live is the last row)
  const sCamp = srv.get('campaign_meta');
  row('campaign', 'Campaign built in Ads Manager', !C?.campaign_id ? false : sCamp && sCamp.ok === false ? false : true,
    !C?.campaign_id ? 'Not published yet' : sCamp ? sCamp.detail : `${C.name ?? 'Campaign'} · ${adIds.length} ad${adIds.length === 1 ? '' : 's'} · ${isLive ? 'live' : 'paused'}`,
    C?.link ?? `${base}/campaign`, sCamp);
  // 11 + 12. Every ad carries UTMs and the right link; Meta has approved them (server only)
  const sUtm = srv.get('ads_utm');
  row('ads_utm', 'UTMs and link on every ad', !C?.campaign_id ? false : sUtm ? sUtm.ok : null,
    !C?.campaign_id ? 'No ads built yet' : sUtm ? sUtm.detail : 'Press Check now to read every ad from Meta', C?.link ?? null, sUtm);
  const sRev = srv.get('ads_review');
  row('ads_review', 'Ads approved by Meta', !C?.campaign_id ? false : sRev ? sRev.ok : null,
    !C?.campaign_id ? 'No ads built yet' : sRev ? sRev.detail : 'Press Check now to read the review status from Meta', C?.link ?? null, sRev);
  // 13. Ads live: the finish line
  row('ads_live', 'Ads live', !C?.campaign_id ? false : sCamp && sCamp.ok === false ? false : isLive,
    !C?.campaign_id ? 'Nothing to switch on yet' : isLive ? `Live since ${short(C.live_at)} · ${liveAds.length} of ${adIds.length} ads active in the last sync` : sCamp && sCamp.ok === false ? sCamp.detail : 'Built, not switched on',
    C?.link ?? null);

  return rows.map((r) => {
    const m = manual[r.key];
    return { ...r, manual: m, done: r.auto === true || !!m };
  });
}

export const goLiveSummary = (items: GoLiveItem[]) => {
  const done = items.filter((x) => x.done).length;
  return { done, total: items.length, next: items.find((x) => !x.done) ?? null, unchecked: items.filter((x) => !x.done && x.auto === null).length };
};
