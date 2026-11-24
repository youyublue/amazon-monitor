import React,{useState,useRef,useEffect} from 'react';
import {BatchForm,Modal,WarehouseForm} from './Forms.jsx';
import {count,enrich,groups,sum,validate} from '../../shared/logistics/ledger.js';
import './cargo.css';
import {modelCatalog,validateInventory} from '../../shared/logistics/inventory.js';
import {beijingMinute,vehicleIdentity,transportView,recordPortArrival,revisePortEta} from '../../shared/logistics/transport.js';
import {withRegions,regionLabel,warehouseKinds} from '../../shared/logistics/warehouses.js';
import {ModelView,StatusTags,arrivalWindow,fmt} from './ModelView.jsx';

const shipmentScopes = {
  pending:{label:'待发货',heading:'待发货机型',unit:'件待发'},
  left:{label:'在途',heading:'在途机型',unit:'件在途'},
  dock:{label:'已送仓待接收',heading:'待接收机型',unit:'件待收'}
};
const relative = days => days<0?'已超期 '+(-days)+' 天':days===0?'预计今天到仓':'还需 '+days+' 天';
function Details({detail,rows,edit,close,back}) {
  const items=rows.filter(r=>(!detail.model || r.model===detail.model) && (!detail.batch || r.batch===detail.batch));
  const open=items.filter(r=>r.left>0);
  const batches=groups(items,'batch').sort((a,b)=>b[1][0].date.localeCompare(a[1][0].date));
  const title=(detail.model||items[0]?.name||'批次')+(detail.batch?' · 分仓明细':' · 全部货件');
  return <Modal title={title} onClose={close} wide>
    {back&&<div className="voyageDetailNav"><button type="button" onClick={back}>返回航程</button><small>本趟运输的货件已标记</small></div>}
    <div className="detailTotal"><span>总在途<strong>{fmt(sum(open,'left'))} <small>台</small></strong></span><span>{count(open,'batch')} 个在途批次<br/>{count(open,'shipment')} 个在途货件</span></div>
    {batches.map(([id,lines])=>{const pending=lines.filter(r=>r.left>0);return <section className="detailBatch" key={id}>
      <div className="detailBatchHead"><div><b>{lines[0].date} {lines[0].lx?'建单':'发出'}</b><small>{lines[0].name} · {lines[0].lx?'申报':'发货'} {sum(lines,'qty')} 台 · 在途 {sum(lines,'left')} 台</small></div>{edit&&<button onClick={()=>edit(id)}>更新进度</button>}</div>
      {pending.length>0&&<p className="hint">{pending.every(r=>r.lx?.windowStart)?'计划送达窗口':'预计到仓'} {arrivalWindow(pending)}</p>}
      <div className="tableScroll"><table><thead><tr>{['货件 / 机型','目的仓','申报 / 发货','已收','在途','预计到仓','货件进度'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{lines.map(r=><tr key={JSON.stringify([r.shipment,r.model])} className={detail.shipments?.includes(r.shipment)?'voyageLinkedRow':undefined}><td><b>{r.shipment}</b>{detail.shipments?.includes(r.shipment)&&<span className="tag">本趟运输</span>}<small>{r.model}</small>{r.lx&&<small>{r.lx.shop} · {r.lx.status}<br/>标记发货 {r.lx.shipped||'未返回'}{r.seaForecast?.assumedMode&&<><br/>运输方式：海运（估）</>}{r.seaForecast?.startBasis==='货件建单日代估'&&<><br/>按建单日 {r.seaForecast.at?.slice(0,10)} 代估发货</>}<br/>跟踪号 {r.lx.trackingCount==null?'数量未返回':r.lx.trackingCount+' 个'}</small>}</td><td>{regionLabel(r.region)} · {r.warehouseKind==='region'?'具体仓待定':r.warehouseName}<small>{r.warehouseKind==='region'?'按区域时效估算':(warehouseKinds[r.warehouseKind]+' · '+r.address)}</small></td><td>{r.qty}</td><td>{r.received}</td><td><b>{r.left}</b></td><td>{r.lx?.windowStart?[r.eta,r.etaEnd].join(' 至 '):r.left?r.eta||(r.etaConflict?'到仓时效待校准':'待确认'):'—'}<small className={r.left&&r.remaining<0?'late':''}>{r.lx?.windowStart?'领星 STA 计划送达窗口':r.left&&r.remaining!=null?relative(r.remaining)+' · '+r.days+' 天时效':''}</small></td><td><StatusTags rows={[r]}/>{r.arrivedAt&&<small>实际到港 {r.arrivedAt.replace('T',' ')}</small>}</td></tr>)}</tbody></table></div>
    </section>;})}
  </Modal>;
}
function VoyageDialog({book,vehicle,rows,now,asOf,saving,save,close,onBatch,canEdit}) {
  const truck=vehicle.mode==='truck';
  const affected=rows.filter(row=>row.left>0 && row.stage===(truck?'dispatch':'sailing') && vehicleIdentity(row,truck)===vehicle.key);
  const voyage=transportView(affected,now).vehicles[0]||vehicle;
  const future=voyage.estimate&&!voyage.estimate.overdue?beijingMinute(voyage.estimate.end):'';
  const [revise,setRevise]=useState(true);
  const [eta,setEta]=useState(future),[actual,setActual]=useState(asOf),[error,setError]=useState('');
  const batches=groups(affected,'batch').sort((a,b)=>b[1][0].date.localeCompare(a[1][0].date));
  const editable=canEdit&&!truck&&affected.length>0;
  const time=revise?eta:actual;
  async function submit(e) {
    e.preventDefault();
    try{await save((revise?revisePortEta:recordPortArrival)(book,vehicle.key,time,asOf));close();}catch(err){setError(err.message);}
  }
  return <Modal title={vehicle.label+' · '+(editable?'航程与货件':'运输明细')} onClose={close}>
    <p><b>{[...voyage.destinations].join(' / ')}</b> · {vehicle.ref||vehicle.shipment}</p>
    <p className="hint">预计{truck?'到仓':'到港'} {voyage.arrival} · {batches.length} 个批次、{count(affected,'shipment')} 个货件、{fmt(sum(affected,'left'))} 台在途</p>
    <section className="voyageBatches" aria-label="关联批次与货件">
      <h3>关联批次与货件</h3>
      {batches.map(([id,lines])=>{
        const shipments=groups(lines,'shipment');
        return <div className="voyageBatch" key={id}>
          <div className="detailBatchHead"><div><b>{lines[0].name}</b><small>{lines[0].date} · {fmt(sum(lines,'left'))} 台在途</small></div>
            <button type="button" aria-label={'查看分仓明细 · '+lines[0].name} disabled={saving} onClick={()=>onBatch(id,shipments.map(([shipment])=>shipment))}>查看分仓明细</button></div>
          <ul>{shipments.map(([shipment,items])=><li key={shipment}>{shipment} · {items[0].warehouseName}</li>)}</ul>
        </div>;
      })}
    </section>
    {editable&&<form onSubmit={submit}>
      <div className="regionTabs" aria-label="编辑项目">{[[true,'修改预计到港'],[false,'确认实际到港']].map(([value,label])=><button key={label} type="button" aria-pressed={revise===value} onClick={()=>{setRevise(value);setError('');}}>{label}</button>)}</div>
      <p className="hint">{revise?'保存后更新上述货件的预计到港时间。':'登记后，上述货件一起进入「等待清关」。'}</p>
      <label>{revise?'预计到港时间':'实际到港时间'}（北京时间）<input type="datetime-local" required max={revise?undefined:asOf} min={revise?asOf:undefined} value={time} onChange={e=>(revise?setEta:setActual)(e.target.value)}/></label>
      {error&&<p role="alert">{error}</p>}<footer><button type="button" onClick={close}>取消</button><button className="primary" disabled={saving}>{revise?'保存预计时间':'确认到港'}</button></footer>
    </form>}
  </Modal>;
}
export function LogisticsDashboard({initial,canEdit,canExport,persist}) {
  const [book,setBook]=useState(()=>withRegions(initial.book));
  const version=useRef(initial.revision);
  const inFlight=useRef(false);
  const [saving,setSaving]=useState(false);
  const [dialog,setDialog]=useState(null),[term,setTerm]=useState(''),[selected,setSelected]=useState('');
  const [scope,setScope]=useState('left'),[expanded,setExpanded]=useState(false);
  const [now,setNow]=useState(Date.now);
  const asOf=beijingMinute(now),clock=asOf.slice(0,10);
  const [message,setMessage]=useState(''),[menu,setMenu]=useState(false);
  const [restore,setRestore]=useState(null),[restoreError,setRestoreError]=useState(''),fileInput=useRef(null);

  useEffect(()=>{
    const tick=()=>setNow(Date.now());
    const id=setInterval(tick,60000);
    document.addEventListener('visibilitychange',tick);
    return ()=>{clearInterval(id);document.removeEventListener('visibilitychange',tick);};
  },[]);

  async function save(next) {
    if (!canEdit) throw Error('当前账号只能查看物流台账。');
    if (inFlight.current) throw Error('正在保存，请稍候。');
    validate(next,beijingMinute(Date.now()).slice(0,10));
    inFlight.current=true;
    setSaving(true);
    try {
      const saved=await persist(version.current,next);
      version.current=saved.revision;
      setBook(withRegions(saved.book));
      setMessage('已保存到星图。');
    } finally {
      inFlight.current=false;
      setSaving(false);
    }
  }

  function backup() {
    const url=URL.createObjectURL(new Blob([JSON.stringify({format:'fba-transit-v1',book},null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='物流台账-'+clock+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),5000);
    setMenu(false);
  }

  async function readBackup(e) {
    const file=e.target.files[0];
    e.target.value='';
    if (!file) return;
    try {
      if (file.size > 2*1024*1024) throw Error('文件超过 2 MB。');
      const value=JSON.parse(await file.text());
      if (value?.format==='fba-stock-v1') {
        validateInventory(value.inventory);
        await save({...book,inventory:value.inventory});
        switchScope('inactive');
        setTerm('');
        return;
      }
      if (value?.format!=='fba-transit-v1') throw Error('文件格式不匹配。');
      validate(value.book,clock);
      setRestoreError('');
      setRestore(withRegions(value.book));
    } catch(err) {setMessage('导入失败。'+err.message);}
  }

  async function restoreBackup() {
    setRestoreError('');
    try {
      await save(restore);
      setRestore(null);
      setTerm('');
      switchScope('left');
    } catch(err) {setRestoreError(err.message);}
  }

  const rows=enrich(book,clock);
  const inventoryScope=scope==='inactive';
  const quantityKey=scope==='all'||inventoryScope?'left':scope;
  const metric=shipmentScopes[quantityKey];
  const query=term.trim().toLowerCase();
  const models=modelCatalog(rows,book.inventory?.rows).map(m=>({...m,qty:sum(m.lines,quantityKey)}))
    .filter(m=>(inventoryScope?m.qty===0:scope==='all'||m.qty>0)&&
      (m.name.toLowerCase().includes(query)||m.stock.some(r=>r.msku.toLowerCase().includes(query))))
    .sort((a,b)=>inventoryScope?b.available-a.available||a.name.localeCompare(b.name):b.qty-a.qty||b.available-a.available||a.name.localeCompare(b.name));
  const visible=expanded?models:models.slice(0,4);
  const focused=visible.find(m=>m.name===selected)||visible[0];
  function switchScope(next){
    setScope(next);setExpanded(false);setSelected('');
  }
  const close=()=>{ if(!inFlight.current) setDialog(null); };
  const setBatch=id=>setDialog({kind:'edit',id});
  return <article className="cargo">
    {(canEdit||canExport)&&<div className="toolbar"><div className="actions">
      {canEdit&&<><button type="button" disabled={saving} onClick={()=>setDialog({kind:'warehouse'})}>仓库与时效</button>
        <button type="button" className="primary" disabled={saving} onClick={()=>setDialog({kind:'edit'})}>＋ 录入批次</button></>}
      <div className="menuWrap">
        <button type="button" aria-expanded={menu} onClick={()=>setMenu(!menu)}>台账备份</button>
        {menu&&<div className="menu">
          {canExport&&<button type="button" onClick={backup}>导出当前台账</button>}
          {canEdit&&<button type="button" disabled={saving} onClick={()=>{setMenu(false);fileInput.current.click();}}>导入 JSON 台账或库存</button>}
        </div>}
      </div>
    </div></div>}
    <input ref={fileInput} type="file" accept=".json" hidden onChange={readBackup}/>
    {message&&<div className="notice" role="status">{message}<button aria-label="关闭提示" onClick={()=>setMessage('')}>×</button></div>}
    <section className="stateSection" aria-label="按货件状态筛选机型">
      <header className="snapshotTitle"><h2>货件总览</h2><small>{book.lingxing?'领星 FBA · 美国站 · '+book.lingxing.date:'手动台账'}</small></header>
      <div className="stateStrip">{Object.entries(shipmentScopes).map(([key,{label}])=>
        <button key={key} aria-pressed={scope===key} onClick={()=>switchScope(key)}>
          <span>{label}</span><strong>{fmt(sum(rows,key))} <small>件</small></strong><em>{count(rows.filter(row=>row[key]>0),'shipment')} 票</em>
        </button>)}</div>
      <div className="sourceLine"><span>共 {count(rows,'shipment')} 个货件</span>
        {book.lingxing&&<details><summary>统计口径</summary><p>{book.lingxing.stores?.length||'已授权'} 个美国站店铺。包含全部进行中货件和 {book.lingxing.windowStart} 至 {book.lingxing.windowEnd} 创建{book.lingxing.closedWindowStart?'或关闭':''}的货件，按货件编号去重。批次按入库计划归组，SKU 优先用本地 SKU，缺失时用 MSKU。</p><p>运输量按亚马逊 SHIPPED / IN_TRANSIT 状态的申报量减已接收量估算。已送达、接收中和关闭货件分别显示。优先展示 STA 计划送达窗口，缺失时按发货日加仓库时效估算。到港、清关和上架以实际登记为准。</p></details>}</div>
    </section>
    <section className="statePicker" aria-label="选择机型">
      <div className="quickHead"><h2>{inventoryScope?'零在途库存':scope==='all'?'全部机型':metric.heading} <small>{models.length}</small></h2>
        <div><input type="search" aria-label="搜索机型" placeholder="搜索机型或 SKU" value={term} onChange={e=>{setTerm(e.target.value);setExpanded(false);}}/>
          <button aria-pressed={inventoryScope} onClick={()=>switchScope('inactive')}>零在途库存</button>
          <button aria-pressed={scope==='all'} onClick={()=>switchScope('all')}>全部机型</button></div>
      </div>
      <div className="quickModels">{visible.map(m=><button className="rankButton" key={m.name} aria-pressed={focused?.name===m.name} onClick={()=>setSelected(m.name)}>
        <strong>{m.name}</strong><span>{inventoryScope||(!m.qty&&scope==='all')?(m.stock.length?'可售 '+fmt(m.available)+' 件':'库存待同步'):fmt(m.qty)+' '+metric.unit}</span></button>)}
        {models.length>4&&<button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'展开其余 '+(models.length-4)+' 个'}</button>}
      </div>
    </section>
    {focused?<ModelView name={focused.name} items={focused.lines} stock={focused.stock} stockDate={book.inventory?.date} day={clock} now={now} onOpenVehicle={vehicle=>setDialog({kind:'voyage',vehicle})}
      onBatch={id=>setDialog({kind:'detail',model:focused.name,batch:id})}
      onAll={()=>setDialog({kind:'detail',model:focused.name})}/>:<p className="empty">{!rows.length&&!book.inventory?'暂无物流台账。':query?'当前范围内没有匹配的机型。':'此状态下暂无货件或库存。'}</p>}
    <p className="footnote">预计日期优先取计划送达窗口，其次按发货日及仓库时效估算。待发货、已送仓待接收及取消货件单列，收货后单独跟踪上架。</p>
    {dialog?.kind==='warehouse'&&<WarehouseForm book={book} saving={saving} save={save} close={close}/>}
    {dialog?.kind==='voyage'&&<VoyageDialog book={book} vehicle={dialog.vehicle} rows={rows} now={now} asOf={asOf} saving={saving} save={save} close={close} canEdit={canEdit}
      onBatch={(batch,shipments)=>setDialog({kind:'detail',batch,shipments,vehicle:dialog.vehicle})}/>}
    {dialog?.kind==='edit'&&<BatchForm book={book} day={clock} asOf={asOf} batch={book.batches.find(b=>b.id===dialog.id)} save={save} close={close}/>}
    {dialog?.kind==='detail'&&<Details detail={dialog} rows={rows} edit={canEdit ? setBatch : undefined} close={close}
      back={dialog.vehicle?()=>setDialog({kind:'voyage',vehicle:dialog.vehicle}):undefined}/>}
    {restore&&<Modal title="恢复台账备份" onClose={()=>{if(!inFlight.current)setRestore(null);}}>
      <p>备份包含 {restore.batches.length} 个批次和 {restore.warehouses.filter(w=>w.kind!=='region').length} 个具体仓库。恢复后将替换星图里的物流台账。</p>
      {restoreError&&<p role="alert">{restoreError}</p>}
      <footer><button type="button" disabled={saving} onClick={()=>setRestore(null)}>取消</button><button type="button" className="primary" disabled={saving} onClick={restoreBackup}>{saving?'保存中…':'恢复备份'}</button></footer>
    </Modal>}
  </article>;
}
