import { shiftDay, type SalesMetrics } from './sales.ts';

export type HeatRange = 14 | 30 | 90 | 365;
export interface HeatPeriod { key: string; label: string; from: string; to: string; partial: boolean; current: boolean }
export interface HeatValue { units: number; sales: number; adSpend: number }

// Short ranges show days; longer ranges keep the heatmap readable with weeks or months.
export function heatPeriods(today: string, range: HeatRange, firstDay: string): HeatPeriod[] {
  if (range === 14 || range === 30) return Array.from({ length: range }, (_, i) => {
    const day = shiftDay(today, i - range + 1);
    return { key: day, label: `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`, from: day, to: day, partial: day < firstDay || day === today, current: day === today };
  });
  if (range === 90) {
    const monday = shiftDay(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    return Array.from({ length: 13 }, (_, i) => {
      const from = shiftDay(monday, (i - 12) * 7);
      return { key: from, label: `${Number(from.slice(5, 7))}/${Number(from.slice(8))}`, from, to: shiftDay(from, 6), partial: from < firstDay || from === monday, current: from === monday };
    });
  }
  const date = new Date(`${today}T00:00:00Z`);
  return Array.from({ length: 12 }, (_, i) => {
    const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 11 + i, 1));
    const year = month.getUTCFullYear(), number = month.getUTCMonth() + 1;
    const key = `${year}-${String(number).padStart(2, '0')}`;
    const from = `${key}-01`;
    const to = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
    const current = key === today.slice(0, 7);
    return { key, label: year === date.getUTCFullYear() ? `${number}月` : `${String(year).slice(-2)}/${number}`, from, to, partial: from < firstDay || current, current };
  });
}

// An absent period stays absent; a fetched day with zero sales is a recorded zero.
export function heatValues(periods: HeatPeriod[], days: Record<string, SalesMetrics>): Record<string, HeatValue> {
  const values: Record<string, HeatValue> = {};
  for (const period of periods) {
    for (const [day, metrics] of Object.entries(days)) {
      if (day < period.from || day > period.to) continue;
      const value = values[period.key] ??= { units: 0, sales: 0, adSpend: 0 };
      value.units += metrics.units ?? 0;
      value.sales += metrics.sales ?? 0;
      value.adSpend += metrics.adSpend ?? 0;
    }
  }
  return values;
}

// Compare complete periods only. Daily heatmaps compare two full seven-day windows.
export function heatCompare(periods: HeatPeriod[]): { now: string[]; before: string[] } {
  const complete = periods.filter(p => !p.partial).map(p => p.key);
  if (periods[0]?.from === periods[0]?.to) return complete.length < 14
    ? { now: complete.slice(-7), before: [] }
    : { now: complete.slice(-7), before: complete.slice(-14, -7) };
  return { now: complete.slice(-1), before: complete.slice(-2, -1) };
}
