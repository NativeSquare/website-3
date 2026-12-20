import { useStore } from '../lib/store';
import { Icon } from './ui';
import type { View } from './TopBar';

type NavItem = { key: View; label: string; to: string; icon: string };
type SidebarItem = NavItem | { type: 'heading'; label: string };

export const STAFF_NAV: NavItem[] = [
  { key: 'home', label: 'Home', to: '/', icon: 'home' },
  { key: 'b2b', label: 'Dashboard', to: '/b2b', icon: 'chart' },
  { key: 'crm', label: 'Sales CRM', to: '/crm', icon: 'funnel' },
  { key: 'growth', label: 'Growth', to: '/growth', icon: 'trending' },
  { key: 'clients', label: 'Clients', to: '/clients', icon: 'layers' },
  { key: 'campaigns', label: 'Ads', to: '/ads', icon: 'megaphone' },
  { key: 'payments', label: 'Payments', to: '/payments', icon: 'pound' },
  { key: 'reports', label: 'Reports', to: '/reports', icon: 'file' },
  { key: 'library', label: 'Library', to: '/library', icon: 'pin' },
  { key: 'sops', label: 'SOPs', to: '/sops', icon: 'help' },
  { key: 'template', label: 'Onboarding template', to: '/onboarding-template', icon: 'check' },
  { key: 'people', label: 'Team', to: '/team', icon: 'team' },
  { key: 'config', label: 'Settings', to: '/settings', icon: 'settings' },
];

export const navActive = (item: View, view: View) => view === item || (item === 'clients' && view === 'manage');

/** Left menu (Sam, 9 Dec 2026: "clearly separate the areas"). Home and the Dashboard on their own, then three sections:
 *  Win clients (the agency's own pipeline and growth) · Deliver (the clients) · Workspace (library, SOPs, template, team, settings). */
export default function Sidebar({ view, onNav, counts }: { view: View; onNav: (to: string) => void; counts: Partial<Record<View, number>> }) {
  const { me } = useStore();
  const isOwnerOrOps = me?.platform_role === 'owner' || me?.platform_role === 'ops';

  const items: SidebarItem[] = [
    { key: 'home', label: 'Home', to: '/', icon: 'home' },
    ...(isOwnerOrOps ? [{ key: 'b2b' as View, label: 'Dashboard', to: '/b2b', icon: 'chart' }] : []),
    { type: 'heading' as const, label: 'Win clients' },
    { key: 'crm', label: 'Sales CRM', to: '/crm', icon: 'funnel' },
    ...(isOwnerOrOps ? [{ key: 'growth' as View, label: 'Growth', to: '/growth', icon: 'trending' }] : []),
    { type: 'heading' as const, label: 'Deliver' },
    { key: 'clients', label: 'Clients', to: '/clients', icon: 'layers' },
    { key: 'campaigns', label: 'Ads', to: '/ads', icon: 'megaphone' },
    ...(isOwnerOrOps ? [{ key: 'payments' as View, label: 'Payments', to: '/payments', icon: 'pound' }] : []),
    { key: 'reports', label: 'Reports', to: '/reports', icon: 'file' },
    { type: 'heading' as const, label: 'Workspace' },
    { key: 'library', label: 'Library', to: '/library', icon: 'pin' },
    { key: 'sops', label: 'SOPs', to: '/sops', icon: 'help' },
    { key: 'template', label: 'Onboarding template', to: '/onboarding-template', icon: 'check' },
    { key: 'people', label: 'Team', to: '/team', icon: 'team' },
    { key: 'config', label: 'Settings', to: '/settings', icon: 'settings' },
  ];

  return (
    <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-52 shrink-0 overflow-y-auto border-r border-stone-200 bg-white md:block">
      <nav className="space-y-0.5 p-3">
        {items.map((item, i) => {
          if ('type' in item && item.type === 'heading') {
            return (
              <p key={`heading-${i}`} className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                {item.label}
              </p>
            );
          }
          const n = item as NavItem;
          const active = navActive(n.key, view);
          const count = counts[n.key];
          return (
            <button
              key={n.key}
              onClick={() => onNav(n.to)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold transition ${active ? 'bg-ink text-white' : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'}`}
            >
              <Icon name={n.icon} className="h-4 w-4" />
              <span className="flex-1 text-left">{n.label}</span>
              {count ? (
                <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-500'}`}>
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
