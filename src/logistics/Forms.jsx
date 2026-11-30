import React,{useState,useRef,useEffect} from 'react';
import {modes,routeFields} from '../../shared/logistics/transport.js';
import {regionLabel,warehouseName,warehouseKinds,seaLane} from '../../shared/logistics/warehouses.js';
import {warehousePolicy} from '../../shared/logistics/markets.ts';
import {transitStages} from '../../shared/logistics/ledger.js';
function newId() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('');
}

export function Modal({title,onClose,children,wide=false}) {
  const ref=useRef(null);
  useEffect(()=>{const el=ref.current;el.showModal();return ()=>el.close();},[]);
  return <dialog ref={ref} className={'cargo modal '+(wide?'wide':'')} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===ref.current){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}} aria-label={title}>
    <header className="modalHead"><h2>{title}</h2><button className="close" aria-label="关闭" onClick={onClose}>×</button></header>{children}</dialog>;
}
function DestinationPicker({warehouses,market,value,onChange}) {
  const {regions}=warehousePolicy(market);
  const current=warehouses.find(w=>w.code===value);
  const region=current?.region||Object.keys(regions)[0];
  const local=warehouses.filter(w=>w.region===region);
  const choices=warehouses.some(w=>w.region==='unknown')?{...regions,unknown:'待归区'}:regions;
  return <div className="destinationPicker">
    <label>目的区域<select value={region} onChange={e=>{
      const next=warehouses.filter(w=>w.region===e.target.value);
      onChange((next.find(w=>w.kind==='region')||next[0]).code);
    }}>{Object.entries(choices).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
    <label>具体目的仓<select value={value} onChange={e=>onChange(e.target.value)}>
      {local.filter(w=>w.kind==='region').map(w=><option key={w.code} value={w.code}>仅记区域</option>)}
      {Object.entries(warehouseKinds).map(([kind,title])=>local.some(w=>w.kind===kind)&&<optgroup label={title} key={kind}>
        {local.filter(w=>w.kind===kind).map(w=><option key={w.code} value={w.code}>{warehouseName(w)}</option>)}
      </optgroup>)}
    </select></label>
  </div>;
}

export function WarehouseForm({book,saving,save,close}) {
  const policy=warehousePolicy(book.market);
  const {regions}=policy;
  const requireDays=policy.days!=null;
  const [rows,setRows]=useState(()=>book.warehouses.map(w=>({...w})));
  const [region,setRegion]=useState(()=>Object.keys(regions)[0]),[error,setError]=useState('');
  const choices=rows.some(w=>w.region==='unknown')?{...regions,unknown:'待归区'}:regions;
  const local=rows.filter(w=>w.region===region);
  const preset=local.find(w=>w.kind==='region');
  function update(code,key,value){setRows(current=>current.map(w=>w.code===code?{...w,[key]:value}:w));}
  function updateRegionTime(key,value){
    setRows(current=>current.map(w=>w.region===region?{...w,[key]:value}:w));
  }
  function add(kind){
    setRows([...rows,{code:newId(),name:'',address:'',days:preset.days,kind,region}]);
  }
  async function submit(e){
    e.preventDefault();
    const warehouses=rows.map(w=>({...w,...(w.name!=null?{name:w.name.trim()}:{}),address:w.address.trim(),days:w.days==null||w.days===''?null:Number(w.days),seaDays:w.seaDays==null||w.seaDays===''?undefined:Number(w.seaDays)}));
    const invalid=warehouses.find(w=>w.name==='' || !w.address || (w.days==null?requireDays:!Number.isInteger(w.days)||w.days<1||w.days>999));
    if(invalid){setRegion(invalid.region);setError('请检查本区的仓名、地址和运输天数。');return;}
    try{await save({...book,warehouses});close();}catch(err){setError(err.message);}
  }
  function portField(w,onChange){
    const parent=w.kind==='region'?null:preset;
    const inherited=seaLane({...w,seaDays:undefined},parent,book.lingxing?.seaDays??policy.seaDays);
    return <label>海运到港（天）<input type="number" min="1" max="365" step="1" value={w.seaDays??''} placeholder={inherited.days==null?inherited.source:inherited.days+' · '+inherited.source} onChange={e=>onChange(e.target.value)}/></label>;
  }
  return <Modal title="仓库与时效" onClose={close} wide><form onSubmit={submit}>
    <div className="regionTabs">{Object.entries(choices).map(([key,label])=><button type="button" key={key} aria-pressed={key===region} onClick={()=>setRegion(key)}>{label}</button>)}</div>
    {preset&&<div className="regionalDefault">
      <label>{regionLabel(region)}发货至到仓（天）<input type="number" min="1" max="999" required={requireDays} value={preset.days??''} placeholder="待配置" onChange={e=>updateRegionTime('days',e.target.value)}/></label>
      {portField(preset,value=>updateRegionTime('seaDays',value))}
      <p className="hint">修改顶部任一项会同步到本区所有仓库，之后可以单独调整。留空时沿用已有的分区时效。</p>
    </div>}
    {local.filter(w=>w.kind!=='region').map(w=><div className="warehouseConfig" key={w.code}>
      <label>类型<select value={w.kind} onChange={e=>update(w.code,'kind',e.target.value)}>{Object.entries(warehouseKinds).filter(([key])=>key!=='unknown'||w.kind==='unknown').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>{w.kind==='thirdParty'?'第三方仓名称':'仓库名称 / 代码'}<input required value={w.name??w.code} onChange={e=>update(w.code,'name',e.target.value)}/></label>
      <label>地址<input required value={w.address} onChange={e=>update(w.code,'address',e.target.value)} placeholder="填写地址或城市"/></label>
      {portField(w,value=>update(w.code,'seaDays',value))}<label>发货至到仓（天）<input type="number" min="1" max="999" required={requireDays} value={w.days??''} placeholder={preset?.days||'待配置'} onChange={e=>update(w.code,'days',e.target.value)}/></label>
      <label>分区<select value={w.region} onChange={e=>update(w.code,'region',e.target.value)}>{Object.entries(w.region==='unknown'?choices:regions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    </div>)}
    {preset&&<div className="warehouseActions"><button type="button" className="link" onClick={()=>add('thirdParty')}>＋ 自定义第三方仓</button><button type="button" onClick={()=>add('amazon')}>＋ 添加亚马逊仓</button></div>}
    {error&&<p role="alert">{error}</p>}<footer><button type="button" onClick={close}>取消</button><button className="primary" disabled={saving}>保存仓库设置</button></footer>
  </form></Modal>;
}
export function BatchForm({book,batch,day,asOf,saving,save,close}) {
  const defaultRegion=Object.keys(warehousePolicy(book.market).regions)[0];
  const blank=()=>({shipment:'',warehouse:book.warehouses.find(w=>w.kind==='region'&&w.region===defaultRegion).code,model:'',qty:'',received:0,listed:0,stage:'sailing'});
  const [draft,setDraft]=useState(()=>batch?{...batch,lines:batch.lines.map(l=>({...l}))}:{id:newId(),name:'',date:day,lines:[blank()]});
  const [error,setError]=useState('');
  function line(index,key,value) {
    const shipment=draft.lines[index].shipment.trim();
    setDraft({...draft,lines:draft.lines.map((item,i)=>{
      if ((i===index || (shipment && item.shipment.trim()===shipment)) && ['stage','warehouse',...routeFields].includes(key)) {
        const arrived=key==='arrivedAt' && value && ['sailing','unknown'].includes(item.stage??'unknown');
        return {...item,[key]:value,...(arrived?{stage:'awaitingClearance'}:{})};
      }
      if (i!==index) return item;
      if (key==='shipment') {
        const same=draft.lines.find((other,n)=>n!==i && other.shipment.trim()===value.trim() && value.trim());
        if (same) return {...item,shipment:value,stage:same.stage,warehouse:same.warehouse,...Object.fromEntries(routeFields.map(k=>[k,same[k]]))};
      }
      return {...item,[key]:value};
    })});
  }
  async function submit(e){
    e.preventDefault();
    const b={...draft,name:draft.name.trim(),lines:draft.lines.map(l=>({...l,shipment:l.shipment.trim(),model:l.model.trim(),qty:Number(l.qty),received:Number(l.received),listed:l.listed==null||l.listed===''?null:Number(l.listed)}))};
    try{if(b.lines.some(l=>l.arrivedAt&&l.arrivedAt>asOf))throw Error('实际到港时间不能晚于当前时间。');await save({...book,batches:batch?book.batches.map(old=>old.id===batch.id?b:old):[...book.batches,b]});close();}catch(err){setError(err.message);}
  }
  return <Modal title={batch?'更新货件进度':'录入发货批次'} onClose={close} wide><form onSubmit={submit}>
    <div className="batchMeta"><label>批次名称<input autoFocus required value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} placeholder="例如 11 月第二批海运"/></label><label>{batch?.lxPlan?'计划内最早建单日':'发货日期'}<input required type="date" max={day} value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label></div>
    <p className="hint">同一货件的机型共用运输状态，收货和上架台数按机型分别累计。</p>
    <datalist id="known-models">{[...new Set(book.batches.flatMap(b=>b.lines.map(l=>l.model)))].map(m=><option key={m} value={m}/>)}</datalist>
    {draft.lines.map((l,i)=><section className="shipmentEdit" key={i}><div className="lineEditor">
      <label>货件号<input required value={l.shipment} onChange={e=>line(i,'shipment',e.target.value)} placeholder="FBA…"/></label>
      <DestinationPicker warehouses={book.warehouses} market={book.market} value={l.warehouse} onChange={value=>line(i,'warehouse',value)}/>
      <label>机型<input required list="known-models" value={l.model} onChange={e=>line(i,'model',e.target.value)} placeholder="X1000"/></label>
      <label>运输状态<select value={l.stage ?? 'unknown'} onChange={e=>line(i,'stage',e.target.value)}>{Object.entries(transitStages).map(([key,name])=><option value={key} key={key}>{name}</option>)}</select></label>
      <label>{l.lx?'领星申报量':'发货台数'}<input required type="number" min={l.lx?.declared===0&&l.lx?.received>0?0:1} value={l.qty} onChange={e=>line(i,'qty',e.target.value)}/></label>
      <label>累计已收<input required type="number" min="0" max={Math.max(Number(l.qty),l.lx?.received||0)} value={l.received} onChange={e=>line(i,'received',e.target.value)}/></label>
      <label>累计上架<input type="number" min="0" max={l.received} value={l.listed ?? ''} placeholder="待确认" onChange={e=>line(i,'listed',e.target.value)}/></label>
      <button type="button" aria-label={'移除第 '+(i+1)+' 行'} disabled={draft.lines.length===1} onClick={()=>setDraft({...draft,lines:draft.lines.filter((_,n)=>n!==i)})}>×</button></div>
      <details className="transportEdit"><summary>载具与时间 · {modes[l.mode]||(l.lx?'海运（估）':'方式待登记')}</summary>
        <p className="hint">统一使用北京时间。同一趟载具的货件填写相同标记和出发时间，可合并显示。</p>
        <div className="transportFields"><label>运输方式<select value={l.mode||''} onChange={e=>line(i,'mode',e.target.value)}><option value="">{l.lx?'默认海运（估）':'待确认'}</option>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label>船或飞机标记<input placeholder="可选，如海运 A" value={l.trip||''} onChange={e=>line(i,'trip',e.target.value)}/></label>
          {[['departAt','实际出发'],['portEta','预计到港'],['arrivedAt','实际到港'],['truckAt','实际派车']].map(([key,label])=><label key={key}>{label}<input type="datetime-local" max={key==='arrivedAt'?asOf:undefined} value={l[key]||''} onChange={e=>line(i,key,e.target.value)}/></label>)}
          {[['distanceKm','干线路程（km）'],['speedKmh','干线平均速度（km/h）'],['roadKm','送仓路程（km）'],['roadKmh','送仓平均速度（km/h）']].map(([key,label])=><label key={key}>{label}<input type="number" min="0.01" step="any" value={l[key]??''} placeholder="选填" onChange={e=>line(i,key,e.target.value)}/></label>)}
          <label>送仓车标记<input placeholder="可选" value={l.truckTrip||''} onChange={e=>line(i,'truckTrip',e.target.value)}/></label>
        </div></details></section>)}
    <button type="button" className="link" onClick={()=>setDraft({...draft,lines:[...draft.lines,blank()]})}>＋ 添加货件行</button>
    {error&&<p role="alert">{error}</p>}<footer><button type="button" onClick={close}>取消</button><button className="primary" disabled={saving}>保存批次</button></footer></form></Modal>;
}
