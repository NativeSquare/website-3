import { usePwa } from '../lib/pwa';
import { Icon } from './ui';

/** Shown when a newer build has been deployed since this tab loaded. One click reloads; nothing else changes. */
export default function UpdateBanner() {
  const { updateAvailable } = usePwa();
  if (!updateAvailable) return null;
  return (
    <div className="mb-3 flex items-center gap-3 rounded-xl bg-ink px-3 py-2.5 text-white shadow-sm">
      <Icon name="refresh" className="h-4 w-4 shrink-0 text-white/80" />
      <p className="min-w-0 flex-1 text-sm"><span className="font-semibold">A new version is ready.</span> <span className="text-white/75">Reload to see the latest changes.</span></p>
      <button onClick={() => window.location.reload()} className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-bold text-ink">Reload</button>
    </div>
  );
}
