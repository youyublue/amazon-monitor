import type { Dashboard, DashboardStatus } from './types.ts';

type DateRange = { from: string; to: string };
const includesDay = (range: DateRange, day: string) => range.from <= day && day <= range.to;

export function dashboardRefresh(current: Dashboard, status: DashboardStatus, range: DateRange): 'full' | 'today' | null {
  if (!current.revisions || !status.revisions || current.today !== status.today
    || current.revisions.generation !== status.revisions.generation
    || current.revisions.history !== status.revisions.history) return 'full';
  return includesDay(range, status.today) && current.revisions.today !== status.revisions.today ? 'today' : null;
}

export function catalogVersion(status: DashboardStatus) {
  return status.revisions ? `${status.revisions.generation}:${status.revisions.catalog}` : null;
}

export function mergeTodayRefresh(current: Dashboard | null, todayOnly: Dashboard, range: DateRange): Dashboard | null {
  if (!current || current.today !== todayOnly.today || current.revisions?.generation !== todayOnly.revisions?.generation) return null;
  const today = todayOnly.today;
  const cells = includesDay(range, today) ? [...current.cells.filter(c => c.day !== today), ...todayOnly.cells] : current.cells;
  const revisions = todayOnly.revisions && { ...todayOnly.revisions, history: current.revisions!.history };
  return { ...todayOnly, days: current.days, cells, revisions };
}
