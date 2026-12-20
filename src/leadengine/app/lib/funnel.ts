// Funnel helpers shared by every brand. The copy, questions and timetable live in brands/<slug>/funnel.ts.
import { CLASSES, FUNNEL, WEEK } from './brand';
import type { QOption } from './brand-types';

export { FUNNEL };
export type { QOption, Question } from './brand-types';

export type Slot = { id: string; at: string; time: string; cls: string; coach: string; energy: string; spaces: number; dayKey: string };

/** The next `days` days of sessions from the brand's weekly template, with a seeded "spaces left" so some are full. */
export function upcomingSlots(days = FUNNEL.calendar.daysAhead, now = new Date()): Slot[] {
  const out: Slot[] = [];
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let i = 0; i < days; i++) {
    const d = new Date(base.getTime() + i * 86400000);
    const dow = d.getDay();
    for (const t of WEEK[dow] ?? []) {
      const [h, m] = t.time.split(':').map(Number);
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
      if (at.getTime() < now.getTime() + 2 * 3600000) continue; // at least 2h notice
      const seed = (d.getDate() * 31 + h * 7 + t.cls.length) % 9;
      const spaces = seed === 0 ? 0 : 1 + (seed % 6);
      if (spaces === 0) continue;
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      out.push({ id: `${dayKey}T${t.time}-${t.cls}`, at: at.toISOString(), time: t.time, cls: t.cls, coach: t.coach, energy: CLASSES.find((c) => c.name === t.cls)?.energy ?? 'Medium', spaces, dayKey });
    }
  }
  return out;
}

export function slotMatches(s: Slot, classes: string[] | null, hours: QOption['hours'] | null): boolean {
  if (classes && !classes.includes(s.cls)) return false;
  if (!hours) return true;
  const d = new Date(s.at);
  if (hours === 'weekend') return d.getDay() === 0 || d.getDay() === 6;
  const h = d.getHours() + d.getMinutes() / 60;
  return h >= hours[0] && h < hours[1];
}

/** Which coach from the team page matches a timetable coach name (demo team uses first names). */
export const coachIdByName = (name: string, team: Array<{ id: string; name: string }>) => team.find((t) => t.name.toLowerCase() === name.toLowerCase())?.id ?? null;

/** Fill {coach} {min} {energy} in a config template. */
export const slotText = (template: string, s: Slot) => template.replace('{coach}', s.coach).replace('{min}', String(FUNNEL.booking.durationMin)).replace('{energy}', s.energy.toLowerCase());
