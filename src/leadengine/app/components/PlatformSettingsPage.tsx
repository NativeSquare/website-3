// Settings (Sam, 9 Dec 2026: "just settings we actually need, actual settings"). Who you are, what is connected, the one rule
// the app applies on its own (client health), notifications on this device, your account. The onboarding template has its
// own page now (/onboarding-template). Anything else is changed in chat.
import { useEffect, useState } from 'react';
import { launchApi, setDefaultTargetCpl, useStore } from '../lib/store';
import { source } from '../lib/source';
import { BRAND } from '../lib/brand';
import { AGENCY } from '../lib/offer';
import { enableNotifications, usePwa } from '../lib/pwa';
import { relTime } from '../lib/format';
import { Card, Icon, Label, Pill, btn, input } from './ui';

type Env = {
  meta: boolean; stripe: boolean; stripe_webhook: boolean; resend: boolean; google: boolean; drive: boolean; drive_url: string | null; anthropic: boolean; push: boolean;
  app_url: string | null; launch_secret: boolean; cron: boolean; ghl: boolean; ghl_location: string | null; ghl_pipeline: string | null; ghl_last_pull: string | null; ghl_error: string | null;
};

export default function PlatformSettingsPage({ onNav }: { onNav: (to: string) => void }) {
  const { me } = useStore();
  const [env, setEnv] = useState<Env | null>(null);
  const [envErr, setEnvErr] = useState<string | null>(null);
  useEffect(() => {
    void launchApi<{ env?: Env }>({ action: 'env_status' }, { quiet: true }).then((r) => (r.ok && r.env ? setEnv(r.env) : setEnvErr(r.error ?? 'Could not read the connections')));
  }, []);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-2xl">Settings</h1>
        <p className="text-xs text-stone-500">What is connected and the few things the app decides on its own. Everything else is changed in chat.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <AgencyCard />
        <ConnectionsCard env={env} err={envErr} onNav={onNav} />
        <ClaudeCard />
        <HealthCard />
        <NotificationsCard pushReady={env?.push ?? null} />
        <Card className="p-4">
          <Label>Account</Label>
          <p className="mt-1 text-sm">Signed in as <span className="font-semibold">{me?.name}</span>{me?.email ? <span className="text-stone-500"> · {me.email}</span> : null}{me?.platform_role ? <span className="text-stone-500"> · {me.platform_role}</span> : null}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => onNav('/team')} className={btn.secondary}><Icon name="team" className="h-4 w-4" /> Team and logins</button>
            <button onClick={() => onNav('/onboarding-template')} className={btn.secondary}><Icon name="check" className="h-4 w-4" /> Onboarding template</button>
            <button onClick={() => void source.signOut()} className={btn.secondary}><Icon name="logout" className="h-4 w-4" /> Sign out</button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function AgencyCard() {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-ink"><img src={BRAND.logoMark} alt="" className="h-8 w-auto" /></span>
        <div className="min-w-0">
          <p className="font-bold">{AGENCY.name}</p>
          <p className="truncate text-xs text-stone-500">{AGENCY.email}{BRAND.website ? ` · ${BRAND.website.replace('https://', '')}` : ''}</p>
        </div>
        <span className="ml-auto flex gap-1">{Object.values(AGENCY.colours).map((c) => <span key={c} className="h-4 w-4 rounded ring-1 ring-stone-200" style={{ background: c }} title={c} />)}</span>
      </div>
      <p className="mt-3 text-xs text-stone-500">Name, email, colors, logo and the offer (plans, the trial) are files, not settings: <code className="rounded bg-stone-100 px-1">agency/brand.json</code> and <code className="rounded bg-stone-100 px-1">api/_offer.ts</code>. In chat: "change our accent colour to …" or "rename the trial to …", then deploy.</p>
    </Card>
  );
}

function ConnectionsCard({ env, err, onNav }: { env: Env | null; err: string | null; onNav: (to: string) => void }) {
  const rows: { name: string; on: boolean | null; note: string; action?: { label: string; href?: string; onClick?: () => void } }[] = env
    ? [
        { name: 'Database and logins', on: true, note: 'Convex. Realtime on.' },
        { name: 'Meta ads', on: env.meta, note: env.meta ? 'Token set. Each client\'s ad account, page and pixel are connected on their Settings tab.' : 'META_ACCESS_TOKEN is not set in the Convex environment variables.' },
        { name: 'Stripe', on: env.stripe && env.stripe_webhook, note: env.stripe ? (env.stripe_webhook ? 'Key and webhook set: the trial, subscriptions and the Payments page.' : 'Key set, webhook missing: payments will not land on their own. Set in the Convex environment variables..') : 'Not set. Clients can still be marked paid by hand. docs/04-stripe.md.' },
        { name: 'Email (Resend)', on: env.resend, note: env.resend ? 'Welcome emails and login links go out from the app.' : 'Not set. Convex sends the login emails instead (slow, a few an hour). docs/05-resend.md.' },
        { name: 'Google Drive', on: env.google && env.drive, note: env.google ? (env.drive ? 'Shared drive mapped: client folders, the Library, reports.' : 'Service account set, shared drive not mapped yet: node scripts/drive-setup.mjs.') : 'Not set. The app runs without Drive; nothing is filed. Set up with scripts/leadengine/drive-setup.mjs.', action: env.drive_url ? { label: 'Open Drive', href: env.drive_url } : undefined },
        { name: 'GoHighLevel (Sales CRM)', on: env.ghl ? (env.ghl_pipeline ? true : null) : false, note: env.ghl ? `${env.ghl_location ?? 'Connected'}${env.ghl_pipeline ? ` · ${env.ghl_pipeline}` : ' · pick the pipeline in the Sales CRM'}${env.ghl_last_pull ? ` · synced ${relTime(env.ghl_last_pull)}` : ''}${env.ghl_error ? ` · last error: ${env.ghl_error}` : ''}` : 'Optional. Keeps the Sales CRM in step with your own sub-account.', action: { label: env.ghl ? 'Open Sales CRM' : 'Connect', onClick: () => onNav('/crm') } },
        { name: 'Push notifications', on: env.push, note: env.push ? 'Keys set. Turn them on per device below.' : 'VAPID keys not set: node scripts/doctor.mjs explains.' },
        { name: 'Chat runner', on: env.launch_secret, note: env.launch_secret ? 'LAUNCH_SECRET set: Claude in chat can read and update this app (launch/launch.py).' : 'LAUNCH_SECRET not set: the chat side cannot talk to the app.' },
        { name: 'App address', on: env.app_url ? true : null, note: env.app_url ? env.app_url : 'APP_URL not set: links in emails and pages fall back to the request host.' },
      ]
    : [];
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Label>Connections</Label>
          <p className="mt-1 text-xs text-stone-500">Set in the Convex environment variables or by the setup scripts. Values never show here, only whether they are set.</p>
        </div>
      </div>
      {err && <p className="mt-3 text-xs text-red-600">{err}</p>}
      {!env && !err && <p className="mt-3 text-xs text-stone-400">Checking…</p>}
      <ul className="mt-2 divide-y divide-stone-100 text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-stone-500">{r.note}</p>
            </div>
            {r.action && (r.action.href ? <a href={r.action.href} target="_blank" rel="noreferrer" className={`${btn.secondary} h-7 px-2 text-xs`}>{r.action.label} ↗</a> : <button onClick={r.action.onClick} className={`${btn.secondary} h-7 px-2 text-xs`}>{r.action.label}</button>)}
            <Pill cls={r.on === true ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : r.on === null ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}>{r.on === true ? 'Connected' : r.on === null ? 'Partly' : 'Not set'}</Pill>
          </li>
        ))}
      </ul>
    </Card>
  );
}

type KeyStatus = { set: boolean; last4?: string; set_at?: string; by?: string; env?: boolean };

/** The Anthropic key “Write with Claude” runs on. Checked against Anthropic, kept server side, never shown again. */
function ClaudeCard() {
  const [st, setSt] = useState<KeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await launchApi<KeyStatus>({ action: 'anthropic_status' }, { quiet: true });
    if (r.ok) setSt(r);
  };
  useEffect(() => { void load(); }, []);
  const save = async (k: string) => {
    setBusy(true);
    const r = await launchApi({ action: 'anthropic_key', key: k });
    setBusy(false);
    if (r.ok) { setKey(''); void load(); }
  };
  const on = !!st && (st.env || st.set);
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <Label>Claude in the app</Label>
          <p className="mt-1 text-xs text-stone-500">“Write with Claude” on the Offer and Landing page tabs runs on this key. Paste it once: it is checked, kept on the server and never shown again. console.anthropic.com → API keys.</p>
        </div>
        <Pill cls={on ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}>
          {!st ? '…' : st.env ? '✓ On · Vercel' : st.set ? `✓ On · key ending ${st.last4}` : 'No key yet'}
        </Pill>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className={`${input} min-w-[240px] flex-1`} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={st?.set ? 'Paste a new key to replace it' : 'sk-ant-…'} />
        <button onClick={() => void save(key.trim())} disabled={busy || !key.trim()} className={btn.dark}>{busy ? 'Checking…' : 'Save'}</button>
        {st?.set && <button onClick={() => void save('')} disabled={busy} className={btn.secondary}>Remove</button>}
      </div>
      {st?.set && st.set_at && <p className="mt-2 text-[11px] text-stone-400">Set {new Date(st.set_at).toLocaleString('en-US')}{st.by ? ` by ${st.by}` : ''}.</p>}
    </Card>
  );
}

/** The one rule the app applies on its own: a live client's health. */
function HealthCard() {
  const { targetCpl } = useStore();
  const [v, setV] = useState(String(targetCpl));
  useEffect(() => setV(String(targetCpl)), [targetCpl]);
  const n = Number(v);
  return (
    <Card className="p-4">
      <Label>Client health rule</Label>
      <p className="mt-1 text-xs text-stone-500">Every live client gets a health pill. No lead for 7 days = Watch. Cost per lead above target, or no lead for 14 days = At risk. Click any pill to set it by hand (Very healthy / Healthy / Watch / At risk); your call stays until you clear it. The target below is the fallback for a client without their own (Money tab).</p>
      <div className="mt-3 flex items-end gap-2">
        <label className="text-xs text-stone-500">Target cost per lead
          <div className="relative mt-1 w-32"><span className="pointer-events-none absolute left-3 top-2 text-sm text-stone-400">$</span><input className={`${input} pl-7`} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></div>
        </label>
        <button onClick={() => void setDefaultTargetCpl(n)} disabled={!(n > 0) || n === targetCpl} className={`${btn.dark} h-9`}>Save</button>
      </div>
    </Card>
  );
}

function NotificationsCard({ pushReady }: { pushReady: boolean | null }) {
  const { me } = useStore();
  const pwa = usePwa();
  const ok = pwa.notifications === 'granted';
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Label>Notifications on this device</Label>
          <p className="mt-1 text-xs text-stone-500">New leads for any client, and a nudge when something needs you. On iPhone, add the app to the home screen first.</p>
        </div>
        <Pill cls={ok ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : pwa.notifications === 'denied' ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-stone-100 text-stone-600 ring-stone-200'}>
          {pwa.notifications === 'unsupported' ? 'Not supported here' : pwa.notifications === 'denied' ? 'Blocked' : ok ? (pwa.pushSubscribed ? '✓ On · push' : '✓ On') : 'Off'}
        </Pill>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {!ok && pwa.notifications !== 'unsupported' && (
          <button onClick={() => void enableNotifications(me?.id ?? null)} className={btn.primary} disabled={pwa.notifications === 'denied' || pushReady === false}>
            <Icon name="bell" className="h-4 w-4" /> Turn on
          </button>
        )}
        {pushReady === false && <span className="text-xs text-stone-500">Push keys are not set on the server yet.</span>}
        {pwa.notifications === 'denied' && <span className="text-xs text-red-600">Blocked in the browser or phone settings. Allow them there, then come back.</span>}
      </div>
    </Card>
  );
}
