import type { LogisticsInventoryRow, LogisticsLine, LogisticsModelOverride, LogisticsSale } from './types.ts';
import type { Market } from '../types.ts';

type ProductKind = 'machine' | 'accessory' | 'unknown';

export function validateInventory(snapshot: unknown, market?: Market): void;
export function modelCatalog<Line extends LogisticsLine>(
  rows: Line[], stockRows?: LogisticsInventoryRow[], saleRows?: LogisticsSale[], overrides?: Record<string, LogisticsModelOverride>
): { id: string; name: string; kind: ProductKind; detectedKind: ProductKind; lines: Line[]; stock: LogisticsInventoryRow[];
  skus: Set<string>; available: number; volume: number; active: boolean }[];
