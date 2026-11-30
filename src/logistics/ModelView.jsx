import React from 'react';
import {marketConfig} from '../../shared/markets.ts';
import {warehousePolicy} from '../../shared/logistics/markets.ts';
import {Fleet} from './Fleet.jsx';
import {count,groups,stages,stageTotals,sum} from '../../shared/logistics/ledger.js';

export const fmt = n => n.toLocaleString('zh-CN');
export function arrivalWindow(rows) {
  const active=rows.filter(row=>row.left>0);
  if(active.some(r=>r.etaConflict))return '到仓时效待校准';
  if(active.some(r=>!r.eta&&r.days==null&&r.shipped))return '到仓时效待配置';
  if(active.some(r=>!r.eta))return '发货时间待确认';
  const dates=active.flatMap(row=>[row.eta,row.etaEnd||row.eta]).sort();
  if (!dates.length) return '已到仓';
  const first=dates[0], last=dates.at(-1);
  const format=date=>first.slice(0,4)===last.slice(0,4)?date.slice(5).replace('-','/'):date;
  return first===last?format(first):format(first)+' – '+format(last);
}
export function StatusTags({rows,unit='件'}) {
  const totals=stageTotals(rows);
  return <span className="statusTags">{Object.entries(totals).filter(([,qty])=>qty>0).map(([key,qty])=>
    <span className={'statusTag state-'+key} key={key}><i/>{stages[key]} <b>{fmt(qty)}</b> {unit}</span>
  )}</span>;
}

function BatchArrival({id,rows,name,unit,onBatch}) {
  const pending=rows.filter(row=>row.left>0);
  const first=pending.length && pending.every(row=>row.remaining!=null)?Math.min(...pending.map(row=>row.remaining)):null;
  const atWarehouse=!pending.length;
  const stored=stageTotals(rows);
  const sailing=pending.filter(row=>row.stage==='sailing' && row.seaForecast?.at);
  const starts=sailing.map(row=>row.seaForecast.at.slice(0,10)).sort();
  const dates=starts.length?[...new Set([starts[0],starts.at(-1)])].join(' 至 '):rows[0].date;
  const dateLabel=starts.length?(sailing.some(row=>row.seaForecast.startBasis==='货件建单日代估')?'出发（含建单日估算）':'发货'):rows[0].lx?'建单':'发出';
  return <button type="button" className="batchArrival" onClick={()=>onBatch(id)} aria-label={rows[0].name+' · '+name+' · '+dates+' '+dateLabel+'批次详情'}>
    <span className="arrivalCell"><b className="batchName">{rows[0].name}</b><small>{dates} {dateLabel}</small><strong>{fmt(atWarehouse?stored.received+stored.unverified:sum(rows,'left'))}<em> {unit}{atWarehouse?'待跟进':'在途'}</em></strong></span>
    <span className="etaCell"><small>{atWarehouse?'仓库收货':pending.every(row=>row.lx?.windowStart)?'计划送达窗口':'预计到仓'}</small><b>{atWarehouse?'已登记接收':arrivalWindow(rows)}</b><small>{first===null?(pending.length?'暂无到仓估算':rows.some(row=>row.dock)?'仓库接收中':'已收货'):first<0?'最早预计日已过 '+(-first)+' 天':first===0?'最早一件预计今天到':'最早一件还有 '+first+' 天'}</small></span>
    <span className="stageCell"><small>分仓进度 · {count(rows,'shipment')} 个货件</small><StatusTags rows={rows} unit={unit}/></span>
    <span aria-hidden="true" className="chevron">›</span>
  </button>;
}

export function ModelView({market,name,items,stock=[],stockDate,salesHint,unit,now,onBatch,onAll,onOpenVehicle,onSettings}) {
  const {regions}=warehousePolicy(market);
  const active=items.filter(row=>row.left>0);
  const totals=stageTotals(items);
  const inTransit=sum(active,'left');
  const chronological=groups(items,'batch').sort((a,b)=>a[1][0].date.localeCompare(b[1][0].date));
  const batches=chronological.filter(([,rows])=>rows.some(r=>r.left>0));
  const afterArrival=chronological.filter(([,rows])=>!rows.some(r=>r.left>0) && rows.some(r=>r.received>0&&r.listed!==r.received));
  const showBatch=([id,rows])=><BatchArrival key={id} id={id} rows={rows} name={name} unit={unit} onBatch={onBatch}/>;

  return <section className="modelHero" aria-label={name+' 库存与货件'}>
      <header className="modelHeading"><div className="nameLine"><h2>{name}</h2><small>{salesHint}</small></div>
        {onSettings&&<button type="button" onClick={onSettings}>维护机型</button>}</header>
      <section className="inventoryPanel"><header><h3>当前 FBA 库存</h3><small>{stockDate?`领星${marketConfig[market].label} · ${stockDate} 快照`:'尚无库存快照'}</small></header>
        {stock.length?<><dl>{[['available','可售'],['reserved','预留'],['unsellable','不可售']].map(([key,label])=>
          <div key={key}><dt>{label}</dt><dd>{fmt(sum(stock,key))} <small>{unit}</small></dd></div>)}</dl>
          <details><summary>查看店铺与 SKU 明细（{stock.length} 条）</summary><div className="tableScroll"><table>
            <thead><tr>{['店铺','MSKU / 本地 SKU','可售','预留','不可售'].map(label=><th key={label}>{label}</th>)}</tr></thead>
            <tbody>{stock.map(row=><tr key={row.id}><td>{row.store}</td><td>{row.msku||row.sku}{row.msku&&row.sku&&row.sku!==row.msku&&<small>{row.sku}</small>}</td>
              <td>{fmt(row.available)}</td><td>{fmt(row.reserved)}</td><td>{fmt(row.unsellable)}</td></tr>)}</tbody></table></div></details></>
          :<p className="hint">{stockDate?'库存快照中没有匹配记录。':'等待领星同步 FBA 库存。'}</p>}
      </section>
    <section className="transitPanel" aria-label="在途货件">
    <div className="scheduleHead"><h3>在途货件</h3>{items.length>0&&<button type="button" onClick={onAll}>全部货件明细 ↗</button>}</div>
    <div className="heroSummary"><div className="heroCount"><strong>{fmt(inTransit)}</strong><span>{unit}在途</span></div>
      <div className="heroMeta">{batches.length} 个在途批次 · {count(active,'shipment')} 个在途货件</div></div>
    {items.length>0&&<div className="lxModel"><span>待发货 {fmt(sum(items,'pending'))} {unit}</span><span>已送仓待接收 {fmt(sum(items,'dock'))} {unit}</span>
      {totals.unknown>0&&<span>运输状态待确认 {fmt(totals.unknown)} {unit}</span>}</div>}
    {inTransit>0&&<div className="regionStrip" aria-label="按目的区域统计在途数量"><b>在途去向</b>
      {Object.entries(active.some(r=>r.region==='unknown')?{...regions,unknown:'待归区'}:regions).map(([key,label])=><span key={key}>{label} <strong>{fmt(sum(active.filter(r=>r.region===key),'left'))} {unit}</strong></span>)}
      {active.some(r=>r.warehouseKind==='thirdParty')&&<span>其中第三方仓 <strong>{fmt(sum(active.filter(r=>r.warehouseKind==='thirdParty'),'left'))} {unit}</strong></span>}
    </div>}
    {!batches.length&&<p className="hint">目前没有在途货件。</p>}
    {batches.length>0&&<div className="schedule">{batches.map(showBatch)}</div>}
    {inTransit>0&&<details className="fleetDetails"><summary>航程图与清关进度</summary>
      <Fleet items={items} totals={totals} unit={unit} now={now} onOpenVehicle={onOpenVehicle}/></details>}
    {afterArrival.length>0&&<details className="receivedDetails"><summary>已到仓待跟进（{afterArrival.length} 批）</summary>
      <div className="schedule">{afterArrival.map(showBatch)}</div></details>}
    </section>
  </section>;
}
