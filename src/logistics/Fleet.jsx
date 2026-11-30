import React,{useLayoutEffect,useRef,useState} from 'react';
import {count,sum} from '../../shared/logistics/ledger.js';
import {transportView,beijingMinute} from '../../shared/logistics/transport.js';

const numbers=n=>n.toLocaleString('zh-CN');
function Vehicle({type}){
  return <svg className={'vehicleArt art-'+type} viewBox="0 0 78 44" aria-hidden="true">
    {type==='sea' && <><path d="M3 29h67l-10 9H15z" fill="#e1e8d6"/><path d="M11 36h52l-4 4H17z" fill="#d78450"/><path d="M10 18h10v11H9z" fill="#e7e8cf"/><path d="M11 20h7v3h-7z" fill="#528e92"/><path d="M13 12h3v6h-3z" fill="#e8b989"/>{[0,1,2,3].map((n)=><g key={n} transform={'translate('+(22+n*10)+' 20)'}><rect width="9" height="8" rx="1" fill={['#dd9365','#78b7a5','#eba95e','#83aabe'][n]}/><path d="M3 1v6m3-6v6" stroke="#23494a" opacity=".4"/></g>)}<path d="M32 13h9v6h-9zm10 0h9v6h-9z" fill="#e6b57a"/><path d="M6 42q5-2 10 0t10 0t10 0t10 0t10 0t10 0" fill="none" stroke="#7fbdb4"/></>}
    {type==='air' && <g transform="rotate(-14 39 22)"><path d="M6 28l8-4-6-11 5-1 12 11 16-2-12-16 7-1 20 16 11-1q8 0 9 3-1 3-11 4l-13 1-18 14-7-1 12-13-17 1-9 4-7-1z" fill="#e9efda"/><path d="M41 21l-12-16 7-1 20 16z" fill="#b7d9ca"/><path d="M9 13l5-1 6 6-6 2z" fill="#eea267"/><path d="M63 20l5-1 4 2-7 1z" fill="#34707a"/></g>}
    {type==='truck' && <><rect x="4" y="12" width="43" height="21" rx="2" fill="#e6a369"/><path d="M10 15v15m6-15v15m6-15v15m6-15v15m6-15v15m6-15v15" stroke="#aa7352"/><path d="M49 18h12l9 10v6H49z" fill="#a3d6c8"/><path d="M53 21h7l5 6H53z" fill="#36696e"/><path d="M6 32h62v4H6z" fill="#c1cfc0"/>{[16,39,60].map(x=><g key={x}><circle cx={x} cy="35" r="5" fill="#1a3439" stroke="#adbfaf"/><circle cx={x} cy="35" r="2" fill="#d9dfd2"/></g>)}</>}
    {type==='unknown' && <><rect x="16" y="13" width="45" height="24" rx="2" fill="#9fb9b1"/><path d="M23 17v17m8-17v17m8-17v17m8-17v17m8-17v17" stroke="#5e827a"/></>}
  </svg>;
}
function StageCard({icon,title,metric,unit,children}){
  const paths={
    customs:'M7 3h9l3 3v6M7 3v18h7M10 8h5M10 12h3m2 5 2 2 5-5',
    truck:'M2 5h12v11H2z M14 9h4l4 4v3h-8 M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4 M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
    warehouse:'M2 10l10-7 10 7v11H2z M6 21v-8h12v8m-12-5h12m-12 2.5h12'
  };
  return <section className={'stageCard '+icon}><header><svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[icon]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"/></svg><h3>{title}</h3><strong>{numbers(metric)} <small>{unit}</small></strong></header><div>{children}</div></section>;
}
const ticks=[0,0.25,0.5,0.75,1];
const markerWidth=78;
const rowHeight=62;

function sourceStatus(v) {
  const labels={IN_TRANSIT:'运输中',SHIPPED:'已发货'};
  return [...v.sourceStatuses].map(s=>labels[s]?labels[s]+' ('+s+')':s).join(' / ');
}
function dueLabel(v) {return v.mode==='truck'?'到仓待核实':'到港待核实';}
function VoyageTip({vehicle:v,anchor,unit}) {
  const card=useRef(null);
  useLayoutEffect(()=>{
    const el=card.current;
    el.showPopover();
    function place(){
      const a=anchor.getBoundingClientRect(),box=el.getBoundingClientRect();
      const left=Math.max(8,Math.min(a.left+(a.width-box.width)/2,window.innerWidth-box.width-8));
      el.style.left=left+'px';
      el.style.top=(a.top>=box.height+10?a.top-box.height-6:Math.min(a.bottom+6,window.innerHeight-box.height-8))+'px';
    }
    place();
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    return ()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);};
  },[anchor,v.key]);
  const departure=v.at?(v.forecast && v.forecast.startBasis!=='实际出发'?v.at.slice(0,10):v.at.replace('T',' ')):'待登记';
  const arrival=v.arrival==='待登记' && v.estimate?beijingMinute(v.estimate.end).replace('T',' '):v.arrival;
  return <div ref={card} popover="manual" className="voyageTip" id="cargo-voyage-tip" role="tooltip">
    <strong>{v.label} · {numbers(v.units)} {unit}</strong>
    <small>{v.ref||v.shipment} · {[...v.destinations].join(' / ')}</small>
    <dl><dt>{v.mode==='truck'?'派车':v.forecast?.startBasis||'出发'}</dt><dd>{departure}</dd>
      <dt>预计{v.mode==='truck'?'到仓':'到港'}</dt><dd>{arrival}</dd>
      {v.estimate&&<><dt>预计进度</dt><dd>{v.estimate.overdue?dueLabel(v):Math.floor(v.estimate.fraction*100)+'%'}</dd></>}
      {v.sourceStatuses.size>0&&<><dt>领星记录</dt><dd>{sourceStatus(v)}</dd></>}
    </dl>{v.estimate&&<small>估算依据 · {v.estimate.basis}</small>}
  </div>;
}
function FleetAxis({vehicles,onOpen,unit}) {
  const [hover,setHover]=useState(null);
  const hovered=vehicles.find(v=>v.key===hover?.key);
  const plot=useRef(null);
  const [width,setWidth]=useState(0);
  useLayoutEffect(()=>{
    const measure=()=>setWidth(plot.current.clientWidth);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(plot.current);
    return ()=>observer.disconnect();
  },[]);

  const ordered=vehicles.filter(v=>v.estimate && !v.estimate.overdue).sort((a,b)=>a.estimate.fraction-b.estimate.fraction);
  const missing=vehicles.filter(v=>!v.estimate);
  const due=vehicles.filter(v=>v.estimate?.overdue);
  const rowEnds=[];
  const points=ordered.map(vehicle=>{
    const x=vehicle.estimate.fraction*width;
    let row=rowEnds.findIndex(previous=>x-previous>=markerWidth+6);
    if(row<0) row=rowEnds.length;
    rowEnds[row]=x;
    return {vehicle,row};
  });
  const interactions=v=>({
    'aria-label':v.label+'，'+numbers(v.units)+' '+unit+'，'+(v.estimate?.overdue?dueLabel(v):v.estimate?Math.floor(v.estimate.fraction*100)+'%':'位置待估'),
    'aria-haspopup':'dialog',
    'aria-describedby':hovered?.key===v.key?'cargo-voyage-tip':undefined,
    onMouseEnter:e=>setHover({key:v.key,anchor:e.currentTarget}),
    onMouseLeave:()=>setHover(null),
    onFocus:e=>setHover({key:v.key,anchor:e.currentTarget}),
    onBlur:()=>setHover(null),
    onKeyDown:e=>{if(e.key==='Escape')setHover(null);},
    onClick:()=>{setHover(null);onOpen(v);}

  });

  return <div className="sharedAxis">
    {hovered&&<VoyageTip vehicle={hovered} anchor={hover.anchor} unit={unit}/>}
    {ordered.length>0&&<div className="fleetSubtotal">预计途中 <b>{ordered.length} 票 · {numbers(sum(ordered,'units'))} {unit}</b></div>}
    <div className="axisPlot" hidden={!ordered.length} ref={plot} style={{height:Math.max(1,rowEnds.length)*rowHeight+10}}>
      {ticks.map(tick=><span key={tick} className="axisTick" style={{left:tick*100+'%'}} aria-hidden="true"><small>{tick===0?'0 起点':tick===1?'1 预计抵达':tick.toFixed(2)}</small></span>)}
      {points.map(({vehicle:v,row})=><div key={v.key} className={'axisPoint mode-'+v.mode} style={{left:v.estimate.fraction*100+'%','--lift':(row*rowHeight+6)+'px','--marker-width':markerWidth+'px'}}>
        <i aria-hidden="true" className="axisLeader"/><button type="button" className="axisVehicle" {...interactions(v)}>
          <Vehicle type={v.mode}/><b>{v.label}</b><small>{numbers(v.units)} {unit}</small>
        </button>
      </div>)}
      {!points.length&&<span className="axisEmpty">暂无可定位载具</span>}
    </div>
    {due.length>0&&<div className="arrivalQueue"><div className="fleetSubtotal">{due.every(v=>v.mode==='truck')?'到仓待核实':due.every(v=>v.mode!=='truck')?'到港待核实':'抵达待核实'} <b>{due.length} 票 · {numbers(sum(due,'units'))} {unit}</b></div>
      <div className="dueList">{due.map(v=><button key={v.key} type="button" {...interactions(v)}><span><b>{v.label}</b> · {[...v.destinations].join(' / ')}</span><span>{numbers(v.units)} {unit}</span><span>预计{v.mode==='truck'?'到仓':'到港'} {beijingMinute(v.estimate.end).slice(0,10)}</span><small>{v.sourceStatuses.size?'领星 · '+sourceStatus(v):'台账 · '+(v.mode==='truck'?'送仓中':'运输中')}</small></button>)}</div>
    </div>}
    {missing.length>0&&<div className="unknownPositions"><span>位置待估</span>{missing.map(v=><button type="button" key={v.key} {...interactions(v)}>{v.label} · {numbers(v.units)} {unit}</button>)}</div>}
  </div>;
}

export function Fleet({items,totals,unit,now,onOpenVehicle}){
  const {vehicles,units,total}=transportView(items,now);
  const active=items.filter(r=>r.left>0), delivery=active.filter(r=>r.stage==='dispatch');
  return <div className="journey">
    <section className="longHaul"><header><div><span>干线运输中</span><strong>{numbers(total)} <small>{unit}</small></strong></div>
      <div className="modeCounts"><span>海运{vehicles.some(v=>v.forecast?.assumedMode)?'（含预估）':''} <b>{numbers(units.sea)}</b></span><span>空运 <b>{numbers(units.air)}</b></span>{units.unknown>0&&<span>方式待确认 <b>{numbers(units.unknown)}</b></span>}</div></header>
      <div className="fleetTitle"><b>航程与货件状态</b><small>悬停看时效，点击看关联批次</small></div>
      {vehicles.length>0?<FleetAxis vehicles={vehicles} onOpen={onOpenVehicle} unit={unit}/>:<p className="noFleet">{total?'运输方式和载具尚未登记。':'当前没有干线运输或送仓中的载具。'}</p>}
    </section>
    <aside className="shortStages stageDeck">
      <StageCard icon="customs" title="口岸清关" unit={unit} metric={totals.awaitingClearance+totals.clearance+totals.cleared}>
        <p>等待清关 <b>{numbers(totals.awaitingClearance)} {unit}</b></p><p>清关中 <b>{numbers(totals.clearance)} {unit}</b></p><p>已放行待派车 <b>{numbers(totals.cleared)} {unit}</b></p>
      </StageCard>
      <StageCard icon="truck" title="送仓中" unit={unit} metric={totals.dispatch}><p>已明确送仓点 <b>{count(delivery.filter(r=>r.warehouseKind!=='region'),'warehouse')} 个</b></p></StageCard>
      <StageCard icon="warehouse" title="累计入仓" unit={unit} metric={sum(items,'received')}><p>待上架 <b>{numbers(totals.received)} {unit}</b></p><p>已上架 <b>{numbers(totals.listed)} {unit}</b></p>{totals.unverified>0&&<p>上架待确认 <b>{numbers(totals.unverified)} {unit}</b></p>}<p>在途已明确目的仓 <b>{count(active.filter(r=>r.warehouseKind!=='region'),'warehouse')} 个</b></p></StageCard>
    </aside>
  </div>;
}
