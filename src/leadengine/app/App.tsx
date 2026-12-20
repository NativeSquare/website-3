import { BASE, ici } from './lib/base';
import { idReel } from './lib/supabase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND } from './lib/brand';
import { source } from './lib/source';
import { dismissArrival, selectAccount, start, stop, toast, useStore } from './lib/store';
import { localNotify, usePwa } from './lib/pwa';
import { isClientAccount } from './lib/types';
import Login from './components/Login';
import TopBar, { BottomNav, type View } from './components/TopBar';
import Sidebar from './components/Sidebar';
import LeadsPage from './components/LeadsPage';
import LeadDrawer from './components/LeadDrawer';
import AddLeadModal from './components/AddLeadModal';
import BookingModal from './components/BookingModal';
import AdsPage from './components/AdsPage';
import MembersPage, { MemberDrawer } from './components/MembersPage';
import SettingsPage from './components/SettingsPage';
import InstallBanner from './components/InstallBanner';
import UpdateBanner from './components/UpdateBanner';
import ClientsPage from './components/ClientsPage';
import ClientShell, { PORTAL_ALLOWED, type ClientTab } from './components/ClientShell';
import ClientPage, { STAFF_TAB_KEYS, type StaffTab } from './components/ClientPage';
import HomePage from './components/HomePage';
import SopsPage from './components/SopsPage';
import LibraryPage from './components/LibraryPage';
import TemplatePage from './components/TemplatePage';
import PeoplePage from './components/PeoplePage';
import OnboardPublic from './components/OnboardPublic';
import LandingPublic from './components/LandingPublic';
import AdsManagerPage from './components/AdsManagerPage';
import CrmPage from './components/CrmPage';
import PlatformSettingsPage from './components/PlatformSettingsPage';
import ReportsPage from './components/ReportsPage';
import PaymentsPage from './components/PaymentsPage';
import GrowthPage from './components/GrowthPage';
import B2BPage from './components/B2BPage';
import ReviewPublic from './components/ReviewPublic';
import FilmingGuide from './components/FilmingGuide';
import { fmtTime, waLink } from './lib/format';
import { sourceLabel } from './lib/types';
import type { Ad, Lead } from './lib/types';
import PortalTour from './components/PortalTour';
import { WaIcon, btn } from './components/ui';

/** /onboard is the client's public onboarding: no login, no shell. */
export default function App() {
  const m = ici().match(/^\/onboard(?:\/([a-f0-9]{16,64}))?\/?$/);
  if (m) return <OnboardPublic token={m[1] ?? null} />;
  // <client>.<pageDomain>/start (and /confirmed, /<campaign>/start) is the client's landing page on the agency's shared page domain.
  const pd = BRAND.pageDomain;
  const sub = pd ? window.location.hostname.match(new RegExp(`^([a-z0-9-]+)\\.${pd.replace(/\./g, '\\.')}$`)) : null;
  if (sub) {
    const seg = ici().split('/').filter(Boolean);
    if (['start', 'confirmed'].includes(seg[seg.length - 1])) seg.pop();
    return <LandingPublic slug={sub[1]} campaignSlug={seg[0] ?? null} />;
  }
  const go = ici().match(/^\/go\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\/?$/);
  if (go) return <LandingPublic slug={go[1]} campaignSlug={go[2] ?? null} />;
  // /review/<token> is the client's ad approval page: no login, no shell.
  const rv = ici().match(/^\/review\/([a-f0-9]{16,64})\/?$/);
  if (rv) return <ReviewPublic token={rv[1]} />;
  // /filming-guide is the public "How to film your ads" page every client's shot list links to: no login, no shell.
  if (/^\/filming-guide\/?$/.test(ici())) return <FilmingGuide />;
  return <Shell />;
}

function useUrl() {
  const read = () => ici() + window.location.search;
  const [url, setUrl] = useState(read);
  useEffect(() => {
    const h = () => setUrl(read());
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);
  const nav = useCallback((to: string) => {
    if (to === read()) return;
    window.history.pushState(null, '', BASE + (to === '/' ? '' : to));
    setUrl(to);
    window.scrollTo({ top: 0 });
  }, []);
  return { url, nav };
}

const ALL_TABS: ClientTab[] = ['overview', 'leads', 'calendar', 'ads', 'files', 'onboarding', 'members', 'services', 'team', 'settings'];

/** Map old portal tab names to new staff tabs for redirect */
const PORTAL_TAB_MAP: Record<string, StaffTab> = {
  overview: 'overview',
  leads: 'leads',
  calendar: 'leads',
  ads: 'campaign',
  files: 'settings',
  onboarding: 'campaign',
  members: 'leads',
  services: 'settings',
  team: 'settings',
  settings: 'settings',
};

/** Map old staff tab names to new tabs */
const LEGACY_STAFF_MAP: Record<string, StaffTab> = {
  setup: 'campaign',
  copy: 'campaign',
  creatives: 'campaign',
  page: 'campaign',
  launch: 'campaign',
  files: 'settings',
};

function parse(path: string, params?: URLSearchParams): { slug: string | null; view: View; tab: ClientTab; staff?: StaffTab; portalRedirect?: string } {
  // /clients/<slug>[/<tab>]
  let m = path.match(/^\/clients\/([a-z0-9-]+)(?:\/([a-z]+))?/);
  if (m) {
    const rawTab = m[2] ?? 'overview';
    const st = (LEGACY_STAFF_MAP[rawTab] ?? (STAFF_TAB_KEYS as string[]).includes(rawTab) ? rawTab : 'overview') as StaffTab;
    return { slug: m[1], view: 'manage', tab: 'overview', staff: st };
  }
  // /c/<slug>[/<tab>] — staff without ?as=client will be redirected
  m = path.match(/^\/c\/([a-z0-9-]+)(?:\/([a-z]+))?/);
  if (m) {
    const t = (m[2] || 'overview') as ClientTab;
    const tab: ClientTab = ALL_TABS.includes(t) ? t : 'overview';
    return { slug: m[1], view: tab, tab, portalRedirect: m[1] + '/' + t };
  }
  if (path.startsWith('/onboarding-template')) return { slug: null, view: 'template', tab: 'overview' };
  if (path.startsWith('/crm')) return { slug: null, view: 'crm', tab: 'overview' };
  if (path.startsWith('/onboarding')) return { slug: null, view: 'clients', tab: 'overview' };
  if (path.startsWith('/trials')) return { slug: null, view: 'clients', tab: 'overview' };
  if (path.startsWith('/sops')) return { slug: null, view: 'sops', tab: 'overview' };
  if (path.startsWith('/library')) return { slug: null, view: 'library', tab: 'overview' };
  if (path.startsWith('/team')) return { slug: null, view: 'people', tab: 'overview' };
  if (path.startsWith('/settings')) return { slug: null, view: 'config', tab: 'overview' };
  if (path.startsWith('/ads')) {
    const clientSlug = params?.get('client') ?? null;
    return { slug: clientSlug, view: 'campaigns', tab: 'overview' };
  }
  if (path.startsWith('/campaigns')) return { slug: null, view: 'campaigns', tab: 'overview' };
  if (path.startsWith('/reports')) return { slug: null, view: 'reports', tab: 'overview' };
  if (path.startsWith('/payments')) return { slug: null, view: 'payments', tab: 'overview' };
  if (path.startsWith('/b2b')) return { slug: null, view: 'b2b', tab: 'overview' };
  if (path.startsWith('/growth')) return { slug: null, view: 'growth', tab: 'overview' };
  if (path.startsWith('/clients')) return { slug: null, view: 'clients', tab: 'overview' };
  return { slug: null, view: 'home', tab: 'overview' };
}

function Shell() {
  const [session, setSession] = useState<boolean | undefined>(undefined);
  const [authError, setAuthError] = useState<string | null>(null);
  const { url, nav } = useUrl();
  const u = new URL(url, window.location.origin);
  const parsed = parse(u.pathname, u.searchParams);

  useEffect(() => {
    void source.hasSession().then(setSession);
    return source.onAuthChange(() => void source.hasSession().then(setSession));
  }, []);
  useEffect(() => {
    if (!session) {
      stop();
      return;
    }
    void start(parsed.slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const { loaded, me, error, account, accounts, isStaff, leads, members, bookings, settings, toast: msg, arrival, ads } = useStore();

  // Staff visiting /c/<slug> without ?as=client → redirect to /clients/<slug>/<mapped tab>
  const isPortalPath = parsed.portalRedirect !== undefined;
  const isAsClient = u.searchParams.get('as') === 'client';
  useEffect(() => {
    if (!loaded || !isStaff || !isPortalPath || isAsClient) return;
    if (!parsed.portalRedirect) return;
    const [slug, tabStr] = parsed.portalRedirect.split('/');
    const mappedTab = PORTAL_TAB_MAP[tabStr ?? 'overview'] ?? 'overview';
    const target = mappedTab === 'overview' ? `/clients/${slug}` : `/clients/${slug}/${mappedTab}`;
    nav(target);
  }, [loaded, isStaff, isPortalPath, isAsClient, parsed.portalRedirect, nav]);

  const slug = parsed.slug;
  const tab: ClientTab = isStaff || PORTAL_ALLOWED.includes(parsed.tab) ? parsed.tab : 'overview';
  const view: View = !isStaff && slug && (parsed.view === 'manage' || !PORTAL_ALLOWED.includes(parsed.tab)) ? 'overview' : parsed.view;

  // URL ↔ selected client
  useEffect(() => {
    if (!loaded || !session) return;
    if (slug && slug !== account?.slug && accounts.some((a) => a.slug === slug)) void selectAccount(slug);
    if (!slug && account && isStaff) void selectAccount(null);
    if (!slug && !isStaff && accounts[0]) nav(`/c/${accounts[0].slug}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, loaded, accounts.length, isStaff]);

  useEffect(() => {
    if (session && loaded && !me && !error) {
      setAuthError(`This login is not on the team yet. Ask ${BRAND.name} to invite you.`);
      void source.signOut();
    }
  }, [session, loaded, me, error]);

  const pwa = usePwa();
  const leadId = u.searchParams.get('lead');
  const memberId = u.searchParams.get('member');
  const lead = leadId ? leads.find((l) => l.id === leadId || l.id === idReel(leadId)) ?? null : null;
  const member = memberId ? members.find((m) => m.id === memberId || m.id === idReel(memberId)) ?? null : null;
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState<{ leadId: string | null } | null>(null);
  const [cmdK, setCmdK] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setCmdK((p) => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => toast(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);
  useEffect(() => {
    if (!arrival) return;
    const t = setTimeout(dismissArrival, 12000);
    return () => clearTimeout(t);
  }, [arrival]);

  // Booking reminders while app is open
  useEffect(() => {
    if (pwa.notifications !== 'granted' || !settings.notify_booking_reminder) return;
    const tick = () => {
      const now = Date.now();
      let done: string[] = [];
      try {
        done = JSON.parse(localStorage.getItem('leadengine:reminded') ?? '[]') as string[];
      } catch {
        /* ignore */
      }
      for (const b of bookings) {
        if (b.status !== 'scheduled' || done.includes(b.id)) continue;
        const t = new Date(b.at).getTime();
        if (t - now > settings.reminder_minutes * 60000 || t < now - 5 * 60000) continue;
        const l = leads.find((x) => x.id === b.lead_id);
        if (!l) continue;
        void localNotify(`${l.name} · ${fmtTime(b.at)}`, `${b.class_name ?? b.type.replace('_', ' ')} coming up`, `${base}/calendar?lead=${l.id}`);
        done.push(b.id);
      }
      try {
        localStorage.setItem('leadengine:reminded', JSON.stringify(done.slice(-200)));
      } catch {
        /* ignore */
      }
    };
    tick();
    const id = window.setInterval(tick, 60000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, leads, pwa.notifications, settings.notify_booking_reminder, settings.reminder_minutes]);

  const base = account ? `/c/${account.slug}` : '';
  const navIn = useCallback(
    (to: string) => {
      const inner = /^\/(leads|calendar|ads|members|services|team|settings|files|onboarding)(\b|$)/.test(to);
      nav(inner && base && !isStaff ? base + to : to === '/' && base && !isStaff ? base : to);
    },
    [nav, base, isStaff],
  );
  const openLead = useCallback((id: string) => nav(`${u.pathname}?lead=${id}`), [nav, u.pathname]);
  const openMember = useCallback((id: string) => nav(`${u.pathname}?member=${id}`), [nav, u.pathname]);
  const closePanel = useCallback(() => nav(u.pathname + (u.searchParams.get('status') ? `?status=${u.searchParams.get('status')}` : '')), [nav, u.pathname, u.searchParams]);

  if (session === undefined) return <Splash />;
  if (!session) return <Login error={authError} onClear={() => setAuthError(null)} checking={false} />;
  if (!loaded) return <Splash error={error} />;

  const inClient = !!account && !!slug;
  const manage = inClient && isStaff && view === 'manage';
  const inPortal = inClient && !manage && (!isStaff || isAsClient);
  const clients = accounts.filter(isClientAccount);
  const counts: Partial<Record<View, number>> = { clients: clients.filter((a) => !a.is_test && a.status !== 'churned').length };
  const openClient = (s: string, where?: 'manage' | 'portal' | 'onboarding' | 'launch') =>
    where === 'portal' ? window.open(`${BASE}/c/${s}?as=client`, '_blank', 'noopener') : nav(`/clients/${s}`);

  return (
    <div id="app-shell" className="min-h-full bg-stone-50">
      <TopBar view={view} onNav={navIn} />
      <div className="mx-auto flex max-w-screen-2xl items-start">
        {isStaff && <Sidebar view={view} onNav={nav} counts={counts} />}
        <main className="min-w-0 flex-1 px-4 pb-24 pt-4 md:pb-10">
          <UpdateBanner />
          <InstallBanner onHow={() => navIn('/settings')} />
          {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {/* Platform-level staff pages */}
          {!inClient && isStaff && view === 'home' && <HomePage onNav={nav} />}
          {!inClient && isStaff && view === 'clients' && <ClientsPage onOpen={openClient} />}
          {isStaff && view === 'campaigns' && !manage && !inPortal && <AdsManagerPage onNav={nav} />}
          {!inClient && isStaff && view === 'reports' && <ReportsPage onNav={nav} />}
          {!inClient && isStaff && view === 'payments' && <PaymentsPage onNav={nav} />}
          {!inClient && isStaff && view === 'b2b' && <B2BPage onNav={nav} />}
          {!inClient && isStaff && view === 'growth' && <GrowthPage onNav={nav} />}
          {!inClient && isStaff && view === 'sops' && <SopsPage />}
          {!inClient && isStaff && view === 'library' && <LibraryPage />}
          {!inClient && isStaff && view === 'people' && <PeoplePage scope="platform" />}
          {!inClient && isStaff && view === 'config' && <PlatformSettingsPage onNav={nav} />}
          {!inClient && isStaff && view === 'template' && <TemplatePage />}
          {!inClient && isStaff && view === 'crm' && <CrmPage onNav={nav} />}
          {!inClient && !isStaff && <p className="py-20 text-center text-sm text-stone-400">Opening your account…</p>}

          {/* Client management page (staff, /clients/<slug>) */}
          {manage && account && (
            <ClientPage
              tab={parsed.staff ?? 'overview'}
              onNav={nav}
              onOpenLead={openLead}
              onAddLead={() => setAdding(true)}
              params={u.searchParams}
            />
          )}

          {/* Client portal (client logins + staff with ?as=client) */}
          {inPortal && account && (
            <>
              <ClientShell account={account} tab={tab} onNav={nav} />
              {tab === 'overview' && !isStaff && <PortalTour accountId={account.id} first={(me?.name ?? '').split(' ')[0] || 'there'} />}
              {tab === 'overview' && <AdsPage onOpen={openLead} />}
              {tab === 'leads' && <LeadsPage onOpen={openLead} onAdd={() => setAdding(true)} params={u.searchParams} onNav={navIn} />}
              {tab === 'ads' && <AdsPage onOpen={openLead} />}
              {tab === 'members' && <MembersPage onOpen={openMember} />}
              {tab === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>
      <BottomNav view={view} onNav={navIn} />
      {lead && <LeadDrawer lead={lead} onClose={closePanel} onBook={() => setBooking({ leadId: lead.id })} onOpenMember={openMember} />}
      {member && <MemberDrawer member={member} onClose={closePanel} onOpenLead={openLead} />}
      {adding && (
        <AddLeadModal
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false);
            openLead(id);
          }}
        />
      )}
      {booking && <BookingModal leadId={booking.leadId} onClose={() => setBooking(null)} />}
      {msg && <div className="pop-in fixed bottom-20 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-stone-900 px-4 py-2 text-sm text-white shadow-lg md:bottom-4">{msg}</div>}
      {arrival && (
        <NewLeadCard
          key={arrival.id}
          lead={arrival}
          ads={ads}
          onOpen={() => {
            dismissArrival();
            nav(`${base}/leads?lead=${arrival.id}`);
          }}
          onClose={dismissArrival}
        />
      )}
      {isStaff && cmdK && (
        <CmdKPalette
          accounts={accounts}
          onSelect={(slug) => { nav(`/clients/${slug}`); setCmdK(false); }}
          onClose={() => setCmdK(false)}
        />
      )}
    </div>
  );
}

function NewLeadCard({ lead, ads, onOpen, onClose }: { lead: Lead; ads: Ad[]; onOpen: () => void; onClose: () => void }) {
  const ad = lead.ad_id ? ads.find((a) => a.id === lead.ad_id) ?? null : null;
  const wa = waLink(lead.phone);
  return (
    <div className="pop-in fixed bottom-20 right-4 z-[70] w-[min(92vw,340px)] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl md:bottom-5 md:right-5">
      <div className="flex items-start gap-3 p-3.5">
        <span className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand/10">
          {ad?.thumbnail_url ? <img src={ad.thumbnail_url} alt="" className="h-full w-full object-cover" /> : <span className="ping-soft h-3 w-3 rounded-full bg-brand" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-brand">New lead</p>
          <p className="truncate text-sm font-semibold text-stone-900">{lead.name}</p>
          <p className="truncate text-xs text-stone-500">
            {ad ? ad.name : sourceLabel(lead.source)}
            {lead.interest ? ` · ${lead.interest}` : ''}
          </p>
        </div>
        <button onClick={onClose} className="-mr-1 -mt-1 rounded-full px-2 py-0.5 text-lg leading-none text-stone-400 hover:bg-stone-100" aria-label="Dismiss">
          ×
        </button>
      </div>
      <div className="flex gap-2 border-t border-stone-100 bg-stone-50 px-3.5 py-2.5">
        <button onClick={onOpen} className={`${btn.dark} h-8 flex-1 py-0 text-xs`}>
          Open lead
        </button>
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer" className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#25D366] text-xs font-semibold text-white">
            <WaIcon className="h-3.5 w-3.5" /> WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

function CmdKPalette({ accounts, onSelect, onClose }: { accounts: ReturnType<typeof useStore>['accounts']; onSelect: (slug: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const matches = useMemo(() => {
    const qn = q.toLowerCase().trim();
    const clients = accounts.filter(isClientAccount);
    if (!qn) return clients.slice(0, 8);
    return clients.filter((a) => a.name.toLowerCase().includes(qn) || a.slug.includes(qn)).slice(0, 8);
  }, [accounts, q]);

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((p) => Math.min(p + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((p) => Math.max(p - 1, 0)); }
    else if (e.key === 'Enter' && matches[cursor]) onSelect(matches[cursor].slug);
    else if (e.key === 'Escape') onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-24" onClick={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-stone-200 px-4 py-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-stone-400"><path d="M21 21l-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" /></svg>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setCursor(0); }}
            onKeyDown={handleKey}
            placeholder="Search clients…"
            className="flex-1 bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
          />
          <kbd className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">Esc</kbd>
        </div>
        {matches.length > 0 ? (
          <ul className="max-h-72 overflow-y-auto py-1">
            {matches.map((a, i) => (
              <li key={a.id}>
                <button
                  onClick={() => onSelect(a.slug)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition ${i === cursor ? 'bg-stone-100' : 'hover:bg-stone-50'}`}
                >
                  <span className="font-medium text-stone-900">{a.name}</span>
                  {a.area && <span className="text-stone-400 text-xs">{a.area}</span>}
                  <span className="ml-auto text-xs text-stone-300 capitalize">{a.status.replace('_', ' ')}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : q ? (
          <p className="px-4 py-6 text-center text-sm text-stone-400">No clients match "{q}".</p>
        ) : null}
      </div>
    </div>
  );
}

function Splash({ error }: { error?: string | null }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-ink">
      <img src={BRAND.logoMark} alt="" className="h-12 w-auto animate-pulse" />
      {error && <p className="max-w-sm px-4 text-center text-sm text-red-300">{error}</p>}
    </div>
  );
}
