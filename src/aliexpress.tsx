import React, { useEffect, useRef, useState } from 'react';
import type { AliObservation, AliProduct, AliRunState, AliSite } from '../shared/aliexpress';
import { aliSites, aliUrl } from '../shared/aliexpress';
import { nextPriceSlot, countdownText } from '../shared/schedule';
import { clearApiCache, fetchCached, getCached, invalidateCache } from './api-cache';
import { formatPln, formatShanghaiShort } from './format';

interface AliView { products: AliProduct[]; latest: AliObservation[]; state: AliRunState; processing: boolean; intervalHours: number; intervals: number[] }
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && result.login) { clearApiCache(); location.href = '/login'; throw new Error(result.error); }
  if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}
const stamp = formatShanghaiShort;
const money = (n: number | null | undefined, site: AliSite) => n == null ? '—' : `${formatPln(n)} ${aliSites[site].symbol}`;

function Dialog({ title, close, wide, children }: { title: string; close: () => void; wide?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="关闭">×</button></div>{children}
  </dialog>;
}

function History({ product, close }: { product: AliProduct; close: () => void }) {
  const [items, setItems] = useState<AliObservation[] | null>(null); const [error, setError] = useState('');
  useEffect(() => { request<AliObservation[]>(`/api/aliexpress/products/${product.id}/history`).then(setItems, e => setError(e.message)); }, [product.id]);
  const prices = (items || []).filter(o => o.finalPrice != null).reverse();
  const w = 560, h = 80; const values = prices.map(o => o.finalPrice!); const max = Math.max(...values, 1), min = Math.min(...values, max);
  const y = (v: number) => (h - 8 - (max === min ? 0.5 : (v - min) / (max - min)) * (h - 16)).toFixed(1);
  return <Dialog title={`${product.model || product.itemId} · ${aliSites[product.site].label}`} close={close} wide>
    <p className="muted small">{product.title || '尚未读到标题'} · <a href={aliUrl(product.site, product.itemId)} target="_blank" rel="noreferrer">打开商品页</a></p>
    {values.length > 1 && <svg className="ali-spark" viewBox={`0 0 ${w} ${h}`} width="100%" height={h} aria-label="到手价走势"><polyline fill="none" stroke="currentColor" strokeWidth="2" points={values.map((v, i) => `${(i / (values.length - 1) * w).toFixed(1)},${y(v)}`).join(' ')}/></svg>}
    {error && <p className="error">{error}</p>}
    {!items ? <p className="muted">正在读取…</p> : !items.length ? <p className="muted">还没有采集记录</p> :
      <div className="ali-history"><table><thead><tr><th>采集时间</th><th>显示价</th><th>优惠券</th><th>到手价</th><th>30 天最低</th><th>截图</th></tr></thead><tbody>
        {items.map(o => <tr key={o.id}><td>{stamp(o.at)}</td>{o.status === 'ok' ? <><td>{money(o.price, product.site)}</td><td>{o.coupon ? o.coupon.text : '—'}</td><td><b>{money(o.finalPrice, product.site)}</b></td><td>{money(o.lowest30, product.site)}</td></> : <td colSpan={4} className="muted">{o.message || '没有读到价格'}</td>}<td>{o.shot ? <a href={`/api/aliexpress/shots/${o.id}`} target="_blank" rel="noreferrer">查看</a> : '—'}</td></tr>)}
      </tbody></table></div>}
  </Dialog>;
}

export function AliExpressPanel({ superAdmin }: { superAdmin: boolean }) {
  const [view, setView] = useState<AliView | null>(() => getCached<AliView>('/api/aliexpress') ?? null); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false); const [adding, setAdding] = useState(false); const [input, setInput] = useState(''); const [model, setModel] = useState('');
  const [history, setHistory] = useState<AliProduct | null>(null); const [revision, setRevision] = useState(0); const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const controller = new AbortController();
    fetchCached<AliView>('/api/aliexpress', { signal: controller.signal, fallbackError: '请求失败' }).then(v => { if (!controller.signal.aborted) { setView(v); setError(''); } }, e => { if (!controller.signal.aborted && (e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => controller.abort();
  }, [revision]);
  // Polls faster while a run is going.
  useEffect(() => { const t = setInterval(() => { if (document.hidden) return; setClock(Date.now()); setRevision(r => r + 1); }, view?.state.status === 'running' || view?.processing ? 5000 : 60000); return () => clearInterval(t); }, [view?.state.status, view?.processing]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t); }, [notice]);
  const act = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true); setError('');
    try { await work(); invalidateCache('/api/aliexpress'); if (done) setNotice(done); setRevision(r => r + 1); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  };
  const state = view?.state; const latest = new Map((view?.latest || []).map(o => [o.productId, o]));
  const next = view ? nextPriceSlot(new Date(clock), '00:00', view.intervalHours) : null;
  const status = !state ? '' : state.status === 'running' ? `正在采集 ${state.done}/${state.total} · ${state.message}` : state.status === 'verification' ? state.message
    : `${state.finishedAt ? `上次 ${stamp(state.finishedAt)} ${state.message} · ` : ''}下次约 ${next ? stamp(next.toISOString()) : '—'}（${next ? countdownText(next.getTime() - clock) : ''}，亚马逊采集结束后开始）`;
  return <section className="table-section ali-section">
    <div className="table-toolbar">
      <strong className="focus-title">速卖通 · 波兰</strong>
      <span className={`ali-status${state?.status === 'verification' ? ' warn' : ''}`}>{status}</span>
      {superAdmin && view && <label className="filter-select"><span>间隔</span><select value={view.intervalHours} disabled={busy} onChange={e => act(() => request('/api/aliexpress/settings', 'PUT', { intervalHours: Number(e.target.value) }), '已保存采集间隔')} aria-label="速卖通采集间隔">{view.intervals.map(h => <option key={h} value={h}>{h === 24 ? '每天一次' : `每 ${h} 小时`}</option>)}</select></label>}
      {state?.status === 'verification' ? <span className="perm-collect">
        <button className="button small-button" disabled={busy} onClick={() => act(() => request('/api/aliexpress/verify', 'POST'), '已在 ego 打开验证页：拖动滑块后点「交还给 Agent」')}>打开验证</button>
        <button className="button primary small-button" disabled={busy} onClick={() => act(() => request('/api/aliexpress/runs/resume', 'POST'), '继续采集')}>继续采集</button>
        <button className="text-button" disabled={busy} onClick={() => act(() => request('/api/aliexpress/runs/cancel', 'POST'), '已取消本轮')}>取消本轮</button>
      </span> : <>
        <button className="button perm-add" onClick={() => setAdding(true)}>添加链接</button>
        <button className="button primary perm-collect" disabled={busy || state?.status === 'running' || Boolean(view?.processing) || !view?.products.some(p => p.active)} onClick={() => act(() => request('/api/aliexpress/runs', 'POST'), '已开始采集速卖通')}>{state?.status === 'running' ? '正在采集' : '立即采集'}</button>
      </>}
    </div>
    {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="关闭错误提示">×</button></div>}
    <div className="table-scroll"><table className="ali-table"><thead><tr><th>商品</th><th>显示价</th><th>优惠券</th><th>到手价</th><th>30 天最低</th><th>采集时间</th><th/></tr></thead><tbody>
      {view?.products.map(p => { const o = latest.get(p.id); const ok = o?.status === 'ok';
        return <tr key={p.id} className={p.active ? '' : 'ali-paused'} onClick={() => setHistory(p)} title="查看价格历史和截图">
          <td><div className="ali-product">{p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer"/> : <span className="image-placeholder">待获取</span>}<div><strong>{p.model || p.itemId}</strong><p>{p.title || '尚未采集标题'}</p><a href={aliUrl(p.site, p.itemId)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>{p.itemId}</a></div></div></td>
          {ok ? <><td>{money(o.price, p.site)}</td><td>{o.coupon ? <><b>−{money(o.coupon.off, p.site)}</b><small>满 {money(o.coupon.min, p.site)}</small></> : o.coupons.length ? <small>未达门槛：{o.coupons[0].text}</small> : '—'}</td><td className="ali-final">{money(o.finalPrice, p.site)}</td><td>{money(o.lowest30, p.site)}</td></>
            : <td colSpan={4} className="muted">{o ? o.message || '没有读到价格' : '尚未采集'}</td>}
          <td>{o ? stamp(o.at) : '—'}</td>
          <td onClick={e => e.stopPropagation()}><button className="text-button perm-edit" disabled={busy} onClick={() => act(() => request(`/api/aliexpress/products/${p.id}`, 'PATCH', { active: !p.active }), p.active ? '已暂停' : '已启用')}>{p.active ? '暂停' : '启用'}</button><button className="text-button danger perm-remove" disabled={busy} onClick={() => { if (confirm(`删除 ${p.model || p.itemId} 及其全部价格记录？`)) void act(() => request(`/api/aliexpress/products/${p.id}`, 'DELETE'), '已删除'); }}>删除</button></td>
        </tr>; })}
    </tbody></table>{!view && <div className="empty-message">正在读取…</div>}{view && !view.products.length && <div className="empty-message">还没有速卖通商品，点「添加链接」粘贴商品链接</div>}</div>
    <p className="table-caption">到手价 = 显示价 − 门槛已达到的最大一张优惠券（不叠加，不含 Code 码）。用 ego「星图速卖通」空间按波兰站、兹罗提读取前台页面。</p>
    {adding && <Dialog title="添加速卖通商品" close={() => setAdding(false)}>
      <form onSubmit={async e => { e.preventDefault(); if (await act(async () => { const r = await request<{ added: number; started: boolean }>('/api/aliexpress/products', 'POST', { input, model }); setNotice(r.added ? `已添加 ${r.added} 个${r.started ? '，正在采集' : '，下一轮采集'}` : '这些链接已经在清单里'); })) { setInput(''); setModel(''); setAdding(false); } }}>
        <p className="muted">每行一个商品链接，目前支持 pl.aliexpress.com（波兰站）。</p>
        <textarea autoFocus rows={5} value={input} onChange={e => setInput(e.target.value)} required placeholder="https://pl.aliexpress.com/item/1005011812252622.html" aria-label="商品链接"/>
        <label className="field-label">型号<input value={model} maxLength={40} placeholder="如 W90 Pro（可留空）" onChange={e => setModel(e.target.value)}/></label>
        {error && <p className="error">{error}</p>}
        <div className="modal-actions"><span/><div className="modal-actions-buttons"><button className="button" type="button" onClick={() => setAdding(false)}>取消</button><button className="button primary" disabled={busy}>添加</button></div></div>
      </form>
    </Dialog>}
    {history && <History product={history} close={() => setHistory(null)}/>}
    {notice && <div className="toast" role="status">{notice}</div>}
  </section>;
}
