import type { Dashboard } from './types.ts';

// The page polls every few seconds. Only today's column changes between full loads, so a
// poll fetches today alone and swaps those cells into the history already on screen.
// Returns null when a full reload is needed (nothing loaded yet, or the calendar day changed).
export function mergeTodayRefresh(current: Dashboard | null, todayOnly: Dashboard, range: { from: string; to: string }): Dashboard | null {
  if (!current || current.today !== todayOnly.today) return null;
  const today = todayOnly.today;
  const inRange = range.from <= today && today <= range.to;
  const cells = inRange ? [...current.cells.filter(c => c.day !== today), ...todayOnly.cells] : current.cells;
  return { ...todayOnly, days: current.days, cells };
}
