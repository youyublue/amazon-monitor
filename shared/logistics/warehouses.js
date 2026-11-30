import {warehousePolicy} from './markets.ts';

export const regionLabel=key=>warehousePolicy().regions[key]||(key==='local'?'站点仓':'待归区');
export const warehouseKinds={amazon:'亚马逊仓',thirdParty:'第三方仓',unknown:'类型待确认'};
export const warehouseName=w=>w.kind==='region'?'仅记'+regionLabel(w.region):w.name||w.code;

// Only recognize destinations that shipped with the original sample ledger.
const sampleRegions={
  ONT8:['west','加利福尼亚州 · 莫雷诺谷'],LAX9:['west','加利福尼亚州 · 丰塔纳'],
  SMF3:['west','加利福尼亚州 · 斯托克顿'],FTW1:['central','得克萨斯州 · 达拉斯'],
  ABE8:['east','新泽西州 · 佛罗伦萨']
};
export function withRegions(book,market=book.market??'US') {
  const {regions,days,states}=warehousePolicy(market);
  const warehouses=book.warehouses.map(w=>{
    if(w.kind) return w;
    const sample=states?sampleRegions[w.code]:null;
    const matched=sample?.[1]===w.address;
    return {...w,kind:matched?'amazon':'unknown',region:matched?sample[0]:'unknown'};
  });
  for(const region of Object.keys(regions)) {
    if(warehouses.some(w=>w.kind==='region'&&w.region===region)) continue;
    let code='@region-'+region;
    while(warehouses.some(w=>w.code===code)) code+='-';
    warehouses.push({code,kind:'region',region,address:regions[region],days});
  }
  return {...book,market,warehouses};
}
// Planning assumptions for routes without a warehouse or regional override.
export function seaLane(w, regional, baseline=25) {
  if(w.seaDays!=null) return {days:w.seaDays,source:w.kind==='region'?'分区设置':'目的仓设置'};
  if(regional?.seaDays!=null) return {days:regional.seaDays,source:'分区设置'};
  if(baseline==null) return {days:null,source:'待配置'};
  const offset={west:0,central:7,east:14}[w.region]??0;
  return {days:Math.min(365,baseline+offset),source:w.region==='unknown'?'待归区暂估':'分区暂估'};
}
export function checkWarehouse(w,market) {
  const {regions}=warehousePolicy(market);
  if(w.seaDays!=null && (!Number.isInteger(w.seaDays)||w.seaDays<1||w.seaDays>365)) throw Error('海运到港时效须为 1 至 365 天。');
  if(w.kind!=null && w.kind!=='region' && !Object.hasOwn(warehouseKinds,w.kind)) throw Error('仓库类型无效。');
  if(w.region!=null && w.region!=='unknown' && !Object.hasOwn(regions,w.region)) throw Error('仓库分区无效。');
  if(w.kind==='region' && !Object.hasOwn(regions,w.region)) throw Error('请选择有效分区。');
  if(w.name!=null && (typeof w.name!=='string'||!w.name.trim())) throw Error('请填写仓库名称。');
}
