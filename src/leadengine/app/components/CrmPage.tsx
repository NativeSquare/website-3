// Sales CRM (Sam, 9 Dec 2026): "a templated version of the one I've got, super-simplified… connect it to a B2B sub-account… the CRM
// updates GHL and GHL updates the CRM". One table of prospects (businesses the agency is trying to sign), nine statuses, a drawer
// per row, Won → becomes a client. GHL: connect once (Settings or the GHL button), pick the pipeline, map its stages; every change
// here is pushed straight away, GHL moves come back on Sync and on the 3-hourly cron. Table prospects, migration 0016.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createAccount, crmApi, toast, useStore } from '../lib/store';
import { source } from '../lib/source';
import { OPEN_STATUSES, PROSPECT_STATUS, PROSPECT_STATUSES, crmNumbers, ownerName, prospectGroup, type Prospect, type ProspectNote, type ProspectStatus } from '../lib/crm';
import type { GhlPipeline } from '../../server/_ghl';
import { fmtDate, gbp, num, pct, relTime } from '../lib/format';
import type { TeamMember } from '../lib/types';
import { Card, Icon, Pill, Sheet, Stat, btn, input, select } from './ui';

type Chip = 'open' | 'won' | 'lost' | 'all';
const CHIPS: { key: Chip; label: string }[] = [{ key: 'open', label: 'Pipeline' }, { key: 'won', label: 'Won' }, { key: 'lost', label: 'Lost' }, { key: 'all', label: 'All' }];
const SOURCES = ['manual', 'referral', 'outreach', 'inbound', 'ads', 'event', 'ghl'];
type Guessed = GhlPipeline & { guess: Record<string, ProspectStatus> };
type B2B = { connected: boolean; config: { location_name?: string; pipeline_name?: string; pipeline_id?: string; stages?: { id: string; name: string }[]; stage_map?: Record<string, ProspectStatus>; last_pull_at?: string; last_pull?: string; last_error?: string | null } };

export default function CrmPage({ onNav }: { onNav: (to: string) => void }) {
  const { me } = useStore();
  const [staff, setStaff] = useState<TeamMember[]>([]);
  const [rows, setRows] = useState<Prospect[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [chip, setChip] = useState<Chip>('open');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [ghlOpen, setGhlOpen] = useState(false);
  const [b2b, setB2b] = useState<B2B | null>(null);
  const [syncing, setSyncing] = useState(false);

  const reload = async () => {
    try { setRows(await source.loadProspects()); } catch (e) { toast((e as Error).message); }
    setLoaded(true);
  };
  const loadB2b = async () => {
    const r = await crmApi<B2B>({ action: 'b2b_status' }, { quiet: true });
    if (r.ok) setB2b({ connected: r.connected, config: r.config ?? {} });
  };
  useEffect(() => { void reload(); void loadB2b(); void source.loadStaff().then(setStaff).catch(() => undefined); return source.onTable('prospects', () => void reload()); }, []);

  const numbers = useMemo(() => crmNumbers(rows), [rows]);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((p) => (chip === 'all' || prospectGroup(p) === chip) && (!needle || [p.name, p.contact_name, p.email, p.phone, p.trade, p.area].filter(Boolean).join(' ').toLowerCase().includes(needle))), [rows, chip, needle]);
  const counts = useMemo(() => ({ open: rows.filter((p) => prospectGroup(p) === 'open').length, won: rows.filter((p) => prospectGroup(p) === 'won').length, lost: rows.filter((p) => prospectGroup(p) === 'lost').length, all: rows.length }), [rows]);

  /** Save a change; when GHL is connected, push it straight away. */
  const save = async (p: Prospect, patch: Partial<Prospect>, note?: string) => {
    const next = { ...p, ...patch };
    setRows((cur) => cur.map((x) => (x.id === p.id ? next : x)));
    try {
      await source.upsertProspect({ id: p.id, ...patch });
      if (note) await source.addProspectNote({ prospect_id: p.id, author_id: me?.id ?? null, kind: 'status', body: note });
      if (b2b?.connected && b2b.config.pipeline_id) void crmApi({ action: 'b2b_push', prospectId: p.id }, { quiet: true });
    } catch (e) {
      toast((e as Error).message);
      void reload();
    }
  };
  const setStatus = (p: Prospect, status: ProspectStatus) => {
    if (status === p.status) return;
    const now = new Date().toISOString();
    const patch: Partial<Prospect> = { status };
    if (status === 'won') patch.won_at = p.won_at ?? now;
    if (status === 'lost' || status === 'not_now') patch.lost_at = now;
    void save(p, patch, `${PROSPECT_STATUS[p.status]?.label ?? p.status} → ${PROSPECT_STATUS[status].label}`);
  };
  const sync = async () => {
    setSyncing(true);
    await crmApi({ action: 'b2b_pull' });
    setSyncing(false);
    void reload(); void loadB2b();
  };

  const selected = openId ? rows.find((p) => p.id === openId) ?? null : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-2">
          <h1 className="display text-2xl">Sales CRM</h1>
          <p className="text-xs text-stone-500">Businesses you are trying to sign. Won → they become a client.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button onClick={() => setGhlOpen(true)} className={`${btn.secondary} h-9`} title={b2b?.connected ? `GHL: ${b2b.config.location_name ?? 'connected'}${b2b.config.pipeline_name ? ` · ${b2b.config.pipeline_name}` : ''}` : 'Keep this in step with a GoHighLevel sub-account'}>
            <span className={`h-2 w-2 rounded-full ${b2b?.connected && b2b.config.pipeline_id ? 'bg-emerald-500' : b2b?.connected ? 'bg-amber-400' : 'bg-stone-300'}`} />
            <span className="hidden sm:inline">{b2b?.connected ? (b2b.config.pipeline_name ? `GHL · ${b2b.config.pipeline_name}` : 'GHL · pick pipeline') : 'Connect GHL'}</span>
            <span className="sm:hidden">GHL</span>
          </button>
          {b2b?.connected && b2b.config.pipeline_id && (
            <button onClick={() => void sync()} disabled={syncing} className={`${btn.secondary} h-9`} title={b2b.config.last_pull ?? 'Pull the latest from GHL'}>
              <Icon name="refresh" className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> <span className="hidden sm:inline">{syncing ? 'Syncing…' : 'Sync'}</span>
            </button>
          )}
          <button onClick={() => setAdding(true)} className={`${btn.primary} h-9`}><Icon name="plus" className="h-4 w-4" /> New prospect</button>
        </div>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="In the pipeline" value={num(numbers.open)} sub={numbers.overdue ? `${num(numbers.overdue)} follow-up${numbers.overdue === 1 ? '' : 's'} overdue` : 'open deals'} />
          <Stat label="Calls booked" value={num(numbers.calls)} sub="from today" />
          <Stat label="Won · this month" value={num(numbers.wonMonth)} sub={numbers.wonMonthValue > 0 ? `${gbp(numbers.wonMonthValue)} a month` : 'signed'} accent={numbers.wonMonth > 0} />
          <Stat label="Pipeline value" value={gbp(numbers.pipelineValue)} sub="a month, if every open deal signs" />
          <Stat label="Close rate" value={numbers.closeRate !== null ? pct(numbers.closeRate) : '—'} sub="won ÷ (won + lost)" />
          <Stat label="All time won" value={num(counts.won)} sub={`${num(counts.lost)} lost`} />
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-1.5">
        {CHIPS.map((c) => (
          <button key={c.key} onClick={() => setChip(c.key)} className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset transition ${chip === c.key ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-600 ring-stone-200 hover:bg-stone-50'}`}>
            {c.label} <span className={chip === c.key ? 'text-stone-300' : 'text-stone-400'}>{counts[c.key]}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-56">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
          <input className={`${input} h-9 pl-8`} placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {!loaded ? (
        <Card><p className="px-4 py-10 text-center text-sm text-stone-400">Loading…</p></Card>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-200 bg-white px-6 py-10 text-center text-sm text-stone-500">
          {rows.length === 0 ? <>Nobody in the pipeline yet. Press <b>New prospect</b>, or connect GHL and press Sync. In chat: "add a prospect: Smith Heating & Air, Dallas, (555) 123-4567".</> : q ? 'No prospects match.' : 'Nothing in this group.'}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-stone-100 bg-stone-50">
                  {['Business', 'Contact', 'Status', 'Owner', 'Value / mo', 'Next', 'Updated'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {shown.map((p) => {
                  const overdue = p.next_at && new Date(p.next_at).getTime() < Date.now() && prospectGroup(p) === 'open';
                  return (
                    <tr key={p.id} className="cursor-pointer hover:bg-stone-50" onClick={() => setOpenId(p.id)}>
                      <td className="px-4 py-3 align-middle">
                        <p className="truncate font-bold text-stone-900">{p.name}{p.account_id && <span className="ml-1.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">Client</span>}</p>
                        <p className="truncate text-[11px] text-stone-500">{[p.trade, p.area].filter(Boolean).join(' · ') || p.source}</p>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <p className="truncate text-stone-800">{p.contact_name || <span className="text-stone-300">—</span>}</p>
                        <p className="truncate text-[11px] text-stone-500">{p.phone || p.email || ''}</p>
                      </td>
                      <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <StatusSelect value={p.status} onChange={(s) => setStatus(p, s)} />
                      </td>
                      <td className="px-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <select className={`${select} h-8 max-w-[150px] py-0 text-xs`} value={p.owner_id ?? ''} onChange={(e) => void save(p, { owner_id: e.target.value || null })}>
                          <option value="">Unassigned</option>
                          {staff.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </td>
                      <td className="px-4 py-3 align-middle tabular-nums text-stone-700">{Number(p.value_gbp) > 0 ? gbp(Number(p.value_gbp)) : <span className="text-stone-300">—</span>}</td>
                      <td className="px-4 py-3 align-middle">
                        {p.status === 'call_booked' && p.call_at ? (
                          <p className="text-xs text-violet-800">Call {fmtDate(p.call_at)} {new Date(p.call_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
                        ) : p.next_action || p.next_at ? (
                          <p className={`truncate text-xs ${overdue ? 'font-semibold text-red-600' : 'text-stone-700'}`}>{p.next_action || 'Follow up'}{p.next_at ? ` · ${fmtDate(p.next_at)}` : ''}</p>
                        ) : <span className="text-stone-300">—</span>}
                      </td>
                      <td className="px-4 py-3 align-middle text-xs text-stone-400">{relTime(p.updated_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {selected && <ProspectSheet p={selected} staff={staff} onClose={() => setOpenId(null)} onSave={save} onStatus={setStatus} onNav={onNav} ghl={b2b} />}
      {adding && <NewProspect onClose={() => setAdding(false)} onCreated={(p) => { setAdding(false); setRows((cur) => [p, ...cur]); if (b2b?.connected && b2b.config.pipeline_id) void crmApi({ action: 'b2b_push', prospectId: p.id }, { quiet: true }); }} />}
      {ghlOpen && <GhlSheet b2b={b2b} onClose={() => { setGhlOpen(false); void loadB2b(); }} onSynced={() => void reload()} />}
    </div>
  );
}

function StatusSelect({ value, onChange, big }: { value: ProspectStatus; onChange: (s: ProspectStatus) => void; big?: boolean }) {
  const m = PROSPECT_STATUS[value];
  return (
    <span className={`relative inline-flex items-center rounded-full ring-1 ring-inset ${m.pill}`}>
      <span className={`ml-2 h-1.5 w-1.5 rounded-full ${m.dot}`} />
      <select value={value} onChange={(e) => onChange(e.target.value as ProspectStatus)} className={`appearance-none bg-transparent py-0.5 pl-1.5 pr-6 font-semibold focus:outline-none ${big ? 'text-sm' : 'text-[11px]'}`}>
        {PROSPECT_STATUSES.map((s) => <option key={s} value={s}>{PROSPECT_STATUS[s].label}</option>)}
      </select>
      <Icon name="chevron" className="pointer-events-none absolute right-1.5 h-3 w-3 opacity-60" />
    </span>
  );
}

const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

function ProspectSheet({ p, staff, onClose, onSave, onStatus, onNav, ghl }: { p: Prospect; staff: TeamMember[]; onClose: () => void; onSave: (p: Prospect, patch: Partial<Prospect>, note?: string) => Promise<void>; onStatus: (p: Prospect, s: ProspectStatus) => void; onNav: (to: string) => void; ghl: B2B | null }) {
  const { me, accounts } = useStore();
  const [f, setF] = useState({ name: p.name, contact_name: p.contact_name ?? '', phone: p.phone ?? '', email: p.email ?? '', trade: p.trade ?? '', area: p.area ?? '', website: p.website ?? '', source: p.source, value: p.value_gbp ? String(p.value_gbp) : '', call_at: toLocal(p.call_at), next_action: p.next_action ?? '', next_at: toLocal(p.next_at), notes: p.notes ?? '' });
  const [notes, setNotes] = useState<ProspectNote[] | null>(null);
  const [newNote, setNewNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void source.loadProspectNotes(p.id).then(setNotes); }, [p.id]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const patch: Partial<Prospect> = {
    name: f.name.trim() || p.name, contact_name: f.contact_name.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, trade: f.trade.trim() || null, area: f.area.trim() || null,
    website: f.website.trim() || null, source: f.source, value_gbp: Number(f.value.replace(/[$,\s]/g, '')) || 0, call_at: fromLocal(f.call_at), next_action: f.next_action.trim() || null, next_at: fromLocal(f.next_at), notes: f.notes.trim() || null,
  };
  const dirty = (Object.keys(patch) as (keyof Prospect)[]).some((k) => (patch[k] ?? null) !== (p[k] ?? null) && !(k === 'value_gbp' && Number(patch.value_gbp) === Number(p.value_gbp)));
  const saveAll = async () => { setBusy(true); await onSave(p, patch); setBusy(false); };
  const addNote = async () => {
    const body = newNote.trim();
    if (!body) return;
    const n = await source.addProspectNote({ prospect_id: p.id, author_id: me?.id ?? null, kind: 'note', body });
    setNotes((cur) => [n, ...(cur ?? [])]);
    setNewNote('');
  };
  const client = p.account_id ? accounts.find((a) => a.id === p.account_id) ?? null : null;
  const convert = async () => {
    if (!window.confirm(`Make ${p.name} a client? This creates their record, onboarding checklist and Drive folders, and marks the deal Won.`)) return;
    setBusy(true);
    try {
      const a = await createAccount({ name: patch.name ?? p.name, trade: patch.trade ?? undefined, area: patch.area ?? undefined, contact_name: patch.contact_name ?? undefined, contact_email: patch.email ?? undefined, contact_phone: patch.phone ?? undefined, website: patch.website ?? undefined });
      await onSave(p, { ...patch, account_id: a.id, status: 'won', won_at: p.won_at ?? new Date().toISOString() }, `Won · now a client (${a.name})`);
      onClose();
      onNav(`/clients/${a.slug}`);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  const ghlLink = ghl?.connected && p.ghl_contact_id && ghl.config ? `https://app.gohighlevel.com/v2/location/${(ghl.config as { location_id?: string }).location_id ?? ''}/contacts/detail/${p.ghl_contact_id}` : null;
  return (
    <Sheet
      wide
      title={<span className="flex items-center gap-2"><span className="truncate">{p.name}</span>{client && <Pill cls="bg-emerald-50 text-emerald-800 ring-emerald-200">Client</Pill>}</span>}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {client ? (
              <button onClick={() => onNav(`/clients/${client.slug}`)} className={btn.secondary}><Icon name="layers" className="h-4 w-4" /> Open client</button>
            ) : (
              <button onClick={() => void convert()} disabled={busy} className={btn.secondary} title="Creates the client record and marks this Won"><Icon name="spark" className="h-4 w-4" /> Make them a client</button>
            )}
            {ghlLink && <a href={ghlLink} target="_blank" rel="noreferrer" className={btn.secondary}><Icon name="external" className="h-4 w-4" /> Open in GHL</a>}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className={btn.secondary}>Close</button>
            <button onClick={() => void saveAll()} disabled={busy || !dirty} className={btn.dark}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusSelect value={p.status} onChange={(s) => onStatus(p, s)} big />
          <span className="text-xs text-stone-500">{PROSPECT_STATUS[p.status].hint}</span>
          <span className="ml-auto text-[11px] text-stone-400">{p.source === 'ghl' ? 'From GHL' : `Added ${relTime(p.created_at)}`}{p.ghl_synced_at ? ` · GHL synced ${relTime(p.ghl_synced_at)}` : ''}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Business"><input className={input} value={f.name} onChange={set('name')} /></Field>
          <Field label="Contact name"><input className={input} value={f.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="Mobile"><input className={input} inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className={input} type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="What they do"><input className={input} value={f.trade} onChange={set('trade')} placeholder="e.g. HVAC" /></Field>
          <Field label="Area"><input className={input} value={f.area} onChange={set('area')} placeholder="e.g. Dallas" /></Field>
          <Field label="Website"><input className={input} value={f.website} onChange={set('website')} /></Field>
          <Field label="Source"><select className={`${select} w-full`} value={f.source} onChange={set('source')}>{[...new Set([...SOURCES, f.source])].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          <Field label="Owner">
            <select className={`${select} w-full`} value={p.owner_id ?? ''} onChange={(e) => void onSave(p, { owner_id: e.target.value || null })}>
              <option value="">Unassigned</option>
              {staff.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Worth a month ($)"><input className={input} inputMode="decimal" value={f.value} onChange={set('value')} placeholder="e.g. 497" /></Field>
          <Field label="Call booked for"><input className={input} type="datetime-local" value={f.call_at} onChange={set('call_at')} /></Field>
          <Field label="Next action · when">
            <div className="flex gap-2"><input className={input} value={f.next_action} onChange={set('next_action')} placeholder="e.g. Send the proposal" /><input className={`${input} w-40 shrink-0`} type="datetime-local" value={f.next_at} onChange={set('next_at')} /></div>
          </Field>
        </div>
        <Field label="About them"><textarea className={`${input} min-h-[64px]`} value={f.notes} onChange={set('notes')} placeholder="What they said, what they need, who decides" /></Field>
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Updates</p>
          <div className="flex gap-2">
            <input className={input} value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Add an update… (Enter)" onKeyDown={(e) => { if (e.key === 'Enter') void addNote(); }} />
            <button onClick={() => void addNote()} disabled={!newNote.trim()} className={btn.secondary}>Add</button>
          </div>
          <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
            {(notes ?? []).map((n) => (
              <li key={n.id} className={`rounded-lg px-3 py-2 text-xs ${n.kind === 'note' ? 'bg-stone-50 text-stone-800' : 'text-stone-500'}`}>
                <span>{n.body}</span> <span className="text-stone-400">· {relTime(n.created_at)}{n.author_id ? ` · ${ownerName(staff, n.author_id) ?? ''}` : ''}</span>
              </li>
            ))}
            {notes && notes.length === 0 && <li className="text-xs text-stone-400">No updates yet.</li>}
          </ul>
        </div>
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs text-stone-500">{label}<div className="mt-1">{children}</div></label>;
}

function NewProspect({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Prospect) => void }) {
  const { me } = useStore();
  const [f, setF] = useState({ name: '', contact_name: '', phone: '', email: '', trade: '', area: '', source: 'manual', value: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    if (f.name.trim().length < 2) return toast('Give the business a name');
    setBusy(true);
    try {
      const p = await source.upsertProspect({ name: f.name.trim(), contact_name: f.contact_name.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, trade: f.trade.trim() || null, area: f.area.trim() || null, source: f.source, value_gbp: Number(f.value.replace(/[$,\s]/g, '')) || 0, status: 'new', created_by: me?.id ?? null });
      await source.addProspectNote({ prospect_id: p.id, author_id: me?.id ?? null, kind: 'system', body: 'Added by hand' });
      onCreated(p);
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Sheet title="New prospect" onClose={onClose} footer={<div className="flex gap-2"><button onClick={onClose} className={`${btn.secondary} flex-1`}>Cancel</button><button onClick={() => void submit()} disabled={busy} className={`${btn.primary} flex-1`}>{busy ? 'Adding…' : 'Add to pipeline'}</button></div>}>
      <div className="space-y-2">
        <input className={input} placeholder="Business name" value={f.name} onChange={set('name')} autoFocus />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} placeholder="Contact name" value={f.contact_name} onChange={set('contact_name')} />
          <input className={input} placeholder="Mobile" inputMode="tel" value={f.phone} onChange={set('phone')} />
        </div>
        <input className={input} placeholder="Email" type="email" value={f.email} onChange={set('email')} />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} placeholder="What they do (e.g. HVAC)" value={f.trade} onChange={set('trade')} />
          <input className={input} placeholder="Area (e.g. Dallas)" value={f.area} onChange={set('area')} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select className={`${select} w-full`} value={f.source} onChange={set('source')}>{SOURCES.filter((s) => s !== 'ghl').map((s) => <option key={s} value={s}>{s}</option>)}</select>
          <input className={input} placeholder="Worth a month ($)" inputMode="decimal" value={f.value} onChange={set('value')} />
        </div>
      </div>
    </Sheet>
  );
}

/** Connect the agency's own GHL sub-account, pick the pipeline, map its stages to our statuses. */
function GhlSheet({ b2b, onClose, onSynced }: { b2b: B2B | null; onClose: () => void; onSynced: () => void }) {
  const [loc, setLoc] = useState('');
  const [pit, setPit] = useState('');
  const [busy, setBusy] = useState(false);
  const [pipelines, setPipelines] = useState<Guessed[] | null>(null);
  const [pick, setPick] = useState<string>(b2b?.config.pipeline_id ?? '');
  const [map, setMap] = useState<Record<string, ProspectStatus | ''>>({});
  const connected = !!b2b?.connected;
  const cfg = b2b?.config ?? {};
  const loadPipelines = async () => {
    setBusy(true);
    const r = await crmApi<{ pipelines?: Guessed[] }>({ action: 'b2b_pipelines' }, { quiet: true });
    setBusy(false);
    if (r.ok && r.pipelines) { setPipelines(r.pipelines); seed(r.pipelines, cfg.pipeline_id ?? r.pipelines[0]?.id ?? ''); }
    else toast(r.error ?? 'Could not load pipelines');
  };
  const seed = (ps: Guessed[], id: string) => {
    setPick(id);
    const p = ps.find((x) => x.id === id);
    if (!p) return;
    const m: Record<string, ProspectStatus | ''> = {};
    for (const s of p.stages) m[s.id] = (cfg.pipeline_id === id ? cfg.stage_map?.[s.id] : undefined) ?? p.guess[s.id] ?? '';
    setMap(m);
  };
  const connect = async () => {
    setBusy(true);
    const r = await crmApi<{ pipelines?: Guessed[] }>({ action: 'b2b_connect', location_id: loc.trim(), pit: pit.trim() });
    setBusy(false);
    if (r.ok && r.pipelines) { setPit(''); setPipelines(r.pipelines); seed(r.pipelines, r.pipelines[0]?.id ?? ''); }
  };
  const save = async () => {
    setBusy(true);
    const clean: Record<string, ProspectStatus> = {};
    for (const [k, v] of Object.entries(map)) if (v) clean[k] = v;
    const r = await crmApi({ action: 'b2b_save', pipeline_id: pick, stage_map: clean });
    if (r.ok) { const s = await crmApi({ action: 'b2b_pull' }); if (s.ok) onSynced(); onClose(); }
    setBusy(false);
  };
  const disconnect = async () => {
    if (!window.confirm('Disconnect GHL? Prospects stay here; nothing is deleted.')) return;
    setBusy(true); await crmApi({ action: 'b2b_disconnect' }); setBusy(false); onClose();
  };
  const current = pipelines?.find((p) => p.id === pick) ?? null;
  return (
    <Sheet wide title="GoHighLevel sub-account" onClose={onClose} footer={
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>{connected && <button onClick={() => void disconnect()} disabled={busy} className={`${btn.secondary} text-red-700`}>Disconnect</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className={btn.secondary}>Close</button>
          {!connected ? (
            <button onClick={() => void connect()} disabled={busy || !loc.trim() || !pit.trim()} className={btn.dark}>{busy ? 'Checking…' : 'Connect'}</button>
          ) : pipelines ? (
            <button onClick={() => void save()} disabled={busy || !pick} className={btn.dark}>{busy ? 'Saving…' : 'Save and sync'}</button>
          ) : (
            <button onClick={() => void loadPipelines()} disabled={busy} className={btn.dark}>{busy ? 'Loading…' : cfg.pipeline_id ? 'Change pipeline or mapping' : 'Pick the pipeline'}</button>
          )}
        </div>
      </div>
    }>
      <div className="space-y-4 text-sm text-stone-700">
        {!connected ? (
          <>
            <p className="text-xs text-stone-500">Your <b>own</b> sub-account, the one your sales pipeline lives in. In GHL: Settings → Business Profile for the Location ID; Settings → Private Integrations → New, with scopes <b>contacts</b> (read + write), <b>opportunities</b> (read + write) and <b>locations</b> (read). Paste the token once; it stays on the server.</p>
            <Field label="Location ID"><input className={input} value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="e.g. 5Dh3…" /></Field>
            <Field label="Private integration token"><input className={input} type="password" autoComplete="off" value={pit} onChange={(e) => setPit(e.target.value)} placeholder="pit-…" /></Field>
          </>
        ) : (
          <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs">
            <p><span className="font-semibold text-stone-900">{cfg.location_name ?? 'Connected'}</span>{cfg.pipeline_name ? <> · pipeline <span className="font-semibold text-stone-900">{cfg.pipeline_name}</span> · {Object.keys(cfg.stage_map ?? {}).length} of {cfg.stages?.length ?? 0} stages mapped</> : ' · no pipeline picked yet'}</p>
            {cfg.last_pull && <p className="mt-0.5 text-stone-500">Last sync: {cfg.last_pull}{cfg.last_pull_at ? ` · ${relTime(cfg.last_pull_at)}` : ''}</p>}
            {cfg.last_error && <p className="mt-0.5 text-red-600">Last error: {cfg.last_error}</p>}
            <p className="mt-1 text-stone-500">Changes here go to GHL straight away. Cards moved in GHL come back on Sync and every 3 hours.</p>
          </div>
        )}
        {pipelines && (
          <div className="space-y-3">
            <Field label="Pipeline">
              <select className={`${select} w-full`} value={pick} onChange={(e) => seed(pipelines, e.target.value)}>
                {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.stages.length} stages</option>)}
              </select>
            </Field>
            {current && (
              <div>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Each GHL stage → our status</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {current.stages.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs">
                      <span className="w-1/2 truncate text-stone-800" title={s.name}>{s.name}</span>
                      <select className={`${select} h-8 flex-1 py-0 text-xs`} value={map[s.id] ?? ''} onChange={(e) => setMap({ ...map, [s.id]: e.target.value as ProspectStatus | '' })}>
                        <option value="">(leave as is)</option>
                        {PROSPECT_STATUSES.map((st) => <option key={st} value={st}>{PROSPECT_STATUS[st].label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-stone-400">A stage left as "(leave as is)" never changes a status here. Our statuses: {OPEN_STATUSES.map((s) => PROSPECT_STATUS[s].label).join(', ')}, Won, Not now, Lost.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
