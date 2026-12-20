import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createMember, deleteMember, patchMember, useStore } from '../lib/store';
import { planById } from '../lib/store';
import { MEMBER_STATUS, SOURCES, sourceLabel } from '../lib/types';
import type { Member, MemberStatus } from '../lib/types';
import { range, inRange } from '../lib/metrics';
import { VOCAB } from '../lib/vocab';
import { fmtDate, fromLocalInput, gbp, mailLink, num, pct, relTime, telLink, toLocalInput, waLink } from '../lib/format';
import { Avatar, Card, Icon, Label, Pill, Sheet, Stat, WaIcon, btn, input, select } from './ui';

type Filter = 'active' | 'paused' | 'cancelled' | 'all';
type Kind = 'all' | 'membership' | 'intro' | 'credits';

export default function MembersPage({ onOpen }: { onOpen: (id: string) => void }) {
  const { members, team, ads } = useStore();
  const [filter, setFilter] = useState<Filter>('active');
  const [kind, setKind] = useState<Kind>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const stats = useMemo(() => {
    const active = members.filter((m) => m.status === 'active');
    const mrr = active.reduce((a, m) => a + m.mrr_gbp, 0);
    const month = range('month');
    const joined = members.filter((m) => inRange(month)(m.started_at)).length;
    const churned = members.filter((m) => m.status === 'cancelled' && inRange(month)(m.cancelled_at)).length;
    const fromAds = active.filter((m) => m.ad_id).length;
    const quiet = active.filter((m) => m.last_visit_at && Date.now() - new Date(m.last_visit_at).getTime() > 14 * 86400000).length;
    const oneOff = active.reduce((a, m) => a + m.one_off_gbp, 0);
    return { active: active.length, mrr, oneOff, joined, churned, fromAds, quiet };
  }, [members]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return members
      .filter((m) => (filter === 'all' || m.status === filter) && (kind === 'all' || planById(m.plan_id)?.kind === kind) && (!needle || [m.name, m.email, m.phone].filter(Boolean).join(' ').toLowerCase().includes(needle)))
      .sort((a, b) => b.started_at.localeCompare(a.started_at));
  }, [members, filter, kind, q]);

  const counts = { active: members.filter((m) => m.status === 'active').length, paused: members.filter((m) => m.status === 'paused').length, cancelled: members.filter((m) => m.status === 'cancelled').length, all: members.length };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display text-2xl">{VOCAB.many}</h1>
        <div className="relative w-full sm:w-56">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-stone-400" />
          <input className={`${input} h-9 pl-8`} placeholder={`Search ${VOCAB.many.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {VOCAB.recurring && (
          <select className={select} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="all">All plans</option>
            <option value="membership">Memberships</option>
            <option value="intro">Intro offers</option>
            <option value="credits">Class credits</option>
          </select>
        )}
        <button onClick={() => setAdding(true)} className={`${btn.primary} ml-auto h-9`}>
          <Icon name="plus" className="h-4 w-4" /> <span className="hidden sm:inline">Add {VOCAB.one}</span>
        </button>
      </div>

      <Card>
        {VOCAB.recurring ? (
          <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label={VOCAB.wonTile} value={num(stats.active)} sub={`${pct(stats.active ? stats.fromAds / stats.active : null)} from ads`} />
            <Stat label="Monthly recurring" value={gbp(stats.mrr)} sub={`active ${VOCAB.deal.toLowerCase()}s`} accent />
            <Stat label="Joined this month" value={num(stats.joined)} accent />
            <Stat label="Cancelled this month" value={num(stats.churned)} sub={pct(stats.active ? stats.churned / stats.active : null) + ' churn'} />
            <Stat label={`Avg per ${VOCAB.one}`} value={stats.active ? gbp(stats.mrr / stats.active) : '—'} sub="per month" />
            <Stat label={`Quiet ${VOCAB.many.toLowerCase()}`} value={num(stats.quiet)} sub="no visit in 14 days" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-px bg-stone-200 lg:grid-cols-4">
            <Stat label={VOCAB.wonTile} value={num(stats.active)} sub={`${pct(stats.active ? stats.fromAds / stats.active : null)} from ads`} />
            <Stat label="Revenue" value={gbp(stats.oneOff)} sub={`${VOCAB.many.toLowerCase()} won`} accent />
            <Stat label="Won this month" value={num(stats.joined)} sub={`new ${VOCAB.many.toLowerCase()}`} accent />
            <Stat label={`Avg ${VOCAB.deal.toLowerCase()} value`} value={stats.active ? gbp(stats.oneOff / stats.active) : '—'} sub={`per ${VOCAB.one}`} />
          </div>
        )}
      </Card>

      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {(['active', 'paused', 'cancelled', 'all'] as Filter[]).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${filter === f ? 'bg-ink text-white ring-ink' : 'bg-white text-stone-600 ring-stone-200'}`}>
            {f === 'all' ? 'All' : MEMBER_STATUS[f].label} <span className={filter === f ? 'text-stone-300' : 'text-stone-400'}>{counts[f]}</span>
          </button>
        ))}
      </div>

      {/* Phone cards */}
      <ul className="space-y-2 md:hidden">
        {list.map((m) => {
          const plan = planById(m.plan_id);
          const wa = waLink(m.phone);
          return (
            <li key={m.id} onClick={() => onOpen(m.id)} className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{m.name}</p>
                <p className="truncate text-xs text-stone-500">
                  {plan?.name ?? m.plan_id} · {m.mrr_gbp ? `${gbp(m.mrr_gbp)}/mo` : gbp(m.one_off_gbp)} · since {fmtDate(m.started_at)}
                </p>
              </div>
              <Pill cls={MEMBER_STATUS[m.status].pill}>{MEMBER_STATUS[m.status].label}</Pill>
              {wa && (
                <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#25D366] text-white">
                  <WaIcon />
                </a>
              )}
            </li>
          );
        })}
        {list.length === 0 && <li className="rounded-xl border border-stone-200 bg-white px-4 py-10 text-center text-sm text-stone-400">No members match.</li>}
      </ul>

      {/* Desktop table */}
      <Card className="hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
            <tr className="h-9">
              <th className="px-3">{VOCAB.person}</th>
              <th className="px-3">{VOCAB.deal}</th>
              <th className="px-3 text-right">{VOCAB.recurring ? 'Monthly' : 'Value'}</th>
              <th className="px-3">Status</th>
              <th className="px-3">{VOCAB.recurring ? 'Since' : 'Won'}</th>
              <th className="px-3">Source</th>
              {VOCAB.recurring && <th className="hidden px-3 xl:table-cell">Last visit</th>}
              {VOCAB.recurring && <th className="hidden px-3 text-right xl:table-cell">Visits 30d</th>}
              <th className="px-3">Owner</th>
              <th className="w-10 px-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((m) => {
              const plan = planById(m.plan_id);
              const ad = m.ad_id ? ads.find((a) => a.id === m.ad_id) : null;
              const wa = waLink(m.phone);
              return (
                <tr key={m.id} onClick={() => onOpen(m.id)} className="h-12 cursor-pointer border-t border-stone-100 hover:bg-stone-50">
                  <td className="px-3">
                    <p className="font-medium">{m.name}</p>
                    <p className="text-xs text-stone-500">{m.phone ?? m.email ?? ''}</p>
                  </td>
                  <td className="px-3 text-xs">{plan?.name ?? m.plan_id}</td>
                  <td className="px-3 text-right tabular-nums">{m.mrr_gbp ? gbp(m.mrr_gbp) : VOCAB.recurring ? <span className="text-stone-400">{gbp(m.one_off_gbp)} once</span> : gbp(m.one_off_gbp)}</td>
                  <td className="px-3" onClick={(e) => e.stopPropagation()}>
                    <select className={`pill-select cursor-pointer rounded-full py-1 pl-2.5 text-xs font-medium ring-1 ring-inset focus:outline-none ${MEMBER_STATUS[m.status].pill}`} value={m.status} onChange={(e) => patchMember(m.id, { status: e.target.value as MemberStatus })}>
                      {(Object.keys(MEMBER_STATUS) as MemberStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {MEMBER_STATUS[s].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 text-xs text-stone-600">{fmtDate(m.started_at)}</td>
                  <td className="max-w-[180px] px-3 text-xs">
                    {ad ? (
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: ad.swatch }} />
                        <span className="truncate">{ad.name}</span>
                      </span>
                    ) : (
                      sourceLabel(m.source)
                    )}
                  </td>
                  {VOCAB.recurring && <td className="hidden px-3 text-xs text-stone-500 xl:table-cell">{m.last_visit_at ? relTime(m.last_visit_at) : '—'}</td>}
                  {VOCAB.recurring && <td className="hidden px-3 text-right text-xs tabular-nums xl:table-cell">{m.visits_30d}</td>}
                  <td className="px-3">
                    <Avatar member={team.find((t) => t.id === m.owner_id) ?? null} />
                  </td>
                  <td className="px-2">
                    {wa && (
                      <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-white">
                        <WaIcon className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
            {list.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-12 text-center text-sm text-stone-400">
                  No members match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {adding && <AddMemberModal onClose={() => setAdding(false)} onCreated={(id) => (setAdding(false), onOpen(id))} />}
    </div>
  );
}

export function MemberDrawer({ member, onClose, onOpenLead }: { member: Member; onClose: () => void; onOpenLead: (id: string) => void }) {
  const { ads, team, leads, services } = useStore();
  const plan = planById(member.plan_id);
  const ad = member.ad_id ? ads.find((a) => a.id === member.ad_id) : null;
  const lead = member.lead_id ? leads.find((l) => l.id === member.lead_id) : null;
  const [name, setName] = useState(member.name);
  useEffect(() => setName(member.name), [member.id, member.name]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const wa = waLink(member.phone);
  const tel = telLink(member.phone);
  const mail = mailLink(member.email);
  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} />
      <aside className="fixed inset-0 z-40 flex flex-col bg-white shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[480px] sm:border-l sm:border-stone-200">
        <div className="safe-t flex items-start gap-3 border-b border-stone-200 px-5 py-4">
          <button onClick={onClose} className="-ml-1 mt-0.5 rounded-md p-1 text-stone-500 hover:bg-stone-100 sm:hidden" aria-label="Back">
            <Icon name="left" className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <input className="-mx-1 w-full rounded-md border border-transparent bg-transparent px-1 text-lg font-bold tracking-tight hover:border-stone-200 focus:border-stone-300 focus:outline-none" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== member.name && patchMember(member.id, { name: name.trim() })} />
            <p className="mt-0.5 text-xs text-stone-400">
              Member since {fmtDate(member.started_at)} · {ad ? `from the ad “${ad.name}”` : sourceLabel(member.source)}
            </p>
          </div>
          <button onClick={onClose} className="hidden rounded-md p-1.5 text-stone-400 hover:bg-stone-100 sm:block" aria-label="Close">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <div className="grid grid-cols-3 gap-2">
            <a href={wa ?? undefined} target="_blank" rel="noreferrer" className={`${btn.wa} flex-col gap-0.5 py-2 text-xs ${wa ? '' : 'pointer-events-none opacity-40'}`}>
              <WaIcon className="h-5 w-5" /> WhatsApp
            </a>
            <a href={tel ?? undefined} className={`${btn.secondary} flex-col gap-0.5 py-2 text-xs ${tel ? '' : 'pointer-events-none opacity-40'}`}>
              <Icon name="phone" className="h-5 w-5" /> Call
            </a>
            <a href={mail ?? undefined} className={`${btn.secondary} flex-col gap-0.5 py-2 text-xs ${mail ? '' : 'pointer-events-none opacity-40'}`}>
              <Icon name="mail" className="h-5 w-5" /> Email
            </a>
          </div>
          <section className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>Plan</Label>
              <select className={`${input} mt-1.5`} value={member.plan_id} onChange={(e) => patchMember(member.id, { plan_id: e.target.value })}>
                {services.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.monthly ? `${gbp(p.monthly)}/mo` : gbp(p.oneOff)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Status</Label>
              <select className={`${input} mt-1.5`} value={member.status} onChange={(e) => patchMember(member.id, { status: e.target.value as MemberStatus })}>
                {(Object.keys(MEMBER_STATUS) as MemberStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {MEMBER_STATUS[s].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Started</Label>
              <input type="date" className={`${input} mt-1.5`} value={member.started_at.slice(0, 10)} onChange={(e) => e.target.value && patchMember(member.id, { started_at: new Date(e.target.value).toISOString() })} />
            </div>
            <div>
              <Label>Phone</Label>
              <input className={`${input} mt-1.5`} defaultValue={member.phone ?? ''} onBlur={(e) => e.target.value.trim() !== (member.phone ?? '') && patchMember(member.id, { phone: e.target.value.trim() || null })} />
            </div>
            <div>
              <Label>Email</Label>
              <input className={`${input} mt-1.5`} defaultValue={member.email ?? ''} onBlur={(e) => e.target.value.trim() !== (member.email ?? '') && patchMember(member.id, { email: e.target.value.trim() || null })} />
            </div>
            <div>
              <Label>Owner</Label>
              <select className={`${input} mt-1.5`} value={member.owner_id ?? ''} onChange={(e) => patchMember(member.id, { owner_id: e.target.value || null })}>
                <option value="">Unassigned</option>
                {team.filter((t) => t.active).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Source</Label>
              <select className={`${input} mt-1.5`} value={member.source} onChange={(e) => patchMember(member.id, { source: e.target.value as Member['source'] })}>
                {SOURCES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </section>
          <section className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 text-xs text-stone-600">
            <p>
              <span className="font-semibold text-stone-900">{plan?.name}</span> · {member.mrr_gbp ? `${gbp(member.mrr_gbp)} a month` : VOCAB.recurring ? `${gbp(member.one_off_gbp)} up front` : gbp(member.one_off_gbp)}
              {member.cancelled_at ? ` · cancelled ${fmtDate(member.cancelled_at)}` : ''}
            </p>
            {VOCAB.recurring && (
              <p className="mt-1">
                Last visit {member.last_visit_at ? relTime(member.last_visit_at) : 'unknown'} · {member.visits_30d} visits in 30 days
              </p>
            )}
            {ad && (
              <p className="mt-1 flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: ad.swatch }} /> {ad.name} · {ad.campaign}
              </p>
            )}
          </section>
          {lead && (
            <button onClick={() => onOpenLead(lead.id)} className={`${btn.secondary} w-full`}>
              <Icon name="users" className="h-4 w-4" /> Open their lead record (notes, bookings)
            </button>
          )}
          <section className="border-t border-stone-100 pt-4">
            <button
              onClick={() => {
                if (confirm(`Remove ${member.name} from members?`)) {
                  void deleteMember(member.id);
                  onClose();
                }
              }}
              className={btn.danger}
            >
              <Icon name="trash" className="h-3.5 w-3.5" /> Remove member
            </button>
          </section>
        </div>
      </aside>
    </>
  );
}

function AddMemberModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { ads, services } = useStore();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState('full');
  const [started, setStarted] = useState(toLocalInput(new Date().toISOString()).slice(0, 10));
  const [source, setSource] = useState<Member['source']>('walk_in');
  const [adId, setAdId] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const m = createMember({ name, phone, email, plan_id: plan, started_at: fromLocalInput(`${started}T09:00`) ?? new Date().toISOString(), source: adId ? 'meta_ad' : source, ad_id: adId || null });
    onCreated(m.id);
  }
  return (
    <Sheet
      title={`Add ${VOCAB.one}`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" form="add-member" disabled={!name.trim()} className={btn.primary}>
            Add {VOCAB.one}
          </button>
        </div>
      }
    >
      <form id="add-member" onSubmit={submit} className="space-y-3">
        <input className={input} placeholder="Name *" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        <div className="grid grid-cols-2 gap-2">
          <input className={input} inputMode="tel" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <select className={input} value={plan} onChange={(e) => setPlan(e.target.value)}>
          {services.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.monthly ? `${gbp(p.monthly)}/mo` : gbp(p.oneOff)}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input type="date" className={input} value={started} onChange={(e) => setStarted(e.target.value)} />
          <select className={input} value={source} onChange={(e) => setSource(e.target.value as Member['source'])} disabled={!!adId}>
            {SOURCES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <select className={input} value={adId} onChange={(e) => setAdId(e.target.value)}>
          <option value="">Not from an ad</option>
          {ads.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </form>
    </Sheet>
  );
}
