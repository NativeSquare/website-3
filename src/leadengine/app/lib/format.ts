import { BRAND } from './brand';

export const gbp = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: BRAND.currency, maximumFractionDigits: 0 });
export const gbp2 = (n: number) => n.toLocaleString('en-GB', { style: 'currency', currency: BRAND.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (n: number) => n.toLocaleString('en-GB');
export const pct = (n: number | null) => (n === null || !isFinite(n) ? '—' : `${Math.round(n * 100)}%`);
export const ratio = (num_: number, den: number): number | null => (den > 0 ? num_ / den : null);

export function relTime(iso: string | null): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.round(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "Today", "5 days", "3 wks", "4 mo": how long since a date. The Live-for column on the Clients board. */
export function durationSince(iso: string | null, now = Date.now()): string {
  if (!iso) return '—';
  const d = Math.floor((now - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return 'Today';
  if (d === 1) return '1 day';
  if (d < 14) return `${d} days`;
  if (d < 60) return `${Math.floor(d / 7)} wks`;
  const m = Math.floor(d / 30.44);
  return m < 24 ? `${m} mo` : `${Math.floor(m / 12)} yrs`;
}

export function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
export const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '—');
export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const isoDayKey = (iso: string) => dayKey(new Date(iso));

/** Digits for wa.me — UK 07… becomes 447…; anything already international is kept. */
export function waDigits(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0') && d.length === 11) d = BRAND.countryCode + d.slice(1);
  if (d.length < 8) return null;
  return d;
}
export const waLink = (phone: string | null | undefined, text?: string) => {
  const d = waDigits(phone);
  if (!d) return null;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
export const telLink = (phone: string | null | undefined) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null);
export const mailLink = (email: string | null | undefined, subject?: string, body?: string) => {
  if (!email) return null;
  const q = new URLSearchParams();
  if (subject) q.set('subject', subject);
  if (body) q.set('body', body);
  const qs = q.toString();
  return `mailto:${email}${qs ? `?${qs}` : ''}`;
};

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** ISO → value for <input type="datetime-local"> (local time). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
export const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
