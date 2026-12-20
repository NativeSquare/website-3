import { useEffect, useMemo, useRef, useState } from 'react';
import { setOwner, setStatus, useStore } from '../lib/store';
import { DISPLAY_GROUPS, SOURCES, STATUSES, displayGroup, sourceLabel, statusMeta } from '../lib/types';
import type { Lead, LeadStatus, Note } from '../lib/types';
import { nextBooking } from '../lib/metrics';
import { fmtDay, fmtTime, relTime, telLink, waLink } from '../lib/format';
import { Icon, OwnerSelect, StatusPill, StatusSelect, WaIcon, btn, input, select } from './ui';

type Sort = 'newest' | 'booking' | 'updated' | 'name';
type GroupKey = 'open' | 'won' | 'lost';
const groupStatuses = (g: GroupKey): LeadStatus[] => STATUSES.filter((s) => displayGroup(s.group) === g).map((s) => s.key);

/** ?status=x or ?group=open (dashboard shortcuts) pre-tick the filter. Nothing ticked = every lead, the default. */
function fromParams(p: URLSearchParams): Set<LeadStatus> {
  const s = p.get('status') as LeadStatus | null;
  const g = p.get('group') as GroupKey | 'all' | null;
  if (s) return new Set([s]);
  if (g && g !== 'all') return new Set(groupStatuses(g));
  return new Set();
}

export default function LeadsPage({ onOpen, onAdd, params, onNav }: { onOpen: (id: string) => void; onAdd: () => void; params: URLSearchParams; onNav: (to: string) => void }) {
  const { leads: allLeads, notes, team, bookings, ads, campaigns, campaignsSupported } = useStore();
  const filterSlug = params.get('filterCampaign');
  const leads = useMemo(() => {
    if (!filterSlug || !campaignsSupported || campaigns.length < 2) return allLeads;
    const camp = campaigns.find((c) => c.slug === filterSlug);
    if (!camp) return allLeads;
    return allLeads.filter((l) =>
      camp.is_primary
        ? l.campaign_id === null || l.campaign_id === camp.id
        : l.campaign_id === camp.id
    );
  }, [allLeads, filterSlug, campaigns, campaignsSupported]);
  const [picked, setPicked] = useState<Set<LeadStatus>>(() => fromParams(params));
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const [owner, setOwnerF] = useState<string>('all');
  const [src, setSrc] = useState<string>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('newest');

  useEffect(() => {
    setPicked(fromParams(params));
  }, [params]);
  useEffect(() => {
    if (!filterOpen) return;
    const h = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [filterOpen]);

  const lastNote = useMemo(() => {
    const m = new Map<string, Note>();
    for (const n of notes) if (n.kind === 'note' && !m.has(n.lead_id)) m.set(n.lead_id, n);
    return m;
  }, [notes]);

  const counts = useMemo(() => {
    const byGroup: Record<GroupKey, number> = { open: 0, won: 0, lost: 0 };
    const byStatus: Partial<Record<LeadStatus, number>> = {};
    for (const l of leads) {
      byGroup[displayGroup(statusMeta(l.status).group)] += 1;
      byStatus[l.status] = (byStatus[l.status] ?? 0) + 1;
    }
    return { byGroup, byStatus };
  }, [leads]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = leads.filter((l) => {
      if (picked.size > 0 && !picked.has(l.status)) return false;
      if (owner === 'none' ? l.owner_id !== null : owner !== 'all' && l.owner_id !== owner) return false;
      if (src !== 'all' && l.source !== src) return false;
      if (!needle) return true;
      return [l.name, l.email, l.phone, l.interest, lastNote.get(l.id)?.body].filter(Boolean).join(' ').toLowerCase().includes(needle);
    });
    const nb = (l: Lead) => nextBooking(l.id, bookings)?.at ?? '';
    const cmp: Record<Sort, (a: Lead, b: Lead) => number> = {
      newest: (a, b) => b.created_at.localeCompare(a.created_at),
      updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
      name: (a, b) => a.name.localeCompare(b.name),
      booking: (a, b) => (nb(b) || '9').localeCompare(nb(a) || '9') * -1,
    };
    return out.sort(cmp[sort]);
  }, [leads, picked, owner, src, q, sort, lastNote, bookings]);

  const toggle = (k: LeadStatus) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const toggleGroup = (g: GroupKey) => {
    const ks = groupStatuses(g);
    setPicked((p) => {
      const all = ks.every((k) => p.has(k));
      const n = new Set(p);
      for (const k of ks) if (all) n.delete(k); else n.add(k);
      return n;
    });
  };
  const clear = () => {
    setPicked(new Set());
    setFilterOpen(false);
    if (params.toString()) onNav('/leads');
  };
  const summary = picked.size === 0 ? 'All leads' : picked.size === 1 ? statusMeta([...picked][0]).label : `${picked.size} statuses`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display mr-2 text-2xl">Leads</h1>
        <div className="relative" ref={filterRef}>
          <button
            type="button"
            onClick={() => setFilterOpen((o) => !o)}
            className={`inline-flex h-9 items-center gap-2 rounded-lg border bg-white px-3 text-sm font-medium transition ${picked.size ? 'border-ink text-ink' : 'border-stone-300 text-stone-700 hover:bg-stone-50'}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5h18l-7 8v5l-4 2v-7L3 5z" />
            </svg>
            {summary}
            <span className={`rounded-full px-1.5 text-[10px] font-bold ${picked.size ? 'bg-ink text-white' : 'bg-stone-100 text-stone-500'}`}>{list.length}</span>
          </button>
          {filterOpen && (
            <div className="pop-in absolute left-0 top-11 z-30 w-72 rounded-xl border border-stone-200 bg-white p-2 shadow-xl">
              <label className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-sm font-semibold hover:bg-stone-50">
                <span className="flex items-center gap-2">
                  <input type="checkbox" checked={picked.size === 0} onChange={clear} className="h-4 w-4 accent-[rgb(var(--le-ink))]" /> All leads
                </span>
                <span className="text-xs text-stone-400">{leads.length}</span>
              </label>
              {DISPLAY_GROUPS.map((g) => (
                <div key={g.key} className="mt-1 border-t border-stone-100 pt-1">
                  <button type="button" onClick={() => toggleGroup(g.key)} className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400 hover:bg-stone-50 hover:text-stone-700" title="Tick or untick the whole group">
                    {g.label} <span>{counts.byGroup[g.key]}</span>
                  </button>
                  {STATUSES.filter((s) => displayGroup(s.group) === g.key).map((s) => (
                    <label key={s.key} className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-stone-50">
                      <span className="flex items-center gap-2">
                        <input type="checkbox" checked={picked.has(s.key)} onChange={() => toggle(s.key)} className="h-4 w-4 accent-[rgb(var(--le-ink))]" />
                        <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
                        {s.label}
                      </span>
                      <span className="text-xs text-stone-400">{counts.byStatus[s.key] ?? 0}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="relative w-full sm:w-64">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
          <input className={`${input} h-9 pl-8`} placeholder="Search name, phone, notes…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={select} value={owner} onChange={(e) => setOwnerF(e.target.value)}>
          <option value="all">Everyone</option>
          {team.filter((t) => t.active).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          <option value="none">Unassigned</option>
        </select>
        <select className={select} value={src} onChange={(e) => setSrc(e.target.value)}>
          <option value="all">All sources</option>
          {SOURCES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select className={select} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="newest">Newest first</option>
          <option value="booking">By booking</option>
          <option value="updated">Recently updated</option>
          <option value="name">Name A–Z</option>
        </select>
        <button onClick={onAdd} className={`${btn.primary} ml-auto hidden h-9 md:inline-flex`}>
          <Icon name="plus" className="h-4 w-4" /> Add lead
        </button>
      </div>
      {picked.size > 0 && (
        <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {[...picked].map((k) => {
            const s = statusMeta(k);
            return (
              <button key={k} onClick={() => toggle(k)} title="Remove from filter" className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${s.pill}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
                {s.short} {counts.byStatus[k] ?? 0} <span className="opacity-50">×</span>
              </button>
            );
          })}
          <button onClick={clear} className={btn.ghost}>
            Clear
          </button>
        </div>
      )}

      {/* Phone: cards */}
      <ul className="space-y-2 pb-16 md:hidden">
        {list.map((l, i) => {
          const nb = nextBooking(l.id, bookings);
          const note = lastNote.get(l.id);
          const wa = waLink(l.phone);
          const tel = telLink(l.phone);
          return (
            <li key={l.id} onClick={() => onOpen(l.id)} className="rise rounded-xl border border-stone-200 bg-white p-3 shadow-sm active:bg-stone-50" style={{ borderLeftWidth: 4, borderLeftColor: statusMeta(l.status).accent, animationDelay: `${Math.min(i, 12) * 25}ms` }}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{l.name}</p>
                  <p className="truncate text-xs text-stone-500">
                    {l.ad_id ? ads.find((a) => a.id === l.ad_id)?.name ?? 'Meta ad' : sourceLabel(l.source)}
                    {l.interest ? ` · ${l.interest}` : ''}
                  </p>
                </div>
                <StatusPill status={l.status} short />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-xs text-stone-500">{nb ? <span className="font-medium text-sky-700">📅 {fmtDay(nb.at)} {fmtTime(nb.at)}</span> : note ? note.body : `Added ${relTime(l.created_at)}`}</p>
                {tel && (
                  <a href={tel} onClick={(e) => e.stopPropagation()} className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-stone-700" aria-label="Call">
                    <Icon name="phone" className="h-4 w-4" />
                  </a>
                )}
                {wa && (
                  <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#25D366] text-white" aria-label="WhatsApp">
                    <WaIcon />
                  </a>
                )}
              </div>
            </li>
          );
        })}
        {list.length === 0 && <li className="rounded-xl border border-stone-200 bg-white px-4 py-10 text-center text-sm text-stone-400">No leads match.</li>}
      </ul>

      {/* Desktop: table */}
      <div className="hidden overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
            <tr className="h-9">
              <th className="px-3">Lead</th>
              <th className="px-3">Status</th>
              <th className="px-3">Owner</th>
              <th className="px-3">Source</th>
              <th className="px-3">Next booking</th>
              <th className="hidden px-3 xl:table-cell">Last note</th>
              <th className="px-3 text-right">Added</th>
              <th className="w-10 px-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((l, i) => {
              const m = statusMeta(l.status);
              const nb = nextBooking(l.id, bookings);
              const ad = l.ad_id ? ads.find((a) => a.id === l.ad_id) : null;
              const wa = waLink(l.phone);
              return (
                <tr key={l.id} onClick={() => onOpen(l.id)} className={`rise h-12 cursor-pointer border-t border-stone-100 transition-colors ${m.row}`} style={{ boxShadow: `inset 3px 0 0 ${m.accent}`, animationDelay: `${Math.min(i, 15) * 20}ms` }}>
                  <td className="max-w-[220px] px-3">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="truncate text-xs text-stone-500">{l.interest ?? l.phone ?? l.email ?? ''}</p>
                  </td>
                  <td className="px-3">
                    <StatusSelect value={l.status} onChange={(s) => setStatus(l.id, s)} />
                  </td>
                  <td className="px-3">
                    <OwnerSelect value={l.owner_id} team={team} onChange={(id) => setOwner(l.id, id)} />
                  </td>
                  <td className="max-w-[200px] px-3">
                    {ad ? (
                      <span className="flex items-center gap-1.5 text-xs">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: ad.swatch }} />
                        <span className="truncate">{ad.name}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-stone-600">{sourceLabel(l.source)}</span>
                    )}
                  </td>
                  <td className="px-3 text-xs">{nb ? <span className="font-medium text-sky-700">{fmtDay(nb.at)} · {fmtTime(nb.at)}</span> : <span className="text-stone-300">—</span>}</td>
                  <td className="hidden max-w-[260px] truncate px-3 text-xs text-stone-500 xl:table-cell">{lastNote.get(l.id)?.body ?? ''}</td>
                  <td className="px-3 text-right text-xs text-stone-500">{relTime(l.created_at)}</td>
                  <td className="px-2">
                    {wa && (
                      <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-white" title="WhatsApp">
                        <WaIcon className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
            {list.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-12 text-center text-sm text-stone-400">
                  No leads match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <button onClick={onAdd} className="fixed bottom-20 right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg md:hidden" aria-label="Add lead">
        <Icon name="plus" className="h-6 w-6" />
      </button>
    </div>
  );
}
