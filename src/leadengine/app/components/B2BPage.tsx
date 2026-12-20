// B2B · Dashboard: every key number for the agency itself in simple tiles, three groups (acquisition, agency, fulfilment),
// any date range, each tile coloured against a target set from "Set targets". Sums live in lib/b2b.ts.
import { useEffect, useMemo, useState } from 'react';
import { source } from '../lib/source';
import { toast, useStore } from '../lib/store';
import { countsAsClient, isClientAccount } from '../lib/types';
import { leadEngineMrr } from '../lib/metrics';
import { gbp, gbp2, num, pct } from '../lib/format';
import { B2B_GROUPS, B2B_METRICS, B2B_PERIODS, EMPTY_ROWS, SAMPLE_TARGETS, TOLERANCE, b2bRange, computeB2B, sampleValues, targetFor, toneOf, type B2BPeriod, type B2BRows, type Fmt, type MetricDef, type Targets, type Tone } from '../lib/b2b';
import { AnimatedValue, Icon, Sheet, Switch, btn, input } from './ui';

const SETTING = 'b2b_targets';
const PREF = 'b2b:range';
const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const show = (fmt: Fmt, v: number | null): string => {
  if (v === null || !isFinite(v)) return '—';
  if (fmt === 'gbp') return gbp(v);
  if (fmt === 'gbp2') return gbp2(v);
  if (fmt === 'pct') return pct(v);
  if (fmt === 'x') return `${v.toFixed(1)}x`;
  if (fmt === 'months') return `${v.toFixed(1)} mo`;
  if (fmt === 'signed') return `${v > 0 ? '+' : ''}${num(Math.round(v))}`;
  return num(Math.round(v * 10) / 10);
};

const TONE: Record<Tone, { card: string; value: string; dot: string; word: string }> = {
  green: { card: 'border-emerald-200 bg-emerald-50', value: 'text-emerald-800', dot: 'bg-emerald-500', word: 'On track' },
  amber: { card: 'border-amber-200 bg-amber-50', value: 'text-amber-800', dot: 'bg-amber-500', word: 'Close' },
  red: { card: 'border-red-200 bg-red-50', value: 'text-red-800', dot: 'bg-red-500', word: 'Off track' },
  none: { card: 'border-stone-200 bg-white', value: 'text-stone-900', dot: 'bg-stone-300', word: '' },
};

type Pref = { period: B2BPeriod; from: string; to: string };
const readPref = (): Pref => {
  const today = dayStr(new Date());
  const first = dayStr(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  try {
    const p = JSON.parse(localStorage.getItem(PREF) ?? 'null') as Partial<Pref> | null;
    if (p && B2B_PERIODS.some((x) => x.key === p.period)) return { period: p.period as B2BPeriod, from: p.from || first, to: p.to || today };
  } catch {
    /* default below */
  }
  return { period: 'mtd', from: first, to: today };
};

export default function B2BPage({ onNav }: { onNav: (to: string) => void }) {
  const { accounts, payments, isStaff, me } = useStore();
  const [pref, setPref] = useState<Pref>(readPref);
  const [rows, setRows] = useState<B2BRows>(EMPTY_ROWS);
  const [since, setSince] = useState<string | null | undefined>(undefined); // insights are loaded from this day on (null = all)
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<Targets>({});
  const [editing, setEditing] = useState(false);
  const [sample, setSample] = useState(false);
  const now = useMemo(() => new Date(), []);

  const canView = isStaff && (me?.platform_role === 'owner' || me?.platform_role === 'ops');
  const range = useMemo(() => b2bRange(pref.period, now, { from: pref.from, to: pref.to }), [pref, now]);
  const save = (p: Pref) => {
    setPref(p);
    try {
      localStorage.setItem(PREF, JSON.stringify(p));
    } catch {
      /* private mode */
    }
  };

  useEffect(() => {
    if (!canView) return;
    void source.loadSetting(SETTING).then((v) => setTargets(((v as { targets?: Targets } | null)?.targets ?? {}) as Targets)).catch(() => undefined);
  }, [canView]);

  // Load once, then again only when the range reaches further back than the ad data already loaded.
  const need = range.from === 0 ? null : dayStr(new Date(range.from));
  useEffect(() => {
    if (!canView) return;
    const covered = since !== undefined && (since === null || (need !== null && need >= since));
    if (covered) return;
    let dead = false;
    setLoading(true);
    source
      .loadB2BRows(need)
      .then((r) => {
        if (dead) return;
        setRows(r);
        setSince(need);
        setError(null);
      })
      .catch((e: Error) => !dead && setError(e.message))
      .finally(() => !dead && setLoading(false));
    return () => {
      dead = true;
    };
  }, [canView, need, since]);

  const agency = useMemo(() => accounts.find((a) => !isClientAccount(a)) ?? null, [accounts]);
  const clients = useMemo(() => accounts.filter(countsAsClient), [accounts]);
  const real = useMemo(() => computeB2B({ range, now, agency, clients, payments, rows, mrrOf: (a) => leadEngineMrr(a).mrr }), [range, now, agency, clients, payments, rows]);
  const values = sample ? sampleValues(range, now) : real;
  const goals = sample ? SAMPLE_TARGETS : targets;

  if (!canView) return <p className="py-20 text-center text-sm text-stone-500">The dashboard is for owners and ops.</p>;

  const set = Object.keys(targets).length;
  const ownAds = !!agency?.meta?.ad_account_id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-2xl">Dashboard</h1>
          <p className="text-xs text-stone-500">Your agency's numbers against targets: your own ads, sales and clients. Demo and test clients are left out.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-stone-500">
            <Switch on={sample} onChange={setSample} label="Show sample data" />
            Sample data
          </label>
          <button onClick={() => setEditing(true)} className={`${btn.secondary} h-9`}>
            <Icon name="settings" className="h-4 w-4" />
            Set targets{set ? ` · ${set}` : ''}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {B2B_PERIODS.map((p) => (
          <button
            key={p.key}
            onClick={() => save({ ...pref, period: p.key })}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${pref.period === p.key ? 'bg-ink text-white' : 'bg-white text-stone-600 ring-1 ring-inset ring-stone-200 hover:bg-stone-100'}`}
          >
            {p.label}
          </button>
        ))}
        {pref.period === 'custom' && (
          <span className="flex items-center gap-1.5 text-xs text-stone-500">
            <input type="date" value={pref.from} max={pref.to} onChange={(e) => save({ ...pref, from: e.target.value })} className={`${input} h-8 w-auto py-0 text-xs`} aria-label="From" />
            to
            <input type="date" value={pref.to} min={pref.from} onChange={(e) => save({ ...pref, to: e.target.value })} className={`${input} h-8 w-auto py-0 text-xs`} aria-label="To" />
          </span>
        )}
        {loading && !sample && <span className="ml-1 text-xs text-stone-400">Loading…</span>}
      </div>

      {sample && <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">Sample numbers and sample targets, so you can see the layout and colours. Switch off for your real data.</p>}
      {error && !sample && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {B2B_GROUPS.map((g) => (
        <section key={g.key}>
          <div className="mb-2 flex items-baseline gap-2">
            <h2 className="text-sm font-bold text-stone-900">{g.label}</h2>
            <span className="text-xs text-stone-400">{g.sub}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {B2B_METRICS.filter((m) => m.group === g.key).map((m) => (
              <Tile key={m.key} def={m} value={values[m.key] ?? null} goal={targetFor(m, goals[m.key], range, now)} />
            ))}
          </div>
          {g.key === 'acquisition' && !sample && !ownAds && (
            <p className="mt-2 text-xs text-stone-500">
              No ad account on your own agency record yet, so spend and cost tiles are blank.{' '}
              {agency && (
                <button onClick={() => onNav(`/clients/${agency.slug}/settings`)} className="font-semibold text-stone-700 underline underline-offset-2">
                  Connect it
                </button>
              )}
            </p>
          )}
        </section>
      ))}

      <p className="text-xs text-stone-400">
        Green = on target or better. Amber = within {Math.round(TOLERANCE * 100)}% of target. Red = further off. Monthly targets are paced to the days in the range.
      </p>

      {editing && (
        <TargetsSheet
          targets={targets}
          onClose={() => setEditing(false)}
          onSave={async (t) => {
            setTargets(t);
            setEditing(false);
            try {
              await source.saveSetting(SETTING, { targets: t, updated_at: new Date().toISOString(), by: me?.email ?? null });
              toast('Targets saved');
            } catch (e) {
              toast(`Targets not saved: ${(e as Error).message}`);
            }
          }}
        />
      )}
    </div>
  );
}

function Tile({ def, value, goal }: { def: MetricDef; value: number | null; goal: number | null }) {
  const tone = toneOf(def, value, goal);
  const t = TONE[tone];
  return (
    <div className={`rounded-2xl border p-4 shadow-sm transition ${t.card}`} title={def.hint}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${t.dot}`} />
        <span className="truncate">{def.label}</span>
      </p>
      <p className={`mt-2 text-2xl font-bold tabular-nums tracking-tight ${t.value}`}>
        <AnimatedValue value={show(def.fmt, value)} />
      </p>
      <p className="mt-1 truncate text-xs text-stone-500">{goal !== null && def.dir ? `${t.word ? `${t.word} · ` : ''}target ${show(def.fmt, goal)}` : def.hint}</p>
    </div>
  );
}

function TargetsSheet({ targets, onClose, onSave }: { targets: Targets; onClose: () => void; onSave: (t: Targets) => void }) {
  // Percentages are typed as whole numbers (25 = 25%) and stored as fractions.
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const d: Record<string, string> = {};
    for (const m of B2B_METRICS) if (targets[m.key] !== undefined) d[m.key] = String(m.fmt === 'pct' ? Math.round(targets[m.key] * 1000) / 10 : targets[m.key]);
    return d;
  });
  const submit = () => {
    const out: Targets = {};
    for (const m of B2B_METRICS) {
      const raw = (draft[m.key] ?? '').trim();
      if (!raw) continue;
      const n = Number(raw.replace(/[£,%\s]/g, ''));
      if (isFinite(n)) out[m.key] = m.fmt === 'pct' ? n / 100 : n;
    }
    onSave(out);
  };
  const unit = (m: MetricDef) => (m.fmt === 'gbp' || m.fmt === 'gbp2' ? '£' : m.fmt === 'pct' ? '%' : m.fmt === 'x' ? 'x' : m.fmt === 'months' ? 'mo' : '');
  return (
    <Sheet
      wide
      title="Set targets"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-stone-500">Leave a box empty for no colour on that tile.</p>
          <button onClick={submit} className={btn.dark}>
            Save targets
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {B2B_GROUPS.map((g) => (
          <div key={g.key}>
            <p className="mb-2 text-sm font-bold text-stone-900">{g.label}</p>
            <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              {B2B_METRICS.filter((m) => m.group === g.key && m.dir).map((m) => (
                <label key={m.key} className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-stone-800">{m.label}</span>
                    <span className="block text-[11px] text-stone-400">
                      {m.kind === 'flow' ? 'per month' : 'at any time'} · {m.dir === 'up' ? 'higher is better' : 'lower is better'}
                    </span>
                  </span>
                  <span className="relative w-28 shrink-0">
                    <input
                      inputMode="decimal"
                      value={draft[m.key] ?? ''}
                      onChange={(e) => setDraft({ ...draft, [m.key]: e.target.value })}
                      placeholder="—"
                      className={`${input} pr-8 text-right tabular-nums`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-stone-400">{unit(m)}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
