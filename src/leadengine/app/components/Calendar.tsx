import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { bookingTypeLabel } from '../lib/types';
import type { Booking } from '../lib/types';
import { dayKey, firstName, fmtTime, num } from '../lib/format';
import { BookingRow } from './Dashboard';
import { Card, Icon, Label, btn } from './ui';

const DAY = 86400000;
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
function monthGrid(first: Date): Date[] {
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}
const chipTone = (b: Booking) => (b.status === 'attended' ? '#059669' : b.status === 'no_show' ? '#f97316' : b.status === 'cancelled' ? '#a8a29e' : b.type === 'free_class' ? '#0540f2' : b.type === 'tour' ? '#db2777' : b.type === 'pt_consult' ? '#7c3aed' : '#d97706');

export default function Calendar({ onOpen, onBook }: { onOpen: (id: string) => void; onBook: (leadId: string | null) => void }) {
  const { bookings, leads, team } = useStore();
  const [cursor, setCursor] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState<string | null>(null);
  const todayKey = dayKey(new Date());
  const leadById = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);

  const byDay = useMemo(() => {
    const m = new Map<string, Booking[]>();
    for (const b of bookings) {
      if (b.status === 'cancelled') continue;
      const k = dayKey(new Date(b.at));
      const arr = m.get(k) ?? [];
      arr.push(b);
      m.set(k, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.at.localeCompare(b.at));
    return m;
  }, [bookings]);

  const days = useMemo(() => monthGrid(cursor), [cursor]);
  const monthCount = days.filter((d) => d.getMonth() === cursor.getMonth()).reduce((a, d) => a + (byDay.get(dayKey(d))?.length ?? 0), 0);

  const agenda = useMemo(() => {
    const out: Array<{ key: string; date: Date; items: Booking[] }> = [];
    if (selected) {
      const [y, m, d] = selected.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      out.push({ key: selected, date, items: byDay.get(selected) ?? [] });
      return out;
    }
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    for (let i = 0; i < 21; i++) {
      const d = new Date(base.getTime() + i * DAY);
      const items = byDay.get(dayKey(d));
      if (items?.length) out.push({ key: dayKey(d), date: d, items });
    }
    return out;
  }, [byDay, selected]);

  const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="display text-2xl">{monthLabel}</h1>
        <span className="text-sm text-stone-400">{num(monthCount)} bookings</span>
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} className={btn.secondary} aria-label="Previous month">
            <Icon name="left" className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              setCursor(startOfMonth(new Date()));
              setSelected(null);
            }}
            className={btn.secondary}
          >
            Today
          </button>
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} className={btn.secondary} aria-label="Next month">
            <Icon name="right" className="h-4 w-4" />
          </button>
          <button onClick={() => onBook(null)} className={`${btn.primary} ml-1`}>
            <Icon name="plus" className="h-4 w-4" /> <span className="hidden sm:inline">Book someone in</span>
            <span className="sm:hidden">Book</span>
          </button>
        </div>
      </div>

      {/* Month grid: tablet and up */}
      <Card className="hidden md:block">
        <div className="grid grid-cols-7 border-b border-stone-200 bg-stone-50 text-center text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const k = dayKey(d);
            const items = byDay.get(k) ?? [];
            const inMonth = d.getMonth() === cursor.getMonth();
            const isToday = k === todayKey;
            return (
              <div
                key={k}
                onClick={() => setSelected(selected === k ? null : k)}
                className={`min-h-[96px] cursor-pointer border-b border-r border-stone-100 p-1.5 ${inMonth ? 'bg-white' : 'bg-stone-50/60'} ${selected === k ? 'ring-2 ring-inset ring-brand' : ''}`}
              >
                <p className={`mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${isToday ? 'bg-brand font-bold text-white' : inMonth ? 'text-stone-700' : 'text-stone-300'}`}>{d.getDate()}</p>
                <ul className="space-y-0.5">
                  {items.slice(0, 4).map((b) => {
                    const l = leadById.get(b.lead_id);
                    if (!l) return null;
                    return (
                      <li
                        key={b.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(l.id);
                        }}
                        className="truncate rounded px-1.5 py-0.5 text-[11px] font-medium text-white hover:brightness-95"
                        style={{ background: chipTone(b) }}
                        title={`${l.name} · ${b.class_name ?? bookingTypeLabel(b.type)}`}
                      >
                        {fmtTime(b.at)} {firstName(l.name)}
                      </li>
                    );
                  })}
                  {items.length > 4 && <li className="px-1.5 text-[10px] text-stone-400">+{items.length - 4} more</li>}
                </ul>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-stone-100 px-3 py-2 text-[11px] text-stone-500">
          {[
            [bookingTypeLabel('free_class'), '#0540f2'],
            [bookingTypeLabel('tour'), '#db2777'],
            [bookingTypeLabel('pt_consult'), '#7c3aed'],
            [bookingTypeLabel('phone_call'), '#d97706'],
            ['Attended', '#059669'],
            ['No show', '#f97316'],
          ].map(([l, c]) => (
            <span key={l} className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm" style={{ background: c }} /> {l}
            </span>
          ))}
        </div>
      </Card>

      {/* Agenda */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <Label>{selected ? new Date(selected).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Next 3 weeks'}</Label>
          {selected && (
            <button onClick={() => setSelected(null)} className={btn.ghost}>
              Show upcoming
            </button>
          )}
        </div>
        {agenda.length === 0 || agenda.every((a) => a.items.length === 0) ? (
          <Card>
            <p className="px-4 py-10 text-center text-sm text-stone-400">Nothing booked. Tap “Book” to get a lead in.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {agenda.map((a) => (
              <Card key={a.key}>
                <p className={`border-b border-stone-100 px-4 py-2 text-xs font-semibold ${a.key === todayKey ? 'text-brand' : 'text-stone-500'}`}>
                  {a.key === todayKey ? 'Today · ' : ''}
                  {a.date.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' })}
                </p>
                <ul className="divide-y divide-stone-100">
                  {a.items.map((b) => (
                    <BookingRow key={b.id} b={b} lead={leadById.get(b.lead_id)} team={team} onOpen={onOpen} />
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
