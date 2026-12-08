import type { DailyCell, Dashboard, DashboardStatus, Observation } from './types.ts';

type DateRange = { from: string; to: string };
const includesDay = (range: DateRange, day: string) => range.from <= day && day <= range.to;

export interface DailyCellIndex {
  cellMap: Map<string, DailyCell>;
  prevCellMap: Map<string, DailyCell>;
  latestReadingMap: Map<string, Observation>;
}

// Single O(N + P*D) index replacing per-cell O(N log N) previous-day scans during table renders.
export function indexDailyCells(cells: DailyCell[] | undefined, days: string[] | undefined, to: string): DailyCellIndex {
  const cellMap = new Map<string, DailyCell>();
  const prevCellMap = new Map<string, DailyCell>();
  const latestReadingMap = new Map<string, Observation>();
  if (!cells?.length) return { cellMap, prevCellMap, latestReadingMap };

  const selectedByAsin = new Map<string, DailyCell[]>();
  for (const cell of cells) {
    cellMap.set(`${cell.asin}:${cell.day}`, cell);
    if (cell.selected) {
      let list = selectedByAsin.get(cell.asin);
      if (!list) { list = []; selectedByAsin.set(cell.asin, list); }
      list.push(cell);
    }
  }

  const orderedDays = days?.length ? [...days].sort((a, b) => a.localeCompare(b)) : [];
  const daySet = new Set(orderedDays);
  for (const [asin, list] of selectedByAsin) {
    list.sort((a, b) => a.day.localeCompare(b.day));
    let prev: DailyCell | null = null;
    let idx = 0;
    for (const day of orderedDays) {
      while (idx < list.length && list[idx].day < day) {
        prev = list[idx];
        idx++;
      }
      if (prev) prevCellMap.set(`${asin}:${day}`, prev);
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const candidate = list[i];
      if (candidate.day <= to && (!daySet.size || daySet.has(candidate.day)) && candidate.selected) {
        latestReadingMap.set(asin, candidate.selected);
        break;
      }
    }
  }
  return { cellMap, prevCellMap, latestReadingMap };
}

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
