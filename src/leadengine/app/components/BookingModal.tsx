import { useMemo, useState, type FormEvent } from 'react';
import { createBooking, useStore } from '../lib/store';
import { CLASSES } from '../lib/brand';
import { BOOKING_TYPES } from '../lib/types';
import type { BookingType } from '../lib/types';
import { fromLocalInput, toLocalInput } from '../lib/format';
import { isOpen } from '../lib/types';
import { Sheet, btn, input } from './ui';

/** Book a lead in. `leadId` null = pick the lead first (opened from the calendar). */
export default function BookingModal({ leadId, onClose }: { leadId: string | null; onClose: () => void }) {
  const { leads, team } = useStore();
  const [lid, setLid] = useState(leadId ?? '');
  const [type, setType] = useState<BookingType>('free_class');
  const [cls, setCls] = useState<string>(CLASSES[0].name);
  const [at, setAt] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(18, 30, 0, 0);
    return toLocalInput(d.toISOString());
  });
  const [coach, setCoach] = useState('');
  const [q, setQ] = useState('');
  const coaches = team.filter((t) => t.active && (t.role === 'coach' || t.role === 'owner'));
  const candidates = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leads.filter((l) => isOpen(l.status) && (!needle || l.name.toLowerCase().includes(needle) || (l.phone ?? '').includes(needle))).slice(0, 8);
  }, [leads, q]);
  const lead = leads.find((l) => l.id === lid) ?? null;
  const minutes = BOOKING_TYPES.find((t) => t.key === type)?.minutes ?? 60;

  function submit(e: FormEvent) {
    e.preventDefault();
    const iso = fromLocalInput(at);
    if (!lead || !iso) return;
    createBooking({ lead_id: lead.id, type, class_name: type === 'free_class' ? cls : null, at: iso, duration_min: minutes, coach_id: coach || null });
    onClose();
  }

  return (
    <Sheet
      title={lead ? `Book in ${lead.name}` : 'Book someone in'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" form="book" disabled={!lead || !at} className={btn.primary}>
            Book in
          </button>
        </div>
      }
    >
      <form id="book" onSubmit={submit} className="space-y-3">
        {!leadId && (
          <div>
            <input className={input} placeholder="Find a lead by name or phone…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            {!lead && (
              <ul className="mt-1 max-h-40 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200">
                {candidates.map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => setLid(l.id)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-stone-50">
                      <span className="font-medium">{l.name}</span>
                      <span className="text-xs text-stone-400">{l.phone}</span>
                    </button>
                  </li>
                ))}
                {candidates.length === 0 && <li className="px-3 py-3 text-xs text-stone-400">No open leads match.</li>}
              </ul>
            )}
            {lead && (
              <p className="mt-1 text-xs text-stone-500">
                Booking for <span className="font-medium text-stone-900">{lead.name}</span>{' '}
                <button type="button" className="text-brand underline" onClick={() => setLid('')}>
                  change
                </button>
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-stone-100 p-1">
          {BOOKING_TYPES.map((t) => (
            <button key={t.key} type="button" onClick={() => setType(t.key)} className={`rounded-md py-1.5 text-xs font-semibold ${type === t.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500'}`}>
              {t.label}
            </button>
          ))}
        </div>
        {type === 'free_class' && (
          <select className={input} value={cls} onChange={(e) => setCls(e.target.value)}>
            {CLASSES.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} · {c.energy}
              </option>
            ))}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <input type="datetime-local" className={input} value={at} onChange={(e) => setAt(e.target.value)} required />
          <select className={input} value={coach} onChange={(e) => setCoach(e.target.value)}>
            <option value="">Any coach</option>
            {coaches.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-stone-400">{minutes} minutes · the lead moves to “Booked in” automatically.</p>
      </form>
    </Sheet>
  );
}
