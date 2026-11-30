import type { Market } from '../types.ts';

export interface LogisticsWarehouse {
  code: string;
  region?: string;
  kind?: string;
  address: string;
  days: number | null;
  seaDays?: number;
  [key: string]: unknown;
}

export interface LogisticsShipmentItem {
  sku: string;
  msku: string;
  title?: string;
  decl: number;
  rec: number;
  local: number;
}

export interface LogisticsShipmentSource {
  sid?: number;
  shop?: string;
  plan?: string;
  shipmentName?: string;
  status?: string;
  created?: string;
  shipped?: string;
  warehouse?: string;
  windowStart?: string;
  windowEnd?: string;
  declared?: number;
  received?: number;
  items?: LogisticsShipmentItem[];
  [key: string]: unknown;
}

export interface LogisticsLine {
  shipment: string;
  warehouse: string;
  model: string;
  stage?: string;
  qty: number;
  received: number;
  listed?: number | null;
  lx?: LogisticsShipmentSource;
  [key: string]: unknown;
}

export interface LogisticsBatch {
  id: string;
  name: string;
  date: string;
  lines: LogisticsLine[];
  [key: string]: unknown;
}

export interface LogisticsInventoryRow {
  id: number;
  sid: number;
  store: string;
  sku: string;
  msku: string;
  title?: string;
  available: number;
  reserved: number;
  unsellable: number;
}

export interface LogisticsSale {
  sid: number;
  msku: string;
  sku: string;
  title: string;
  volume: number;
}

export interface LogisticsSales {
  startDate: string;
  endDate: string;
  rows: LogisticsSale[];
}

export interface LogisticsModelOverride {
  kind?: 'machine' | 'accessory';
  active?: boolean;
}

export interface LogisticsBook {
  market?: Market;
  warehouses: LogisticsWarehouse[];
  batches: LogisticsBatch[];
  inventory?: { market: Market; date: string; rows: LogisticsInventoryRow[] };
  sales?: LogisticsSales;
  modelOverrides?: Record<string, LogisticsModelOverride>;
  lingxing?: Record<string, unknown>;
}

export interface LogisticsSnapshot {
  book: LogisticsBook;
  revision: number;
  updatedAt: string | null;
}

export const logisticsSyncTime = '07:30';

export interface LogisticsSyncStatus {
  configured: boolean;
  busy: boolean;
  lastAttempt: string | null;
  lastSuccess: string | null;
  error: string | null;
  authorized?: boolean;
  requests?: number;
}
