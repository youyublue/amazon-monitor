import { shiftDay, type SalesChannel } from '../shared/sales.ts';
import type { SalesStore } from './sales.ts';

// Windows of at most 90 days (LingXing's limit), from the day before `earliest` back to `target`, newest first.
export function backfillWindows(earliest: string, target: string, span = 90): [string, string][] {
  const windows: [string, string][] = [];
  for (let to = shiftDay(earliest, -1); to >= target; to = shiftDay(to, -span)) {
    const from = shiftDay(to, -(span - 1));
    windows.push([from < target ? target : from, to]);
  }
  return windows;
}

// Fills one channel back to `target`, below the earliest day already stored, so a run that stopped
// (on the first error) starts again where it left off.
export async function backfillChannel(sales: SalesStore, channel: SalesChannel, target: string, load: (from: string, to: string) => Promise<unknown>, onWindow?: (from: string, to: string) => void) {
  const row = sales.db.prepare('SELECT MIN(day) AS day FROM sales_days WHERE market=?').get(channel);
  if (!row?.day) return;
  for (const [from, to] of backfillWindows(String(row.day), target)) { onWindow?.(from, to); await load(from, to); }
}
