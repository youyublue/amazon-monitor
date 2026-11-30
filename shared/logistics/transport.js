export const modes={sea:'海运',air:'空运'};
export const routeFields=['mode','trip','departAt','portEta','truckAt','truckTrip','distanceKm','speedKmh','roadKm','roadKmh','arrivedAt'];

export function checkRoute(line, batchDate, day) {
  if (line.mode && !Object.hasOwn(modes,line.mode)) throw Error('请选择海运或空运。');
  for (const key of ['trip','truckTrip']) {
    if (line[key]!=null && typeof line[key]!=='string') throw Error('载具标记须为文本。');
  }
  for (const key of ['distanceKm','speedKmh','roadKm','roadKmh']) {
    if(line[key]!=null && line[key]!=='' && (!Number.isFinite(Number(line[key])) || Number(line[key])<=0)) throw Error('路程和平均速度须大于零。');
  }
  for (const key of ['departAt','portEta','truckAt','arrivedAt']) {
    const value=line[key];
    if (!value) continue;
    if (typeof value!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value+'Z')) || new Date(value+'Z').toISOString().slice(0,16)!==value) throw Error('请填写有效的日期和时间。');
    if (value.slice(0,10)<batchDate) throw Error('运输时间不能早于批次发货日期。');
    if (key!=='portEta' && value.slice(0,10)>day) throw Error('已出发时间不能晚于台账日期。');
  }
  if(line.arrivedAt && line.departAt && line.arrivedAt<line.departAt) throw Error('实际到港不能早于出发。');
  if(line.arrivedAt && line.truckAt && line.arrivedAt>line.truckAt) throw Error('实际到港不能晚于派车。');
  if(line.arrivedAt && ['sailing','unknown'].includes(line.stage??'unknown')) throw Error('已登记到港，请选择等待清关或后续状态。');
  if(line.portEta && line.departAt && line.portEta<line.departAt) throw Error('预计到港不能早于出发。');
  if(line.truckAt && line.departAt && line.truckAt<line.departAt) throw Error('派车时间不能早于干线出发。');
}

const hour=3600000;
export const beijingMinute=ms=>new Date(ms+8*hour).toISOString().slice(0,16);
export const timeValue=value=>value?Date.parse(value+'+08:00'):NaN;

export const defaultSeaDays=25;

// Keep inferred values out of editable carrier facts and the arrival-action identity.
export function seaForecast(line,days=defaultSeaDays,batchDate) {
  if (line.mode!=='sea' && (!line.lx || line.mode)) return null;
  if (!line.mode && days==null && !line.portEta) return null;
  const assumedMode=!line.mode;
  if (line.stage!=='sailing') return {assumedMode};
  const source=line.lx?.shipped||line.lx?.created||(!line.lx && batchDate)||'';
  const sourceDate=source.slice(0,10);
  const at=line.departAt||(sourceDate?sourceDate+'T00:00':'');
  const startBasis=line.departAt?'实际出发':line.lx?.shipped?'领星标记发货日':line.lx?'货件建单日代估':'批次发货日';
  // An entered port ETA or an explicit distance/speed pair takes priority.
  const useDays=days!=null && !line.portEta && !(Number(line.distanceKm)>0 && Number(line.speedKmh)>0);
  const start=timeValue(at);
  const portEta=useDays && Number.isFinite(start)?beijingMinute(start+days*24*hour):line.portEta;
  return {assumedMode,at,startBasis,portEta,days:useDays?days:null};
}

export function vehicleIdentity(row,truck=false) {
  const at=(truck?row.truckAt:row.departAt)||'';
  const ref=((truck?row.truckTrip:row.trip)||'').trim();
  return JSON.stringify([truck?'truck':row.mode||'unknown',ref&&at?'trip':'shipment',ref&&at?ref:row.shipment,at]);
}

// Model the leg at its effective average speed, including the time allowed in the ETA.
export function legEstimate(row,now) {
  const truck=row.stage==='dispatch';
  const start=timeValue(truck?row.truckAt:row.departAt);
  const distance=Number(truck?row.roadKm:row.distanceKm);
  const speed=Number(truck?row.roadKmh:row.speedKmh);
  const planned=timeValue(truck && row.eta?row.eta+'T23:59':!truck?row.portEta:'');
  if(!Number.isFinite(start)) return null;
  const travelHours=distance>0 && speed>0?distance/speed:0;
  const planHours=planned>start?(planned-start)/hour:0;
  const hours=!truck && planHours?planHours:Math.max(travelHours,planHours);
  if(!hours || !Number.isFinite(hours)) return null;
  const end=start+hours*hour;
  if(!Number.isFinite(new Date(end).getTime())) return null;
  const fraction=Math.max(0,Math.min(1,(now-start)/(hours*hour)));
  return {fraction,end,overdue:now>=end,km:distance>0?distance*fraction:null,distance,
    basis:!truck && planHours?'登记的预计到港时间':travelHours && planHours?'路程、均速与登记时效':travelHours?'路程与均速':'登记时效'};
}
export function recordPortArrival(book,key,time,asOf) {
  if(!time || !Number.isFinite(timeValue(time)) || time>asOf) throw Error('请填写不晚于当前时间的实际到港时间。');
  return updateSailingLines(book,key,{arrivedAt:time,stage:'awaitingClearance'});
}
export function revisePortEta(book,key,time,asOf) {
  if(!Number.isFinite(timeValue(time)) || time<=asOf) throw Error('请选择晚于当前时间的预计到港时间。');
  return updateSailingLines(book,key,{portEta:time});
}
function updateSailingLines(book,key,changes) {
  const shipments=new Set();
  for(const batch of book.batches) for(const l of batch.lines) {
    if(l.stage==='sailing' && l.qty>l.received && vehicleIdentity(l)===key) shipments.add(l.shipment);
  }
  if(!shipments.size) throw Error('该载具已没有可更新的在途货件。');
  return {...book,batches:book.batches.map(b=>({...b,lines:b.lines.map(l=>shipments.has(l.shipment)?
    {...l,...changes}:l)}))};
}
export function transportView(rows,now=Date.now()) {
  const units={sea:0,air:0,unknown:0};
  const trips=new Map();
  for(const row of rows) {
    if (!row.left || !['sailing','dispatch'].includes(row.stage)) continue;
    const truck=row.stage==='dispatch';
    const forecast=row.seaForecast;
    const mode=truck?'truck':row.mode||(forecast?'sea':'unknown');
    if(!truck) units[mode]+=row.left;
    const at=(truck?row.truckAt:forecast?.at||row.departAt)||'';
    const ref=((truck?row.truckTrip:row.trip)||'').trim();
    // Only a shared identifier and departure identify the same physical movement.
    const key=vehicleIdentity(row,truck);
    if(!trips.has(key)) trips.set(key,{key,mode,at,ref,units:0,ports:new Set(),warehouses:new Set(),sourceStatuses:new Set(),destinations:new Set(),missingEta:false,estimates:[],forecast:truck?null:forecast,shipment:row.shipment});
    const trip=trips.get(key);
    trip.units+=row.left;
    if(row.lx?.status) trip.sourceStatuses.add(row.lx.status);
    trip.destinations.add(row.warehouseName||row.warehouse);
    const projected=forecast && !truck?{...row,departAt:at,portEta:forecast.portEta}:row;
    const estimate=legEstimate(projected,now);
    if(estimate && !truck && forecast?.days) estimate.basis=forecast.startBasis+'及'+(forecast.routeBasis||'航线时效')+' '+forecast.days+' 天';
    trip.estimates.push(estimate);
    const eta=truck?row.eta:projected.portEta;
    if(eta) trip.ports.add(eta);else trip.missingEta=true;
    trip.warehouses.add(row.warehouse);
  }
  const vehicles=[...trips.values()].sort((a,b)=>{
    if(!a.at!==!b.at) return a.at?-1:1;
    return a.at.localeCompare(b.at)||a.key.localeCompare(b.key);
  });
  const sequence={sea:0,air:0,truck:0,unknown:0}, names={sea:'船',air:'飞机',truck:'车',unknown:'待确认'};
  for(const v of vehicles){
    // If any split lacks timing, keep the combined position explicitly unestimated.
    v.estimate=v.estimates.every(Boolean)?v.estimates.reduce((latest,e)=>e.end>latest.end?e:latest):null;
    v.label=(v.forecast && !v.ref?'海运票':names[v.mode])+' '+(++sequence[v.mode]);
    const eta=[...v.ports].sort().map(time=>v.forecast?.days?time.slice(0,10):time.replace('T',' '));
    v.arrival=eta.length?[eta[0],...(eta.length>1?[eta.at(-1)]:[])].join(' 至 ')+(v.missingEta?'（部分待登记）':''):'待登记';
  }
  return {vehicles,units,total:units.sea+units.air+units.unknown};
}
