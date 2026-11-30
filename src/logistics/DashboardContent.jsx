import React,{useState,useRef,useEffect,useMemo} from 'react';
import {BatchForm,Modal,WarehouseForm} from './Forms.jsx';
import {count,enrich,groups,sum,validate} from '../../shared/logistics/ledger.js';
import './cargo.css';
import {marketConfig} from '../../shared/markets.ts';
import {modelCatalog,validateInventory} from '../../shared/logistics/inventory.js';
import {beijingMinute,vehicleIdentity,transportView,recordPortArrival,revisePortEta} from '../../shared/logistics/transport.js';
import {withRegions,regionLabel,warehouseKinds} from '../../shared/logistics/warehouses.js';
import {ModelView,StatusTags,arrivalWindow,fmt} from './ModelView.jsx';

const catalogTabs = [['machine','在售主机'], ['accessory','配件'], ['history','历史与待归类']];
const catalogScope = ({ kind, active }) => kind==='accessory'?'accessory':kind==='machine'&&active?'machine':'history';
const relative = days => days<0?'已超期 '+(-days)+' 天':days===0?'预计今天到仓':'还需 '+days+' 天';
function Details({detail,rows,edit,close,back}) {
  const items=rows.filter(r=>!detail.batch || r.batch===detail.batch);
  const unit=detail.unit||'件';
  const open=items.filter(r=>r.left>0);
  const batches=groups(items,'batch').sort((a,b)=>b[1][0].date.localeCompare(a[1][0].date));
  const title=(detail.model||items[0]?.name||'批次')+(detail.batch?' · 分仓明细':' · 全部货件');
  return <Modal title={title} onClose={close} wide>
    {back&&<div className="voyageDetailNav"><button type="button" onClick={back}>返回航程</button><small>本趟运输的货件已标记</small></div>}
    <div className="detailTotal"><span>总在途<strong>{fmt(sum(open,'left'))} <small>{unit}</small></strong></span><span>{count(open,'batch')} 个在途批次<br/>{count(open,'shipment')} 个在途货件</span></div>
    {batches.map(([id,lines])=>{const pending=lines.filter(r=>r.left>0);return <section className="detailBatch" key={id}>
      <div className="detailBatchHead"><div><b>{lines[0].date} {lines[0].lx?'建单':'发出'}</b><small>{lines[0].name} · {lines[0].lx?'申报':'发货'} {sum(lines,'qty')} {unit} · 在途 {sum(lines,'left')} {unit}</small></div>{edit&&<button onClick={()=>edit(id)}>更新进度</button>}</div>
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
    <p className="hint">预计{truck?'到仓':'到港'} {voyage.arrival} · {batches.length} 个批次、{count(affected,'shipment')} 个货件、{fmt(sum(affected,'left'))} 件在途</p>
    <section className="voyageBatches" aria-label="关联批次与货件">
      <h3>关联批次与货件</h3>
      {batches.map(([id,lines])=>{
        const shipments=groups(lines,'shipment');
        return <div className="voyageBatch" key={id}>
          <div className="detailBatchHead"><div><b>{lines[0].name}</b><small>{lines[0].date} · {fmt(sum(lines,'left'))} 件在途</small></div>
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

function ModelSettings({model,override,save,saving,close}) {
  const [kind,setKind]=useState(override?.kind||'');
  const [active,setActive]=useState(override?.active==null?'':String(override.active));
  const [error,setError]=useState('');
  const machine=(kind||model.detectedKind)==='machine';
  async function submit(event) {
    event.preventDefault();
    const next={};
    if (kind) next.kind=kind;
    if (machine && active) next.active=active==='true';
    try { await save(next); close(); }
    catch (err) { setError(err.message); }
  }
  return <Modal title={model.name+' · 维护机型'} onClose={close}>
    <form onSubmit={submit}>
      <div className="modelSettings">
        <label>商品分类<select value={kind} onChange={event=>setKind(event.target.value)}>
          <option value="">自动识别</option><option value="machine">主机</option><option value="accessory">配件</option>
        </select></label>
        {machine&&<label>在售清单<select value={active} onChange={event=>setActive(event.target.value)}>
          <option value="">按近 180 天销量</option><option value="true">纳入在售</option><option value="false">移出在售</option>
        </select></label>}
      </div>
      {error&&<p role="alert">{error}</p>}
      <footer><button type="button" onClick={close}>取消</button><button type="submit" className="primary" disabled={saving}>保存</button></footer>
    </form>
  </Modal>;
}

export function LogisticsDashboard({market,initial,canEdit,canExport,persist}) {
  const [book,setBook]=useState(()=>withRegions(initial.book,market));
  const marketLabel=marketConfig[market].label;
  const version=useRef(initial.revision);
  const inFlight=useRef(false);
  const [saving,setSaving]=useState(false);
  const [dialog,setDialog]=useState(null),[term,setTerm]=useState(''),[selected,setSelected]=useState('');
  const [scope,setScope]=useState('machine');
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
    validate(next,beijingMinute(Date.now()).slice(0,10),market);
    inFlight.current=true;
    setSaving(true);
    try {
      const saved=await persist(version.current,next);
      version.current=saved.revision;
      setBook(withRegions(saved.book,market));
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
    link.download=`物流台账-${market}-${clock}.json`;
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
        validateInventory(value.inventory,market);
        await save({...book,inventory:value.inventory});
        return;
      }
      if (value?.format!=='fba-transit-v1') throw Error('文件格式不匹配。');
      validate(value.book,clock,market);
      setRestoreError('');
      setRestore(withRegions(value.book,market));
    } catch(err) {setMessage('导入失败。'+err.message);}
  }

  async function restoreBackup() {
    setRestoreError('');
    try {
      await save({...restore,sales:book.sales||restore.sales});
      setRestore(null);
      setTerm('');
      switchScope('machine');
    } catch(err) {setRestoreError(err.message);}
  }

  const rows=useMemo(()=>enrich(book,clock),[book,clock]);
  const catalog=useMemo(()=>modelCatalog(rows,book.inventory?.rows,book.sales?.rows,book.modelOverrides).map(model=>({
    ...model,scope:catalogScope(model),inTransit:sum(model.lines,'left')
  })).sort((a,b)=>b.volume-a.volume||b.available-a.available||b.inTransit-a.inTransit||a.name.localeCompare(b.name,'zh-CN')), [rows,book]);
  const query=term.trim().toLowerCase();
  const models=catalog.filter(model=>model.scope===scope&&(!query||[model.name,...model.skus].some(value=>value.toLowerCase().includes(query))));
  const focused=models.find(model=>model.id===selected)||models[0];
  const dialogModel=dialog?.modelId?catalog.find(model=>model.id===dialog.modelId):null;
  const unit=focused?.kind==='machine'?'台':'件';
  function switchScope(next){
    setScope(next);setSelected('');
  }
  async function saveModel(override) {
    const modelOverrides={...book.modelOverrides};
    if (Object.keys(override).length) modelOverrides[dialogModel.id]=override;
    else delete modelOverrides[dialogModel.id];
    await save({...book,modelOverrides});
    setScope(catalogScope({kind:override.kind||dialogModel.detectedKind,active:override.active??dialogModel.volume>0}));
    setSelected(dialogModel.id);
    setTerm('');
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
    <section className="catalogHead" aria-label="物流商品分类">
      <div className="quickHead"><div className="catalogTabs">{catalogTabs.map(([key,label])=>
        <button key={key} type="button" aria-pressed={scope===key} onClick={()=>switchScope(key)}>{label} <small>{catalog.filter(model=>model.scope===key).length}</small></button>)}</div>
        <input type="search" aria-label="搜索机型或 SKU" placeholder="搜索机型或 SKU" value={term} onChange={e=>setTerm(e.target.value)}/>
      </div>
      <p className="catalogSource">{book.sales?`在售口径 · 领星${marketLabel}近 180 天销量 · 截至 ${book.sales.endDate}`:'领星销量待同步。可在「历史与待归类」查看库存和货件。'}</p>
      {book.lingxing?.salesError&&<p className="catalogSource" role="status">近半年销量同步失败。{book.sales?'沿用上次销量快照。':'在售清单待核实。'}</p>}
    </section>
    {focused?<div className="catalogLayout">
      <div className="catalogList" aria-label={catalogTabs.find(([key])=>key===scope)[1]}>{models.map(model=><button type="button" className="rankButton" key={model.id} aria-pressed={focused.id===model.id} onClick={()=>setSelected(model.id)}>
        <strong>{model.name}</strong><span>{model.stock.length?'可售 '+fmt(model.available):'库存 —'} · 在途 {fmt(model.inTransit)}</span>
      </button>)}</div>
      <div className="catalogDetail"><ModelView key={focused.id} market={market} name={focused.name} items={focused.lines} stock={focused.stock} stockDate={book.inventory?.date}
        now={now} unit={unit} onOpenVehicle={vehicle=>setDialog({kind:'voyage',vehicle})}
        salesHint={focused.kind==='unknown'?'商品分类待核实':focused.kind==='accessory'?'配件':book.modelOverrides?.[focused.id]?.active!=null?
          (focused.active?'物控指定在售':'物控移出在售清单'):book.sales?`近 180 天销量 ${fmt(focused.volume)} 台`:'在售状态待核实'}
        onSettings={canEdit?()=>setDialog({kind:'model',modelId:focused.id}):undefined}
        onBatch={id=>setDialog({kind:'detail',modelId:focused.id,model:focused.name,batch:id,unit})}
        onAll={()=>setDialog({kind:'detail',modelId:focused.id,model:focused.name,unit})}/></div>
    </div>:<p className="empty">{query?'当前分类没有匹配的商品。':scope==='machine'?'暂无符合在售条件的主机。':'当前分类暂无商品。'}</p>}
    {rows.length>0&&<details className="ledgerTotals"><summary>全部货件统计</summary><p>共 {fmt(count(rows,'shipment'))} 个货件 · 待发货 {fmt(sum(rows,'pending'))} 件 · 在途 {fmt(sum(rows,'left'))} 件 · 已送仓待接收 {fmt(sum(rows,'dock'))} 件</p>
      {book.lingxing&&<p>领星{marketLabel} · {book.lingxing.date} · 涵盖全部进行中货件及 {book.lingxing.windowStart} 至 {book.lingxing.windowEnd} 创建或关闭的货件。</p>}</details>}
    {dialog?.kind==='warehouse'&&<WarehouseForm book={book} saving={saving} save={save} close={close}/>}
    {dialog?.kind==='voyage'&&<VoyageDialog book={book} vehicle={dialog.vehicle} rows={rows} now={now} asOf={asOf} saving={saving} save={save} close={close} canEdit={canEdit}
      onBatch={(batch,shipments)=>setDialog({kind:'detail',batch,shipments,vehicle:dialog.vehicle})}/>}
    {dialog?.kind==='edit'&&<BatchForm book={book} day={clock} asOf={asOf} batch={book.batches.find(b=>b.id===dialog.id)} save={save} close={close}/>}
    {dialog?.kind==='model'&&dialogModel&&<ModelSettings model={dialogModel} override={book.modelOverrides?.[dialogModel.id]} save={saveModel} saving={saving} close={close}/>}
    {dialog?.kind==='detail'&&<Details detail={dialog} rows={dialog.modelId?(dialogModel?.lines||[]):rows} edit={canEdit ? setBatch : undefined} close={close}
      back={dialog.vehicle?()=>setDialog({kind:'voyage',vehicle:dialog.vehicle}):undefined}/>}
    {restore&&<Modal title="恢复台账备份" onClose={()=>{if(!inFlight.current)setRestore(null);}}>
      <p>备份包含 {restore.batches.length} 个批次和 {restore.warehouses.filter(w=>w.kind!=='region').length} 个具体仓库。恢复后将替换星图里的物流台账。</p>
      {restoreError&&<p role="alert">{restoreError}</p>}
      <footer><button type="button" disabled={saving} onClick={()=>setRestore(null)}>取消</button><button type="button" className="primary" disabled={saving} onClick={restoreBackup}>{saving?'保存中…':'恢复备份'}</button></footer>
    </Modal>}
  </article>;
}
