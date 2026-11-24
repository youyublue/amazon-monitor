export interface LogisticsBook {
  warehouses: Record<string, unknown>[];
  batches: Record<string, unknown>[];
  inventory?: { market: 'US'; date: string; rows: Record<string, unknown>[] };
  lingxing?: Record<string, unknown>;
}

export interface LogisticsSnapshot {
  book: LogisticsBook;
  revision: number;
  updatedAt: string | null;
}
