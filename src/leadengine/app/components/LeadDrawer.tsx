import { useEffect, useMemo, useState } from 'react';
import { addNote, convertToMember, deleteLead, deleteNote, patchBooking, patchLead, setOwner, setStatus, useStore, planById } from '../lib/store';
import { BRAND } from '../lib/brand';
import { VOCAB } from '../lib/vocab';
import { bookingTypeLabel, sourceLabel, statusMeta, SOURCES } from '../lib/types';
import type { Booking, Lead, Note } from '../lib/types';
import { firstName, fmtDate, fmtDateTime, fmtDay, fmtTime, gbp, mailLink, relTime, telLink, waLink } from '../lib/format';
import { googleCalendarUrl, downloadIcs } from '../lib/calendar-links';
import { Avatar, Icon, Label, StatusSelect, WaIcon, btn, input } from './ui';
import { Group, Sheet, useIsMobile } from './Sheet';

export default function LeadDrawer({ lead, onClose, onBook, onOpenMember }: { lead: Lead; onClose: () => void; onBook: () => void; onOpenMember: (id: string) => void }) {
  const { notes, team, me, bookings, ads, members, services } = useStore();
  const leadNotes = useMemo(() => notes.filter((n) => n.lead_id === lead.id), [notes, lead.id]);
  const leadBookings = useMemo(() => bookings.filter((b) => b.lead_id === lead.id).sort((a, b) => b.at.localeCompare(a.at)), [bookings, lead.id]);
  const upcoming = leadBookings.filter((b) => b.status === 'scheduled' && new Date(b.at).getTime() > Date.now() - 2 * 3600000);
  const past = leadBookings.filter((b) => !upcoming.includes(b));
  const ad = lead.ad_id ? ads.find((a) => a.id === lead.ad_id) ?? null : null;
  const offer = VOCAB.kind === 'agency' ? BRAND.offerNoun ?? 'intro call' : VOCAB.bookingNoun;
  const offerA = `${/^[aeiou]/i.test(offer) ? 'an' : 'a'} ${offer}`;
  const member = lead.member_id ? members.find((m) => m.id === lead.member_id) ?? null : null;

  const [name, setName] = useState(lead.name);
  const [email, setEmail] = useState(lead.email ?? '');
  const [phone, setPhone] = useState(lead.phone ?? '');
  const [interest, setInterest] = useState(lead.interest ?? '');
  const [draft, setDraft] = useState('');
  const [plan, setPlan] = useState(BRAND.defaultPlanId);
  const [tpl, setTpl] = useState(false);
  const [more, setMore] = useState(false);
  const mobile = useIsMobile();
  useEffect(() => {
    setName(lead.name);
    setEmail(lead.email ?? '');
    setPhone(lead.phone ?? '');
    setInterest(lead.interest ?? '');
    setDraft('');
    setMore(false);
    setTpl(false);
  }, [lead.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = (patch: Partial<Lead>) => patchLead(lead.id, patch);
  const meName = me ? firstName(me.name) : 'the team';
  const first = firstName(lead.name);
  const next = upcoming[0] ?? null;
  const templates = [
    { label: 'Say hello', text: `Hi ${first}, it's ${meName} from ${BRAND.name} 👋 Thanks for getting in touch. When suits you for your ${offer}?` },
    { label: 'Confirm booking', text: next ? `Hi ${first}, you're booked in for ${next.class_name ?? bookingTypeLabel(next.type).toLowerCase()} on ${fmtDay(next.at)} at ${fmtTime(next.at)} 💪 ${BRAND.address}. Reply if anything changes, see you there!` : `Hi ${first}, shall I get you booked in for ${offerA} this week? Which day suits?` },
    { label: 'Rebook no-show', text: `Hi ${first}, we missed you today! No stress, want me to book you in for another slot this week?` },
    { label: 'Follow up', text: `Hi ${first}, how did you find your session? If you want to keep going, the 2 week intro is £65 and I can set it up for you now.` },
  ];
  const wa = (text?: string) => waLink(lead.phone, text);
  const tel = telLink(lead.phone);
  const mail = mailLink(lead.email, `${BRAND.name} · your ${offer}`, `Hi ${first},\n\n`);
  const author = (n: Note) => team.find((t) => t.id === n.author_id) ?? null;

  function submitNote() {
    if (!draft.trim()) return;
    void addNote(lead.id, draft.trim());
    setDraft('');
  }

  // ── Phone: an iOS-style sheet with only what you act on. Everything else sits under "More". ──
  if (mobile) {
    const owner = team.find((t) => t.id === lead.owner_id) ?? null;
    const recent = leadNotes.slice(0, 3);
    const tile = 'flex flex-col items-center justify-center gap-1 rounded-2xl py-3 text-[11px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,.05)] transition active:scale-95';
    return (
      <Sheet onClose={onClose} label={lead.name}>
        <div className="px-1 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-[22px] font-bold tracking-tight text-stone-900">{lead.name}</h2>
              <p className="mt-0.5 truncate text-sm text-stone-500">{[lead.interest, relTime(lead.created_at)].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          {ad && (
            <p className="mt-2 flex items-center gap-2 text-xs text-stone-500">
              {ad.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-5 w-5 rounded object-cover" /> : <span className="h-2.5 w-2.5 rounded-sm" style={{ background: ad.swatch }} />}
              <span className="truncate">{ad.name}</span>
            </p>
          )}
          <div className="mt-3">
            <StatusSelect value={lead.status} onChange={(s) => setStatus(lead.id, s)} big />
            <p className="mt-1.5 px-1 text-xs text-stone-500">{statusMeta(lead.status).hint}</p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <button onClick={() => setTpl((v) => !v)} disabled={!wa()} className={`${tile} bg-[#25D366] text-white disabled:opacity-40 ${tpl ? 'ring-2 ring-[#25D366]/40 ring-offset-2 ring-offset-stone-100' : ''}`}>
            <WaIcon className="h-6 w-6" /> WhatsApp
          </button>
          <a href={tel ?? undefined} className={`${tile} bg-white text-stone-900 ${tel ? '' : 'pointer-events-none opacity-40'}`}>
            <Icon name="phone" className="h-6 w-6" /> Call
          </a>
          <a href={mail ?? undefined} className={`${tile} bg-white text-stone-900 ${mail ? '' : 'pointer-events-none opacity-40'}`}>
            <Icon name="mail" className="h-6 w-6" /> Email
          </a>
          <button onClick={onBook} className={`${tile} bg-ink text-white`}>
            <Icon name="calendar" className="h-6 w-6" /> Book
          </button>
        </div>
        {tpl && wa() && (
          <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
            {templates.map((t) => (
              <a key={t.label} href={wa(t.text) ?? '#'} target="_blank" rel="noreferrer" onClick={() => setTpl(false)} className="shrink-0 rounded-full bg-white px-3.5 py-2 text-xs font-medium text-stone-800 shadow-sm active:scale-95">
                {t.label}
              </a>
            ))}
            <a href={wa() ?? '#'} target="_blank" rel="noreferrer" onClick={() => setTpl(false)} className="shrink-0 rounded-full px-3 py-2 text-xs text-stone-500">
              Blank chat
            </a>
          </div>
        )}

        {next && (
          <ul className="mt-3">
            <BookingCard b={next} lead={lead} upcoming />
          </ul>
        )}

        <Group className="mt-3">
          <div className="flex gap-2">
            <input
              className={`${input} rounded-xl`}
              placeholder="Add a note…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitNote();
                }
              }}
            />
            <button onClick={submitNote} disabled={!draft.trim()} className={`${btn.dark} rounded-xl`}>
              Save
            </button>
          </div>
          {recent.length > 0 && (
            <ul className="mt-3 space-y-2.5">
              {recent.map((n) => (
                <li key={n.id} className={`flex gap-2.5 ${n.kind === 'note' ? '' : 'opacity-70'}`}>
                  <Avatar member={author(n)} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${n.kind === 'note' ? 'text-stone-900' : 'text-xs text-stone-500'}`}>{n.body}</p>
                    <p className="text-[11px] text-stone-400">
                      {author(n)?.name ?? (n.kind === 'note' ? 'Team' : 'System')} · {relTime(n.created_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Group>

        <button onClick={() => setMore((v) => !v)} className="mt-3 flex w-full items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-stone-900 shadow-[0_1px_2px_rgba(0,0,0,.05)] active:bg-stone-50">
          <span>More</span>
          <span className="flex items-center gap-2 text-xs font-normal text-stone-400">
            {owner ? owner.name : 'Unassigned'}
            <Icon name="right" className={`h-4 w-4 transition ${more ? 'rotate-90' : ''}`} />
          </span>
        </button>

        {more && (
          <div className="rise mt-3 space-y-3">
            <Group>
              <Label>Details</Label>
              <div className="mt-2 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Avatar member={owner} size="md" />
                  <select className={`${input} py-1.5`} value={lead.owner_id ?? ''} onChange={(e) => setOwner(lead.id, e.target.value || null)}>
                    <option value="">Unassigned</option>
                    {team.filter((t) => t.active).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <input className={`${input} py-1.5`} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== lead.name && save({ name: name.trim() })} placeholder="Name" />
                <input className={`${input} py-1.5`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => phone.trim() !== (lead.phone ?? '') && save({ phone: phone.trim() || null })} placeholder="Mobile" />
                <input className={`${input} py-1.5`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => email.trim() !== (lead.email ?? '') && save({ email: email.trim() || null })} placeholder="Email" />
                <input className={`${input} py-1.5`} value={interest} onChange={(e) => setInterest(e.target.value)} onBlur={() => interest.trim() !== (lead.interest ?? '') && save({ interest: interest.trim() || null })} placeholder="Interested in" />
                <select className={`${input} py-1.5`} value={lead.source} onChange={(e) => save({ source: e.target.value as Lead['source'] })}>
                  {SOURCES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </Group>

            {(ad || lead.meta) && (
              <Group>
                <Label>Where they came from</Label>
                <div className="mt-2 flex items-start gap-3 text-xs">
                  {ad?.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover ring-1 ring-stone-200" /> : <span className="h-12 w-12 shrink-0 rounded-md" style={{ background: ad?.swatch ?? '#d6d3d1' }} />}
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-stone-900">{ad?.name ?? sourceLabel(lead.source)}</p>
                    {(ad?.adset || lead.meta?.adset) && <p className="truncate text-stone-600">Ad set · {ad?.adset || lead.meta?.adset}</p>}
                    {(ad?.campaign || lead.meta?.campaign) && <p className="truncate text-stone-600">Campaign · {ad?.campaign || lead.meta?.campaign}</p>}
                  </div>
                </div>
                {lead.meta?.answers?.length ? (
                  <div className="mt-3 space-y-1 border-t border-stone-100 pt-2 text-xs">
                    {lead.meta.answers.map((a) => (
                      <p key={a.q}>
                        <span className="text-stone-400">{a.q}:</span> {a.a}
                      </p>
                    ))}
                  </div>
                ) : null}
              </Group>
            )}

            {(upcoming.length > 1 || past.length > 0) && (
              <Group>
                <Label>Bookings</Label>
                <ul className="mt-2 space-y-2">
                  {upcoming.slice(1).map((b) => (
                    <BookingCard key={b.id} b={b} lead={lead} upcoming />
                  ))}
                  {past.map((b) => (
                    <BookingCard key={b.id} b={b} lead={lead} />
                  ))}
                </ul>
              </Group>
            )}

            <Group>
              <Label>{VOCAB.deal}</Label>
              {member ? (
                <button onClick={() => onOpenMember(member.id)} className="mt-2 flex w-full items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-left">
                  <span>
                    <p className="text-sm font-semibold text-emerald-900">{planById(member.plan_id)?.name ?? member.plan_id}</p>
                    <p className="text-xs text-emerald-700">
                      {member.status} · since {fmtDate(member.started_at)} · {member.mrr_gbp ? `${gbp(member.mrr_gbp)}/mo` : gbp(member.one_off_gbp)}
                    </p>
                  </span>
                  <Icon name="right" className="h-4 w-4 text-emerald-700" />
                </button>
              ) : (
                <div className="mt-2 flex gap-2">
                  <select className={input} value={plan} onChange={(e) => setPlan(e.target.value)}>
                    {services.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.monthly ? `${gbp(p.monthly)}/mo` : gbp(p.oneOff)}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => convertToMember(lead.id, plan)} className={`${btn.primary} shrink-0`}>
                    {VOCAB.winVerb}
                  </button>
                </div>
              )}
            </Group>

            {leadNotes.length > 3 && (
              <Group>
                <Label>All notes</Label>
                <ul className="mt-2 space-y-2.5">
                  {leadNotes.slice(3).map((n) => (
                    <li key={n.id} className={`group flex gap-2.5 ${n.kind === 'note' ? '' : 'opacity-70'}`}>
                      <Avatar member={author(n)} />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm ${n.kind === 'note' ? 'text-stone-900' : 'text-xs text-stone-500'}`}>{n.body}</p>
                        <p className="text-[11px] text-stone-400">
                          {author(n)?.name ?? (n.kind === 'note' ? 'Team' : 'System')} · {relTime(n.created_at)}
                        </p>
                      </div>
                      {n.kind === 'note' && (
                        <button onClick={() => void deleteNote(n.id)} className="self-start text-xs text-stone-300" aria-label="Delete note">
                          ✕
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Group>
            )}

            <button
              onClick={() => {
                if (confirm(`Delete ${lead.name}? Their notes and bookings go too.`)) {
                  void deleteLead(lead.id);
                  onClose();
                }
              }}
              className="w-full rounded-2xl bg-white py-3 text-sm font-semibold text-red-600 shadow-[0_1px_2px_rgba(0,0,0,.05)] active:bg-red-50"
            >
              Delete lead
            </button>
          </div>
        )}
      </Sheet>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/30" onClick={onClose} />
      <aside className="fixed inset-0 z-40 flex flex-col bg-white shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[540px] sm:border-l sm:border-stone-200">
        <div className="safe-t flex items-start gap-3 border-b border-stone-200 px-5 py-4">
          <button onClick={onClose} className="-ml-1 mt-0.5 rounded-md p-1 text-stone-500 hover:bg-stone-100 sm:hidden" aria-label="Back">
            <Icon name="left" className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <input
              className="-mx-1 w-full rounded-md border border-transparent bg-transparent px-1 text-lg font-bold tracking-tight text-stone-900 hover:border-stone-200 focus:border-stone-300 focus:outline-none"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name.trim() !== lead.name && save({ name: name.trim() })}
            />
            <p className="mt-0.5 text-xs text-stone-400">
              Added {fmtDate(lead.created_at)} · {ad ? `from the ad “${ad.name}”` : sourceLabel(lead.source)}
            </p>
          </div>
          <button onClick={onClose} className="hidden rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900 sm:block" aria-label="Close">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Contact actions */}
          <div className="grid grid-cols-4 gap-2">
            <button onClick={() => setTpl((v) => !v)} disabled={!wa()} className={`${btn.wa} flex-col gap-0.5 py-2 text-xs`}>
              <WaIcon className="h-5 w-5" /> WhatsApp
            </button>
            <a href={tel ?? undefined} className={`${btn.secondary} flex-col gap-0.5 py-2 text-xs ${tel ? '' : 'pointer-events-none opacity-40'}`}>
              <Icon name="phone" className="h-5 w-5" /> Call
            </a>
            <a href={mail ?? undefined} className={`${btn.secondary} flex-col gap-0.5 py-2 text-xs ${mail ? '' : 'pointer-events-none opacity-40'}`}>
              <Icon name="mail" className="h-5 w-5" /> Email
            </a>
            <button onClick={onBook} className={`${btn.primary} flex-col gap-0.5 py-2 text-xs`}>
              <Icon name="calendar" className="h-5 w-5" /> Book in
            </button>
          </div>
          {tpl && wa() && (
            <div className="rounded-lg border border-[#25D366]/40 bg-[#25D366]/5 p-2">
              <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">Open WhatsApp with a message</p>
              <div className="grid grid-cols-2 gap-1.5">
                {templates.map((t) => (
                  <a key={t.label} href={wa(t.text) ?? '#'} target="_blank" rel="noreferrer" onClick={() => setTpl(false)} className="rounded-md bg-white px-2.5 py-2 text-xs font-medium text-stone-800 ring-1 ring-stone-200 hover:bg-stone-50">
                    {t.label}
                  </a>
                ))}
                <a href={wa() ?? '#'} target="_blank" rel="noreferrer" onClick={() => setTpl(false)} className="col-span-2 rounded-md px-2.5 py-1.5 text-center text-xs text-stone-500 hover:text-stone-900">
                  Open blank chat
                </a>
              </div>
            </div>
          )}

          {/* Status */}
          <section>
            <Label>Status</Label>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <StatusSelect value={lead.status} onChange={(s) => setStatus(lead.id, s)} big />
              <span className="text-xs text-stone-500">{statusMeta(lead.status).hint}</span>
            </div>
          </section>

          {/* Next booking */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <Label>Bookings</Label>
              <button onClick={onBook} className={btn.ghost}>
                <Icon name="plus" className="h-3 w-3" /> Book in
              </button>
            </div>
            {upcoming.length === 0 && past.length === 0 && <p className="rounded-lg border border-dashed border-stone-200 px-3 py-3 text-xs text-stone-400">Nothing booked yet. Get them in for {offerA}.</p>}
            <ul className="space-y-2">
              {upcoming.map((b) => (
                <BookingCard key={b.id} b={b} lead={lead} upcoming />
              ))}
              {past.map((b) => (
                <BookingCard key={b.id} b={b} lead={lead} />
              ))}
            </ul>
          </section>

          {/* Sign up */}
          <section>
            <Label>{VOCAB.deal}</Label>
            {member ? (
              <button onClick={() => onOpenMember(member.id)} className="mt-2 flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-left">
                <span>
                  <p className="text-sm font-semibold text-emerald-900">{planById(member.plan_id)?.name ?? member.plan_id}</p>
                  <p className="text-xs text-emerald-700">
                    {member.status} · since {fmtDate(member.started_at)} · {member.mrr_gbp ? `${gbp(member.mrr_gbp)}/mo` : gbp(member.one_off_gbp)}
                  </p>
                </span>
                <Icon name="right" className="h-4 w-4 text-emerald-700" />
              </button>
            ) : (
              <div className="mt-2 flex gap-2">
                <select className={input} value={plan} onChange={(e) => setPlan(e.target.value)}>
                  {services.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.monthly ? `${gbp(p.monthly)}/mo` : gbp(p.oneOff)}
                    </option>
                  ))}
                </select>
                <button onClick={() => convertToMember(lead.id, plan)} className={`${btn.primary} shrink-0`}>
                  {VOCAB.winVerb}
                </button>
              </div>
            )}
          </section>

          {/* Details */}
          <section className="grid grid-cols-2 gap-3">
            <div>
              <Label>Owner</Label>
              <div className="mt-1.5 flex items-center gap-2">
                <Avatar member={team.find((t) => t.id === lead.owner_id) ?? null} size="md" />
                <select className={`${input} py-1.5`} value={lead.owner_id ?? ''} onChange={(e) => setOwner(lead.id, e.target.value || null)}>
                  <option value="">Unassigned</option>
                  {team.filter((t) => t.active).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <Label>Source</Label>
              <select className={`${input} mt-1.5 py-1.5`} value={lead.source} onChange={(e) => save({ source: e.target.value as Lead['source'] })}>
                {SOURCES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Phone</Label>
              <input className={`${input} mt-1.5 py-1.5`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => phone.trim() !== (lead.phone ?? '') && save({ phone: phone.trim() || null })} placeholder="07…" />
            </div>
            <div>
              <Label>Email</Label>
              <input className={`${input} mt-1.5 py-1.5`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => email.trim() !== (lead.email ?? '') && save({ email: email.trim() || null })} placeholder="name@email.com" />
            </div>
            <div className="col-span-2">
              <Label>Interested in</Label>
              <input className={`${input} mt-1.5 py-1.5`} value={interest} onChange={(e) => setInterest(e.target.value)} onBlur={() => interest.trim() !== (lead.interest ?? '') && save({ interest: interest.trim() || null })} placeholder="Reformer, Spin, losing weight…" />
            </div>
          </section>

          {/* Attribution */}
          {(ad || lead.meta) && (
            <section>
              <Label>Where they came from</Label>
              <div className="mt-2 flex items-start gap-3 rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-xs">
                {ad?.thumbnail_url ? (
                  <img src={ad.thumbnail_url} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover ring-1 ring-stone-200" />
                ) : (
                  <span className="h-12 w-12 shrink-0 rounded-md" style={{ background: ad?.swatch ?? '#d6d3d1' }} />
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-stone-900" title={ad?.name}>{ad?.name ?? sourceLabel(lead.source)}</p>
                  {(ad?.adset || lead.meta?.adset) && <p className="truncate text-stone-600">Ad set · {ad?.adset || lead.meta?.adset}</p>}
                  {(ad?.campaign || lead.meta?.campaign) && <p className="truncate text-stone-600">Campaign · {ad?.campaign || lead.meta?.campaign}</p>}
                </div>
              </div>
              {lead.meta?.answers?.length ? (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer text-stone-500 hover:text-stone-800">Quiz answers ({lead.meta.answers.length})</summary>
                  <div className="mt-1 space-y-1 rounded-lg border border-stone-200 bg-white px-3 py-2">
                    {lead.meta.answers.map((a) => (
                      <p key={a.q}>
                        <span className="text-stone-400">{a.q}:</span> {a.a}
                      </p>
                    ))}
                  </div>
                </details>
              ) : null}
            </section>
          )}

          {/* Notes */}
          <section>
            <Label>Notes</Label>
            <div className="mt-2 flex gap-2">
              <input
                className={input}
                placeholder="Add a note… (Enter to save)"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitNote();
                  }
                }}
              />
              <button onClick={submitNote} disabled={!draft.trim()} className={btn.dark}>
                Save
              </button>
            </div>
            <ul className="mt-3 space-y-2">
              {leadNotes.map((n) => (
                <li key={n.id} className={`group flex gap-2.5 ${n.kind === 'note' ? '' : 'opacity-70'}`}>
                  <Avatar member={author(n)} />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${n.kind === 'note' ? 'text-stone-900' : 'text-xs text-stone-500'}`}>{n.body}</p>
                    <p className="text-[11px] text-stone-400">
                      {author(n)?.name ?? (n.kind === 'note' ? 'Team' : 'System')} · {relTime(n.created_at)}
                    </p>
                  </div>
                  {n.kind === 'note' && (
                    <button onClick={() => void deleteNote(n.id)} className="invisible self-start text-xs text-stone-300 hover:text-red-500 group-hover:visible" aria-label="Delete note">
                      ✕
                    </button>
                  )}
                </li>
              ))}
              {leadNotes.length === 0 && <li className="text-xs text-stone-400">No notes yet.</li>}
            </ul>
          </section>

          <section className="border-t border-stone-100 pt-4">
            <button
              onClick={() => {
                if (confirm(`Delete ${lead.name}? Their notes and bookings go too.`)) {
                  void deleteLead(lead.id);
                  onClose();
                }
              }}
              className={btn.danger}
            >
              <Icon name="trash" className="h-3.5 w-3.5" /> Delete lead
            </button>
          </section>
        </div>
      </aside>
    </>
  );
}

function BookingCard({ b, lead, upcoming }: { b: Booking; lead: Lead; upcoming?: boolean }) {
  const { team } = useStore();
  const coach = team.find((t) => t.id === b.coach_id) ?? null;
  const tone = b.status === 'attended' ? 'border-emerald-200 bg-emerald-50' : b.status === 'no_show' ? 'border-orange-200 bg-orange-50' : b.status === 'cancelled' ? 'border-stone-200 bg-stone-50 opacity-70' : upcoming ? 'border-sky-200 bg-sky-50' : 'border-stone-200 bg-white';
  const pastScheduled = b.status === 'scheduled' && !upcoming;
  return (
    <li className={`rounded-lg border px-3 py-2.5 ${tone}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">
            {b.class_name ?? bookingTypeLabel(b.type)} <span className="font-normal text-stone-500">· {bookingTypeLabel(b.type)}</span>
          </p>
          <p className="text-xs text-stone-600">
            {fmtDateTime(b.at)} · {b.duration_min} min{coach ? ` · ${coach.name}` : ''}
          </p>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{b.status === 'scheduled' ? (upcoming ? 'Upcoming' : 'Outcome?') : b.status.replace('_', ' ')}</span>
      </div>
      {(upcoming || pastScheduled) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button onClick={() => patchBooking(b.id, { status: 'attended' })} className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white">
            ✓ Attended
          </button>
          <button onClick={() => patchBooking(b.id, { status: 'no_show' })} className="rounded-md bg-orange-500 px-2 py-1 text-[11px] font-semibold text-white">
            No show
          </button>
          <button onClick={() => patchBooking(b.id, { status: 'cancelled' })} className="rounded-md bg-white px-2 py-1 text-[11px] font-medium text-stone-600 ring-1 ring-stone-200">
            Cancel
          </button>
          {upcoming && (
            <>
              <span className="mx-1 h-4 w-px bg-stone-300" />
              <a href={googleCalendarUrl(b, lead)} target="_blank" rel="noreferrer" className="rounded-md bg-white px-2 py-1 text-[11px] font-medium text-stone-700 ring-1 ring-stone-200" title="Add to Google Calendar">
                Google Cal
              </a>
              <button onClick={() => downloadIcs(b, lead)} className="rounded-md bg-white px-2 py-1 text-[11px] font-medium text-stone-700 ring-1 ring-stone-200" title="Download .ics (Apple / Outlook)">
                .ics
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
