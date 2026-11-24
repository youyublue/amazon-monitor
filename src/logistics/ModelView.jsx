import React from 'react';
import {regions} from '../../shared/logistics/warehouses.js';
import {Fleet} from './Fleet.jsx';
import {count,groups,stages,stageTotals,sum} from '../../shared/logistics/ledger.js';

export const fmt = n => n.toLocaleString('zh-CN');
export function arrivalWindow(rows) {
  const active=rows.filter(row=>row.left>0);
  if(active.some(r=>r.etaConflict))return '到仓时效待校准';
  if(active.some(r=>!r.eta))return '发货时间待确认';
  const dates=active.flatMap(row=>[row.eta,row.etaEnd||row.eta]).sort();
  if (!dates.length) return '已到仓';
  const first=dates[0], last=dates.at(-1);
  const format=date=>first.slice(0,4)===last.slice(0,4)?date.slice(5).replace('-','/'):date;
  return first===last?format(first):format(first)+' – '+format(last);
}
export function StatusTags({rows}) {
  const totals=stageTotals(rows);
  return <span className="statusTags">{Object.entries(totals).filter(([,qty])=>qty>0).map(([key,qty])=>
    <span className={'statusTag state-'+key} key={key}><i/>{stages[key]} <b>{fmt(qty)}</b> 台</span>
  )}</span>;
}
export function ModelView({name,items,stock=[],stockDate,day,now,onBatch,onAll,onOpenVehicle}) {
  const active=items.filter(row=>row.left>0);
  const totals=stageTotals(items);
  const inTransit=sum(active,'left');
  const chronological=groups(items,'batch').sort((a,b)=>a[1][0].date.localeCompare(b[1][0].date));
  const batches=chronological.filter(([,rows])=>rows.some(r=>r.left>0));
  const afterArrival=chronological.filter(([,rows])=>!rows.some(r=>r.left>0) && rows.some(r=>r.received>0&&r.listed!==r.received));


  return <>
    <section className="modelHero" aria-label={name+' 在途概览'}>
      <div className="heroSummary"><div className="nameLine"><h2>{name}</h2><small>{day}</small></div>
        <div className="heroCount"><span>在途</span><strong>{fmt(inTransit)}</strong><span>台</span></div>
        <div className="heroMeta"><b>{batches.length}</b> 个在途批次 <i/> <b>{count(active,'shipment')}</b> 个在途货件</div>
      </div>
      <section className="inventoryPanel"><header><h3>FBA 库存</h3><small>{stockDate?'领星美国站 · '+stockDate+' 快照':'尚未导入库存快照'}</small></header>
        {stock.length?<><dl>{[['available','可售'],['reserved','预留'],['unsellable','不可售']].map(([key,label])=>
          <div key={key}><dt>{label}</dt><dd>{fmt(sum(stock,key))} <small>件</small></dd></div>)}</dl>
          <details><summary>查看店铺与 MSKU 明细（{stock.length} 条）</summary>{stock.map(r=><p key={r.id}>{r.store} · {r.msku} ｜ 可售 {fmt(r.available)}，预留 {fmt(r.reserved)}，不可售 {fmt(r.unsellable)}</p>)}</details></>
          :<p>{stockDate?'本次库存快照中没有匹配记录。':'从台账备份菜单导入领星 FBA 库存快照后可查看。'}</p>}
      </section>
      {inTransit>0&&<><Fleet key={name} items={items} totals={totals} now={now} onOpenVehicle={onOpenVehicle}/>
        {totals.unknown>0&&<div className="stockStrip"><span>运输状态待确认 <b>{fmt(totals.unknown)} 台</b></span></div>}
      <div className="regionStrip" aria-label="按目的区域统计在途台数"><b>在途去向</b>
        {Object.entries(active.some(r=>r.region==='unknown')?{...regions,unknown:'待归区'}:regions).map(([key,label])=><span key={key}>{label} <strong>{fmt(sum(active.filter(r=>r.region===key),'left'))} 台</strong></span>)}
        {active.some(r=>r.warehouseKind==='thirdParty')&&<span>其中第三方仓 <strong>{fmt(sum(active.filter(r=>r.warehouseKind==='thirdParty'),'left'))} 台</strong></span>}
      </div></>}

    </section>
    {items.some(r=>r.lx)&&<div className="lxModel"><b>领星货件</b><span>待发货 {fmt(sum(items,'pending'))} 件</span><span>已送仓待接收 {fmt(sum(items,'dock'))} 件</span><span>累计接收 {fmt(sum(items,'received'))} 件</span>{sum(items,'cancelled')>0&&<span>取消申报 {fmt(sum(items,'cancelled'))} 件</span>}</div>}
    {items.length>0&&<><div className="scheduleHead"><h3>分批到仓安排</h3><button onClick={onAll}>全部货件明细 ↗</button></div>
    <div className="schedule">
      {[...batches,...afterArrival].map(([id,rows])=>{
        const pending=rows.filter(r=>r.left>0);
        const first=pending.length && pending.every(r=>r.remaining!=null)?Math.min(...pending.map(r=>r.remaining)):null;
        const atWarehouse=!pending.length;
        const stored=stageTotals(rows);
        const sailing=pending.filter(row=>row.stage==='sailing' && row.seaForecast?.at);
        const starts=sailing.map(row=>row.seaForecast.at.slice(0,10)).sort();
        const dates=starts.length?[...new Set([starts[0],starts.at(-1)])].join(' 至 '):rows[0].date;
        const dateLabel=starts.length?(sailing.some(row=>row.seaForecast.startBasis==='货件建单日代估')?'出发（含建单日估算）':'发货'):rows[0].lx?'建单':'发出';
        return <React.Fragment key={id}>{atWarehouse && id===afterArrival[0][0] && <h4 className="warehouseHeading">已到仓 · 跟进上架</h4>}<button className="batchArrival"  onClick={()=>onBatch(id)} aria-label={rows[0].name+' · '+name+' · '+dates+' '+dateLabel+'批次详情'}>
          <span className="arrivalCell"><b className="batchName">{rows[0].name}</b><small>{dates} {dateLabel}</small><strong>{fmt(atWarehouse?stored.received+stored.unverified:sum(rows,'left'))}<em>{atWarehouse?' 台待跟进':' 台在途'}</em></strong></span>
          <span className="etaCell"><small>{atWarehouse?'仓库收货':pending.every(r=>r.lx?.windowStart)?'计划送达窗口':'预计到仓'}</small><b>{atWarehouse?'已登记接收':arrivalWindow(rows)}</b><small>{first===null?(pending.length?'暂无到仓估算':rows.some(r=>r.dock)?'仓库接收中':'已收货'):first<0?'最早预计日已过 '+(-first)+' 天':first===0?'最早一件预计今天到':'最早一件还有 '+first+' 天'}</small></span>
          <span className="stageCell"><small>分仓进度 · {count(rows,'shipment')} 个货件</small><StatusTags rows={rows}/></span>
          <span aria-hidden="true" className="chevron">›</span>
        </button></React.Fragment>;
      })}
      {!batches.length&&!afterArrival.length&&<p className="empty">当前没有需要展示的在途批次，可查看全部货件明细。</p>}
    </div></>}
  </>;
}
