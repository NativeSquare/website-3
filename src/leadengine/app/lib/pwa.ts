// Add-to-home-screen, service worker and notifications. Small external store so any component can
// show "Install" / "Enable notifications" without prop drilling.
import { useSyncExternalStore } from 'react';
import { MODE } from './brand';
import { source } from './source';

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

export type PwaState = {
  installable: boolean; // Chrome/Android fired beforeinstallprompt
  standalone: boolean; // running from the home screen
  ios: boolean;
  notifications: NotificationPermission | 'unsupported';
  pushSubscribed: boolean;
  updateAvailable: boolean; // a newer build is deployed; the tab is still running the old one
};

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
const isIos = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => (typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches) || (navigator as unknown as { standalone?: boolean }).standalone === true;

let state: PwaState = {
  installable: false,
  standalone: isStandalone(),
  ios: isIos,
  notifications: typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  pushSubscribed: false,
  updateAvailable: false,
};
const listeners = new Set<() => void>();
const set = (p: Partial<PwaState>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
export const usePwa = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state, () => state);

let deferred: BeforeInstallPromptEvent | null = null;

export function registerPwa() {
  if (typeof window === 'undefined') return;
  watchForNewBuild();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    set({ installable: true });
  });
  window.addEventListener('appinstalled', () => set({ installable: false, standalone: true }));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then(async (reg) => {
        const sub = await reg.pushManager?.getSubscription?.().catch(() => null);
        set({ pushSubscribed: !!sub });
      })
      .catch(() => undefined);
  }
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  if (outcome === 'accepted') set({ installable: false });
  deferred = null;
  return outcome;
}

function urlBase64ToUint8Array(b64: string) {
  const padding = '='.repeat((4 - (b64.length % 4)) % 4);
  const base64 = (b64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Ask for permission; in live mode also subscribe this device to push. */
export async function enableNotifications(memberId: string | null): Promise<PwaState['notifications']> {
  if (typeof Notification === 'undefined') {
    set({ notifications: 'unsupported' });
    return 'unsupported';
  }
  const p = await Notification.requestPermission();
  set({ notifications: p });
  if (p !== 'granted') return p;
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (MODE === 'live' && vapid && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) throw new Error('no service worker');
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
      await source.savePushSubscription(sub.toJSON(), memberId);
      set({ pushSubscribed: true });
    } catch {
      /* push unavailable (e.g. iOS Safari outside the home-screen app) — local notifications still work */
    }
  }
  return p;
}

/** Show a notification from this device (new demo lead, booking reminder while the app is open). */
export async function localNotify(title: string, body: string, url = '/') {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const opts: NotificationOptions & { data?: unknown } = { body, icon: '/app/icons/ns-tile.svg', badge: '/app/icons/ns-tile.svg', tag: `${title}-${Date.now()}`, data: { url } };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) throw new Error('no service worker');
      await reg.showNotification(title, opts);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

/** Every deploy gives the bundle a new hashed name. Fetch index.html (never from cache), compare the bundle it points at with the one
 *  this tab is running, and flag `updateAvailable` when they differ. Checked every 5 minutes and whenever the tab comes back into focus,
 *  so nobody sits on yesterday's build and reports "it looks the same". */
function watchForNewBuild() {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');
  if (!mine) return; // dev server
  let flagged = false;
  const check = async () => {
    if (flagged || document.visibilityState === 'hidden') return;
    try {
      const html = await fetch('/?build-check=1', { cache: 'no-store', headers: { accept: 'text/html' } }).then((r) => (r.ok ? r.text() : ''));
      const theirs = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
      if (theirs && theirs !== mine) { flagged = true; set({ updateAvailable: true }); }
    } catch { /* offline or blocked: try again next time */ }
  };
  window.setInterval(() => void check(), 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => void check());
  window.addEventListener('focus', () => void check());
  window.setTimeout(() => void check(), 60 * 1000);
}
