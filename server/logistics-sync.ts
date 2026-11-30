import { dayInShanghai, scheduleDue } from './domain.ts';
import type { LogisticsBook, LogisticsInventoryRow, LogisticsSale, LogisticsSales, LogisticsShipmentItem, LogisticsSyncStatus } from '../shared/logistics/types.ts';
import { logisticsSyncTime } from '../shared/logistics/types.ts';
import { addDays } from '../shared/logistics/ledger.js';
import { mergeLogisticsBook, type SyncedShipment } from './logistics-merge.ts';
import type { LogisticsStore } from './logistics.ts';
import type { SalesClient } from './sales.ts';

const retryMs = 30 * 60000;
const daysLookback = 60;
const shipmentTool = 'get_fba_shipment_list';
const stockTool = 'get_fba_stock_list';
const salesTool = 'query_product_performance_asin_lists';
const salesWindowDays = 90;

function rowList(result: unknown, label: string): Record<string, unknown>[] {
  const list = (result as { list?: unknown } | null)?.list;
  if (!Array.isArray(list) || list.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error(`领星${label}格式不完整`);
  return list;
}

const string = (value: unknown) => typeof value === 'string' ? value.trim() : '';
function day(value: unknown) {
  const text = string(value).slice(0, 10);
  const ms = Date.parse(text);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === text ? text : '';
}
function count(value: unknown) {
  if ((typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) || !Number.isSafeInteger(Number(value)) || Number(value) < 0) {
    throw new Error('领星返回了无效的数量');
  }
  return Number(value);
}

async function allPages(client: SalesClient, tool: string, label: string, params: (offset: number) => Record<string, unknown>, key: (row: Record<string, unknown>) => string) {
  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const result = await client.call(tool, params(rows.length));
    const page = rowList(result, label);
    const found = count(result.total);
    if (found > 10000 || (total !== undefined && total !== found) || rows.length + page.length > found || (!page.length && rows.length < found)) {
      throw new Error(`领星${label}分页发生变动，请重试`);
    }
    total = found;
    for (const row of page) {
      const id = key(row);
      if (!id || seen.has(id)) throw new Error(`领星${label}出现重复或空白编号，请重试`);
      seen.add(id);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}

const shipmentId = (row: Record<string, unknown>) => string(row.shipment_id);
const stockId = (row: Record<string, unknown>) => String(count(row.unique_id));

function saleListing(row: Record<string, unknown>): Omit<LogisticsSale, 'volume'> {
  // The ungrouped MSKU report packs the shop and seller SKU into msku_sid_str.
  const [msku, sid, , sku] = string(row.msku_sid_str).split('$|$');
  const value = (raw: unknown) => string(raw) === 'null' ? '' : string(raw);
  return { sid: count(row.sid ?? sid), msku: value(row.msku) || value(msku), sku: value(row.sku) || value(sku),
    title: string(row.item_name) || string(row.local_name) };
}

export async function readLogisticsSales(client: SalesClient, storeIds: number[], endDate: string): Promise<LogisticsSales> {
  const startDate = addDays(endDate, 1 - salesWindowDays * 2);
  const windows = [[startDate, addDays(endDate, -salesWindowDays)], [addDays(endDate, 1 - salesWindowDays), endDate]];
  const sales = new Map<string, LogisticsSale>();
  const key = ({ sid, msku }: { sid: number; msku: string }) => JSON.stringify([sid, msku]);
  for (const [start, end] of windows) {
    const rows = await allPages(client, salesTool, '美国站销量', offset => ({ sids: storeIds.join(','), start_date: start, end_date: end,
      date_type: 'purchase', date_view_order_type: 0, summary_field: 'msku', turn_on_summary: 1, currency_code: 'USD', sort_field: 'volume', length: 100, offset }),
    row => {
      const listing = saleListing(row);
      return storeIds.includes(listing.sid) && listing.msku ? key(listing) : '';
    });
    for (const row of rows) {
      const listing = saleListing(row);
      const id = key(listing);
      const prior = sales.get(id);
      sales.set(id, { ...listing, sku: listing.sku || prior?.sku || '', title: listing.title || prior?.title || '',
        volume: (prior?.volume ?? 0) + count(row.volume) });
    }
  }
  return { startDate, endDate, rows: [...sales.values()] };
}

function normalizeShipment(row: Record<string, unknown>, stores: Map<number, string>): SyncedShipment {
  const id = shipmentId(row);
  const sid = count(row.sid);
  const shop = stores.get(sid);
  const created = day(row.gmt_create);
  const status = string(row.shipment_status);
  if (!id || !shop || !created || !status || !Array.isArray(row.item_list)) throw new Error('领星货件缺少店铺、建单日或商品信息');
  const address = (row.orig_ship_to_address ?? {}) as Record<string, unknown>;
  const dates = Array.isArray(row.date_info) ? row.date_info : [];
  const items: LogisticsShipmentItem[] = row.item_list.map(item => {
    const sku = string(item?.sku);
    const msku = string(item?.msku);
    if (!sku && !msku) throw new Error('领星货件含缺少 SKU 的商品');
    const title = string(item.local_name) || string(item.item_name);
    return { sku, msku, title: title || undefined, decl: count(item.quantity_shipped), rec: count(item.quantity_received), local: count(item.quantity_shipped_local ?? 0) };
  });
  return { id, sid, shop, created, status, plan: string(row.sta_inbound_plan_id), shipmentName: string(row.shipment_name) || undefined,
    shipped: day(dates.find(value => value?.status_name === 'SHIPPED')?.status_time),
    warehouse: string(row.destination_fulfillment_center_id) || string(address.destination_fulfillment_center_id),
    state: string(address.ship_to_state_or_province_code).toUpperCase(), city: string(address.ship_to_city),
    windowStart: day(row.sta_delivery_start_date), windowEnd: day(row.sta_delivery_end_date), items };
}

function normalizeStock(row: Record<string, unknown>, stores: Map<number, string>): LogisticsInventoryRow {
  const sid = count(row.sid);
  const store = stores.get(sid);
  const sku = string(row.sku);
  const msku = string(row.seller_sku);
  if (!store || (!sku && !msku)) throw new Error('领星库存缺少店铺或 SKU');
  return { id: count(row.unique_id), sid, store, sku, msku, title: string(row.product_name) || undefined, available: count(row.afn_fulfillable_quantity),
    reserved: count(row.afn_reserved_quantity), unsellable: count(row.afn_unsellable_quantity) };
}

export async function readLogisticsSource(client: SalesClient, date: string) {
  const merchants = rowList(await client.call('get_my_sids', {}), '店铺列表');
  const stores = new Map(merchants.filter(row => row.country_code === 'US' && Number(row.is_concept) !== 1)
    .map(row => [count(row.id), string(row.name)] as const).filter(([sid, name]) => sid > 0 && name));
  if (!stores.size) throw new Error('领星未授权可用的美国站店铺');
  const sids = [...stores.keys()].join(',');
  const windowStart = new Date(Date.parse(date) - (daysLookback - 1) * 86400000).toISOString().slice(0, 10);
  const base = { sids, is_sta: '', application_diff: '', received_diff: '', application_received_diff: '', is_relate_packing_task_sn: '', has_shipto_address: '',
    is_shipto_diff: '', is_add_tracking: '', is_update_shipment_tracking_no: '', search_field: 'shipment_id', mids: '', 'shipment_status[]': '',
    is_relate_shipment: '', is_uploaded_box: '', 'seniorSearchList[]': '', length: '50', sort_field: 'create_date', sort_type: 'desc' };
  const query = (time: 'create_date' | 'closed_date', closed: string, start: string, end: string) =>
    allPages(client, shipmentTool, '货件列表', offset => ({ ...base, search_field_time: time, is_closed: closed, start_date: start, end_date: end, offset: String(offset) }), shipmentId);
  const open = await query('create_date', '0', '', '');
  const recent = await query('create_date', '', windowStart, date);
  const closed = await query('closed_date', '1', windowStart, date);
  const merged = new Map<string, Record<string, unknown>>();
  for (const row of [...open, ...recent, ...closed]) {
    const id = shipmentId(row);
    const prior = merged.get(id);
    if (prior && count(prior.sid) !== count(row.sid)) throw new Error('领星货件编号重复，店铺信息不一致');
    merged.set(id, row);
  }
  const shipments = [...merged.values()].map(row => normalizeShipment(row, stores));
  const stock = await allPages(client, stockTool, 'FBA 库存', offset => ({ sid: sids, length: 100, offset,
    is_hide_zero_stock: '0', is_contain_del_ls: '1', is_parant_asin_merge: '0', fulfillment_channel_type: 'FBA' }), stockId);
  const inventory = { market: 'US' as const, date, rows: stock.map(row => normalizeStock(row, stores)) };
  const source = { date, stores: [...stores.values()], storeIds: [...stores.keys()], sourceShipments: shipments.length,
    openShipments: open.length, recentShipments: recent.length, closedShipments: closed.length, windowStart, windowEnd: date, closedWindowStart: windowStart };
  return { shipments, inventory, source };
}

interface Options {
  store: LogisticsStore;
  configured: () => boolean;
  client: (signal: AbortSignal) => SalesClient | null;
  now?: () => Date;
}

export class LogisticsSync {
  private timer?: ReturnType<typeof setInterval>;
  private controller?: AbortController;
  private pending?: Promise<void>;
  private readonly options: Options;
  constructor(options: Options) { this.options = options; }

  status(): LogisticsSyncStatus {
    return { ...this.options.store.syncState(), configured: this.options.configured(), busy: Boolean(this.pending) };
  }
  refresh() {
    if (this.pending) return this.pending;
    const controller = new AbortController();
    const client = this.options.client(controller.signal);
    if (!client) throw new Error('请先在采集设置中配置领星接口');
    this.controller = controller;
    const now = this.options.now?.() ?? new Date();
    const state = { ...this.options.store.syncState(), lastAttempt: now.toISOString(), error: null };
    this.options.store.setSyncState(state);
    this.pending = this.sync(client, controller.signal, dayInShanghai(now)).then(() => {
      if (!controller.signal.aborted) this.options.store.setSyncState({ ...state, lastSuccess: (this.options.now?.() ?? new Date()).toISOString() });
    }).catch(error => {
      if (!controller.signal.aborted) this.options.store.setSyncState({ ...state, error: error instanceof Error ? error.message.slice(0, 180) : '同步失败' });
    }).finally(() => { this.pending = undefined; this.controller = undefined; });
    return this.pending;
  }

  private async sync(client: SalesClient, signal: AbortSignal, date: string) {
    const { shipments, inventory, source } = await readLogisticsSource(client, date);
    let sales: LogisticsSales | undefined;
    let salesError: string | null = null;
    if (!signal.aborted) {
      try { sales = await readLogisticsSales(client, source.storeIds, date); }
      catch (error) { salesError = error instanceof Error ? error.message.slice(0, 180) : '销量同步失败'; }
    }
    if (signal.aborted) return;
    const snapshot = this.options.store.read();
    const previousIds = snapshot.book.lingxing?.storeIds;
    if (Array.isArray(previousIds) && previousIds.some(id => !source.storeIds.includes(id))) throw new Error('领星美国站授权店铺减少，已保留上一次台账');
    const book: LogisticsBook = mergeLogisticsBook(snapshot.book, shipments, inventory, { ...source, salesError });
    if (sales) book.sales = sales;
    if (!this.options.store.save(snapshot.revision, book)) throw new Error('台账正在被编辑，请重新同步');
  }

  tick(now = this.options.now?.() ?? new Date()) {
    if (this.pending || !this.options.configured()) return;
    const { lastAttempt, lastSuccess } = this.options.store.syncState();
    if (!scheduleDue(now, logisticsSyncTime, lastSuccess ? dayInShanghai(lastSuccess) : null)) return;
    if (lastAttempt && now.getTime() - Date.parse(lastAttempt) < retryMs) return;
    return this.refresh();
  }

  start() {
    const tick = () => { try { this.tick(); } catch (error) { console.error('领星物流同步启动失败', error instanceof Error ? error.message : error); } };
    this.timer = setInterval(tick, 60000);
    this.timer.unref();
    tick();
  }

  async stop() {
    clearInterval(this.timer);
    this.controller?.abort();
    await this.pending;
  }
}
