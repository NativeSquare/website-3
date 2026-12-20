// Zero-auth calendar hand-offs: a Google Calendar "add event" URL and a downloadable .ics.
// Two-way Google Calendar sync is a V2 item (needs OAuth); these work on any phone today.
import { BRAND } from './brand';
import { bookingTypeLabel } from './types';
import type { Booking, Lead } from './types';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function describe(b: Booking, lead: Lead) {
  const title = `${bookingTypeLabel(b.type)}${b.class_name ? ` · ${b.class_name}` : ''} — ${lead.name}`;
  const details = [`${BRAND.name} ${bookingTypeLabel(b.type).toLowerCase()} for ${lead.name}`, lead.phone ? `Phone: ${lead.phone}` : '', lead.email ? `Email: ${lead.email}` : '', lead.interest ? `Interested in: ${lead.interest}` : '']
    .filter(Boolean)
    .join('\n');
  const start = new Date(b.at);
  const end = new Date(start.getTime() + b.duration_min * 60000);
  return { title, details, start, end };
}

export function googleCalendarUrl(b: Booking, lead: Lead): string {
  const { title, details, start, end } = describe(b, lead);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, details, location: `${BRAND.name}, ${BRAND.address}`, dates: `${stamp(start)}/${stamp(end)}` });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function icsText(b: Booking, lead: Lead): string {
  const { title, details, start, end } = describe(b, lead);
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${BRAND.name}//CRM//EN`,
    'BEGIN:VEVENT',
    `UID:${b.id}@crm`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(details)}`,
    `LOCATION:${esc(`${BRAND.name}, ${BRAND.address}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcs(b: Booking, lead: Lead) {
  const blob = new Blob([icsText(b, lead)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${lead.name.replace(/\s+/g, '-').toLowerCase()}-${b.type}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
