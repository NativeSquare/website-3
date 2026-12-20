import { origine } from '../lib/base';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { launchApi, patchCampaign, templateApi, toast, useStore } from '../lib/store';
import { CREATIVE_STATUS, addonLabel, type Account, type Campaign, type CampaignAddon, type Creative } from '../lib/types';
import { fmtDay, gbp, relTime, waLink } from '../lib/format';
import { Card, Icon, Label, Pill, btn, input, Switch } from './ui';
import { Mark } from './ClientsPage';

/** Launch: everything between "client onboarded" and "ads live", on one page, in order (Sam, 18 Nov 2026: a new client's
 *  ads live in under an hour). The heavy stages (pull assets, transcribe, statics, video edits, push to Drive) run on the Mac
 *  through the chat-side runner (launch/); this page connects, reviews, approves and publishes. */
export default function LaunchPage({ onNav }: { onNav: (to: string) => void }) {
  const { account, creatives, leads } = useStore();
  if (!account) return null;
  const a = account;
  const L = a.launch ?? {};
  const statics = creatives.filter((c) => c.kind === 'static' && c.status !== 'rejected');
  const videos = creatives.filter((c) => c.kind === 'video' && c.status !== 'rejected');
  const approved = creatives.filter((c) => c.status === 'approved' || c.status === 'published');
  const published = Object.keys(L.campaign?.ads ?? {}).length;
  const landingLeads = leads.filter((l) => ((l.meta as { page?: string } | undefined)?.page ?? '').includes('/go/')).length;
  const stages: { key: string; label: string; ok: boolean; sub?: string }[] = [
    { key: 'meta', label: 'Ad account', ok: !!a.meta?.ad_account_id && !!a.meta?.page_id, sub: a.meta?.ad_account_id ? `${L.meta?.account_name ?? a.meta.ad_account_id}${a.meta.page_id ? '' : ' · page missing'}` : 'Not connected' },
    { key: 'drive', label: 'Drive linked', ok: !!a.drive?.raw, sub: a.drive?.raw ? 'Client folders ready' : 'No folder yet' },
    { key: 'scan', label: 'Content scanned', ok: !!L.scan?.at && (L.scan.images ?? 0) + (L.scan.videos ?? 0) > 0, sub: L.scan?.at ? `${L.scan.images ?? 0} photos · ${L.scan.videos ?? 0} videos${L.scan.transcripts ? ` · ${Object.keys(L.scan.transcripts).length} transcribed` : ''}` : 'Not scanned' },
    { key: 'copy', label: 'Ad copy', ok: !!L.copy?.bodies?.length, sub: L.copy?.bodies?.length ? `${L.copy.bodies.length} bodies · ${L.copy.titles.length} headlines` : 'Not written' },
    { key: 'statics', label: 'Statics', ok: statics.length > 0, sub: statics.length ? `${statics.length} made` : 'None yet' },
    { key: 'videos', label: 'Videos', ok: videos.length > 0, sub: videos.length ? `${videos.length} edited` : 'None yet' },
    { key: 'approved', label: 'Approved', ok: approved.length > 0, sub: approved.length ? `${approved.length} in 06 Approved` : 'Nothing approved' },
    { key: 'landing', label: 'Landing page', ok: L.landing?.status === 'live', sub: L.landing?.status === 'live' ? 'Live' : L.landing?.headline ? 'Draft' : 'Not built' },
    { key: 'crm', label: 'CRM wired', ok: !!L.crm?.tested_at || landingLeads > 0, sub: L.crm?.tested_at ? `Tested ${relTime(L.crm.tested_at)}` : 'Send a test lead' },
    { key: 'publish', label: 'In Ads Manager', ok: published > 0, sub: published ? `${published} ads, ${L.campaign?.status === 'ACTIVE' ? 'live' : 'paused'}` : 'Not published' },
    { key: 'live', label: 'Live', ok: L.campaign?.status === 'ACTIVE', sub: L.campaign?.live_at ? `Since ${fmtDay(L.campaign.live_at)}` : 'Waiting on you' },
  ];
  const ready = stages.filter((s) => s.ok).length;
  const jump = (key: string) => document.getElementById(`launch-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="space-y-4">
      <div className="-mx-4 border-b border-stone-200 bg-white px-4 py-4 md:mx-0 md:rounded-2xl md:border md:shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Mark account={a} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-stone-900">Launch · {a.name}</h1>
              <Pill cls={ready === stages.length ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-orange-50 text-orange-800 ring-orange-200'}>
                {ready} of {stages.length} ready
              </Pill>
            </div>
            <p className="truncate text-sm text-stone-500">{[a.trade, a.profile?.town ?? a.area].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => onNav(`/clients/${a.slug}`)} className={`${btn.secondary} h-9`}>
              Manage
            </button>
            {L.campaign?.link && (
              <a href={L.campaign.link} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}>
                <Icon name="external" className="h-4 w-4" /> Ads Manager
              </a>
            )}
            <GoLive a={a} published={published} />
          </div>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round((100 * ready) / stages.length)}%` }} />
        </div>
        <ol className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-11">
          {stages.map((s, i) => (
            <li key={s.key}>
              <button onClick={() => jump(s.key)} className={`flex w-full items-start gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50 ${s.ok ? '' : 'opacity-80'}`} title={s.sub}>
                <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${s.ok ? 'bg-emerald-500 text-white' : 'bg-stone-200 text-stone-600'}`}>{s.ok ? <Icon name="check" className="h-2.5 w-2.5" /> : i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-stone-800">{s.label}</span>
                  <span className="block truncate text-[11px] text-stone-500">{s.sub}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <MetaCard a={a} />
          <ContentCard a={a} />
          <CopyCard a={a} />
        </div>
        <div className="space-y-4">
          <LandingCard a={a} />
          <CrmCard a={a} onNav={onNav} landingLeads={landingLeads} />
          <PublishCard a={a} approved={approved} />
        </div>
      </div>
      <CreativesCard a={a} creatives={creatives} />
    </div>
  );
}

export function Head({ id, n, title, ok, right }: { id: string; n: number; title: string; ok: boolean; right?: ReactNode }) {
  return (
    <div id={`launch-${id}`} className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5 scroll-mt-20">
      <div className="flex items-center gap-2">
        <span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? 'bg-emerald-500 text-white' : 'bg-white ring-1 ring-inset ring-stone-300'}`} data-n={n}>{ok ? <Icon name="check" className="h-3 w-3" /> : null}</span>
        <Label>{title}</Label>
      </div>
      {right}
    </div>
  );
}
const Hint = ({ children }: { children: ReactNode }) => <p className="text-[11px] leading-relaxed text-stone-400">{children}</p>;
const Code = ({ children }: { children: ReactNode }) => <code className="rounded bg-stone-100 px-1 py-0.5 font-mono text-[11px] text-stone-700">{children}</code>;

// 1 ── Ad account ──────────────────────────────────────────────────────────────────────────────
export function MetaCard({ a }: { a: Account }) {
  const [act, setAct] = useState(a.meta?.ad_account_id ?? '');
  const [page, setPage] = useState(a.meta?.page_id ?? '');
  const [pixel, setPixel] = useState(a.meta?.pixel_id ?? '');
  const [busy, setBusy] = useState(false);
  const chk = a.launch?.meta;
  useEffect(() => { setAct(a.meta?.ad_account_id ?? ''); setPage(a.meta?.page_id ?? ''); setPixel(a.meta?.pixel_id ?? ''); }, [a.id, a.meta?.ad_account_id, a.meta?.page_id, a.meta?.pixel_id]);
  const go = async () => {
    setBusy(true);
    await launchApi({ action: 'meta_connect', accountId: a.id, ad_account_id: act, page_id: page, pixel_id: pixel });
    setBusy(false);
  };
  const ok = !!a.meta?.ad_account_id && !!a.meta?.page_id;
  return (
    <Card>
      <Head id="meta" n={1} title="Ad account" ok={ok} right={chk?.checked_at ? <span className="text-[11px] text-stone-400">checked {relTime(chk.checked_at)}</span> : null} />
      <div className="space-y-2 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={input} value={act} onChange={(e) => setAct(e.target.value)} placeholder="Ad account · act_123…" />
          <input className={input} value={page} onChange={(e) => setPage(e.target.value)} placeholder="Facebook page id" />
          {chk?.pixels?.length ? (
            <select className={`${input} h-auto`} value={pixel} onChange={(e) => setPixel(e.target.value)}>
              <option value="">Pixel (auto)</option>
              {chk.pixels.map((p) => <option key={p.id} value={p.id}>{p.name || p.id}</option>)}
            </select>
          ) : (
            <input className={input} value={pixel} onChange={(e) => setPixel(e.target.value)} placeholder="Pixel id (optional)" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void go()} disabled={busy || !act.trim()} className={`${btn.dark} shrink-0 whitespace-nowrap`}>{busy ? 'Checking with Meta…' : ok ? 'Re-check' : 'Check and connect'}</button>
          {chk?.account_name && <span className="text-xs text-stone-600">{chk.account_name} · {chk.currency}{chk.page_name ? ` · ${chk.page_name}` : ''}{chk.pixel_name ? ` · pixel ${chk.pixel_name}` : ''}</span>}
        </div>
        {chk?.warnings?.map((w) => <p key={w} className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{w}</p>)}
        <Hint>The client grants partner access from the set-up guide; we never ask them to log in. The page id is on their Facebook page under About, Page transparency.</Hint>
      </div>
    </Card>
  );
}

// 2 + 3 ── Drive and content ────────────────────────────────────────────────────────────────────
export function ContentCard({ a }: { a: Account }) {
  const [busy, setBusy] = useState(false);
  const scan = a.launch?.scan;
  const d = a.drive ?? {};
  const link = (id?: string) => (id ? `https://drive.google.com/drive/folders/${id}` : undefined);
  const scanNow = async () => { setBusy(true); await launchApi({ action: 'assets', accountId: a.id }); setBusy(false); };
  const tx = scan?.transcripts ? Object.entries(scan.transcripts) : [];
  return (
    <Card>
      <Head id="drive" n={2} title="Drive and content" ok={!!d.raw && !!scan?.at} right={<button onClick={() => void scanNow()} disabled={busy || !d.raw} className={btn.ghost}><Icon name="refresh" className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Scan Drive</button>} />
      <div id="launch-scan" className="space-y-3 p-4 scroll-mt-20">
        {!d.raw ? (
          <p className="text-sm text-stone-600">No Drive folder yet. Rebuild it from Manage, Setup.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {[['Raw assets', d.raw], ['Brand', d.brand], ['Scripts and copy', d.scripts], ['Creative output', d.output], ['Approved', d.approved]].map(([label, id]) => (
                <a key={label} href={link(id as string)} target="_blank" rel="noreferrer" className={`${btn.secondary} h-7 px-2 text-xs`}><Icon name="folder" className="h-3.5 w-3.5" /> {label} ↗</a>
              ))}
            </div>
            {scan?.at ? (
              <div className="grid grid-cols-4 gap-px overflow-hidden rounded-xl bg-stone-200 ring-1 ring-stone-200 text-center">
                {[['Photos', scan.images ?? 0], ['Videos', scan.videos ?? 0], ['Docs', scan.docs ?? 0], ['Transcribed', tx.length]].map(([k, v]) => (
                  <div key={String(k)} className="bg-white px-2 py-2"><p className="text-lg font-bold tabular-nums">{v}</p><p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">{k}</p></div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-stone-600">Not scanned yet.</p>
            )}
            {scan?.notes && <p className="whitespace-pre-wrap rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-700">{scan.notes}</p>}
            {tx.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer font-semibold text-stone-600">Transcripts ({tx.length})</summary>
                <ul className="mt-1 space-y-1">{tx.map(([f, t]) => <li key={f}><span className="font-semibold text-stone-700">{f}</span> <span className="text-stone-500">{t.slice(0, 240)}{t.length > 240 ? '…' : ''}</span></li>)}</ul>
              </details>
            )}
          </>
        )}
        <Hint>Photos and videos go in 02 Raw assets (the client has edit access). Scan Drive reads them, and also lists any finished ad that lands in 05 Creative output. Ask Claude in chat for creatives ("design ads for {a.name}, 3 videos 5 images") and they appear under Creatives. Transcribing happens on the Mac: <Code>launch.py {a.slug} pull transcribe</Code>.</Hint>
      </div>
    </Card>
  );
}

// 4 ── Ad copy ─────────────────────────────────────────────────────────────────────────────────
export function CopyCard({ a, campaign }: { a: Account; campaign?: Campaign }) {
  const c = (campaign?.launch ?? a.launch)?.copy;
  const [bodies, setBodies] = useState<string[]>(c?.bodies?.length ? c.bodies : ['', '', '']);
  const [titles, setTitles] = useState<string[]>(c?.titles?.length ? c.titles : ['', '', '']);
  const [desc, setDesc] = useState<string>(c?.descriptions?.[0] ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (c) { setBodies(c.bodies.length ? c.bodies : ['', '', '']); setTitles(c.titles.length ? c.titles : ['', '', '']); setDesc(c.descriptions?.[0] ?? ''); } }, [a.id, campaign?.id, c?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => { setBusy(true); await launchApi({ action: 'copy', accountId: a.id, ...(campaign ? { campaignId: campaign.id } : {}), copy: { bodies, titles, descriptions: desc ? [desc] : [] } }); setBusy(false); };
  const upd = (arr: string[], i: number, v: string, set: (x: string[]) => void) => set(arr.map((x, j) => (j === i ? v : x)));
  return (
    <Card>
      <Head id="copy" n={4} title="Ad copy" ok={!!c?.bodies?.length} right={c?.updated_at ? <span className="text-[11px] text-stone-400">saved {relTime(c.updated_at)}</span> : null} />
      <div className="space-y-3 p-4">
        <Hint>One copy set for every ad, dynamic: Meta mixes the bodies and headlines. Hook first, what it is, ✅ what they get, reason why, one CTA. Emoji per paragraph, no em dashes, no claims we can't back up.</Hint>
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Primary text (up to 3)</p>
          {bodies.map((b, i) => <textarea key={i} className={`${input} min-h-[96px]`} value={b} onChange={(e) => upd(bodies, i, e.target.value, setBodies)} placeholder={`Body ${i + 1}`} />)}
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {titles.map((t, i) => <input key={i} className={input} value={t} onChange={(e) => upd(titles, i, e.target.value, setTitles)} placeholder={`Headline ${i + 1}`} maxLength={60} />)}
        </div>
        <input className={input} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description (optional, one line)" maxLength={120} />
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void save()} disabled={busy} className={`${btn.dark} shrink-0 whitespace-nowrap`}>{busy ? 'Saving…' : 'Save copy'}</button>
          <GenerateButton a={a} what="ads" label={c?.bodies?.length ? 'Rewrite with Claude' : 'Write with Claude'} campaignId={campaign?.id} />
          <Hint>Written from the onboarding answers, the offer and anything in their videos. Edit any line; Publish uses what is saved.</Hint>
        </div>
      </div>
    </Card>
  );
}

// 5 + 6 + 7 ── Creatives ──────────────────────────────────────────────────────────────────────
export function CreativesCard({ a, creatives }: { a: Account; creatives: Creative[] }) {
  const [filter, setFilter] = useState<'all' | 'draft' | 'approved' | 'rejected'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(() => creatives.filter((c) => filter === 'all' ? c.status !== 'rejected' : filter === 'approved' ? c.status === 'approved' || c.status === 'published' : c.status === filter), [creatives, filter]);
  const set = async (c: Creative, status: 'draft' | 'approved' | 'rejected') => { setBusy(c.id); await launchApi({ action: 'creative', id: c.id, status }); setBusy(null); };
  const approveAll = async () => {
    const todo = creatives.filter((c) => c.status === 'draft');
    if (!todo.length || !window.confirm(`Approve all ${todo.length} drafts?`)) return;
    setBusy('all');
    for (const c of todo) await launchApi({ action: 'creative', id: c.id, status: 'approved' }, { quiet: true });
    toast(`${todo.length} approved`);
    setBusy(null);
  };
  const counts = { draft: creatives.filter((c) => c.status === 'draft').length, approved: creatives.filter((c) => c.status === 'approved' || c.status === 'published').length, rejected: creatives.filter((c) => c.status === 'rejected').length };
  const statics = rows.filter((c) => c.kind === 'static'), videos = rows.filter((c) => c.kind === 'video');
  return (
    <Card>
      <Head id="statics" n={5} title={`Creatives · ${creatives.length}`} ok={counts.approved > 0} right={
        <div className="flex items-center gap-1">
          {(['all', 'draft', 'approved', 'rejected'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${filter === f ? 'bg-ink text-white' : 'text-stone-500 hover:bg-stone-100'}`}>
              {f === 'all' ? 'All' : f === 'draft' ? `Drafts ${counts.draft}` : f === 'approved' ? `Approved ${counts.approved}` : `Rejected ${counts.rejected}`}
            </button>
          ))}
          {counts.draft > 1 && <button onClick={() => void approveAll()} disabled={busy === 'all'} className={`${btn.ghost} ml-2`}>Approve all drafts</button>}
        </div>
      } />
      <div id="launch-videos" className="p-4 scroll-mt-20">
        <div id="launch-approved" className="scroll-mt-20" />
        {!creatives.length ? (
          <p className="text-sm text-stone-600">Nothing made yet. The Mac runner puts statics and video edits here as it makes them (Drive 05 Creative output).</p>
        ) : (
          <div className="space-y-4">
            {([['Statics', statics], ['Videos', videos]] as [string, Creative[]][]).map(([label, list]) => list.length ? (
              <div key={String(label)}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{label} · {list.length}</p>
                <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl bg-white ring-1 ring-stone-200">
                  {list.map((c) => <CreativeRow key={c.id} c={c} busy={busy === c.id || busy === 'all'} onSet={(s) => void set(c, s)} />)}
                </ul>
              </div>
            ) : null)}
          </div>
        )}
        <Hint>Approve moves the file from 05 Creative output to 06 Approved in Drive, and Publish builds one ad per approved file. Reject keeps it out. {a.drive?.approved && <a className="underline" href={`https://drive.google.com/drive/folders/${a.drive.approved}`} target="_blank" rel="noreferrer">Open 06 Approved ↗</a>}</Hint>
      </div>
    </Card>
  );
}
/** One creative as a compact row: small thumb, name + what it is, approval switch. Rejected rows fade; published rows just show the pill. */
export function CreativeRow({ c, busy, onSet, onResend, onTemplate, builtFrom }: { c: Creative; busy: boolean; onSet: (s: 'draft' | 'approved' | 'rejected') => void; onResend?: () => void; onTemplate?: () => void; builtFrom?: string | null }) {
  const st = CREATIVE_STATUS[c.status];
  const url = c.drive_file_id ? `https://drive.google.com/file/d/${c.drive_file_id}/view` : undefined;
  const approved = c.status === 'approved' || c.status === 'published';
  const desc = [
    c.meta?.cards?.length ? `Carousel · ${c.meta.cards.length} cards` : c.kind === 'video' ? 'Video' : 'Image',
    c.meta?.cards?.length ? null : c.format ?? (c.width && c.height ? `${c.width}×${c.height}` : null),
    c.duration_s ? `${Math.round(c.duration_s)}s` : null,
    c.headline && c.headline !== c.name ? c.name : null,
    c.meta?.ad_name ?? (c.meta?.ad_id ? `ad ${c.meta.ad_id}` : null),
    builtFrom ? `from template: ${builtFrom}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <li className={`flex items-center gap-3 px-3 py-2 ${c.status === 'rejected' ? 'opacity-60' : ''}`}>
      <a href={url} target="_blank" rel="noreferrer" className="block h-12 w-10 shrink-0 overflow-hidden rounded-md bg-stone-100 ring-1 ring-stone-200" title="Open in Drive">
        {c.thumb ? <img src={c.thumb} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-stone-300"><Icon name={c.kind === 'video' ? 'megaphone' : 'file'} className="h-4 w-4" /></div>}
      </a>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-stone-900" title={c.name}>{c.headline || c.name}</p>
        <p className="truncate text-[11px] text-stone-400">{desc}</p>
        <ClientAnswer c={c} onResend={onResend} busy={busy} />
      </div>
      {c.status === 'published' ? (
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${st.pill}`}>{st.label}</span>
      ) : c.status === 'rejected' ? (
        <div className="flex shrink-0 items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${st.pill}`}>{st.label}</span>
          <button disabled={busy} onClick={() => onSet('draft')} className={btn.ghost}>Restore</button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <span className={`hidden text-[11px] font-semibold sm:inline ${approved ? 'text-emerald-700' : 'text-stone-400'}`}>{approved ? 'Approved' : 'Approve'}</span>
          <Switch on={approved} disabled={busy} onChange={(v) => onSet(v ? 'approved' : 'draft')} label={approved ? 'Approved. Switch off to undo' : 'Approve'} />
          {onTemplate && !builtFrom && <button disabled={busy} onClick={onTemplate} className="rounded-md p-1 text-stone-300 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-40" title="Save as template: keep this style in the Library for the next client"><Icon name="pin" className="h-4 w-4" /></button>}
          <button disabled={busy} onClick={() => onSet('rejected')} className="rounded-md p-1 text-stone-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40" title="Reject"><Icon name="x" className="h-4 w-4" /></button>
        </div>
      )}
    </li>
  );
}

/** One line under the name: what the client said on their review link. */
function ClientAnswer({ c, onResend, busy }: { c: Creative; onResend?: () => void; busy: boolean }) {
  if (c.status !== 'approved' && c.status !== 'published') return null;
  const by = c.client_reviewed_by ? ` by ${c.client_reviewed_by}` : '';
  const when = c.client_reviewed_at ? ` · ${relTime(c.client_reviewed_at)}` : '';
  if (c.client_status === 'approved') return <p className="truncate text-[11px] font-medium text-emerald-700">Client approved{by}{when}</p>;
  if (c.client_status === 'changes') return (
    <p className="flex items-start gap-1 text-[11px] text-red-700" title={c.client_feedback ?? ''}>
      <span className="min-w-0 flex-1 truncate"><span className="font-semibold">Client wants changes{by}{when}:</span> {c.client_feedback}</span>
      {onResend && c.status === 'approved' && <button disabled={busy} onClick={onResend} className="shrink-0 font-semibold underline hover:text-red-900 disabled:opacity-40" title="Fixed it? Ask the client again">Send again</button>}
    </p>
  );
  if (c.status === 'published') return null;
  return <p className="truncate text-[11px] text-violet-700">{c.sent_to_client_at ? `On the client's review link ${relTime(c.sent_to_client_at)} · no answer yet` : 'Not sent to the client yet'}</p>;
}

/** Copy / WhatsApp the client's review link (/review/<token>): the page where they approve each ad or ask for changes. */
export function ClientReviewLink({ a, waiting }: { a: Account; waiting: number }) {
  if (!a.review_token) return null;
  const link = `${origine()}/review/${a.review_token}`;
  const first = (a.contact_name ?? '').split(' ')[0];
  const msg = `Hi${first ? ` ${first}` : ''}, your ads are ready to look at. Tap each one and either approve it or tell us what to change: ${link}`;
  const wa = waLink(a.contact_phone, msg);
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast(`Client link copied${first ? ` · send it to ${first}` : ''}`); } catch { window.prompt('Copy the client link', link); }
  };
  return (
    <span className="inline-flex items-center gap-0.5">
      <button onClick={() => void copy()} className={`${btn.ghost} ${waiting ? 'text-violet-700' : ''}`} title={link}><Icon name="link" className="h-3.5 w-3.5" /> Client link{waiting ? ` · ${waiting} waiting` : ''}</button>
      {wa && <a href={wa} target="_blank" rel="noreferrer" className={btn.ghost} title="Send the link on WhatsApp">WhatsApp ↗</a>}
      <a href={link} target="_blank" rel="noreferrer" className={btn.ghost} title="Open the page the client sees"><Icon name="external" className="h-3.5 w-3.5" /></a>
    </span>
  );
}

// ── Generate with Claude ───────────────────────────────────────────────────────────────────────
export function GenerateButton({ a, what, label, campaignId }: { a: Account; what: 'all' | 'ads' | 'landing'; label?: string; campaignId?: string }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    await launchApi({ action: 'generate', accountId: a.id, what, ...(campaignId ? { campaignId } : {}) });
    setBusy(false);
  };
  return (
    <button onClick={() => void go()} disabled={busy} className={`${btn.primary} shrink-0 whitespace-nowrap`} title="Claude writes it from the onboarding answers, the offer and their videos">
      <Icon name="spark" className={`h-4 w-4 ${busy ? 'animate-pulse' : ''}`} /> {busy ? 'Writing…' : label ?? 'Write with Claude'}
    </button>
  );
}

// ── The offer we run ───────────────────────────────────────────────────────────────────────────
export function OfferCard({ a, campaign }: { a: Account; campaign?: Campaign }) {
  const L = campaign?.launch ?? a.launch ?? {};
  const o = L.offer;
  const p = a.profile ?? {};
  const def = { name: o?.name ?? '', headline: o?.headline ?? '', price: o?.price ?? p.price_anchor ?? '', guarantee: o?.guarantee ?? '', includes: (o?.includes ?? []).join('\n'), audience: o?.audience ?? p.target ?? '', proof: o?.proof ?? p.proof ?? '', cta: o?.cta ?? '', tone: o?.tone ?? '', notes: o?.notes ?? '' };
  const [f, setF] = useState(def);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(def); }, [a.id, campaign?.id, o?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof def) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async () => { setBusy(true); await launchApi({ action: 'offer', accountId: a.id, ...(campaign ? { campaignId: campaign.id } : {}), offer: { ...f, includes: f.includes.split('\n').map((x) => x.trim()).filter(Boolean) } }); setBusy(false); };
  return (
    <Card>
      <Head id="offer" n={0} title="The offer we run" ok={!!o?.headline || !!o?.name} right={o?.updated_at ? <span className="text-[11px] text-stone-400">saved {relTime(o.updated_at)}</span> : null} />
      <div className="space-y-2 p-4">
        <Hint>What the ads and the page sell. Change it here and press Write with Claude: page copy, quiz and ad copy follow. From onboarding they asked for: <b>{p.offer || '—'}</b>{p.price_anchor ? ` · ${p.price_anchor}` : ''}.</Hint>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={input} value={f.name} onChange={set('name')} placeholder="Offer name · e.g. Spring gutter clean" />
          <input className={input} value={f.headline} onChange={set('headline')} placeholder="One-line offer · e.g. Free consultation, or Two rooms painted for £450" />
          <input className={input} value={f.price} onChange={set('price')} placeholder="Price or anchor · £59 a side, £118 both" />
          <input className={input} value={f.guarantee} onChange={set('guarantee')} placeholder="Guarantee / risk reversal · if it overflows within 3 months we come back free" />
          <input className={input} value={f.audience} onChange={set('audience')} placeholder="Who it is for · homeowners 35 to 65 within 20 miles" />
          <input className={input} value={f.proof} onChange={set('proof')} placeholder="Proof we may use · 4.9★ from 86 Google reviews" />
          <input className={input} value={f.cta} onChange={set('cta')} placeholder="Button · Check my price" />
          <input className={input} value={f.tone} onChange={set('tone')} placeholder="Tone · owner-run, friendly, plain" />
        </div>
        <textarea className={`${input} min-h-[64px]`} value={f.includes} onChange={set('includes')} placeholder={'What is included, one per line\nGutters cleared and flushed\nPhotos before and after'} />
        <textarea className={`${input} min-h-[64px]`} value={f.notes} onChange={set('notes')} placeholder="Anything else Claude should know: seasonal angle, areas to name, things to avoid" />
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void save()} disabled={busy} className={`${btn.dark} shrink-0 whitespace-nowrap`}>{busy ? 'Saving…' : 'Save offer'}</button>
          <GenerateButton a={a} what="all" label="Write page + ad copy with Claude" campaignId={campaign?.id} />
          {L.generated_at && <span className="text-[11px] text-stone-400">last written {relTime(L.generated_at)}{L.offer_summary ? ` · "${L.offer_summary}"` : ''}</span>}
        </div>
      </div>
    </Card>
  );
}

// ── Landing page (the quiz funnel at /go/<slug>) ───────────────────────────────────────────────
export function LandingCard({ a, campaign }: { a: Account; campaign?: Campaign }) {
  const L = campaign?.launch ?? a.launch ?? {};
  const l = L.landing;
  const images = (a.launch?.scan?.files ?? []).filter((f) => f.kind === 'image' && !/logo/i.test(f.name));
  const [addons, setAddons] = useState<CampaignAddon[]>(campaign?.addons ?? []);
  const [schedulingUrl, setSchedulingUrl] = useState(campaign?.scheduling_url ?? '');
  const def = {
    eyebrow: l?.eyebrow ?? '', headline: l?.headline ?? '', headline_accent: l?.headline_accent ?? '', sub: l?.sub ?? '', bullets: (l?.bullets ?? []).join('\n'), reassure: l?.reassure ?? '',
    proof: l?.proof ?? '', reviews_score: l?.reviews_score ?? '', reviews_count: l?.reviews_count ?? '', cta: l?.cta ?? 'Check availability',
    questions: (l?.questions ?? []).map((q) => `${q.q}${q.hint ? ` (${q.hint})` : ''} | ${q.options.map((o) => `${o.emoji ? `${o.emoji} ` : ''}${o.label}`).join(', ')}`).join('\n'),
    form_title: l?.form_title ?? '', form_hint: l?.form_hint ?? '', thanks_title: l?.thanks_title ?? '', thanks_body: l?.thanks_body ?? l?.thanks ?? '', whatsapp_prefill: l?.whatsapp_prefill ?? '', hero_file_id: l?.hero_file_id ?? '',
  };
  const [f, setF] = useState(def);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(def); setAddons(campaign?.addons ?? []); setSchedulingUrl(campaign?.scheduling_url ?? ''); }, [a.id, campaign?.id, l?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = campaign && !campaign.is_primary ? (l?.url ?? `${origine()}/go/${a.slug}/${campaign.slug}`) : (l?.url ?? `${origine()}/go/${a.slug}`);
  const parseQ = (line: string) => {
    const [left, right] = line.split('|');
    const m = /^(.*?)(?:\s*\((.*)\))?\s*$/.exec((left ?? '').trim());
    const options = (right ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const em = /^(\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*)\s+(.*)$/u.exec(x); return em ? { label: em[2], emoji: em[1] } : { label: x, emoji: '' }; });
    return { q: (m?.[1] ?? '').trim(), hint: (m?.[2] ?? '').trim(), options };
  };
  const toggleAddon = (addon: CampaignAddon) => setAddons((prev) => prev.includes(addon) ? prev.filter((x) => x !== addon) : [...prev, addon]);
  const hasWhatsApp = addons.includes('whatsapp');
  const hasScheduling = addons.includes('scheduling');
  const save = async (status: 'draft' | 'live') => {
    setBusy(true);
    const questions = f.questions.split('\n').map((x) => x.trim()).filter(Boolean).map(parseQ);
    await launchApi({ action: 'landing', accountId: a.id, ...(campaign ? { campaignId: campaign.id } : {}), landing: { ...f, bullets: f.bullets.split('\n').map((x) => x.trim()).filter(Boolean), questions, status } });
    if (campaign) {
      const patch: Partial<Campaign> = {};
      const addonsChanged = JSON.stringify([...addons].sort()) !== JSON.stringify([...(campaign.addons ?? [])].sort());
      if (addonsChanged) patch.addons = addons;
      if (hasScheduling && schedulingUrl !== (campaign.scheduling_url ?? '')) patch.scheduling_url = schedulingUrl || null;
      if (!hasScheduling && campaign.scheduling_url) patch.scheduling_url = null;
      if (Object.keys(patch).length) await patchCampaign(campaign.id, patch);
    }
    setBusy(false);
  };
  const set = (k: keyof typeof def) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const live = l?.status === 'live';
  // GHL status for scheduling
  const ghl = (a.ghl ?? {}) as { location_id?: string; location_name?: string };
  return (
    <Card>
      <Head id="landing" n={8} title="Landing page" ok={live} right={<a href={`${url}?preview=1`} target="_blank" rel="noreferrer" className={btn.ghost}><Icon name="external" className="h-3.5 w-3.5" /> Preview</a>} />
      <div className="space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="truncate font-mono text-stone-600">{url}</span>
          <button onClick={() => { void navigator.clipboard?.writeText(url); toast('Link copied'); }} className={btn.ghost}>Copy</button>
          <Pill cls={live ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}>{live ? 'Live' : 'Draft'}</Pill>
          <span className="ml-auto"><GenerateButton a={a} what="landing" label={l?.headline ? 'Rewrite page with Claude' : 'Write page with Claude'} campaignId={campaign?.id} /></span>
        </div>
        {campaign && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Add-ons</span>
              {(['whatsapp', 'scheduling'] as CampaignAddon[]).map((addon) => (
                <button key={addon} type="button" onClick={() => toggleAddon(addon)}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${addons.includes(addon) ? 'bg-stone-900 text-white ring-stone-900' : 'ring-stone-200 text-stone-600 hover:ring-stone-400'}`}>
                  {addon === 'whatsapp' ? 'WhatsApp' : 'Scheduling'}
                </button>
              ))}
              <span className="ml-1 text-[11px] text-stone-400">{addonLabel(addons)}</span>
            </div>
            {hasScheduling && (
              <div className="space-y-1">
                <input className={input} value={schedulingUrl} onChange={(e) => setSchedulingUrl(e.target.value)} placeholder="Booking URL · GHL calendar, Calendly, or any calendar link" />
                <p className="text-[11px] text-stone-400">
                  {ghl.location_id ? <>GHL connected: {ghl.location_name ?? ghl.location_id}</> : <>Not connected — connect this client's GHL sub-account in <a href={`/clients/${a.slug}/settings`} className="underline">Settings</a>.</>}
                </p>
              </div>
            )}
          </div>
        )}
        <>
        <Hint>The quiz funnel: headline and photo, three or four taps, name and mobile, then {hasWhatsApp ? 'WhatsApp opens with their answers' : 'a thank-you page'}. Their colours and logo from onboarding. Every ad links here with its id, so each lead lands in Leads with its ad.</Hint>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
          <input className={input} value={f.eyebrow} onChange={set('eyebrow')} placeholder="Eyebrow · e.g. Group training · Canterbury" />
          <select className={`${input} h-auto`} value={f.hero_file_id} onChange={set('hero_file_id')}>
            <option value="">Hero photo · none yet{images.length ? '' : ' (scan Drive once they upload)'}</option>
            {images.map((im) => <option key={im.id} value={im.id}>{im.name}</option>)}
          </select>
        </div>
        <input className={input} value={f.headline} onChange={set('headline')} placeholder="Headline · e.g. The gym for people who don't like gyms" />
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
          <input className={input} value={f.headline_accent} onChange={set('headline_accent')} placeholder="Word to italicise · one word from the headline" />
          <input className={input} value={f.cta} onChange={set('cta')} placeholder="Button · Check my price" />
        </div>
        <textarea className={`${input} min-h-[56px]`} value={f.sub} onChange={set('sub')} placeholder="One or two plain sentences under the headline" />
        <textarea className={`${input} min-h-[72px]`} value={f.bullets} onChange={set('bullets')} placeholder={'Three ticks, one per line'} />
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={input} value={f.reassure} onChange={set('reassure')} placeholder="Reassure · Free and no obligation. Price by message." />
          <input className={input} value={f.reviews_score} onChange={set('reviews_score')} placeholder="Google score · 4.9 (blank hides)" />
          <input className={input} value={f.reviews_count} onChange={set('reviews_count')} placeholder="Review count · e.g. 86 reviews" />
        </div>
        <input className={input} value={f.proof} onChange={set('proof')} placeholder="Proof line when there is no Google score · e.g. 13 years coaching locals" />
        <textarea className={`${input} min-h-[96px] font-mono text-xs`} value={f.questions} onChange={set('questions')} placeholder={'Quiz, one per line: question (hint) | 🏠 option, 🏡 option, option\nWhat are you after? (Pick the closest) | 💪 Get fitter, ⚖️ Lose weight, 🤷 Not sure yet'} />
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={input} value={f.form_title} onChange={set('form_title')} placeholder="Form title · Where should I send your price?" />
          <input className={input} value={f.form_hint} onChange={set('form_hint')} placeholder="Form hint · Your details go only to me" />
          <input className={input} value={f.thanks_title} onChange={set('thanks_title')} placeholder="Thanks title · Thanks {first}, one last step" />
          {hasWhatsApp && <input className={input} value={f.whatsapp_prefill} onChange={set('whatsapp_prefill')} placeholder="WhatsApp prefill · Hi, I'm {first}. I'd like a price for ({answers})." />}
        </div>
        <textarea className={`${input} min-h-[56px]`} value={f.thanks_body} onChange={set('thanks_body')} placeholder="What happens next, one or two sentences" />
        </>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void save('draft')} disabled={busy} className={btn.secondary}>Save draft</button>
          <button onClick={() => void save('live')} disabled={busy || !f.headline.trim()} className={btn.primary}>{busy ? 'Saving…' : live ? 'Save (stays live)' : 'Save and set live'}</button>
        </div>
      </div>
    </Card>
  );
}

// ── Creatives: live, in Ads Manager, ready, new in Drive ──────────────────────────────────────
export function CreativesTab({ a, campaign }: { a: Account; campaign?: Campaign }) {
  const { creatives: allCreatives, ads, templates } = useStore();
  const builtFrom = (c: Creative) => (c.template_id ? templates.find((t) => t.id === c.template_id)?.name ?? null : null);
  const saveTemplate = async (c: Creative) => {
    const name = window.prompt(`Name this ${c.kind} template`, c.headline || c.name);
    if (!name) return;
    const summary = window.prompt('One line on the style and when to use it (optional)', '') ?? '';
    setBusy(c.id);
    const r = await templateApi<{ template?: { id: string } }>({ action: 'template_save', kind: c.kind, name, summary, from_creative_id: c.id, from_account_id: a.id });
    if (r.ok && r.template?.id) await templateApi({ action: 'template_use', id: r.template.id, creativeId: c.id }, { quiet: true });
    setBusy(null);
  };
  const creatives = campaign ? allCreatives.filter((c) => c.campaign_id === campaign.id || (!c.campaign_id && campaign.is_primary)) : allCreatives;
  const [busy, setBusy] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const camp = (campaign?.launch ?? a.launch)?.campaign;
  const adById = useMemo(() => new Map(ads.map((x) => [x.id, x])), [ads]);
  const live = creatives.filter((c) => c.status === 'published' && adById.get(c.meta?.ad_id ?? '')?.status === 'active');
  const paused = creatives.filter((c) => c.status === 'published' && adById.get(c.meta?.ad_id ?? '')?.status !== 'active');
  const ready = creatives.filter((c) => c.status === 'approved' && c.client_status === 'approved');
  const waiting = creatives.filter((c) => c.status === 'approved' && !c.client_status);
  const changes = creatives.filter((c) => c.status === 'approved' && c.client_status === 'changes');
  const fresh = creatives.filter((c) => c.status === 'draft');
  const rejected = creatives.filter((c) => c.status === 'rejected');
  const linked = new Set(creatives.map((c) => c.meta?.ad_id).filter(Boolean));
  const otherLive = ads.filter((x) => x.status === 'active' && !linked.has(x.id));
  const otherPaused = ads.filter((x) => x.status === 'paused' && !linked.has(x.id));
  const set = async (c: Creative, status: 'draft' | 'approved' | 'rejected') => { setBusy(c.id); await launchApi({ action: 'creative', id: c.id, status }); setBusy(null); };
  const resend = async (c: Creative) => { setBusy(c.id); await launchApi({ action: 'creative', id: c.id, status: 'approved', resend: true }); setBusy(null); };
  const scan = async () => { setBusy('scan'); await launchApi({ action: 'assets', accountId: a.id, ...(campaign ? { campaignId: campaign.id } : {}) }); setBusy(null); };
  const approveAll = async () => {
    if (!fresh.length || !window.confirm(`Approve all ${fresh.length} new creatives?`)) return;
    setBusy('all');
    for (const c of fresh) await launchApi({ action: 'creative', id: c.id, status: 'approved' }, { quiet: true });
    toast(`${fresh.length} approved`);
    setBusy(null);
  };
  const Group = ({ title, items, extra, empty, tone, hint }: { title: string; items: Creative[]; extra?: ReactNode; empty: string; tone?: string; hint?: string }) => (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${tone ?? 'bg-stone-300'}`} />
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{title} · {items.length}</p>
        {hint && <span className="hidden text-[11px] text-stone-400 sm:inline">{hint}</span>}
        {extra}
      </div>
      {items.length ? (
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl bg-white ring-1 ring-stone-200">
          {items.map((c) => <CreativeRow key={c.id} c={c} busy={busy === c.id || busy === 'all'} onSet={(s) => void set(c, s)} onResend={() => void resend(c)} onTemplate={() => void saveTemplate(c)} builtFrom={builtFrom(c)} />)}
        </ul>
      ) : <p className="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500">{empty}</p>}
    </section>
  );
  const AdRows = ({ items }: { items: typeof ads }) => items.length ? (
    <ul className="mt-2 divide-y divide-stone-100 overflow-hidden rounded-xl bg-white ring-1 ring-stone-200">
      {items.map((x) => (
        <li key={x.id} className="flex items-center gap-3 px-3 py-2">
          <div className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-stone-100 ring-1 ring-stone-200">{x.thumbnail_url ? <img src={x.thumbnail_url} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : null}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-stone-900" title={x.name}>{x.name}</p><p className="truncate text-[11px] text-stone-400">{x.campaign} · from Meta, no file in Drive</p></div>
        </li>
      ))}
    </ul>
  ) : null;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <Label>Creatives</Label>
            <span className="text-xs text-stone-500">{live.length + otherLive.length} live · {paused.length + otherPaused.length} paused in Ads Manager · {ready.length} ready · {fresh.length} new</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ClientReviewLink a={a} waiting={waiting.length} />
            <button onClick={() => void scan()} disabled={busy === 'scan'} className={btn.ghost}><Icon name="refresh" className={`h-3.5 w-3.5 ${busy === 'scan' ? 'animate-spin' : ''}`} /> Scan Drive</button>
            {a.drive?.output && <a href={`https://drive.google.com/drive/folders/${a.drive.output}`} target="_blank" rel="noreferrer" className={btn.ghost}><Icon name="folder" className="h-3.5 w-3.5" /> 05 Creative output ↗</a>}
            {camp?.link && <a href={camp.link} target="_blank" rel="noreferrer" className={btn.ghost}><Icon name="external" className="h-3.5 w-3.5" /> Ads Manager</a>}
            <GoLive a={a} published={Object.keys(camp?.ads ?? {}).length} />
          </div>
        </div>
        <div className="space-y-5 p-4">
          <Hint>Ask Claude in chat for a batch ("design ads for {a.name}: 3 videos, 5 images"). They land in Drive 05 Creative output and show up here after Scan Drive. Switch on what you like (the file moves to 06 Approved and it appears on the client's review link). Once the client approves it, publish builds one paused ad per file and Go live switches them on.</Hint>
          <Group title="Live" items={live} tone="bg-emerald-500" empty={camp?.status === 'ACTIVE' ? 'Published ads will show here once the Meta sync sees them active.' : 'Nothing live yet.'} />
          <AdRows items={otherLive} />
          <Group title="In Ads Manager, paused" items={paused} tone="bg-sky-500" empty="Nothing waiting in Ads Manager." />
          <AdRows items={otherPaused} />
          <Group title="Ready to publish" items={ready} tone="bg-amber-500" hint="approved by us and by the client" empty={waiting.length ? 'Waiting on the client. Send them the review link.' : 'Approve something below and it goes to the client; once they say yes it moves here.'} />
          <Group title="Waiting on client" items={waiting} tone="bg-violet-500" hint="on their review link, no answer yet" empty="Nothing with the client." />
          {changes.length > 0 && <Group title="Changes requested" items={changes} tone="bg-red-500" hint="fix the file, then Send again" empty="" />}
          <Group title="New in Drive" items={fresh} tone="bg-stone-400" empty="Nothing new. Scan Drive after Claude or the runner adds files to 05 Creative output." extra={fresh.length > 1 ? <button onClick={() => void approveAll()} disabled={busy === 'all'} className={`${btn.ghost} ml-auto`}>Approve all</button> : null} />
          {rejected.length > 0 && (
            <div>
              <button onClick={() => setShowRejected((v) => !v)} className="text-xs font-semibold text-stone-500 hover:text-stone-900">{showRejected ? 'Hide' : 'Show'} rejected · {rejected.length}</button>
              {showRejected && <Group title="Rejected" items={rejected} empty="" />}
            </div>
          )}
        </div>
      </Card>
      <PublishCard a={a} approved={creatives.filter((c) => c.status === 'approved' || c.status === 'published')} />
    </div>
  );
}

// 9 ── CRM ───────────────────────────────────────────────────────────────────────────────────
export function CrmCard({ a, onNav, landingLeads, campaign }: { a: Account; onNav: (to: string) => void; landingLeads: number; campaign?: Campaign }) {
  const [busy, setBusy] = useState(false);
  const test = async () => { setBusy(true); await launchApi({ action: 'test_lead', accountId: a.id, ...(campaign ? { campaignId: campaign.id } : {}) }); setBusy(false); };
  const crm = (campaign?.launch ?? a.launch)?.crm;
  const ok = !!crm?.tested_at || landingLeads > 0;
  return (
    <Card>
      <Head id="crm" n={9} title="CRM" ok={ok} right={<button onClick={() => onNav(`/c/${a.slug}/leads`)} className={btn.ghost}>Leads <Icon name="right" className="h-3 w-3" /></button>} />
      <div className="space-y-2 p-4">
        <ul className="space-y-1 text-sm">
          <li className="flex items-center gap-2"><Dot ok /> <span>Lead inbox: every landing-page lead lands in this client's Leads, with the ad that brought it, and pings the app.</span></li>
          <li className="flex items-center gap-2"><Dot ok={!!a.ghl?.location_id} /> <span>GHL sub-account: {a.ghl?.location_id ? a.ghl.location_name ?? a.ghl.location_id : 'not connected (optional; connect from Manage, Setup)'}</span></li>
          <li className="flex items-center gap-2"><Dot ok={!!(a.whatsapp_number || a.contact_phone)} /> <span>WhatsApp hand-off: {a.whatsapp_number || a.contact_phone || 'no number on file'}</span></li>
          <li className="flex items-center gap-2"><Dot ok={ok} /> <span>{crm?.tested_at ? `Test lead sent ${relTime(crm.tested_at)}` : landingLeads ? `${landingLeads} lead${landingLeads === 1 ? '' : 's'} from the page already` : 'Not tested yet'}</span></li>
        </ul>
        <button onClick={() => void test()} disabled={busy} className={btn.secondary}>{busy ? 'Sending…' : 'Send a TEST lead'}</button>
        <Hint>The test lead is named "TEST Launch check". Delete it from Leads once you have seen it arrive.</Hint>
      </div>
    </Card>
  );
}
const Dot = ({ ok }: { ok: boolean }) => <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-500' : 'bg-stone-300'}`} />;

// 10 + 11 ── Publish and go live ──────────────────────────────────────────────────────────────
export function PublishCard({ a, approved }: { a: Account; approved: Creative[] }) {
  const camp = a.launch?.campaign;
  const [budget, setBudget] = useState(String(((camp?.daily_budget_pence ?? 2000) / 100).toFixed(0)));
  const [radius, setRadius] = useState(String(camp?.targeting?.radius ?? a.profile?.radius_miles ?? 15));
  const [age, setAge] = useState<[string, string]>([String(camp?.targeting?.ageMin ?? 25), String(camp?.targeting?.ageMax ?? 65)]);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [includeUnreviewed, setIncludeUnreviewed] = useState(false);
  // Client gate: build what the client approved (plus anything already built). Unanswered only when ticked; "changes" never.
  const waiting = approved.filter((c) => c.status === 'approved' && !c.client_status);
  const usable = approved.filter((c) => c.status === 'published' || c.client_status === 'approved' || (includeUnreviewed && !c.client_status));
  const toDo = usable.filter((c) => !c.meta?.ad_id).length;
  const published = Object.keys(camp?.ads ?? {}).length;
  const blockers: string[] = [];
  if (!a.meta?.ad_account_id) blockers.push('ad account');
  if (!a.meta?.page_id) blockers.push('page id');
  if (!a.launch?.copy?.bodies?.length) blockers.push('ad copy');
  if (!usable.length) blockers.push(waiting.length ? 'the client to approve a creative (or include unanswered ones below)' : 'an approved creative');
  if (a.launch?.landing?.status !== 'live') blockers.push('landing page live');
  const run = async () => {
    setBusy(true);
    setLog([]);
    for (let i = 0; i < 12; i++) {
      const r = await launchApi<{ done?: number; remaining?: number; errors?: string[]; published?: number; total?: number }>({ action: 'publish', accountId: a.id, daily_budget_pence: Math.round(Number(budget) * 100), radius_miles: Number(radius), age_min: Number(age[0]), age_max: Number(age[1]), include_unreviewed: includeUnreviewed }, { quiet: true });
      setLog((x) => [...x, r.message ?? r.error ?? '']);
      if (!r.ok || !r.remaining) { toast(r.message ?? r.error ?? 'Done'); break; }
    }
    setBusy(false);
  };
  return (
    <Card>
      <Head id="publish" n={10} title="Ads Manager" ok={published > 0} right={camp?.link ? <a href={camp.link} target="_blank" rel="noreferrer" className={btn.ghost}>Open <Icon name="external" className="h-3 w-3" /></a> : null} />
      <div id="launch-live" className="space-y-3 p-4 scroll-mt-20">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="text-xs text-stone-500">Budget £/day<input className={`${input} mt-1`} value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="numeric" /></label>
          <label className="text-xs text-stone-500">Radius (miles)<input className={`${input} mt-1`} value={radius} onChange={(e) => setRadius(e.target.value)} inputMode="numeric" disabled={!!camp?.adset_id} /></label>
          <label className="text-xs text-stone-500">Age from<input className={`${input} mt-1`} value={age[0]} onChange={(e) => setAge([e.target.value, age[1]])} inputMode="numeric" disabled={!!camp?.adset_id} /></label>
          <label className="text-xs text-stone-500">Age to<input className={`${input} mt-1`} value={age[1]} onChange={(e) => setAge([age[0], e.target.value])} inputMode="numeric" disabled={!!camp?.adset_id} /></label>
        </div>
        {camp?.campaign_id ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
            <div><dt className="text-stone-400">Campaign</dt><dd className="truncate font-semibold text-stone-800" title={camp.name}>{camp.name}</dd></div>
            <div><dt className="text-stone-400">Targeting</dt><dd className="text-stone-800">{camp.targeting ? `${camp.targeting.where} · ${camp.targeting.ageMin} to ${camp.targeting.ageMax}` : '—'}</dd></div>
            <div><dt className="text-stone-400">Optimising for</dt><dd className="text-stone-800">{camp.optimisation ?? '—'}</dd></div>
            <div><dt className="text-stone-400">Ads</dt><dd className="text-stone-800">{published} built{toDo ? ` · ${toDo} waiting` : ''}</dd></div>
            <div><dt className="text-stone-400">Budget</dt><dd className="text-stone-800">{gbp((camp.daily_budget_pence ?? 0) / 100)}/day, CBO</dd></div>
            <div><dt className="text-stone-400">Status</dt><dd className={`font-semibold ${camp.status === 'ACTIVE' ? 'text-emerald-700' : 'text-stone-800'}`}>{camp.status === 'ACTIVE' ? 'LIVE' : 'Paused'}</dd></div>
          </dl>
        ) : null}
        {waiting.length > 0 && (
          <label className="flex items-center gap-2 text-xs text-stone-600">
            <input type="checkbox" checked={includeUnreviewed} onChange={(e) => setIncludeUnreviewed(e.target.checked)} className="h-3.5 w-3.5 rounded border-stone-300" />
            Include the {waiting.length} ad{waiting.length === 1 ? '' : 's'} the client hasn't answered on yet
          </label>
        )}
        {blockers.length > 0 && <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">Still needed: {blockers.join(', ')}.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void run()} disabled={busy || blockers.length > 0 || (!toDo && !!camp?.campaign_id && Number(budget) * 100 === camp.daily_budget_pence)} className={`${btn.dark} shrink-0 whitespace-nowrap`}>
            {busy ? 'Building in Ads Manager…' : camp?.campaign_id ? (toDo ? `Build ${toDo} more ad${toDo === 1 ? '' : 's'}` : 'Update budget') : `Build in Ads Manager (paused)`}
          </button>
          <Hint>One CBO campaign, one ad set, one dynamic ad per approved creative, all PAUSED, Advantage+ enhancements off, UTMs on every link.</Hint>
        </div>
        {log.length > 0 && <ul className="space-y-0.5 text-xs text-stone-600">{log.map((l, i) => <li key={i}>· {l}</li>)}</ul>}
      </div>
    </Card>
  );
}
/** Pause a live campaign. Going live is the Launch button at the top of the client record (gated by the readiness checklist). */
export function GoLive({ a, published }: { a: Account; published: number }) {
  const camp = a.launch?.campaign;
  const [busy, setBusy] = useState(false);
  if (!camp?.campaign_id || !published || camp.status !== 'ACTIVE') return null;
  const pause = async () => {
    if (!window.confirm(`Pause ${a.name}'s campaign? ${published} ad${published === 1 ? '' : 's'} stop spending.`)) return;
    setBusy(true);
    await launchApi({ action: 'pause', accountId: a.id });
    setBusy(false);
  };
  return (
    <button onClick={() => void pause()} disabled={busy} className={`${btn.secondary} h-9`}>
      {busy ? '…' : 'Pause campaign'}
    </button>
  );
}
