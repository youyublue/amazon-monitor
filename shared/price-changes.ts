import type { DailyCell, Observation } from './types.ts';
import { displayPrice } from './pricing.ts';

export interface PriceChange { asin: string; day: string; from: number; to: number; currency: Observation['currency'] }

// The shown price of a day: its lowest valid observation, as the daily cell displays it.
const priced = (cell: DailyCell) => cell.selected ? cell.lowestPrice || cell.selected : null;

// Each day's change against the product's previous recorded day; a different zip or currency is not comparable.
function changes(cells: DailyCell[], asins: string[]): PriceChange[] {
  const wanted = new Set(asins); const byAsin = new Map<string, DailyCell[]>();
  for (const cell of cells) if (wanted.has(cell.asin) && cell.selected) byAsin.set(cell.asin, [...(byAsin.get(cell.asin) || []), cell]);
  const found: PriceChange[] = [];
  for (const [asin, list] of byAsin) {
    list.sort((a, b) => a.day.localeCompare(b.day));
    for (let i = 1; i < list.length; i++) {
      const now = priced(list[i])!, before = priced(list[i - 1])!;
      const to = displayPrice(now).cents, from = displayPrice(before).cents;
      if (to == null || from == null || to === from || now.zip !== before.zip || now.currency !== before.currency) continue;
      found.push({ asin, day: list[i].day, from, to, currency: now.currency });
    }
  }
  return found;
}

export const priceChangesOn = (cells: DailyCell[], asins: string[], day: string) => changes(cells, asins).filter(c => c.day === day);

export function latestPriceChange(cells: DailyCell[], asins: string[], day: string): PriceChange | null {
  return changes(cells, asins).filter(c => c.day <= day).sort((a, b) => b.day.localeCompare(a.day))[0] || null;
}
