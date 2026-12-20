import { useState } from 'react';
import { BRAND } from '../lib/brand';
import { promptInstall, usePwa } from '../lib/pwa';
import { Icon } from './ui';

const KEY = 'gym-crm:install-dismissed';

export default function InstallBanner({ onHow }: { onHow: () => void }) {
  const pwa = usePwa();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden || pwa.standalone) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="mb-3 flex items-center gap-3 rounded-xl bg-brand px-3 py-2.5 text-white shadow-sm md:hidden">
      <img src="/app/icons/ns-tile.svg" alt="" className="h-9 w-9 rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight">Add {BRAND.shortName} to your home screen</p>
        <p className="text-[11px] text-white/80">Opens like an app, with new-lead notifications.</p>
      </div>
      {pwa.installable ? (
        <button onClick={() => void promptInstall().then((r) => r === 'accepted' && dismiss())} className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-bold text-ink">
          Install
        </button>
      ) : (
        <button onClick={onHow} className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-bold text-ink">
          How
        </button>
      )}
      <button onClick={dismiss} className="p-1 text-white/70" aria-label="Dismiss">
        <Icon name="x" className="h-4 w-4" />
      </button>
    </div>
  );
}
