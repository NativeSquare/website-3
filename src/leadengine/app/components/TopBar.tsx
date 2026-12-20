import { BRAND } from '../lib/brand';
import { syncAds, useStore } from '../lib/store';
import { source } from '../lib/source';
import { relTime } from '../lib/format';
import { Avatar, Icon } from './ui';
import { navActive } from './Sidebar';
import { exitClientView } from '../lib/preview';

export type View = 'home' | 'b2b' | 'crm' | 'clients' | 'campaigns' | 'reports' | 'payments' | 'growth' | 'library' | 'sops' | 'people' | 'config' | 'template' | 'manage' |
  'overview' | 'leads' | 'calendar' | 'ads' | 'files' | 'onboarding' | 'members' | 'services' | 'team' | 'settings';

/** Black LeadEngine bar. No client dropdown — clicking a client always opens its page via /clients/<slug>. */
export default function TopBar({ onNav }: { view?: View; onNav: (to: string) => void }) {
  const { me, syncing, lastAdSync, fresh, account, isStaff, asClient } = useStore();
  const base = account ? `/c/${account.slug}` : '';
  return (
    <header className="safe-t sticky top-0 z-20 bg-ink text-white shadow-md">
      <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-3 px-4">
        <button onClick={() => onNav(isStaff ? '/' : base || '/')} className="flex shrink-0 items-center gap-2.5">
          <img src={BRAND.logoMark} alt="" className="h-7 w-auto sm:hidden" />
          <img src={BRAND.logoPrimary} alt={BRAND.name} className="hidden h-7 w-auto sm:block" />
        </button>
        {account && (
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden text-stone-500 sm:inline">/</span>
            <span className="truncate text-sm font-semibold text-stone-100">{account.name}</span>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          {isStaff && (
            <button
              onClick={() => void syncAds()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-medium text-stone-200 hover:bg-white/10 disabled:opacity-50"
              title="Pull the latest ads and spend from Meta"
            >
              <Icon name="refresh" className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncing ? 'Syncing…' : 'Refresh ad data'}</span>
              {lastAdSync && <span className="hidden text-stone-400 md:inline">· {relTime(lastAdSync)}</span>}
            </button>
          )}
          <button
            data-tour="avatar"
            onClick={() => onNav(isStaff ? '/team' : `${base}/settings`)}
            className="flex items-center gap-2 rounded-full pl-1 hover:bg-white/10 sm:pr-2"
            title={me?.name}
          >
            <Avatar member={me} size="md" />
            <span className="hidden text-sm font-medium sm:inline">{me?.name}</span>
          </button>
          <button onClick={() => void source.signOut()} className="hidden text-xs text-stone-400 hover:text-white md:inline">
            Sign out
          </button>
        </div>
      </div>
      {!fresh && <div className="h-0.5 w-full animate-pulse bg-accent/70" title="Refreshing…" />}
      {asClient && account && (
        <div className="flex items-center justify-center gap-3 bg-brand px-4 py-1.5 text-xs font-semibold text-white">
          <span>You're seeing this as {account.name} sees it</span>
          <button onClick={() => exitClientView(`/clients/${account.slug}`)} className="rounded-full bg-white/20 px-2.5 py-0.5 hover:bg-white/30">
            Exit
          </button>
        </div>
      )}
    </header>
  );
}

/** Phone bottom nav. Staff = platform sections. Portal = client tabs. */
export function BottomNav({ view, onNav }: { view: View; onNav: (to: string) => void }) {
  const { account, isStaff } = useStore();
  const base = account ? `/c/${account.slug}` : '';
  const inPortal = !!account && !isStaff;
  const portalTabs: { key: View; label: string; to: string; icon: string }[] = [
    { key: 'overview', label: 'Home', to: base, icon: 'home' },
    { key: 'leads', label: 'Leads', to: `${base}/leads`, icon: 'users' },
    { key: 'ads', label: 'Ads', to: `${base}/ads`, icon: 'megaphone' },
    { key: 'settings', label: 'Settings', to: `${base}/settings`, icon: 'settings' },
  ];
  const staffTabs: { key: View; label: string; to: string; icon: string }[] = [
    { key: 'home', label: 'Home', to: '/', icon: 'home' },
    { key: 'clients', label: 'Clients', to: '/clients', icon: 'layers' },
    { key: 'campaigns', label: 'Ads', to: '/ads', icon: 'megaphone' },
    { key: 'config', label: 'More', to: '/settings', icon: 'more' },
  ];
  if (!isStaff && !account) return null;
  const tabs = inPortal ? portalTabs : staffTabs;
  const moreActive = inPortal ? false : !['home', 'clients', 'campaigns'].includes(view);
  return (
    <nav className="safe-b fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-ink text-white md:hidden">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((n) => {
          const active = inPortal ? view === n.key : (n.label === 'More' ? moreActive : navActive(n.key, view));
          return (
            <button key={n.key} onClick={() => onNav(n.to)} className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${active ? 'text-accent' : 'text-stone-400'}`}>
              <Icon name={n.icon} className="h-5 w-5" />
              {n.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
