import { ACCOUNT_STATUS, trialInfo, type Account } from '../lib/types';
import { fmtDay } from '../lib/format';
import { Mark } from './ClientsPage';

export type ClientTab = 'overview' | 'leads' | 'calendar' | 'ads' | 'files' | 'onboarding' | 'members' | 'services' | 'team' | 'settings';
export const CLIENT_TABS: { key: ClientTab; label: string; path: string }[] = [
  { key: 'overview', label: 'Overview', path: '' },
  { key: 'leads', label: 'Leads', path: '/leads' },
  { key: 'calendar', label: 'Calendar', path: '/calendar' },
  { key: 'ads', label: 'Ads', path: '/ads' },
  { key: 'files', label: 'Files', path: '/files' },
  { key: 'onboarding', label: 'Onboarding', path: '/onboarding' },
  { key: 'team', label: 'Team', path: '/team' },
  { key: 'settings', label: 'Settings', path: '/settings' },
];
/** What a client login gets: dashboard, leads, ads. Settings is reachable from the avatar for install + notifications. */
export const PORTAL_TABS: ClientTab[] = ['overview', 'leads', 'ads'];
export const PORTAL_ALLOWED: ClientTab[] = [...PORTAL_TABS, 'settings'];

/** The strip at the top of the client portal. Staff only reach this via "View as client ↗" (?as=client). */
export default function ClientShell({ account, tab, onNav }: { account: Account; tab: ClientTab; onNav: (to: string) => void }) {
  const st = ACCOUNT_STATUS[account.status];
  const trial = trialInfo(account);
  const base = `/c/${account.slug}`;
  const tabs = CLIENT_TABS.filter((t) => PORTAL_TABS.includes(t.key));
  return (
    <div className="-mx-4 mb-4 border-b border-stone-200 bg-white px-4 pt-4 md:mx-0 md:rounded-2xl md:border md:shadow-sm">
      <div className="flex items-start gap-3">
        <Mark account={account} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-bold tracking-tight text-stone-900">{account.name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${st.pill}`}>{st.portal}</span>
            {account.status === 'trial' && trial && !trial.over && (
              <span className="text-xs text-stone-500">Day {trial.day} of {trial.total} · ends {fmtDay(trial.ends)}</span>
            )}
          </div>
          <p className="truncate text-sm text-stone-500">{[account.trade, account.area].filter(Boolean).join(' · ') || account.category || ''}</p>
        </div>
      </div>
      <nav className="no-scrollbar -mx-4 mt-3 flex gap-1 overflow-x-auto px-4 md:mx-0 md:px-0">
        {tabs.map((t) => (
          <button
            key={t.key}
            data-tour={`tab-${t.key}`}
            onClick={() => onNav(base + t.path)}
            className={`shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-sm font-semibold transition ${tab === t.key ? 'border-brand text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-900'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
