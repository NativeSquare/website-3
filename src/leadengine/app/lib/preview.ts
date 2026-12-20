const KEY = 'leadengine:asClient';

/** Staff open a portal with ?as=client to see exactly what the client sees. The flag lives in sessionStorage, so it holds for that
 *  tab only and the staff tab keeps its chrome. The query param is consumed on first read so inner navigation stays clean. */
export function asClient(): boolean {
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.get('as') === 'client') {
      sessionStorage.setItem(KEY, '1');
      u.searchParams.delete('as');
      window.history.replaceState(null, '', u.pathname + (u.searchParams.toString() ? `?${u.searchParams}` : '') + u.hash);
    }
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function exitClientView(to: string) {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  window.location.href = to;
}
