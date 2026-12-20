// The app's own brand (LeadEngine). Clients are rows in `accounts`, not brand folders: their name, logo and colours come
// from the database and are applied per client area at runtime (see applyAccountCss in store.ts).
// `@brand` is resolved at build time by vite.config.ts to brands/<VITE_BRAND>/index.ts (tsconfig points it at brands/agency for types),
// so only the brand being built is in the bundle.
import * as agence from './brand-agency';
import { FUNNEL as funnel, WEEK as semaine } from './brand-funnel';
import type { BrandDef } from './brand-types';

export type { Plan, PlanKind, ClassDef } from './brand-types';

const brand = { ...agence, FUNNEL: funnel, WEEK: semaine } as unknown as BrandDef;
export const BRAND_SLUG = brand.BRAND.slug;

export const BRAND = brand.BRAND;
export const PLANS = brand.PLANS;
export const CLASSES = brand.CLASSES;
export const DEMO = brand.DEMO;
export const FUNNEL = brand.FUNNEL;
export const WEEK = brand.WEEK;

export const planById = (id: string | null | undefined) => PLANS.find((p) => p.id === id) ?? null;

/** Hex → "r g b" for Tailwind's <alpha-value> trick. */
export function rgbTriplet(hex: string): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

export function applyBrandCss() {
  const r = document.documentElement.style;
  const c = BRAND.colours;
  r.setProperty('--le-brand', rgbTriplet(c.brand));
  r.setProperty('--le-brand-dark', rgbTriplet(c.brandDark));
  r.setProperty('--le-accent', rgbTriplet(c.accent));
  r.setProperty('--le-ink', rgbTriplet(c.ink));
  r.setProperty('--fk-page', c.page);
  r.setProperty('--fk-tint', c.tint);
  r.setProperty('--font', 'var(--font-inter)');
  r.setProperty('--display-weight', '500');
  r.setProperty('--display-weight-2', '500');
  r.setProperty('--display-transform', 'none');
  r.setProperty('--display-tracking', '-.025em');
  r.setProperty('--display-leading', '1.1');
  document.title = BRAND.appName;
}

export const MODE = 'live' as 'demo' | 'live';
