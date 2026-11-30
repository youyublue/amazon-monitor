import {validateInventory} from './inventory.js';
import {checkRoute,routeFields,seaForecast} from './transport.js';
import {checkWarehouse,warehouseName,seaLane} from './warehouses.js';
import {warehousePolicy} from './markets.ts';
const DAY = 86400000;
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Shanghai'}).format(new Date());
export const addDays = (value, days) => new Date(Date.parse(value + 'T00:00:00Z') + days * DAY).toISOString().slice(0,10);
export const daysBetween = (start, end) => (Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / DAY;
export const count = (rows, key) => new Set(rows.map(row => row[key])).size;
export const sum = (rows, key) => rows.reduce((total,row) => total + row[key], 0);
export function groups(rows, key) {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row[key])) result.set(row[key], []);
    result.get(row[key]).push(row);
  }
  return [...result];
}
export const transitStages = {
  preparing:'待发货', atDock:'已送达待接收', fcReceiving:'亚马逊接收中', cancelled:'已取消', closed:'已关闭未收齐', unknown: '运输状态待确认', sailing: '运输中', awaitingClearance:'等待清关', clearance: '清关中',
  cleared: '已清关', dispatch: '发往仓库'
};
export const stages = {
  ...transitStages, received: '到仓待上架', listed: '已上架', unverified: '上架待确认'
};
export function stageTotals(rows) {
  const totals = Object.fromEntries(Object.keys(stages).map(key => [key, 0]));
  for (const row of rows) {
    totals[row.stage] += row.left + row.pending + row.dock + row.cancelled + row.closed;
    if (row.listed == null) totals.unverified += row.received;
    else {
      totals.received += row.received - row.listed;
      totals.listed += row.listed;
    }
  }
  return totals;
}
export function enrich(book, day) {
  const warehouses = new Map(book.warehouses.map(w => [w.code,w]));
  const regional=new Map(book.warehouses.filter(w=>w.kind==='region').map(w=>[w.region,w]));
  const policy=warehousePolicy(book.market);
  return book.batches.flatMap(batch => batch.lines.map(line => {
    const w = warehouses.get(line.warehouse);
    const region=regional.get(w.region);
    const lane=seaLane(w,region,book.lingxing?.seaDays??policy.seaDays);
    const forecast=seaForecast(line,lane.days,batch.date);
    if(forecast?.days) forecast.routeBasis=lane.source;
    const shipped=line.lx?(line.departAt||line.lx.shipped||forecast?.at)?.slice(0,10):batch.date;
    const windowStart=line.lx?.windowStart,windowEnd=line.lx?.windowEnd;
    const days=w.days??region?.days??null;
    const warehouseEta=shipped&&days!=null?addDays(shipped,days):null;
    const etaConflict=!windowStart && warehouseEta && forecast?.portEta?.slice(0,10)>warehouseEta;
    const eta=windowStart||(etaConflict?null:warehouseEta);
    const etaEnd=windowEnd||eta;
    const outstanding=Math.max(0,line.qty-line.received);
    const pending=line.stage==='preparing'?outstanding:0;
    const dock=['atDock','fcReceiving'].includes(line.stage)?outstanding:0;
    const cancelled=line.stage==='cancelled'?outstanding:0;
    const closed=line.stage==='closed'?outstanding:0;
    return {...line,seaForecast:forecast,etaConflict,batch:batch.id, name:batch.name, date:batch.date, shipped, days, address:w.address, region:w.region, warehouseKind:w.kind, warehouseName:warehouseName(w), eta, etaEnd,
      stage:line.stage ?? 'unknown', left:outstanding-pending-dock-cancelled-closed,pending,dock,cancelled,closed,remaining:eta?daysBetween(day,eta):null};
  }));
}
export function validate(book, day, market=book?.market??'US') {
  if (!Array.isArray(book?.warehouses) || !Array.isArray(book?.batches)) throw Error('请选择有效的物流台账备份。');
  if ((book.market??'US')!==market) throw Error('物流台账与当前站点不一致。');
  if(book.inventory!=null) validateInventory(book.inventory,market);
  const seaDays=book.lingxing?.seaDays;
  if (seaDays!=null && (!Number.isInteger(seaDays)||seaDays<1||seaDays>365)) throw Error('海运预估时效应为 1 至 365 天。');
  const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && addDays(value,0)===value;
  const text = value => typeof value === 'string' && value.trim().length > 0;
  if (book.sales != null) {
    const { startDate, endDate, rows } = book.sales;
    if (!validDay(startDate) || !validDay(endDate) || daysBetween(startDate, endDate) !== 179 || !Array.isArray(rows) ||
      rows.some(row => !row || !Number.isSafeInteger(row.sid) || row.sid < 1 || !text(row.msku) || typeof row.sku !== 'string' ||
        typeof row.title !== 'string' || !Number.isSafeInteger(row.volume) || row.volume < 0)) throw Error('领星销量快照无效。');
  }
  if (book.modelOverrides != null && (typeof book.modelOverrides !== 'object' || Array.isArray(book.modelOverrides) ||
    Object.values(book.modelOverrides).some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
      (row.kind != null && !['machine', 'accessory'].includes(row.kind)) || (row.active != null && typeof row.active !== 'boolean')))) {
    throw Error('机型分类或在售设置无效。');
  }
  if (book.lingxing != null && (typeof book.lingxing !== 'object' || Array.isArray(book.lingxing)
    || !['date','windowStart','windowEnd'].every(key=>book.lingxing[key]==null || validDay(book.lingxing[key])))) {
    throw Error('领星快照的日期或来源字段无效。');
  }
  const warehouses = new Set();
  const allowUnconfigured=warehousePolicy(market).days==null;
  for (const w of book.warehouses) {
    if (!w || !text(w.code) || !text(w.address)) throw Error('请填写仓库和地址。');
    if (w.days===null?!allowUnconfigured:!Number.isInteger(w.days)||w.days<1||w.days>999) throw Error('到仓时效应在 1 至 999 天内。');
    checkWarehouse(w,market);
    if (warehouses.has(w.code)) throw Error('仓库代码重复，请使用不同代码。');
    warehouses.add(w.code);
  }
  const shipments = new Map(), names = new Set(), ids = new Set();
  for (const b of book.batches) {
    if (!b || !text(b.name) || !text(b.id) || names.has(b.name) || ids.has(b.id)) throw Error('请为每个批次填写唯一名称。');
    names.add(b.name); ids.add(b.id);
    if (!validDay(b.date) || b.date>day) throw Error('发货日期应为今天或之前的有效日期。');
    if (!Array.isArray(b.lines) || !b.lines.length) throw Error('批次至少需要一行货件。');
    const pairs = new Set();
    for (const l of b.lines) {
      if (!l || !text(l.shipment) || !warehouses.has(l.warehouse) || !text(l.model)) throw Error('请填写货件号、目的仓和机型。');
      const reportedCounts=l.lx?.received===l.received && l.lx?.declared===l.qty;
      const zeroDeclared=l.qty===0 && l.received>0 && reportedCounts;
      if (!Number.isSafeInteger(l.qty) || (l.qty<1 && !zeroDeclared) || !Number.isSafeInteger(l.received) || l.received<0 || (l.received>l.qty && !reportedCounts)) throw Error('发货量须为正整数，累计收货量应在 0 至发货量之间。');
      if (l.listed != null && (!Number.isSafeInteger(l.listed) || l.listed < 0 || l.listed > l.received)) throw Error('累计上架量不能超过累计收货量。');
      if (l.stage != null && !Object.hasOwn(transitStages, l.stage)) throw Error('货件运输状态无效。');
      if (l.lx != null) {
        if (typeof l.lx !== 'object' || Array.isArray(l.lx)
          || !['shop','status','shipped','created','shipmentName','windowStart','windowEnd'].every(key=>l.lx[key]==null || typeof l.lx[key]==='string')
          || !['shipped','created'].every(key=>!l.lx[key] || validDay(l.lx[key].slice(0,10)))
          || !['windowStart','windowEnd'].every(key=>!l.lx[key] || validDay(l.lx[key]))
          || (l.lx.trackingCount!=null && (!Number.isSafeInteger(l.lx.trackingCount) || l.lx.trackingCount<0))
          || (l.lx.items!=null && (!Array.isArray(l.lx.items) || l.lx.items.some(i=>!i || typeof i !== 'object'
            || !['sku','msku','title'].every(key=>i[key]==null || typeof i[key]==='string'))))) {
          throw Error('领星货件的来源字段无效。');
        }
      }
      checkRoute(l,b.date,day);
      const origin = JSON.stringify([b.id,l.warehouse,l.stage ?? 'unknown',...routeFields.map(key=>l[key]||'')]);
      if (shipments.has(l.shipment) && shipments.get(l.shipment)!==origin) throw Error('同一货件号的批次、目的仓、状态和载具资料须一致。');
      shipments.set(l.shipment,origin);
      const pair = JSON.stringify([l.shipment,l.model]);
      if (pairs.has(pair)) throw Error('同一货件内的相同机型请合并到一行。');
      pairs.add(pair);
    }
  }
}
