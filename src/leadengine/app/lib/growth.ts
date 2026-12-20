// Growth: LeadEngine's OWN B2B metrics — our sales pipeline and acquisition health.
// Pure functions only. Callers exclude demo + test clients (countsAsClient).
import type { Account, Payment } from './types';
import { inRange, type Period, type Range, range } from './metrics';

/** Accounts that became a paying client in a range (by paid_from). Excludes demo + test. */
export function newPayingClients(accounts: Account[], r: Range): Account[] {
  const inP = inRange(r);
  return accounts.filter((a) => !a.is_demo && !a.is_test && a.paid_from && inP(a.paid_from));
}

/** Accounts that started a Test Drive (trial_starts_at) in a range. Excludes demo + test. */
export function newTrials(accounts: Account[], r: Range): Account[] {
  const inP = inRange(r);
  return accounts.filter((a) => !a.is_demo && !a.is_test && a.trial_starts_at && inP(a.trial_starts_at));
}

/** MRR added in range: sum of mrr_gbp for accounts whose paid_from is in range. */
export function newMrr(accounts: Account[], r: Range): number {
  return newPayingClients(accounts, r).reduce((s, a) => s + Number(a.mrr_gbp || 0), 0);
}

/** First 3 months' revenue for clients who started paying in the range (from payments table, amount_pence).
 *  For clients under 3 months old, includes partial months (noted via `partial`). */
export function threeMonthRevenue(
  newClients: Account[],
  payments: Payment[],
  now = new Date(),
): { total: number; partial: boolean } {
  let total = 0;
  let partial = false;
  for (const a of newClients) {
    if (!a.paid_from) continue;
    const start = new Date(a.paid_from).getTime();
    const threeMonths = new Date(a.paid_from);
    threeMonths.setMonth(threeMonths.getMonth() + 3);
    if (threeMonths.getTime() > now.getTime()) partial = true;
    const cutoff = Math.min(threeMonths.getTime(), now.getTime());
    const rows = payments.filter(
      (p) =>
        p.account_id === a.id &&
        p.status === 'paid' &&
        p.kind !== 'refund' &&
        p.kind !== 'trial' &&
        new Date(p.paid_at).getTime() >= start &&
        new Date(p.paid_at).getTime() < cutoff,
    );
    total += rows.reduce((s, p) => s + p.amount_pence / 100, 0);
  }
  return { total, partial };
}

export type GrowthMonth = {
  /** YYYY-MM */
  month: string;
  /** "Nov 2026" */
  label: string;
  newTrials: number;
  newPaying: number;
  /** £ of MRR added this month */
  newMrr: number;
  /** £ of payments collected this month (paid, excluding refunds) */
  paymentsCollected: number;
};

/** Month-by-month breakdown over a range. For `all`, goes back 12 months. */
export function growthByMonth(
  accounts: Account[],
  payments: Payment[],
  r: Range,
  now = new Date(),
): GrowthMonth[] {
  const months: GrowthMonth[] = [];
  const from = r.from === 0 ? new Date(now.getFullYear() - 1, now.getMonth(), 1).getTime() : r.from;
  const to = r.to === Infinity ? now.getTime() : r.to;

  // Build a lookup of account_id → is_demo/is_test so we can filter payments too
  const demoOrTest = new Set(accounts.filter((a) => a.is_demo || a.is_test).map((a) => a.id));

  let cur = new Date(from);
  cur.setDate(1);
  cur.setHours(0, 0, 0, 0);

  while (cur.getTime() < to) {
    const monthStart = cur.getTime();
    const monthEnd = new Date(cur.getFullYear(), cur.getMonth() + 1, 1).getTime();
    const monthStr = cur.toISOString().slice(0, 7);
    const label = cur.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    const inM = inRange({ from: monthStart, to: monthEnd });

    months.push({
      month: monthStr,
      label,
      newTrials: accounts.filter(
        (a) => !a.is_demo && !a.is_test && a.trial_starts_at && inM(a.trial_starts_at),
      ).length,
      newPaying: accounts.filter(
        (a) => !a.is_demo && !a.is_test && a.paid_from && inM(a.paid_from),
      ).length,
      newMrr: accounts
        .filter((a) => !a.is_demo && !a.is_test && a.paid_from && inM(a.paid_from))
        .reduce((s, a) => s + Number(a.mrr_gbp || 0), 0),
      paymentsCollected: payments
        .filter(
          (p) =>
            !demoOrTest.has(p.account_id) &&
            p.status === 'paid' &&
            p.kind !== 'refund' &&
            inM(p.paid_at),
        )
        .reduce((s, p) => s + p.amount_pence / 100, 0),
    });

    cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
  }

  return months;
}

/** Convenience: build a Range from a Period for growth functions. Re-exports range() so callers only need one import. */
export { range };
export type { Period, Range };
