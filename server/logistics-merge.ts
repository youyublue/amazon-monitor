import { routeFields } from '../shared/logistics/transport.js';
import type { LogisticsBatch, LogisticsBook, LogisticsLine, LogisticsShipmentItem, LogisticsShipmentSource } from '../shared/logistics/types.ts';

export interface SyncedShipment {
  id: string;
  sid: number;
  shop: string;
  plan: string;
  shipmentName?: string;
  status: string;
  created: string;
  shipped: string;
  warehouse: string;
  state: string;
  city: string;
  windowStart: string;
  windowEnd: string;
  items: LogisticsShipmentItem[];
}

const statusStages: Record<string, string> = {
  WORKING: 'preparing', READY_TO_SHIP: 'preparing', SHIPPED: 'sailing', IN_TRANSIT: 'sailing',
  DELIVERED: 'atDock', CHECKED_IN: 'atDock', RECEIVING: 'fcReceiving', CLOSED: 'closed',
  CANCELLED: 'cancelled', DELETED: 'cancelled',
};
const statesByRegion = {
  west: 'AK AZ CA CO HI ID MT NV NM OR UT WA WY',
  central: 'AR IL IN IA KS KY LA MI MN MS MO NE ND OH OK SD TN TX WI',
  east: 'AL CT DC DE FL GA MA MD ME NC NH NJ NY PA RI SC VA VT WV',
};
const unknownWarehouse = '@unknown-fba-us';
const stageOf = (status?: string) => status && Object.hasOwn(statusStages, status) ? statusStages[status] : 'unknown';

function shipmentStage(remote: SyncedShipment, old?: LogisticsLine) {
  const current = stageOf(remote.status);
  if (['atDock', 'fcReceiving', 'closed', 'cancelled'].includes(current)) return current;
  if (old?.stage && old.stage !== stageOf(old.lx?.status)) return old.stage;
  if (old?.arrivedAt) return 'awaitingClearance';
  return current;
}

function modelItems(items: LogisticsShipmentItem[]) {
  const grouped = new Map<string, LogisticsShipmentItem[]>();
  for (const item of items) {
    const model = item.sku || item.msku;
    const group = grouped.get(model) ?? [];
    group.push(item);
    grouped.set(model, group);
  }
  return grouped;
}

function mergeShipment(remote: SyncedShipment, warehouse: string, old: LogisticsLine[]): LogisticsLine[] {
  const previous = old[0];
  const route = Object.fromEntries(routeFields.filter(key => previous?.[key] != null).map(key => [key, previous[key]]));
  const stage = shipmentStage(remote, previous);
  const matches = new Set<LogisticsLine>();
  const lines: LogisticsLine[] = [];
  for (const [model, items] of modelItems(remote.items)) {
    const mskus = [...new Set(items.map(item => item.msku).filter(Boolean))].sort().join('\n');
    const prior = old.find(line => !matches.has(line) && line.model === model) ?? (mskus ? old.find(line => !matches.has(line) &&
      [...new Set(line.lx?.items?.map(item => item.msku).filter(Boolean))].sort().join('\n') === mskus) : undefined);
    if (prior) matches.add(prior);
    const qty = items.reduce((sum, item) => sum + item.decl, 0);
    const reportedReceived = items.reduce((sum, item) => sum + item.rec, 0);
    const localReceived = prior && prior.received !== prior.lx?.received ? prior.received : 0;
    const received = Math.max(reportedReceived, localReceived, prior?.listed ?? 0);
    if (!qty && !received) continue;
    const lx: LogisticsShipmentSource = {
      ...prior?.lx, sid: remote.sid, shop: remote.shop, plan: remote.plan, status: remote.status, created: remote.created,
      shipmentName: remote.shipmentName, shipped: remote.shipped, warehouse: remote.warehouse, windowStart: remote.windowStart, windowEnd: remote.windowEnd,
      declared: qty, received: reportedReceived, items, local: items.reduce((sum, item) => sum + item.local, 0),
    };
    lines.push({ ...prior, ...route, shipment: remote.id, warehouse, model, stage, qty, received, listed: prior?.listed ?? null, lx });
  }
  if (old.some(line => (line.listed ?? 0) > 0 && !matches.has(line))) throw new Error('货件机型与手工上架记录不一致，台账未更新');
  return lines;
}

// Changes from LingXing are applied to the latest book, including any edits saved while fetching.
export function mergeLogisticsBook(book: LogisticsBook, shipments: SyncedShipment[], inventory: NonNullable<LogisticsBook['inventory']>, source: Record<string, unknown>): LogisticsBook {
  const warehouses = new Map(book.warehouses.map(warehouse => [warehouse.code, warehouse]));
  const defaults = new Map(book.warehouses.filter(warehouse => warehouse.kind === 'region').map(warehouse => [warehouse.region, warehouse.days]));
  const batches = new Map<string, LogisticsBatch>(book.batches.map(batch => [batch.id, { ...batch, lines: [...batch.lines] }]));
  const names = new Set(book.batches.map(batch => batch.name));
  const current = new Map<string, { batch: LogisticsBatch; lines: LogisticsLine[] }>();
  for (const batch of batches.values()) for (const line of batch.lines) {
    const match = current.get(line.shipment) ?? { batch, lines: [] as LogisticsLine[] };
    match.lines.push(line);
    current.set(line.shipment, match);
  }

  for (const shipment of shipments) {
    const match = current.get(shipment.id);
    // A manually recorded shipment with the same number remains the source for that shipment.
    if (match?.lines.some(line => line.lx?.sid !== shipment.sid)) continue;
    const old = match?.lines[0];
    const reportedWarehouse = shipment.warehouse || unknownWarehouse;
    const warehouse = old && old.warehouse !== unknownWarehouse && old.lx?.warehouse !== old.warehouse ? old.warehouse : reportedWarehouse;
    const lines = mergeShipment(shipment, warehouse, match?.lines ?? []);
    if (!lines.length) continue;
    if (!warehouses.has(warehouse)) {
      const region = Object.entries(statesByRegion).find(([, states]) => states.split(' ').includes(shipment.state))?.[0] ?? 'unknown';
      warehouses.set(warehouse, {
        code: warehouse, kind: shipment.warehouse ? 'amazon' : 'unknown', region, days: defaults.get(region) ?? 30,
        address: [shipment.city, shipment.state].filter(Boolean).join(', ') || '领星未返回目的仓地址',
      });
    }
    const id = `lx:${shipment.sid}:${shipment.plan || shipment.id}`;
    let batch = match?.batch ?? batches.get(id);
    if (!batch) {
      const base = `${shipment.shop} · ${(shipment.plan || shipment.id).slice(-12)}`;
      const name = names.has(base) ? `${base} · ${id}` : base;
      names.add(name);
      batch = { id, name, date: shipment.created, lxPlan: true, lines: [] };
      batches.set(id, batch);
    } else if (!match && batch.lxPlan && shipment.created < batch.date) {
      batch.date = shipment.created;
    }
    batch.lines = [...batch.lines.filter(line => line.shipment !== shipment.id), ...lines];
  }
  return { ...book, warehouses: [...warehouses.values()], batches: [...batches.values()], inventory, lingxing: { ...book.lingxing, ...source } };
}
