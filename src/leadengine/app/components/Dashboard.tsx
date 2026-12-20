import { useMemo, useState } from 'react';
import { patchBooking, useStore } from '../lib/store';
import { PERIODS, range, inRange, tally, safeDiv, bookedLike, attendedLike, clientNumbers, syncedAgo, type Period } from '../lib/metrics';
import { SOURCES, isOpen, isWon, bookingTypeLabel } from '../lib/types';
import type { Booking, Lead, TeamMember } from '../lib/types';
import { firstName, fmtTime, gbp, gbp2, num, pct, waLink } from '../lib/format';
import { AnimatedValue, Avatar, Card, Funnel, Icon, Label, Stat, StatusPill, WaIcon, btn } from './ui';
import { BRAND } from '../lib/brand';
import { VOCAB } from '../lib/vocab';
import MonthByMonth from './MonthByMonth';

// Fixed order, validated for colour-vision separation (dataviz validator, light surface).
const SOURCE_COLOURS: Record<string, string> = { meta_ad: '#0540f2', instagram: '#d97706', website: '#db2777', google: '#65a30d', walk_in: '#7c3aed', referral: '#0d9488', other: '#b91c1c' };

export default function Dashboard({ onOpen, onNav }: { onOpen: (id: string) => void; onNav: (to: string) => void }) {
  const { leads, bookings, members, insights, team, me, lastAdSync } = useStore();
  const [period, setPeriod] = useState<Period>('30d');

  const data = useMemo(() => {
    const r = range(period);
    // The same numbers the internal client page shows (metrics module): only the data source changed here, not the design.
    const t = clientNumbers(period, { leads, bookings, members, insights, lastAdSync });
    const now = Date.now();
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = dayStart.getTime() + 86400000;
    const today = bookings
      .filter((b) => b.status !== 'cancelled' && new Date(b.at).getTime() >= dayStart.getTime() && new Date(b.at).getTime() < dayEnd)
      .sort((a, b) => a.at.localeCompare(b.at));
    const upcoming = bookings
      .filter((b) => b.status === 'scheduled' && new Date(b.at).getTime() >= dayEnd)
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(0, 5);
    const active = members.filter((m) => m.status === 'active');
    const mrr = active.reduce((a, m) => a + m.mrr_gbp, 0);
    const oneOff = active.reduce((a, m) => a + m.one_off_gbp, 0);
    const fromAds = active.filter((m) => m.ad_id).length;
    const needs = {
      newLeads: leads.filter((l) => l.status === 'new').length,
      noShows: leads.filter((l) => l.status === 'no_show').length,
      followUps: leads.filter((l) => l.status === 'follow_up' || (l.status === 'offer_made' && now - new Date(l.updated_at).getTime() > 2 * 86400000)).length,
      attended: leads.filter((l) => l.status === 'attended').length,
    };
    const inP = inRange(r);
    // Cohort funnel: of the leads that came in this period, how far did they get (monotonic, unlike diary counts).
    const cohort = leads.filter((l) => inP(l.created_at));
    const cohortIds = new Set(cohort.map((l) => l.id));
    // A booking on the calendar OR a status set by hand ("Call" / booked, attended…) both move the lead down the funnel.
    const bookedIds = new Set([...bookings.filter((b) => cohortIds.has(b.lead_id) && b.status !== 'cancelled').map((b) => b.lead_id), ...cohort.filter((l) => bookedLike(l.status)).map((l) => l.id)]);
    const attendedIds = new Set([...bookings.filter((b) => cohortIds.has(b.lead_id) && b.status === 'attended').map((b) => b.lead_id), ...cohort.filter((l) => attendedLike(l.status)).map((l) => l.id)]);
    const funnel = { leads: cohort.length, booked: bookedIds.size, attended: attendedIds.size, signed: cohort.filter((l) => isWon(l.status)).length };
    const adMembers = members.filter((m) => m.ad_id && inP(m.started_at)).length;
    const bySource = SOURCES.map((s) => ({ ...s, count: leads.filter((l) => l.source === s.key && inP(l.created_at)).length })).filter((s) => s.count > 0);
    const maxSource = Math.max(1, ...bySource.map((s) => s.count));
    const owners = team.filter((m) => m.active && leads.some((l) => l.owner_id === m.id));
    const rows = owners.map((m) => ({ member: m as TeamMember | null, ...tally(r, leads, bookings, members, insights, { ownerId: m.id }) }));
    const un = tally(r, leads, bookings, members, insights, { ownerId: null });
    if (un.leads || un.booked || un.joined) rows.push({ member: null, ...un });
    rows.sort((a, b) => b.mrrAdded + b.oneOffAdded - (a.mrrAdded + a.oneOffAdded) || b.joined - a.joined || b.leads - a.leads);
    const maxRev = Math.max(1, ...rows.map((x) => x.mrrAdded + x.oneOffAdded));
    return { t, today, upcoming, active: active.length, mrr: VOCAB.valueTile === 'Revenue' ? oneOff : mrr, fromAds, needs, bySource, maxSource, rows, maxRev, funnel, adMembers, open: leads.filter((l) => isOpen(l.status)).length };
  }, [leads, bookings, members, insights, team, period, lastAdSync]);

  const { t } = data;
  const showLeaderboard = BRAND.features?.leaderboard ?? true;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
  const showRate = safeDiv(t.attended, t.attended + t.noShow);
  const cpl = t.cpl;
  const cpm = t.costPerCustomer;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="display text-2xl">
            {greeting}, {me ? firstName(me.name) : 'team'}
          </h1>
          <p className="text-xs text-stone-500">{new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="flex shrink-0 gap-1 rounded-lg bg-stone-100 p-1">
            {PERIODS.filter((p) => !['today', '90d', 'quarter'].includes(p.key)).map((p) => (
              <button key={p.key} onClick={() => setPeriod(p.key)} className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${period === p.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-900'}`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Needs action */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Action n={data.needs.newLeads} label="New leads to contact" tone="brand" onClick={() => onNav('/leads?status=new')} />
        <Action n={data.today.filter((b) => b.status === 'scheduled').length} label="Bookings today" tone="sky" onClick={() => onNav('/calendar')} />
        <Action n={data.needs.noShows} label="No-shows to rebook" tone="orange" onClick={() => onNav('/leads?status=no_show')} />
        <Action n={data.needs.followUps + data.needs.attended} label="Offers to chase" tone="amber" onClick={() => onNav('/leads?status=follow_up')} />
      </div>

      {/* Hero: the two numbers a gym owner actually cares about */}
      <div data-tour="numbers" className="grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl bg-ink p-5 text-white md:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{VOCAB.wonTile}</p>
          <p className="display mt-1 text-4xl"><AnimatedValue value={num(data.active)} /></p>
          <p className="mt-1 text-xs text-stone-400">
            {num(data.fromAds)} came from ads · {num(data.open)} in the pipeline
          </p>
          <div className="mt-4 border-t border-white/10 pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">{VOCAB.valueTile}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-accent">{gbp(data.mrr)}</p>
          </div>
        </div>
        <Card className="md:col-span-2">
          <div className="grid grid-cols-2 gap-px bg-stone-200 sm:grid-cols-4">
            <Stat label="Leads" value={num(t.leads)} sub={`${num(t.adLeads)} from ads`} onClick={() => onNav('/leads')} />
            <Stat label="Bookings" value={num(t.booked)} sub="on the calendar this period" onClick={() => onNav('/calendar')} />
            <Stat label="Show rate" value={pct(showRate)} sub={`${num(t.attended)} showed · ${num(t.noShow)} no-show`} />
            <Stat label={VOCAB.newStat} value={num(t.newMembers)} sub={VOCAB.kind === 'local' || VOCAB.kind === 'medical' ? `${gbp(t.oneOffAdded + t.mrrAdded)} won` : `${gbp(t.mrrAdded)}/mo added`} accent onClick={() => onNav('/members')} />
            <Stat label="Ad spend" value={gbp(t.spend)} sub={`${num(t.impressions)} impressions`} onClick={() => onNav('/ads')} />
            <Stat label="Cost per lead" value={cpl === null ? '—' : gbp2(cpl)} sub="spend ÷ ad leads" />
            <Stat label={VOCAB.costPer} value={cpm === null ? '—' : gbp(cpm)} sub={`spend ÷ ${VOCAB.many.toLowerCase()} won from ads`} />
            <Stat label={VOCAB.upfront} value={gbp(t.oneOffAdded)} sub={VOCAB.upfrontSub} accent />
          </div>
          <p className="border-t border-stone-100 px-4 py-1.5 text-[11px] text-stone-400">{t.label} · {syncedAgo(t.syncedAt)}</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <section className="space-y-5 lg:col-span-3">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <Label>Funnel · {PERIODS.find((p) => p.key === period)?.label}</Label>
              <span className="text-xs text-stone-400">leads that came in this period · % of previous step</span>
            </div>
            <Funnel
              steps={[
                { label: 'Leads', value: data.funnel.leads, onClick: () => onNav('/leads') },
                { label: 'Booked in', value: data.funnel.booked, onClick: () => onNav('/calendar') },
                { label: 'Showed up', value: data.funnel.attended },
                { label: VOCAB.recurring ? 'Signed up' : 'Won', value: data.funnel.signed, onClick: () => onNav('/leads?group=won') },
              ]}
            />
          </Card>

          <MonthByMonth />

          {showLeaderboard && (
          <div>
            <Label>Leaderboard</Label>
            <Card className="mt-2">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  <tr className="h-9">
                    <th className="px-3">Who</th>
                    <th className="px-3 text-right">Leads</th>
                    <th className="hidden px-3 text-right sm:table-cell">Booked</th>
                    <th className="px-3 text-right">Signed</th>
                    <th className="hidden px-3 text-right sm:table-cell">Close</th>
                    <th className="px-3 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, i) => {
                    const rev = r.mrrAdded + r.oneOffAdded;
                    return (
                      <tr key={r.member?.id ?? 'none'} className="h-12 border-t border-stone-100">
                        <td className="px-3">
                          <span className="flex items-center gap-2">
                            <span className="w-4 text-xs text-stone-400">{i + 1}</span>
                            <Avatar member={r.member} size="lg" />
                            <span className="font-medium">{r.member?.name ?? 'Unassigned'}</span>
                          </span>
                        </td>
                        <td className="px-3 text-right tabular-nums">{num(r.leads)}</td>
                        <td className="hidden px-3 text-right tabular-nums sm:table-cell">{num(r.booked)}</td>
                        <td className="px-3 text-right font-medium tabular-nums text-emerald-700">{num(r.joined)}</td>
                        <td className="hidden px-3 text-right tabular-nums sm:table-cell">{pct(safeDiv(r.joined, r.joined + r.lost))}</td>
                        <td className="px-3 text-right">
                          <span className="inline-flex items-center justify-end gap-2">
                            <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-stone-100 md:block">
                              <span className="block h-full rounded-full" style={{ width: `${Math.round((rev / data.maxRev) * 100)}%`, background: r.member?.colour ?? '#a8a29e' }} />
                            </span>
                            <span className="font-medium tabular-nums">{gbp(rev)}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {data.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-sm text-stone-400">
                        Assign leads to someone and the leaderboard fills in.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Card>
          </div>
          )}

          <Card className="p-4">
            <Label>Where leads came from</Label>
            <ul className="mt-3 space-y-2">
              {data.bySource.map((s) => (
                <li key={s.key} className="grid grid-cols-[110px_1fr_40px] items-center gap-3 text-xs">
                  <span className="flex items-center gap-1.5 text-stone-600">
                    <span className="h-2 w-2 rounded-full" style={{ background: SOURCE_COLOURS[s.key] }} />
                    {s.label}
                  </span>
                  <div className="h-2 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full" style={{ width: `${(s.count / data.maxSource) * 100}%`, background: SOURCE_COLOURS[s.key] }} />
                  </div>
                  <span className="text-right font-semibold tabular-nums">{num(s.count)}</span>
                </li>
              ))}
              {data.bySource.length === 0 && <li className="text-xs text-stone-400">No leads in this period.</li>}
            </ul>
          </Card>
        </section>

        <section className="space-y-5 lg:col-span-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <Label>Today</Label>
              <button onClick={() => onNav('/calendar')} className={btn.ghost}>
                Calendar <Icon name="right" className="h-3 w-3" />
              </button>
            </div>
            <Card>
              {data.today.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-stone-400">Nothing booked in today.</p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {data.today.map((b) => (
                    <BookingRow key={b.id} b={b} lead={leads.find((l) => l.id === b.lead_id)} team={team} onOpen={onOpen} />
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <div>
            <Label>Coming up</Label>
            <Card className="mt-2">
              {data.upcoming.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-stone-400">No bookings ahead.</p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {data.upcoming.map((b) => (
                    <BookingRow key={b.id} b={b} lead={leads.find((l) => l.id === b.lead_id)} team={team} onOpen={onOpen} showDay />
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </section>
      </div>
    </div>
  );
}

function Action({ n, label, tone, onClick }: { n: number; label: string; tone: 'brand' | 'sky' | 'orange' | 'amber'; onClick: () => void }) {
  const tones = {
    brand: 'border-brand/20 bg-brand/5 text-brand',
    sky: 'border-sky-200 bg-sky-50 text-sky-700',
    orange: 'border-orange-200 bg-orange-50 text-orange-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
  };
  return (
    <button onClick={onClick} className={`lift flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left ${n > 0 ? tones[tone] : 'border-stone-200 bg-white text-stone-400'}`}>
      <span className="text-2xl font-black tabular-nums"><AnimatedValue value={String(n)} /></span>
      <span className="text-xs font-semibold leading-tight">{label}</span>
    </button>
  );
}

export function BookingRow({ b, lead, team, onOpen, showDay }: { b: Booking; lead: Lead | undefined; team: TeamMember[]; onOpen: (id: string) => void; showDay?: boolean }) {
  if (!lead) return null;
  const coach = team.find((t) => t.id === b.coach_id) ?? null;
  const past = new Date(b.at).getTime() < Date.now();
  const wa = waLink(lead.phone, `Hi ${firstName(lead.name)}, just checking you're all set for ${b.class_name ?? bookingTypeLabel(b.type).toLowerCase()} at ${fmtTime(b.at)} today 💪 See you there!`);
  return (
    <li onClick={() => onOpen(lead.id)} className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-stone-50">
      <div className="w-12 shrink-0 text-center">
        <p className="text-sm font-bold tabular-nums">{fmtTime(b.at)}</p>
        {showDay && <p className="text-[10px] text-stone-400">{new Date(b.at).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' })}</p>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{lead.name}</p>
        <p className="truncate text-xs text-stone-500">
          {b.class_name ?? bookingTypeLabel(b.type)}
          {coach ? ` · ${coach.name}` : ''}
        </p>
      </div>
      {b.status === 'scheduled' && past ? (
        <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => patchBooking(b.id, { status: 'attended' })} className="rounded-full bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white" title="Mark attended">
            ✓ Came
          </button>
          <button onClick={() => patchBooking(b.id, { status: 'no_show' })} className="rounded-full bg-orange-500 px-2 py-1 text-[11px] font-semibold text-white" title="Mark no-show">
            ✗
          </button>
        </span>
      ) : b.status === 'scheduled' ? (
        <StatusPill status={lead.status} short />
      ) : (
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${b.status === 'attended' ? 'bg-emerald-50 text-emerald-700' : b.status === 'no_show' ? 'bg-orange-50 text-orange-700' : 'bg-stone-100 text-stone-500'}`}>
          {b.status === 'attended' ? 'Came' : b.status === 'no_show' ? 'No show' : 'Cancelled'}
        </span>
      )}
      {wa && b.status === 'scheduled' && !past && (
        <a href={wa} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366] text-white" title="Text reminder">
          <WaIcon className="h-3.5 w-3.5" />
        </a>
      )}
    </li>
  );
}
