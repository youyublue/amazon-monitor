export function validateInventory(snapshot) {
  if(snapshot?.market!=='US'||!/^\d{4}-\d\d-\d\d$/.test(snapshot.date)||!Number.isFinite(Date.parse(snapshot.date))||new Date(snapshot.date).toISOString().slice(0,10)!==snapshot.date||!Array.isArray(snapshot.rows)) throw Error('请选择美国站 FBA 库存快照。');
  const seen=new Set();
  for(const r of snapshot.rows) {
    if(!r || !Number.isSafeInteger(r.id)||seen.has(r.id)||!Number.isSafeInteger(r.sid)||typeof r.store!=='string'||
      typeof r.sku!=='string'||typeof r.msku!=='string'||!(r.sku||r.msku)||
      !['available','reserved','unsellable'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)) throw Error('库存记录重复或字段无效。');
    seen.add(r.id);
  }
}

// An unpaired MSKU may match a known shipment SKU only within the same shop.
export function modelCatalog(rows,stockRows=[]) {
  const catalog=new Map(),aliases=new Map();
  function model(name) {
    if(!catalog.has(name)) catalog.set(name,{name,lines:[],stock:[],available:0});
    return catalog.get(name);
  }
  for(const line of rows) {
    model(line.model).lines.push(line);
    for(const item of line.lx?.items||[]) {
      if(!item.msku || (item.sku||item.msku)!==line.model) continue;
      const key=JSON.stringify([Number(line.lx.sid),item.msku]);
      if(!aliases.has(key)) aliases.set(key,new Set());
      aliases.get(key).add(line.model);
    }
  }
  for(const row of stockRows) {
    const names=aliases.get(JSON.stringify([row.sid,row.msku]));
    const name=row.sku||(names?.size===1?[...names][0]:row.msku);
    const entry=model(name);
    entry.stock.push(row);
    entry.available+=row.available;
  }
  return [...catalog.values()];
}
