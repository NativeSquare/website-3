import { BASE, origine } from '../lib/base';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/source';
import { addAccountNote, connectGhl, deleteAccountNote, deletePage, deletePayment, disconnectGhl, extendTrial, patchAccount, patchAccountNote, recordPayment, reloadAccounts, savePage, setAccountStatus, syncAds, syncPayments, toast, useStore } from '../lib/store';
import { leadEngineMrr, range, tally, safeDiv, type Period } from '../lib/metrics';
import { clientDates } from '../lib/readiness';
import { ACCOUNT_STATUS, ACCOUNT_STATUS_ORDER, HEALTH, NOTE_KINDS, PAGE_KINDS, PAYMENT_KINDS, PAYMENT_METHODS, liveSince, moneyOf, paymentKind, trialInfo, type Account, type AccountHealth, type AccountNoteKind, type AccountStatus, type AuditEntry, type PageKind, type PageStatus, type PaymentKind, type PaymentMethod } from '../lib/types';
import { durationSince, fmtDate, fmtDay, gbp, gbp2, mailLink, num, pct, relTime, telLink, waLink } from '../lib/format';
import { pickablePlans, planLabel, planMonthly, planShort } from '../lib/client-plans';
import { Avatar, Card, Empty, Icon, Label, Pill, Stat, WaIcon, btn, input, select } from './ui';
import { DeleteClientButton, Mark } from './ClientsPage';
import { TRIAL } from '../lib/offer';

const PERIODS: { key: Period; label: string }[] = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'all', label: 'Lifetime' },
];

/** The internal view of one client: status and Test Drive clock, results, setup, landing pages, live ads, updates, plan, contact. */
export default function ClientManagePage({ onNav, onOpenLead }: { onNav: (to: string) => void; onOpenLead: (id: string) => void }) {
  const { account, stats, leads, bookings, members, insights, ads } = useStore();
  const [period, setPeriod] = useState<Period>('7d');
  const [ghlOpen, setGhlOpen] = useState(false);
  const [pageOpen, setPageOpen] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const t = useMemo(() => tally(range(period), leads, bookings, members, insights), [period, leads, bookings, members, insights]);
  if (!account) return null;
  const a = account;
  const s = stats.find((x) => x.account_id === a.id);
  const st = ACCOUNT_STATUS[a.status];
  const trial = trialInfo(a);
  const inTrial = a.status === 'trial' || a.status === 'trial_ended';
  const liveAds = ads.filter((x) => x.status === 'active');
  const cpl = safeDiv(t.spend, t.adLeads);
  const base = `/c/${a.slug}`;
  const onboardingLink = `${origine()}/onboard/${a.onboarding_token}`;
  const ghlUrl = a.ghl?.location_id ? `https://app.gohighlevel.com/v2/location/${a.ghl.location_id}/dashboard` : null;
  const copy = async (text: string, msg: string) => {
    await navigator.clipboard?.writeText(text);
    toast(msg);
  };
  const changeStatus = async (next: AccountStatus) => {
    let reason: string | undefined;
    if (next === 'churned') {
      const r = window.prompt(`Why is ${a.name} leaving?`);
      if (r === null) return;
      reason = r || undefined;
    }
    await setAccountStatus(a.id, next, reason);
  };

  return (
    <div className="space-y-4">
      <div className="-mx-4 border-b border-stone-200 bg-white px-4 py-4 md:mx-0 md:rounded-2xl md:border md:shadow-sm">
        <div className="flex flex-wrap items-start gap-3">
          <Mark account={a} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-stone-900">{a.name}</h1>
              <select value={a.status} onChange={(e) => void changeStatus(e.target.value as AccountStatus)} className={`pill-select cursor-pointer rounded-full py-0.5 pl-2.5 pr-7 text-[11px] font-semibold ring-1 ring-inset ${st.pill}`}>
                {ACCOUNT_STATUS_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {ACCOUNT_STATUS[k].label}
                  </option>
                ))}
              </select>
              {inTrial && trial && <Pill cls={st.pill}>{trial.over ? `Ended ${fmtDay(trial.ends)}` : `Day ${trial.day} of ${trial.total} · ends ${fmtDay(trial.ends)}`}</Pill>}
              <select
                value={a.health ?? ''}
                onChange={(e) => void patchAccount(a.id, { health: (e.target.value || null) as AccountHealth | null })}
                className={`pill-select cursor-pointer rounded-full py-0.5 pl-2.5 pr-7 text-[11px] font-semibold ring-1 ring-inset ${a.health ? HEALTH[a.health].pill : 'bg-white text-stone-500 ring-stone-200'}`}
                title="How this client is doing, in your judgement"
              >
                <option value="">Health</option>
                {(Object.keys(HEALTH) as AccountHealth[]).map((k) => (
                  <option key={k} value={k}>
                    {HEALTH[k].label}
                  </option>
                ))}
              </select>
            </div>
            <p className="truncate text-sm text-stone-500">
              {[a.trade, a.area].filter(Boolean).join(' · ') || a.category || ''}
              {a.plan ? ` · ${planLabel(a.plan)}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => onNav(`/clients/${a.slug}/launch`)} className={`${btn.primary} h-9`} title="Ad account, content, copy, creatives, landing page, Ads Manager">
              <Icon name="spark" className="h-4 w-4" /> Launch
            </button>
            <a href={`${base}?as=client`} target="_blank" rel="noreferrer" className={`${btn.dark} h-9`} title="Opens in a new tab, exactly as the client sees it">
              <Icon name="external" className="h-4 w-4" /> Portal
            </a>
            {a.drive?.url && (
              <a href={a.drive.url} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}>
                <Icon name="folder" className="h-4 w-4" /> Drive
              </a>
            )}
            {ghlUrl && (
              <a href={ghlUrl} target="_blank" rel="noreferrer" className={`${btn.secondary} h-9`}>
                <Icon name="link" className="h-4 w-4" /> GHL
              </a>
            )}
            <button onClick={() => void copy(onboardingLink, 'Onboarding link copied')} className={`${btn.secondary} h-9`}>
              <Icon name="share" className="h-4 w-4" /> Onboarding link
            </button>
          </div>
        </div>
        {inTrial && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-orange-50 px-3 py-2">
            <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white">
              <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${trial?.pct ?? 0}%` }} />
            </div>
            <button onClick={() => void changeStatus('paid')} className={`${btn.primary} h-8 px-2.5 text-xs`}>
              Convert to paid
            </button>
            <button onClick={() => void extendTrial(a.id, 7)} className={`${btn.secondary} h-8 px-2.5 text-xs`}>
              +7 days
            </button>
            <button onClick={() => void changeStatus('churned')} className={`${btn.secondary} h-8 px-2.5 text-xs text-red-600`}>
              Not continuing
            </button>
          </div>
        )}
      </div>

      <Card>
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2">
          <Label>Results</Label>
          <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
            {PERIODS.map((p) => (
              <button key={p.key} onClick={() => setPeriod(p.key)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${period === p.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-900'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Leads" value={num(t.leads)} sub={`${num(t.adLeads)} from ads`} onClick={() => onNav(`${base}/leads`)} />
          <Stat label="Booked" value={num(t.booked)} sub={pct(safeDiv(t.booked, t.leads))} />
          <Stat label="Won" value={num(t.joined)} accent />
          <Stat label="Spend" value={gbp(t.spend)} sub={`${num(liveAds.length)} ads live`} onClick={() => onNav(`${base}/ads`)} />
          <Stat label="Cost / lead" value={cpl === null ? '—' : gbp2(cpl)} />
          <Stat label="Last lead" value={s?.last_lead_at ? relTime(s.last_lead_at) : '—'} sub={`${num(s?.leads_total ?? 0)} all time`} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <SetupCard a={a} onNav={onNav} onGhl={() => setGhlOpen((v) => !v)} onPage={() => setPageOpen(true)} onMeta={() => setMetaOpen((v) => !v)} />
          {metaOpen && <MetaForm a={a} onClose={() => setMetaOpen(false)} />}
          {ghlOpen && <GhlForm a={a} onClose={() => setGhlOpen(false)} />}
          <PagesCard open={pageOpen} setOpen={setPageOpen} />
          <LiveAdsCard onNav={onNav} onOpenLead={onOpenLead} base={base} />
        </div>
        <div className="space-y-4">
          <MoneyCard a={a} />
          <UpdatesCard />
          <ContactCard a={a} onboardingLink={onboardingLink} onCopy={copy} onDeleted={() => onNav(a.status === 'onboarding' ? '/onboarding' : '/clients')} />
        </div>
      </div>
    </div>
  );
}

// ── Setup: what is in place for this client, derived from the data (not a checklist someone forgets to tick) ──
export function SetupCard({ a, onNav, onGhl, onPage, onMeta }: { a: Account; onNav: (to: string) => void; onGhl: () => void; onPage: () => void; onMeta: () => void }) {
  const { steps, team, pages, ads, syncing } = useStore();
  const [busy, setBusy] = useState(false);
  const base = `/c/${a.slug}`;
  const stepsDone = steps.filter((x) => x.status !== 'todo').length;
  const nextStep = steps.filter((x) => x.status === 'todo').sort((x, y) => x.sort - y.sort)[0];
  const liveAds = ads.filter((x) => x.status === 'active').length;
  const livePages = pages.filter((p) => p.status === 'live').length;
  const logins = team.filter((x) => x.account_id === a.id && x.active);
  const rebuildDrive = async () => {
    setBusy(true);
    const r = await api('/api/accounts', { action: 'drive', accountId: a.id });
    toast(r.message ?? null);
    setBusy(false);
  };
  const rows: { key: string; label: string; ok: boolean; sub: string; act: ReactNode }[] = [
    { key: 'form', label: 'Onboarding checklist', ok: steps.length > 0 && stepsDone === steps.length, sub: steps.length ? (nextStep ? `${stepsDone}/${steps.length} · next: ${nextStep.title} (${nextStep.side === 'client' ? 'client' : 'us'})` : `${stepsDone}/${steps.length} · every step done`) : 'No steps', act: <Act onClick={() => onNav(`${base}/onboarding`)}>Checklist</Act> },
    { key: 'drive', label: 'Google Drive folder', ok: !!a.drive?.url, sub: a.drive?.url ? 'Built from the client template' : 'Not created', act: a.drive?.url ? <a href={a.drive.url} target="_blank" rel="noreferrer" className={btn.ghost}>Open</a> : <Act onClick={() => void rebuildDrive()} disabled={busy}>{busy ? 'Creating…' : 'Create'}</Act> },
    { key: 'meta', label: 'Meta ad account', ok: !!a.meta?.ad_account_id, sub: a.meta?.ad_account_id || 'Not connected yet (we request partner access, set-up guide 01)', act: <><Act onClick={onMeta}>{a.meta?.ad_account_id ? 'Edit' : 'Set'}</Act>{a.meta?.ad_account_id && <Act onClick={() => void syncAds()} disabled={syncing}>{syncing ? 'Syncing…' : 'Sync'}</Act>}</> },
    { key: 'ghl', label: 'GHL sub-account', ok: !!a.ghl?.location_id, sub: a.ghl?.location_id ? a.ghl.location_name ?? a.ghl.location_id : 'Not connected', act: <Act onClick={onGhl}>{a.ghl?.location_id ? 'Reconnect' : 'Connect'}</Act> },
    { key: 'page', label: 'Landing page', ok: livePages > 0, sub: pages.length ? `${livePages} live · ${pages.length} total` : 'None added', act: <Act onClick={onPage}>Add</Act> },
    { key: 'ads', label: 'Ads live', ok: liveAds > 0, sub: liveAds ? `${liveAds} running` : 'None live', act: <Act onClick={() => onNav(`${base}/ads`)}>Ads</Act> },
    { key: 'login', label: 'Client login', ok: logins.length > 0, sub: logins.length ? logins.map((l) => l.name).join(', ') : 'Not invited', act: <Act onClick={() => onNav(`${base}/team`)}>{logins.length ? 'Team' : 'Invite'}</Act> },
  ];
  const done = rows.filter((r) => r.ok).length;
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
        <Label>Setup</Label>
        <span className="text-xs font-semibold tabular-nums text-stone-500">
          {done}/{rows.length}
        </span>
      </div>
      <ul className="divide-y divide-stone-50">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 px-4 py-2.5">
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ${r.ok ? 'bg-emerald-500 text-white ring-emerald-500' : 'bg-white text-transparent ring-stone-300'}`}>
              <Icon name="check" className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${r.ok ? 'text-stone-900' : 'text-stone-700'}`}>{r.label}</p>
              <p className="truncate text-xs text-stone-500">{r.sub}</p>
            </div>
            <div className="flex shrink-0 gap-1">{r.act}</div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
function Act({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={btn.ghost}>
      {children}
    </button>
  );
}

export function MetaForm({ a, onClose }: { a: Account; onClose: () => void }) {
  const [v, setV] = useState(a.meta?.ad_account_id ?? '');
  const save = async () => {
    const id = v.trim().replace(/^act_/, '');
    await patchAccount(a.id, { meta: { ...a.meta, ad_account_id: id ? `act_${id}` : undefined } });
    if (id) void addAccountNote(`Meta ad account set to act_${id}`, 'system');
    onClose();
  };
  return (
    <Card className="p-4">
      <Label>Meta ad account</Label>
      <div className="mt-2 flex gap-2">
        <input className={input} value={v} onChange={(e) => setV(e.target.value)} placeholder="act_1234567890" autoFocus />
        <button onClick={() => void save()} className={btn.dark}>
          Save
        </button>
        <button onClick={onClose} className={btn.secondary}>
          Cancel
        </button>
      </div>
    </Card>
  );
}

export function GhlForm({ a, onClose }: { a: Account; onClose: () => void }) {
  const [loc, setLoc] = useState(a.ghl?.location_id ?? '');
  const [pit, setPit] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!loc.trim()) return;
    setBusy(true);
    const ok = await connectGhl(a.id, loc.trim(), pit.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <Label>GHL sub-account</Label>
        {a.ghl?.location_id && (
          <button onClick={() => void disconnectGhl(a.id).then(onClose)} className={btn.danger}>
            Disconnect
          </button>
        )}
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <input className={input} value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Location ID" autoFocus />
        <input className={input} type="password" value={pit} onChange={(e) => setPit(e.target.value)} placeholder={a.ghl?.location_id ? 'Private integration token (leave blank to keep)' : 'Private integration token'} />
      </div>
      <p className="mt-2 text-[11px] text-stone-400">Verified against GHL on save. The token is stored server side and never shown again.</p>
      <div className="mt-3 flex gap-2">
        <button onClick={() => void submit()} disabled={busy || !loc.trim() || (!pit.trim() && !a.ghl?.location_id)} className={btn.primary}>
          {busy ? 'Checking…' : 'Connect and verify'}
        </button>
        <button onClick={onClose} className={btn.secondary}>
          Cancel
        </button>
      </div>
    </Card>
  );
}

// ── Landing pages: what was built for this client and what each one actually produces ──
export function PagesCard({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const { pages, pageStats } = useStore();
  const [f, setF] = useState({ name: '', url: '', kind: 'test-drive' as PageKind });
  const statOf = new Map(pageStats.map((p) => [p.page_id, p]));
  const add = () => {
    if (!f.name.trim() || !f.url.trim()) return;
    savePage({ name: f.name, url: f.url, kind: f.kind, status: 'live' });
    setF({ name: '', url: '', kind: f.kind });
    setOpen(false);
  };
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
        <Label>Landing pages</Label>
        <button onClick={() => setOpen(!open)} className={btn.ghost}>
          <Icon name="plus" className="h-3.5 w-3.5" /> Add
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-b border-stone-100 bg-stone-50/60 p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <input className={input} placeholder={`Name (e.g. ${TRIAL.shortLabel} · Leeds)`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
            <select className={select} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as PageKind })}>
              {PAGE_KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <input className={input} placeholder="https://…" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
          <div className="flex gap-2">
            <button onClick={add} className={btn.primary} disabled={!f.name.trim() || !f.url.trim()}>
              Save page
            </button>
            <button onClick={() => setOpen(false)} className={btn.secondary}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {pages.length === 0 ? (
        <Empty>No landing pages yet. Leads from a page count here when the funnel sends its URL.</Empty>
      ) : (
        <ul className="divide-y divide-stone-50">
          {pages.map((p) => {
            const ps = statOf.get(p.id);
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-stone-900">{p.name}</p>
                    <Pill>{PAGE_KINDS.find((k) => k.key === p.kind)?.label ?? p.kind}</Pill>
                  </div>
                  <a href={p.url} target="_blank" rel="noreferrer" className="block truncate text-xs text-stone-500 hover:text-brand">
                    {p.url.replace(/^https?:\/\//, '')}
                  </a>
                </div>
                <div className="hidden text-right sm:block">
                  <p className="text-sm font-semibold tabular-nums">{num(ps?.leads_total ?? 0)}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">{ps?.leads_7d ? `${num(ps.leads_7d)} this week` : ps?.last_lead_at ? `last ${relTime(ps.last_lead_at)}` : 'leads'}</p>
                </div>
                <select value={p.status} onChange={(e) => savePage({ ...p, status: e.target.value as PageStatus })} className={`pill-select cursor-pointer rounded-full py-0.5 pl-2 pr-6 text-[11px] font-semibold ring-1 ring-inset ${p.status === 'live' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : p.status === 'draft' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}`}>
                  <option value="draft">Draft</option>
                  <option value="live">Live</option>
                  <option value="off">Off</option>
                </select>
                <button onClick={() => void navigator.clipboard?.writeText(p.url).then(() => toast('Link copied'))} className={btn.ghost} title="Copy link">
                  <Icon name="link" className="h-3.5 w-3.5" />
                </button>
                <button onClick={() => window.confirm(`Remove ${p.name}?`) && void deletePage(p.id)} className={btn.danger} title="Remove">
                  <Icon name="x" className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ── Live ads: what is running right now and what it did in the last 7 days ──
export function LiveAdsCard({ onNav, onOpenLead, base }: { onNav: (to: string) => void; onOpenLead: (id: string) => void; base: string }) {
  const { ads, leads, bookings, members, insights, syncing } = useStore();
  const rows = useMemo(() => {
    const r = range('7d');
    return ads
      .filter((ad) => ad.status === 'active')
      .map((ad) => ({ ad, ...tally(r, leads, bookings, members, insights, { adId: ad.id }) }))
      .sort((x, y) => y.spend - x.spend);
  }, [ads, leads, bookings, members, insights]);
  const recent = useMemo(() => leads.filter((l) => l.source === 'meta_ad').slice(0, 3), [leads]);
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
        <Label>Live ads · {rows.length}</Label>
        <div className="flex gap-1">
          <button onClick={() => void syncAds()} disabled={syncing} className={btn.ghost}>
            <Icon name="refresh" className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync
          </button>
          <button onClick={() => onNav(`${base}/ads`)} className={btn.ghost}>
            All ads <Icon name="right" className="h-3 w-3" />
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <Empty>No ads live.</Empty>
      ) : (
        <ul className="divide-y divide-stone-50">
          {rows.slice(0, 8).map(({ ad, spend, leads: n }) => {
            const c = safeDiv(spend, n);
            return (
              <li key={ad.id} className="flex items-center gap-3 px-4 py-2.5">
                {ad.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: ad.swatch }}><Icon name="megaphone" className="h-4 w-4" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-stone-900">{ad.name}</p>
                  <p className="truncate text-xs text-stone-500">{ad.adset || ad.campaign}</p>
                </div>
                <div className="text-right text-xs tabular-nums text-stone-600">
                  <p className="text-sm font-semibold text-stone-900">{gbp(spend)}</p>
                  <p>
                    {num(n)} leads{c !== null ? ` @ ${gbp2(c)}` : ''}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {recent.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">Latest from ads</p>
          <ul className="mt-1 space-y-1">
            {recent.map((l) => (
              <li key={l.id}>
                <button onClick={() => onOpenLead(l.id)} className="flex w-full items-center justify-between text-left text-xs hover:text-brand">
                  <span className="truncate font-medium">{l.name}</span>
                  <span className="text-stone-400">{relTime(l.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

// ── Updates: the running log of what happened with this client (notes, calls, status changes, system events) ──
const AUDIT_LABEL: Record<string, string> = { 'drive.built': 'Drive folders built', 'ghl.connected': 'GHL connected', 'ghl.disconnected': 'GHL disconnected', 'page.added': 'Landing page added', 'account.created': 'Client created' };
function auditLabel(e: AuditEntry): string | null {
  if (AUDIT_LABEL[e.action]) return AUDIT_LABEL[e.action];
  const m = e.action.match(/^onboarding\.([a-z_]+)\.(done|todo|skipped)$/);
  if (m) return `Onboarding · ${m[1].replace(/_/g, ' ')} ${m[2] === 'done' ? 'done' : m[2] === 'todo' ? 'reopened' : 'skipped'}`;
  return null;
}
export function UpdatesCard() {
  const { accountNotes, audit, team, me } = useStore();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<AccountNoteKind>('note');
  const items = useMemo(() => {
    const notes = accountNotes.map((n) => ({ id: n.id, at: n.created_at, kind: n.kind, body: n.body, author: team.find((t) => t.id === n.author_id) ?? null, pinned: n.pinned, note: true as const }));
    const sys = audit
      .map((e) => ({ id: `a${e.id}`, at: e.at ?? '', kind: 'system' as AccountNoteKind, body: auditLabel(e) ?? '', author: team.find((t) => t.id === e.actor_id) ?? null, pinned: false, note: false as const }))
      .filter((x) => x.body);
    return [...notes, ...sys].sort((x, y) => Number(y.pinned) - Number(x.pinned) || y.at.localeCompare(x.at));
  }, [accountNotes, audit, team]);
  const post = () => {
    if (!body.trim()) return;
    void addAccountNote(body, kind);
    setBody('');
    setKind('note');
  };
  return (
    <Card>
      <div className="border-b border-stone-100 px-4 py-2.5">
        <Label>Updates</Label>
      </div>
      <div className="border-b border-stone-100 p-3">
        <textarea
          className={`${input} min-h-[64px] resize-y`}
          placeholder="What happened? Calls, promises, changes to the campaign…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') post();
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {NOTE_KINDS.map((k) => (
            <button key={k.key} onClick={() => setKind(k.key)} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${kind === k.key ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-600 ring-stone-200 hover:bg-stone-50'}`}>
              {k.label}
            </button>
          ))}
          <button onClick={post} disabled={!body.trim()} className={`${btn.dark} ml-auto h-8 px-3 text-xs`}>
            Post
          </button>
        </div>
      </div>
      {items.length === 0 ? (
        <Empty>No updates yet.</Empty>
      ) : (
        <ul className="max-h-[560px] divide-y divide-stone-50 overflow-y-auto">
          {items.map((it) => (
            <li key={it.id} className={`flex gap-3 px-4 py-2.5 ${it.pinned ? 'bg-amber-50/50' : ''}`}>
              {it.kind === 'system' || it.kind === 'status' ? (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                  <Icon name={it.kind === 'status' ? 'arrow' : 'spark'} className="h-3 w-3" />
                </span>
              ) : (
                <Avatar member={it.author} size="md" />
              )}
              <div className="min-w-0 flex-1">
                <p className={`whitespace-pre-wrap text-sm ${it.kind === 'system' ? 'text-stone-500' : 'text-stone-900'}`}>{it.body}</p>
                <p className="mt-0.5 text-[11px] text-stone-400">
                  {it.kind !== 'note' && it.kind !== 'system' && <span className="mr-1 font-semibold uppercase tracking-wide">{NOTE_KINDS.find((k) => k.key === it.kind)?.label ?? it.kind} · </span>}
                  {it.author ? `${it.author.name} · ` : ''}
                  {relTime(it.at)}
                </p>
              </div>
              {it.note && (
                <div className="flex shrink-0 items-start gap-0.5">
                  <button onClick={() => void patchAccountNote(it.id, { pinned: !it.pinned })} className={`${btn.ghost} px-1.5`} title={it.pinned ? 'Unpin' : 'Pin'}>
                    <Icon name="pin" className={`h-3.5 w-3.5 ${it.pinned ? 'text-amber-600' : ''}`} />
                  </button>
                  {(it.author?.id === me?.id || me?.platform_role === 'owner') && (
                    <button onClick={() => window.confirm('Delete this update?') && void deleteAccountNote(it.id)} className={`${btn.ghost} px-1.5`} title="Delete">
                      <Icon name="x" className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ── Money: start date, how long live, what they have paid (the ledger), the plan and fee, and Stripe's view. One card. ──
export function MoneyCard({ a }: { a: Account }) {
  const { payments, me } = useStore();
  const rows = useMemo(() => payments.filter((p) => p.account_id === a.id), [payments, a.id]);
  const m = moneyOf(rows);
  const b = a.billing ?? {};
  const since = liveSince(a);
  const d = clientDates(a, rows);
  const lm = leadEngineMrr(a);
  const [mrr, setMrr] = useState(String(a.mrr_gbp ?? 0));
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    const r = await api<{ url?: string }>('/api/stripe', { action, accountId: a.id, ...extra });
    setBusy(null);
    if (!r.ok) return toast(r.message ?? 'Something went wrong');
    if (r.url) {
      window.open(r.url, '_blank', 'noopener');
      return;
    }
    await reloadAccounts();
    toast(r.message ?? 'Done');
  };
  const sync = async () => {
    setBusy('ledger');
    await syncPayments(a.id);
    setBusy(null);
  };
  const changePlan = (next: string) => {
    const monthly = planMonthly(next);
    void patchAccount(a.id, { plan: next || null, ...(monthly && !Number(a.mrr_gbp) ? { mrr_gbp: monthly } : {}) });
    if (monthly && !Number(a.mrr_gbp)) setMrr(String(monthly));
  };
  const subLive = !!b.subscription_id && !['canceled', 'incomplete_expired', 'unpaid'].includes(b.subscription_status ?? '');
  const dash = b.customer_id ? `https://dashboard.stripe.com/${b.mode === 'test' ? 'test/' : ''}customers/${b.customer_id}` : null;
  const methodLabel = (k: PaymentMethod) => PAYMENT_METHODS.find((x) => x.key === k)?.label ?? k;
  return (
    <Card>
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
        <Label>Money</Label>
        <div className="flex items-center gap-2">
          {b.mode === 'test' && <Pill cls="bg-amber-50 text-amber-800 ring-amber-200">Stripe test mode</Pill>}
          {dash && (
            <a href={dash} target="_blank" rel="noreferrer" className="text-xs text-stone-500 hover:text-stone-900">
              Open in Stripe ↗
            </a>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-4">
        <Stat label="Live since" value={since ? fmtDay(since) : '—'} sub={since ? `Live ${durationSince(since)}` : 'Not live yet'} />
        <Stat label="Payments" value={num(m.count)} sub={m.last ? `Last ${fmtDay(m.last.paid_at)}` : m.failed ? `${m.failed} failed` : 'None yet'} />
        <Stat label="Paid to us" value={gbp(m.total)} sub={m.month ? `${gbp(m.month)} this month` : 'Nothing this month'} accent={m.total > 0} />
        <Stat label="Monthly fee" value={lm.mrr > 0 ? gbp(lm.mrr) : '—'} sub={lm.note || (a.plan ? planShort(a.plan) : 'No plan')} />
      </div>
      <div className="space-y-3 border-t border-stone-100 p-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={`${select} w-full`} value={a.plan ?? ''} onChange={(e) => changePlan(e.target.value)} title="The plan they are on">
            <option value="">No plan</option>
            {pickablePlans(a.plan).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute left-3 top-2 text-sm text-stone-400">£</span>
              <input className={`${input} pl-7`} inputMode="decimal" value={mrr} onChange={(e) => setMrr(e.target.value)} placeholder="0" title="Monthly fee" />
            </div>
            <button onClick={() => void patchAccount(a.id, { mrr_gbp: Number(mrr) || 0 })} disabled={Number(mrr) === Number(a.mrr_gbp)} className={btn.dark}>
              Save
            </button>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
          <Row k={`${TRIAL.label}`} v={b.trial_paid_at ? `Paid ${fmtDate(b.trial_paid_at ?? null)}${b.trial_via === 'manual' ? ' · off Stripe' : ''}` : 'Not paid yet'} />
          <Row k="Card on file" v={b.payment_method ? `${b.payment_method.brand ?? 'card'} ····${b.payment_method.last4 ?? ''}` : '—'} />
          <Row k="Subscription" v={b.subscription_id ? `${b.subscription_status}${b.amount ? ` · ${gbp(b.amount / 100)}/${b.interval === 'month' ? 'mo' : b.interval}` : ''}${b.cancel_at_period_end ? ' · ending' : ''}` : 'None'} />
          {b.current_period_end && subLive ? <Row k={b.cancel_at_period_end ? 'Ends' : b.subscription_status === 'trialing' ? 'Plan bills from' : 'Next charge'} v={fmtDate(b.current_period_end ?? null)} /> : <Row k={`${TRIAL.shortLabel}`} v={a.trial_starts_at ? `${fmtDate(a.trial_starts_at)} → ${fmtDate(a.trial_ends_at)}` : '—'} />}
          <Row k="Client since" v={`${fmtDate(d.clientSince)} · ${d.clientSinceFrom}`} />
          <Row k="Paying since" v={d.payingSince ? `${fmtDate(d.payingSince)} · ${d.payingSinceFrom}` : '—'} />
          <Row k="Months active" v={`${d.monthsActive}`} />
          {a.churned_at && <Row k="Churned" v={`${fmtDate(a.churned_at)}${a.churn_reason ? ` · ${a.churn_reason}` : ''}`} />}
        </dl>
        {d.conflict && <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{d.conflict}. Shown as stored, not rewritten.</p>}
        <div className="flex flex-wrap items-center gap-2">
          {subLive && (
            <>
              {b.cancel_at_period_end ? (
                <button onClick={() => void act('resume')} disabled={!!busy} className={btn.secondary}>
                  Keep it running
                </button>
              ) : (
                <button onClick={() => void act('cancel')} disabled={!!busy} className={btn.secondary} title={b.subscription_status === 'trialing' ? `Cancels when the ${TRIAL.shortLabel} ends: nothing more is charged` : 'Runs to the end of the paid period, then stops'}>
                  {b.subscription_status === 'trialing' ? 'Cancel before day 8' : 'Cancel at period end'}
                </button>
              )}
              <button onClick={() => void act('sync')} disabled={!!busy} className={btn.ghost}>
                Refresh
              </button>
            </>
          )}
          {b.customer_id && (
            <button onClick={() => void act('portal')} disabled={!!busy} className={btn.ghost} title="Opens Stripe's billing portal for this client (update card, see invoices)">
              Billing portal
            </button>
          )}
        </div>
      </div>
      <div className="border-t border-stone-100">
        <div className="flex items-center justify-between px-4 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">Payments · {num(rows.length)}</p>
          <div className="flex gap-1">
            <button onClick={() => void sync()} disabled={!!busy} className={btn.ghost} title="Pull this client's invoices, charges and refunds from Stripe. Finds their Stripe customer by email if we have no id yet.">
              <Icon name="refresh" className={`h-3.5 w-3.5 ${busy === 'ledger' ? 'animate-spin' : ''}`} /> Sync from Stripe
            </button>
            <button onClick={() => setRecording((v) => !v)} className={btn.ghost}>
              <Icon name="plus" className="h-3.5 w-3.5" /> Record payment
            </button>
          </div>
        </div>
        {recording && <RecordPayment a={a} onDone={() => setRecording(false)} />}
        {rows.length === 0 ? (
          <Empty>No payments yet. Stripe writes them here itself; a bank transfer goes in with Record payment.</Empty>
        ) : (
          <ul className="divide-y divide-stone-50">
            {rows.slice(0, 12).map((p) => {
              const k = paymentKind(p.kind);
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <span className="w-24 shrink-0 text-xs text-stone-500">{fmtDate(p.paid_at)}</span>
                  <span className="min-w-0 flex-1 truncate text-stone-800">
                    {p.description ?? k.label}
                    <span className="text-stone-400"> · {methodLabel(p.method)}</span>
                  </span>
                  <Pill cls={k.pill}>{k.label}</Pill>
                  {p.status === 'failed' && <Pill cls="bg-red-50 text-red-800 ring-red-200">Failed</Pill>}
                  <span className={`w-20 shrink-0 text-right font-semibold tabular-nums ${p.kind === 'refund' ? 'text-red-600' : p.status === 'failed' ? 'text-stone-400 line-through' : 'text-stone-900'}`}>
                    {p.kind === 'refund' ? '−' : ''}
                    {gbp2(p.amount_pence / 100)}
                  </span>
                  {!p.stripe_ref && me?.platform_role === 'owner' && (
                    <button onClick={() => window.confirm('Remove this payment from the ledger?') && void deletePayment(p.id)} className={`${btn.ghost} px-1.5`} title="Remove">
                      <Icon name="x" className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > 12 && <p className="px-4 pb-2 text-[11px] text-stone-400">Showing the latest 12 of {num(rows.length)}.</p>}
      </div>
    </Card>
  );
}

/** A payment taken off Stripe: bank transfer, cash. Stripe payments never need typing in. */
function RecordPayment({ a, onDone }: { a: Account; onDone: () => void }) {
  const [f, setF] = useState<{ amount: string; kind: PaymentKind; method: PaymentMethod; paid_at: string; description: string }>({ amount: '', kind: a.billing?.trial_paid_at ? 'subscription' : 'trial', method: 'bank', paid_at: new Date().toISOString().slice(0, 10), description: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (f.kind === 'trial' && !f.amount) setF((x) => ({ ...x, amount: '1' }));
    if (f.kind === 'subscription' && !f.amount && Number(a.mrr_gbp) > 0) setF((x) => ({ ...x, amount: String(a.mrr_gbp) }));
  }, [f.kind, f.amount, a.mrr_gbp]);
  const submit = async () => {
    const amount = Number(f.amount);
    if (!isFinite(amount) || amount <= 0) return toast('Enter the amount');
    setBusy(true);
    const ok = await recordPayment(a.id, { amount, kind: f.kind, method: f.method, paid_at: new Date(`${f.paid_at}T12:00:00`).toISOString(), description: f.description.trim() || undefined });
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <div className="space-y-2 border-y border-stone-100 bg-stone-50/60 p-3">
      <div className="grid gap-2 sm:grid-cols-4">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-2 text-sm text-stone-400">£</span>
          <input className={`${input} pl-7`} inputMode="decimal" placeholder="Amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus />
        </div>
        <select className={`${select} w-full`} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as PaymentKind, amount: '' })}>
          {PAYMENT_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
        <select className={`${select} w-full`} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}>
          {PAYMENT_METHODS.filter((x) => x.key !== 'stripe').map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
        <input type="date" className={input} value={f.paid_at} onChange={(e) => setF({ ...f, paid_at: e.target.value })} />
      </div>
      <input className={input} placeholder="Note (optional): invoice number, what it was for" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="flex gap-2">
        <button onClick={() => void submit()} disabled={busy} className={btn.primary}>
          {busy ? 'Saving…' : 'Save payment'}
        </button>
        <button onClick={onDone} className={btn.secondary}>
          Cancel
        </button>
      </div>
      <p className="text-[11px] text-stone-400">Stripe payments arrive here on their own (webhook) or with Sync from Stripe. Only type in money that never touched Stripe.</p>
    </div>
  );
}

export function ContactCard({ a, onboardingLink, onCopy, onDeleted }: { a: Account; onboardingLink: string; onCopy: (text: string, msg: string) => Promise<void>; onDeleted?: () => void }) {
  const { team } = useStore();
  const staff = team.filter((t) => t.platform_role && t.active);
  const wa = waLink(a.contact_phone || a.whatsapp_number);
  const tel = telLink(a.contact_phone);
  const mail = mailLink(a.contact_email);
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <Label>Contact</Label>
        <select className="pill-select max-w-[160px] cursor-pointer rounded-md border border-transparent bg-transparent py-0.5 pl-1 text-xs text-stone-700 hover:border-stone-200" value={a.owner_id ?? ''} onChange={(e) => void patchAccount(a.id, { owner_id: e.target.value || null })} title="Who looks after this client">
          <option value="">Unassigned</option>
          {staff.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-stone-900">{a.contact_name || '—'}</p>
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className={`${btn.wa} h-7 px-2 text-xs`}>
            <WaIcon className="h-3.5 w-3.5" /> WhatsApp
          </a>
        )}
        {tel && (
          <a href={tel} className={`${btn.secondary} h-7 px-2 text-xs`}>
            <Icon name="phone" className="h-3.5 w-3.5" /> Call
          </a>
        )}
        {mail && (
          <a href={mail} className={`${btn.secondary} h-7 px-2 text-xs`}>
            <Icon name="mail" className="h-3.5 w-3.5" /> Email
          </a>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-y-1.5 text-xs sm:grid-cols-2">
        <Row k="Mobile" v={a.contact_phone} />
        <Row k="Email" v={a.contact_email} />
        <Row k="WhatsApp (business)" v={a.whatsapp_number} />
        <Row k="Website" v={a.website} href={a.website ?? undefined} />
        <Row k="Portal" v={`${window.location.host}{BASE}/c/${a.slug}`} />
        <div>
          <dt className="text-stone-400">Onboarding link</dt>
          <dd>
            <button onClick={() => void onCopy(onboardingLink, 'Onboarding link copied')} className="text-left text-stone-800 underline decoration-stone-300 hover:decoration-brand">
              Copy
            </button>
          </dd>
        </div>
      </dl>
      {onDeleted && (
        <div className="mt-3 flex justify-end border-t border-stone-100 pt-2">
          <DeleteClientButton a={a} onDone={onDeleted} />
        </div>
      )}
    </Card>
  );
}
function Row({ k, v, href }: { k: string; v?: string | null; href?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-stone-400">{k}</dt>
      <dd className="truncate text-stone-800">{href && v ? <a href={href.startsWith('http') ? href : `https://${href}`} target="_blank" rel="noreferrer" className="hover:text-brand">{v}</a> : v || '—'}</dd>
    </div>
  );
}
