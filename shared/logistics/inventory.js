export function validateInventory(snapshot) {
  if(snapshot?.market!=='US'||!/^\d{4}-\d\d-\d\d$/.test(snapshot.date)||!Number.isFinite(Date.parse(snapshot.date))||new Date(snapshot.date).toISOString().slice(0,10)!==snapshot.date||!Array.isArray(snapshot.rows)) throw Error('请选择美国站 FBA 库存快照。');
  const seen=new Set();
  for(const r of snapshot.rows) {
    if(!r || !Number.isSafeInteger(r.id)||seen.has(r.id)||!Number.isSafeInteger(r.sid)||typeof r.store!=='string'||
      typeof r.sku!=='string'||typeof r.msku!=='string'||!(r.sku.trim()||r.msku.trim())||(r.title!=null&&typeof r.title!=='string')||
      !['available','reserved','unsellable'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)) throw Error('库存记录重复或字段无效。');
    seen.add(r.id);
  }
}

const normalized = value => value.trim().toUpperCase();
const listingKey = (sid, msku) => JSON.stringify([Number(sid), msku?.trim() || '']);
const skuParts = /(?:^|[-_\s])(?:parts?|hepa|[a-z]*brush(?:es)?|filters?|mop ?cloths?|(?:dust ?)?bags?|[a-z]*rollers?|batter(?:y|ies)|water ?tanks?)(?=$|[-_\s\d])|acc(?:essory|essories)?(?=$|[-_\s\d])/i;
const titleParts = /\b(?:spare parts|replacement (?:parts?|filters?|batter(?:y|ies)|mop|dust|tank|accessories|[a-z ]{0,30}brush(?:es)?)|(?:brush|filter|tank|battery) replacement|(?:accessories|parts?) for|dust bags?|battery for|water tank for)\b|配件|耗材/i;
const shipmentParts = /(?:^|[-_\s])(?:parts?|acc)(?=$|[-_\s\d])|配件|耗材/i;
const machineTitle = /\b(?:vacuum(?:s|ing)?|wash(?:er|ing) robot|mopping robot|floor wash(?:er|ing))\b|扫地机|洗地机|吸尘器/i;
const modelCode = /\b([a-z]{1,2}\d{1,4}[a-z]?)(?:[\s_-]*(pro|plus|max|ultra|combo|edge))?(?=$|[^a-z\d])/i;

function family(value, fromSku = false) {
  const match = value.match(modelCode);
  if (!match || (fromSku && match.index > 0)) return '';
  const [, code, modifier] = match;
  const base = code.toUpperCase().replace(/(\d)([A-Z])$/, (_, digit, suffix) => digit + suffix.toLowerCase());
  return modifier ? `${base} ${modifier[0].toUpperCase()}${modifier.slice(1).toLowerCase()}` : base;
}

function product(sku, msku, titles, partShipment) {
  const name = sku || msku;
  // Match the product name before the listing's features, which may describe included accessories.
  const headings = titles.filter(Boolean).map(title => title.split(/[|｜]/, 1)[0]);
  if (skuParts.test(sku) || skuParts.test(msku) || headings.some(title => titleParts.test(title.split(/\b(?:with|includes?)\b/i, 1)[0]))) {
    return { kind: 'accessory', name };
  }
  const machine = headings.find(title => machineTitle.test(title));
  if (!machine && partShipment) return { kind: 'accessory', name };
  const code = (machine && family(machine)) || family(name.replace(/^(?:ILIFE|US)[\s_-]*/i, ''), true);
  return machine || code ? { kind: 'machine', name: code || name } : { kind: 'unknown', name };
}

export function modelCatalog(rows, stockRows = [], saleRows = [], overrides = {}) {
  const catalog = new Map(), sources = new Map();
  // Seller SKUs are paired with local SKUs and item titles within the same shop.
  function link(sid, msku, sku, title, partShipment = false) {
    if (!sid || !msku) return;
    const key = listingKey(sid, msku);
    const source = sources.get(key) || { skus: new Set(), titles: new Set(), partShipment: false };
    if (sku) source.skus.add(sku);
    if (title) source.titles.add(title);
    source.partShipment ||= partShipment;
    sources.set(key, source);
  }
  for (const row of saleRows) link(row.sid, row.msku, row.sku, row.title);
  for (const row of stockRows) link(row.sid, row.msku, row.sku, row.title);
  for (const line of rows) for (const item of line.lx?.items || []) {
    link(line.lx.sid, item.msku, item.sku, item.title, shipmentParts.test(line.lx.shipmentName || ''));
  }

  function model(source, shipment) {
    const { sid, sku = '', msku = '', title = '' } = source;
    const paired = sources.get(listingKey(sid, msku));
    const localSku = sku || (paired?.skus.size === 1 ? [...paired.skus][0] : '');
    const titles = [...(paired?.titles || []), title];
    const { kind, name } = product(localSku, msku, titles, paired?.partShipment || shipmentParts.test(shipment || ''));
    const id = `${kind}:${normalized(name)}`;
    if (!catalog.has(id)) catalog.set(id, { id, kind, name, lines: [], stock: [], skus: new Set(), available: 0, volume: 0 });
    const entry = catalog.get(id);
    for (const text of [localSku, msku, ...titles].filter(Boolean)) entry.skus.add(text);
    return entry;
  }
  for (const line of rows) {
    const item = line.lx?.items?.find(item => (item.sku || item.msku) === line.model);
    model(item ? { ...item, sid: line.lx.sid } : { sku: line.model }, line.lx?.shipmentName).lines.push(line);
  }
  for (const row of stockRows) {
    const entry = model(row);
    entry.stock.push(row);
    entry.available += row.available;
  }
  for (const row of saleRows) model(row).volume += row.volume;
  return [...catalog.values()].map(entry => {
    const override = overrides[entry.id];
    const kind = override?.kind || entry.kind;
    return { ...entry, detectedKind: entry.kind, kind, active: kind === 'machine' && (override?.active ?? (entry.volume > 0)) };
  });
}
