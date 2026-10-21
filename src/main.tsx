import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Dashboard, DailyCell, Market, Observation, Product, Settings } from '../shared/types';
import { observedPromotionTypes, promotionLabels } from '../shared/promotions';
import { displayPrice, promotionColorType } from '../shared/pricing';
import { bestEstimatedOffer } from '../shared/discounts';
import { availabilitySignal } from '../shared/availability';
import { ReviewPanel } from './reviews';
import { NotificationBell } from './notifications';
import { thumbUrl } from '../shared/thumb';
import { roleLabels as roleNames } from '../shared/roles';
import { AccountsPanel, PasswordDialog } from './accounts';
import { SalesPanel, SalesSettings } from './sales';
import { countdownText, nextPriceSlot } from '../shared/schedule';
import { mergeTodayRefresh } from '../shared/dashboard-refresh';
import { isMarket, marketFromHost, markets, marketConfig } from '../shared/markets';
import { filterProducts, isOwnBrand, productGroups, roboticRank, sortByRoboticRank, tableProducts, type TableSide } from '../shared/catalog';
import './style.css';

const money = (cents: number | null | undefined, currency: Observation['currency'] = 'USD') => cents == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD' }).format(cents / 100);
const productUrl = (p: Product) => `https://${marketConfig[p.market].host}/dp/${p.asin}`;
const time = (s: string) => new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const activity = { active: '有活动', none: '未发现活动', unknown: '活动未知' };
const status = { complete: '完整记录', partial: '部分字段缺失', failed: '采集失败', blocked: '待人工验证', mismatch: '口径核验失败' };
type BrowserStatus = { runId: number; asin: string; market: Market; open: boolean; visible: boolean; pages: { index: number; selected: boolean; state: 'product' | 'verification' | 'other' | 'loading'; url: string; asin: string | null; location: string; price: string }[] };
const missingNames: Record<string, string> = { price: '普通买家价', activity: '活动', rating: '星级', ratingsCount: '评价总数' };
// Mirrors the server's link rule only to preview the result; the server still validates every line.
const detectedMarkets = (text: string, fallback: Market = 'US') => {
  const counts = new Map<Market, number>();
  for (const token of new Set(text.trim().split(/[\s,，;；]+/).filter(Boolean))) {
    let market: Market | null = /^[A-Z0-9]{10}$/i.test(token) ? fallback : null;
    if (!market) { try { const url = new URL(token); market = url.protocol === 'https:' ? marketFromHost(url.hostname) : null; } catch { /* Not a link. */ } }
    if (market) counts.set(market, (counts.get(market) || 0) + 1);
  }
  return [...counts];
};
const lanMode = !['127.0.0.1', 'localhost'].includes(window.location.hostname);
async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (response.status === 401 && data.login) { location.href = '/login'; throw new Error(data.error); }
  if (!response.ok) throw new Error(data.error || '请求失败，请重试'); return data;
}
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/>,
    plus: <path d="M12 5v14M5 12h14"/>,
    play: <path d="m8 5 11 7-11 7Z"/>,
    refresh: <><path d="M20 11a8 8 0 0 0-14.7-4.4L3 9m0-5v5h5"/><path d="M4 13a8 8 0 0 0 14.7 4.4L21 15m0 5v-5h-5"/></>,
    download: <><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></>,
    settings: <><path d="M4 7h16M4 17h16M8 4v6m8 4v6"/></>,
    list: <><path d="M8 6h12M8 12h12M8 18h12M3 6h1M3 12h1M3 18h1"/></>,
    arrow: <><path d="M6 18 18 6M7 6h11v11"/></>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    expand: <path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5"/>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.grid}</svg>;
}
function Modal({ title, children, close, wide = false }: { title: string; children: React.ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="关闭"><Icon name="close"/></button></div>{children}
  </dialog>;
}
function History({ product, day, close }: { product: Product; day: string; close: () => void }) {
  const [items, setItems] = useState<Observation[] | null>(null); const [error, setError] = useState('');
  // The latest few attempts first; older ones on request so a busy day opens quickly.
  const [shownCount, setShownCount] = useState(3);
  useEffect(() => { api<Observation[]>(`/api/history/${product.asin}?day=${day}`).then(setItems).catch(e => setError(e.message)); }, [product.asin, day]);
  return <Modal title={`${day} · 采集记录`} close={close} wide>
    <div className="history-product">{product.image ? <img src={thumbUrl(product.image)!} alt=""/> : <span className="image-placeholder">待获取</span>}<div><strong>{product.asin}</strong><p>{product.title || product.note || '尚未取得商品名称'}</p><a href={productUrl(product)} target="_blank" rel="noreferrer">在 Amazon.{product.market === 'DE' ? 'de' : 'com'} 查看 <Icon name="arrow" size={13}/></a></div></div>
    <p className="muted small">时间均为北京时间。日表价格取当天有效采集中的最低值，评分取最近一次完整记录；下方保留每次尝试。</p>
    {error && <p className="error">{error}</p>}{!items && !error && <div className="loading-bar" role="progressbar" aria-label="正在读取记录"><i/></div>}{items?.length === 0 && <p className="empty-message">这一天还没有采集记录。</p>}
    <div className="history-list">{items?.slice(0, shownCount).map(o => {
      const shown = displayPrice(o);
      const estimate = bestEstimatedOffer(o);
      const tone = promotionColorType(o);
      return <article className={`history-card ${tone ? `promotion-tone-${tone.toLowerCase()}` : ''}`} key={o.id}>
      <div className="row-between"><strong>{time(o.capturedAt)}</strong><span className={`tag ${o.status === 'complete' ? 'complete' : 'warning'}`}>{status[o.status]}</span></div>
      <p className="muted small">{marketConfig[o.market].label} · 邮编 {o.zip} · {o.currency || '币种未知'} · 未登录口径</p>
      {o.correctionNote && <p className="correction-note">{o.correctionNote}</p>}
      {o.error ? <p className="error">{o.error}</p> : <>
        <div className="metrics"><div><span>{shown.label}</span><b className={shown.promoted ? 'history-promo-price' : ''}>{money(shown.cents, o.currency)}</b>{o.strikethroughPresent === true && o.referencePriceCents != null && <small className="reference-price">{o.referencePriceLabel || '参考价'} <s>{money(o.referencePriceCents, o.currency)}</s></small>}{o.strikethroughPresent === true && o.referencePriceCents == null && <small className="reference-price">划线金额未取得</small>}{o.strikethroughPresent === false && <small className="no-strike-badge">无划线价</small>}</div><div><span>{shown.cents !== o.priceCents ? '页面报价' : 'Prime 活动价'}</span><b>{money(shown.cents !== o.priceCents ? o.priceCents : o.memberPriceCents, o.currency)}</b></div><div><span>星级</span><b>{o.rating?.toFixed(1) ?? '—'}</b></div><div><span>评价总数</span><b>{o.ratingsCount == null ? '—' : `${o.ratingsApproximate ? '约 ' : ''}${o.ratingsCount.toLocaleString()}`}</b></div></div>
        <dl>{o.strikethroughPresent == null && <><dt>前台划线价</dt><dd>未核实（旧记录或价格区缺失）{o.referencePriceCents != null && `；${o.referencePriceLabel || '参考价'} ${money(o.referencePriceCents, o.currency)}，划线状态未核实`}</dd></>}{o.market === 'JP' && <><dt>积分</dt><dd>{o.pointsText || '页面未显示'}</dd></>}<dt>BSR 排名</dt><dd>{o.bsrRanks?.length ? o.bsrRanks.map(r => `#${r.rank.toLocaleString()} ${r.category}`).join(' · ') : o.bsrText === undefined ? '旧记录未采集' : '页面未显示'}</dd><dt>活动状态</dt><dd>{activity[o.activity]}</dd><dt>活动类型</dt><dd>{observedPromotionTypes(o).map(type => promotionLabels[type]).join(' · ') || '—'}</dd><dt>Deal / Prime 原文</dt><dd>{o.dealText || '—'}</dd><dt>Coupon 原文</dt><dd>{o.couponText || '—'}</dd><dt>折扣 CODE 原文</dt><dd>{o.codeText || '—'}</dd><dt>结账优惠原文</dt><dd>{o.checkoutText || '—'}</dd><dt>最低单项优惠估算</dt><dd>{money(estimate?.cents, o.currency)}{estimate && `（${promotionLabels[estimate.source === 'coupon' ? 'COUPON' : estimate.source === 'code' ? 'CODE' : 'CHECKOUT']}；未验证结算，不叠加优惠）`}</dd><dt>可售状态</dt><dd>{o.availability || '未取得'}</dd></dl>
        {o.missing.length > 0 && <p className="warning-text">缺失：{o.missing.map(f => missingNames[f] || f).join('、')}</p>}
      </>}
      {o.evidence?.image && <details open={o.status === 'blocked' && o.id === items?.[0]?.id}><summary>查看本次商品截图{Object.values(o.evidence.sources).includes('ocr') ? ' · 含 OCR 补充字段' : ''}</summary><a href={`/api/evidence/${o.id}/image`} target="_blank" rel="noreferrer"><img className="evidence-image" src={`/api/evidence/${o.id}/image`} alt={`${o.asin} 于 ${time(o.capturedAt)} 的商品页面截图`} loading="lazy"/></a></details>}
      {o.evidence?.warning && <p className="muted small">{o.evidence.warning}</p>}
      {Boolean(o.evidence?.ocr.length) && <details><summary>查看截图识别原文</summary><pre>{o.evidence!.ocr.map(l => l.text).join('\n')}</pre></details>}
      {o.raw && <details><summary>查看页面字段原文</summary><pre>{JSON.stringify(o.raw, null, 2)}</pre></details>}
    </article>; })}{items && items.length > shownCount && <button type="button" className="button more-button" onClick={() => setShownCount(n => n + 10)}>显示更早的 {Math.min(10, items.length - shownCount)} 条（共 {items.length} 条）</button>}</div>
  </Modal>;
}
function App() {
  const [view, setView] = useState<'overview' | 'reviews' | 'sales' | 'accounts'>('overview');
  const [salesMarket, setSalesMarket] = useState<Market>(() => { try { const saved = localStorage.getItem('asin-diary:sales-site'); return isMarket(saved) ? saved : 'US'; } catch { return 'US'; } }); const [passwordOpen, setPasswordOpen] = useState(false);
  const [reviewFocus, setReviewFocus] = useState<{ asin: string; reviewId: string | null; nonce: number } | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [from, setFrom] = useState(shift(today(), -29)); const [to, setTo] = useState(today());
  const [search, setSearch] = useState(''); const [archived, setArchived] = useState(false);
  const [dialog, setDialog] = useState<'add' | 'manage' | 'settings' | null>(null);
  const [addFromManage, setAddFromManage] = useState(false);
  const [history, setHistory] = useState<{ product: Product; day: string } | null>(null);
  const [browserStatus, setBrowserStatus] = useState<BrowserStatus | null>(null);
  const [tableFocused, setTableFocused] = useState(false);
  const [market, setMarket] = useState<Market>(() => { try { const saved = localStorage.getItem('asin-diary:market'); return isMarket(saved) ? saved : 'US'; } catch { return 'US'; } });
  const [side, setSide] = useState<TableSide>('own'); const [brand, setBrand] = useState(''); const [sort, setSort] = useState<'default' | 'bsr'>('default');
  const [compact, setCompact] = useState(() => { try { return localStorage.getItem('asin-diary:density') !== 'detail'; } catch { return true; } });
  // Newest day in the first column by default; the order is a per-browser convenience.
  const [newestFirst, setNewestFirst] = useState(() => { try { return localStorage.getItem('asin-diary:day-order') !== 'oldest'; } catch { return true; } });
  const [captionOpen, setCaptionOpen] = useState(false); const [optionsOpen, setOptionsOpen] = useState(false); const [clock, setClock] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 30000); return () => clearInterval(timer); }, []); const [editingBrand, setEditingBrand] = useState<string | null>(null);
  useEffect(() => { try { localStorage.setItem('asin-diary:market', market); } catch { /* The market tab is only a per-browser convenience. */ } }, [market]);
  useEffect(() => { try { localStorage.setItem('asin-diary:density', compact ? 'compact' : 'detail'); } catch { /* Density is only a per-browser convenience. */ } }, [compact]);
  useEffect(() => { try { localStorage.setItem('asin-diary:day-order', newestFirst ? 'newest' : 'oldest'); } catch { /* Day order is only a per-browser convenience. */ } }, [newestFirst]);
  const [input, setInput] = useState(''); const [addGroup, setAddGroup] = useState(''); const [reviewTimesText, setReviewTimesText] = useState<string | null>(null); const [addMarket, setAddMarket] = useState<Market>('US'); const [addBrand, setAddBrand] = useState(''); const [customBrand, setCustomBrand] = useState(false); const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0); const scrollRef = useRef<HTMLDivElement>(null); const scrollKey = useRef('');
  const query = `from=${from}&to=${to}&archived=${archived}`;
  const dataRef = useRef<Dashboard | null>(null);
  useEffect(() => {
    // Full load on open, range change, after an action and every 5 minutes; polls in between fetch today only.
    let disposed = false; let pending = false; let lastFull = 0;
    const load = async (full: boolean): Promise<void> => {
      const day = today();
      const result = await api<Dashboard>(full ? `/api/dashboard?${query}` : `/api/dashboard?from=${day}&to=${day}&archived=${archived}`);
      if (disposed) return;
      const next = full ? result : mergeTodayRefresh(dataRef.current, result, { from, to });
      if (!next) return load(true);
      if (full) lastFull = Date.now();
      dataRef.current = next; setData(next); setError('');
    };
    const refresh = async () => { if (pending) return; pending = true; try { await load(!lastFull || Date.now() - lastFull > 5 * 60000); } catch (e) { if (!disposed) setError((e as Error).message); } finally { pending = false; } };
    void refresh(); const interval = setInterval(refresh, 4000); return () => { disposed = true; clearInterval(interval); };
  }, [query, revision]);
  useEffect(() => { const key = `${from}:${to}:${newestFirst}`; if (data && scrollRef.current && scrollKey.current !== key) { scrollRef.current.scrollLeft = newestFirst ? 0 : scrollRef.current.scrollWidth; scrollKey.current = key; } }, [data, from, to, newestFirst]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    if (!tableFocused) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setTableFocused(false);
    };
    document.addEventListener('keydown', onEscape);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onEscape); };
  }, [tableFocused]);
  async function action(fn: () => Promise<unknown>, success = '') {
    setBusy(true); setError(''); try { await fn(); setRevision(v => v + 1); if (success) setNotice(success); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const cellMap = useMemo(() => new Map(data?.cells.map(c => [`${c.asin}:${c.day}`, c]) || []), [data]);
  const searched = data?.products.filter(p => `${p.asin} ${p.title} ${p.note} ${p.brand || ''}`.toLowerCase().includes(search.toLowerCase())) || [];
  const table = tableProducts(searched, market, side);
  const brandOptions = [...new Map(table.filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand])).values()].sort((a, b) => a.localeCompare(b));
  const allBrands = [...new Map((data?.products || []).filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand])).values()].sort((a, b) => a.localeCompare(b));
  const rankOn = (asin: string, day: string) => roboticRank(cellMap.get(`${asin}:${day}`)?.selected?.bsrRanks)?.rank ?? null;
  const filtered = filterProducts(table, { group: 'all', brand });
  const products = sort === 'bsr' ? sortByRoboticRank(filtered, asin => rankOn(asin, to)) : filtered;
  const shownDays = newestFirst ? [...(data?.days || [])].reverse() : data?.days || [];
  const marketCount = (m: Market) => (data?.products || []).filter(p => p.market === m).length;
  const sideCount = (value: TableSide) => tableProducts(searched, market, value).length;
  const groups = productGroups(data?.products || [], market);
  const allGroups = [...new Set(markets.flatMap(m => productGroups(data?.products || [], m)))];
  useEffect(() => { if (data && side.startsWith('group:') && !groups.includes(side.slice(6))) setSide('own'); }, [data, market, side, groups.join('|')]);
  const sideLabel = (value: TableSide) => value === 'own' ? '我方' : value === 'competitor' ? '竞品' : value.slice(6);
  const activeProducts = data?.products.filter(p => !p.removed && p.active) || [];
  const marketProducts = activeProducts.filter(p => p.market === market);
  const run = data?.run; const last = run || data?.lastRun;
  const pausedAsin = run?.status === 'paused' ? run.asins[run.nextIndex] : undefined;
  const pendingDeferredAsins = run?.deferredAsins?.filter(asin => run.asins.indexOf(asin) >= run.nextIndex) || [];
  const collectorNeedsRestart = run?.pauseReason === 'verification' && data?.collectorVerificationVersion !== 3;
  const currentBrowserStatus = browserStatus && browserStatus.runId === run?.id && browserStatus.asin === pausedAsin ? browserStatus : null;
  const pausedProduct = data?.products.find(p => p.asin === pausedAsin);
  const verificationReady = Boolean(currentBrowserStatus?.open && currentBrowserStatus.visible && currentBrowserStatus.pages.some(page => page.state === 'product' && page.asin === pausedAsin));
  const retryAsins = data?.retryAsins || [];
  const showRunPanel = Boolean(run) || (last?.failures ?? 0) > 0;
  const previous = (asin: string, day: string): DailyCell | null => {
    const cells = (data?.cells || []).filter(c => c.asin === asin && c.day < day && c.selected).sort((a, b) => b.day.localeCompare(a.day));
    return cells[0] || null;
  };
  const openSettings = () => { if (data) { setSettings({ ...data.settings }); setReviewTimesText(null); setDialog('settings'); } };
  const openAdd = (fromManage: boolean) => { setInput(''); setError(''); setAddMarket(market); setAddBrand(''); setCustomBrand(false); setAddFromManage(fromManage); setDialog('add'); };
  const closeAdd = () => { setError(''); setDialog(addFromManage ? 'manage' : null); };
  const inspect = (product: Product, day: string) => setHistory({ product, day });
  function cellFooter(cell?: DailyCell) {
    if (!cell) return null;
    const issue = !['complete', 'partial'].includes(cell.latest.status);
    if (!issue && cell.selected?.status === 'complete' && cell.attempts === 1) return null;
    return <span className={`cell-foot ${issue ? 'warning-text' : ''}`}>{issue ? '最新尝试异常 · ' : cell.selected?.status === 'partial' ? '部分缺失 · ' : ''}{cell.attempts} 次记录</span>;
  }
  function productCell(p: Product) {
    return <th scope="row" className="product-cell"><div className="product-wrap">{p.image ? <img src={thumbUrl(p.image)!} alt="" loading="lazy"/> : <span className="image-placeholder">待获取</span>}<div className="product-meta"><a href={productUrl(p)} target="_blank" rel="noreferrer">{p.asin}<Icon name="arrow" size={12}/></a>{editingBrand === p.asin
  ? <input className="brand-inline" autoFocus defaultValue={p.brand} maxLength={40} placeholder="品牌，留空则自动识别" aria-label={`${p.asin} 品牌`}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.dataset.cancel = '1'; e.currentTarget.blur(); } }}
      onBlur={e => { const cancelled = e.currentTarget.dataset.cancel === '1'; const value = e.currentTarget.value.trim(); setEditingBrand(null); if (!cancelled && value !== p.brand) void action(() => api(`/api/products/${p.asin}`, 'PATCH', { brand: value }), value ? `${p.asin} 品牌已设为 ${value}` : `已清除 ${p.asin} 的手动品牌，下次采集自动识别`); }}/>
  : <button type="button" className={`brand-chip ${p.brand ? isOwnBrand(p.brand) ? 'own' : '' : 'pending'}`} title={`${p.brandSource === 'manual' ? '手动设置' : p.brandSource === 'auto' ? '自动识别' : '尚未识别'} · 点击修改品牌`} disabled={busy || p.removed} onClick={() => setEditingBrand(p.asin)}>{p.brand || '品牌待识别'}</button>}<p title={p.title}>{p.title || p.note || '等待首次采集商品名'}</p><span className={`tiny-status ${p.active && !p.removed ? '' : 'paused'}`}>{p.removed ? '已移除 · 历史保留' : p.active ? `${p.market} · 监控中` : p.note || '已暂停'}</span><button className="product-update perm-collect" type="button" aria-label={`只更新 ${p.asin}`} title={p.removed ? '已移除商品不能采集' : !p.active ? '已暂停商品不能采集' : run || data?.reviewBusy ? '当前采集任务结束后可单独更新' : `只采集 ${p.asin}`} disabled={busy || Boolean(run) || Boolean(data?.reviewBusy) || !p.active || p.removed} onClick={() => action(() => api('/api/runs', 'POST', { asins: [p.asin] }), `已开始单独更新 ${p.asin}`)}><Icon name="refresh" size={12}/>单独更新</button></div></div></th>;
  }
  function dailyCell(product: Product, day: string) {
    const cell = cellMap.get(`${product.asin}:${day}`);
    const o = cell?.selected;
    const priced = cell?.lowestPrice || o;
    const fallback = cell?.availability === undefined ? [cell?.latest, cell?.selected]
      .filter((item): item is Observation => item != null)
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
      .find(item => availabilitySignal(item) !== null) : undefined;
    const availability = cell?.availability === undefined && fallback ? { outOfStock: availabilitySignal(fallback) === true, capturedAt: fallback.capturedAt, rawText: fallback.availability } : cell?.availability;
    const outOfStock = availability?.outOfStock === true;
    const earlierPrice = outOfStock && priced && availability.capturedAt > priced.capturedAt;
    const currentTypes = priced ? observedPromotionTypes(priced) : [];
    const otherPromotions = (cell?.observedPromotions || []).filter(p => !currentTypes.includes(p.type));
    const prevCell = previous(product.asin, day);
    const prev = prevCell?.selected;
    const prevPriced = prevCell?.lowestPrice || prev;
    const shown = priced ? displayPrice(priced) : null;
    const tone = priced ? promotionColorType(priced) : null;
    const previousShown = prevPriced ? displayPrice(prevPriced) : null;
    const sameZip = o && prev && o.zip === prev.zip;
    const priceDelta = priced && prevPriced && priced.zip === prevPriced.zip && shown?.cents != null && previousShown?.cents != null && priced.currency === prevPriced.currency ? shown.cents - previousShown.cents : null;
    const ratingDelta = sameZip && o.rating != null && prev.rating != null ? Math.round((o.rating - prev.rating) * 10) / 10 : null;
    const countDelta = sameZip && o.ratingsCount != null && prev.ratingsCount != null && !o.ratingsApproximate && !prev.ratingsApproximate ? o.ratingsCount - prev.ratingsCount : null;
    const changed = Boolean(priceDelta || ratingDelta || countDelta);
    const rank = roboticRank(o?.bsrRanks); const prevRank = roboticRank(prev?.bsrRanks);
    const rankDelta = rank && prevRank && o?.market === prev?.market ? prevRank.rank - rank.rank : null;
    return <td key={day} className={`${priced?.activity === 'active' ? 'promotion-cell' : ''} ${tone ? `promotion-tone-${tone.toLowerCase()}` : ''} ${changed ? 'changed-cell' : ''} ${outOfStock ? 'out-of-stock-cell' : ''}`}>
      <button className="daily-button unified-day" onClick={() => inspect(product, day)} aria-label={`${product.asin} ${day} 查看价格、活动、评分和评价记录`}>
        {outOfStock && <div className="stockout-banner" title={availability.rawText}><strong>无库存</strong><span>最近确认 {new Date(availability.capturedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false })}</span></div>}
        {o && priced && shown ? <>
          <div className="day-price"><span>当天最低 · {shown.label.replace(/^当前价 · /, '')}{earlierPrice ? ' · 较早采集' : ''}</span><strong className={shown.promoted ? 'promotional-price' : ''}>{money(shown.cents, priced.currency)}</strong>{priced.strikethroughPresent === true && priced.referencePriceCents != null && <small className="reference-price day-reference-price" title={priced.referencePriceLabel || '划线价'}><s>{money(priced.referencePriceCents, priced.currency)}</s></small>}{priced.strikethroughPresent === true && priced.referencePriceCents == null && <small className="reference-price">有划线价 · 金额未取得</small>}{priced.strikethroughPresent === false && <small className="no-strike-badge">无划线价</small>}</div>
          {priced.id !== o.id && <div className="price-details"><span>最低价采集于 {new Date(priced.capturedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false })}</span></div>}
          <div className="day-offers"><span className={`tag ${priced.activity}`}>{activity[priced.activity]}</span>{observedPromotionTypes(priced).map(type => <span className={`offer-chip type-${type.toLowerCase()}`} key={type}>{promotionLabels[type]}</span>)}</div>
          {otherPromotions.length > 0 && <div className="day-earlier-offers"><span>当日还观察到</span>{otherPromotions.map(p => <span className={`day-earlier-offer type-${p.type.toLowerCase()}`} key={p.type}><b>{promotionLabels[p.type]}</b> · {new Date(p.observedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false })}</span>)}</div>}
          {rank ? <div className="day-bsr" title={o.bsrText}><b>BSR #{rank.rank.toLocaleString()}</b>{rankDelta ? <span className={rankDelta > 0 ? 'better' : 'worse'}>{rankDelta > 0 ? '↑' : '↓'}{Math.abs(rankDelta).toLocaleString()}</span> : null}</div> : o.bsrRanks?.length ? <div className="day-bsr outside-bsr" title={`不在扫地机小类榜单，不参与排序。${o.bsrText}`}>其他榜单 #{o.bsrRanks[o.bsrRanks.length - 1].rank.toLocaleString()} · {o.bsrRanks[o.bsrRanks.length - 1].category}</div> : null}
          {o.pointsText ? <div className="day-points" title={o.pointsText}>积分 {o.pointsRate != null ? `${o.pointsRate}%` : o.pointsText}</div> : null}
          <div className="day-rating"><span><b>{o.rating?.toFixed(1) ?? '—'}</b><i>★</i>{o.ratingsCount != null && <small className="compact-count">({o.ratingsApproximate ? '约' : ''}{o.ratingsCount.toLocaleString()})</small>}{ratingDelta ? <em className={ratingDelta > 0 ? 'rating-up' : 'rating-down'}>{ratingDelta > 0 ? '+' : ''}{ratingDelta.toFixed(1)}</em> : null}</span><span>评价 {o.ratingsCount == null ? '—' : `${o.ratingsApproximate ? '约 ' : ''}${o.ratingsCount.toLocaleString()}`}</span></div>
          {changed && <div className="day-changes">{priceDelta != null && priceDelta !== 0 && <span className={priceDelta < 0 ? 'down' : 'up'}>价格 {priceDelta < 0 ? '↓' : '↑'}{money(Math.abs(priceDelta), priced.currency)}</span>}{countDelta != null && countDelta !== 0 && <span>评价 {countDelta > 0 ? '+' : ''}{countDelta}</span>}</div>}
        </> : <span className={cell ? 'no-value warning-text' : 'no-value'}>{cell ? '采集异常' : '—'}<small>{cell ? '点击查看原因' : '未采集'}</small></span>}
        {cellFooter(cell)}
      </button>
    </td>;
  }
  const account = data?.account;
  // Buttons for what this account may not do are hidden (the server refuses them anyway).
  const denied = account ? (Object.entries(account.permissions) as [string, boolean][]).filter(([, on]) => !on).map(([key]) => ` no-${key}`).join('') : '';
  const canManageAccounts = Boolean(account && (account.role === 'super_admin' || (account.role === 'admin' && account.permissions.accounts)));
  return <div className={`app-shell${denied}`}>
    <aside className="sidebar"><div className="brand"><img className="brand-mark" src="/logo.svg" alt=""/><div>ASIN 日记<small>Amazon Monitor</small></div></div>
      <div className="workspace"><span className="status-dot"/> {lanMode ? '局域网访问' : '本地工作区'} <span className="local-label">{lanMode ? 'LAN' : 'LOCAL'}</span></div>
      <p className="nav-label">每日观察</p><nav><button className={view === 'overview' ? 'selected' : ''} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => setView('overview')}><Icon name="grid"/>每日总览</button><button className={view === 'reviews' ? 'selected' : ''} aria-current={view === 'reviews' ? 'page' : undefined} onClick={() => { setView('reviews'); setTableFocused(false); }}><Icon name="list"/>评论监控</button><button className={view === 'sales' ? 'selected' : ''} aria-current={view === 'sales' ? 'page' : undefined} onClick={() => { setView('sales'); setTableFocused(false); }}><Icon name="refresh"/>销量</button></nav>
      <p className="nav-label">管理</p><nav><button onClick={() => setDialog('manage')}><Icon name="list"/>关注清单<span className="nav-count">{data?.products.filter(p => !p.removed).length ?? '—'}</span></button><button className="perm-settings" onClick={openSettings}><Icon name="settings"/>采集设置</button>{canManageAccounts && <button className={view === 'accounts' ? 'selected' : ''} aria-current={view === 'accounts' ? 'page' : undefined} onClick={() => setView('accounts')}><Icon name="list"/>账号管理</button>}</nav>
      <div className="sidebar-bottom"><div className="schedule-label"><Icon name="clock" size={17}/>下次价格巡检</div>{(() => {
        if (!data) return <strong>—</strong>;
        const every = (data.settings.priceIntervalHours || 24) === 24 ? '每天一次' : `每 ${data.settings.priceIntervalHours} 小时`;
        if (!data.settings.enabled) return <><strong className="schedule-off">已关闭</strong><p>自动采集已关闭，可在“采集设置”中开启</p></>;
        if (run?.status === 'running') return <><strong>采集中<span>本轮进行中</span></strong><p>{every}整点巡检 · 北京时间</p></>;
        const next = nextPriceSlot(new Date(clock), data.settings.time, data.settings.priceIntervalHours || 24);
        const label = next.toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
        const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(next) !== today();
        return <><strong>{tomorrow ? <small className="schedule-day">明天</small> : null}{label}<span>{countdownText(next.getTime() - clock)}</span></strong><p>{every} · 北京时间{run?.status === 'paused' ? ' · 当前任务暂停中' : ''}<br/>电脑与程序保持运行时执行</p></>;
      })()}<div className="market-label">US / DE / JP / MX <span>四个站点</span></div></div>
    </aside>
    <main><header className="topbar"><div><span className="breadcrumb">每日观察</span><span className="slash">/</span>{view === 'overview' ? '每日总览' : view === 'accounts' ? '账号管理' : view === 'sales' ? '销量' : '评论监控'}</div><div className="top-right"><span className="top-meta"><span className="status-dot"/>数据保存在运行服务的 Mac</span>{account && <span className="account-chip">{account.local ? '本机 · 超级管理员' : `${account.username} · ${roleNames[account.role]}`}{!account.local && <><button type="button" className="text-button" onClick={() => setPasswordOpen(true)}>修改密码</button><button type="button" className="text-button" onClick={async () => { await fetch('/api/logout', { method: 'POST' }).catch(() => {}); location.href = '/login'; }}>退出</button></>}</span>}<NotificationBell readOnly={!account?.permissions.notifications} unread={data?.reviewUnread ?? 0} onChanged={() => setRevision(v => v + 1)} onOpenEvent={event => { if (event.type.startsWith('sales_')) { setView('sales'); if (isMarket(event.payload.market)) setSalesMarket(event.payload.market); return; } setView('reviews'); setReviewFocus({ asin: event.asin, reviewId: event.reviewId, nonce: Date.now() }); }}/></div></header>
      {data && data.marketsVersion === 1 && data.reviewEventsVersion !== 2 && <div className="restart-alert top-restart">评论监控已更新（逐条追踪、按原链接确认掉评、差评通知、每天两次采集），后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本。</div>}
      {view === 'reviews' ? <ReviewPanel focus={reviewFocus}/> : view === 'sales' ? <SalesPanel market={salesMarket} onMarket={setSalesMarket}/> : view === 'accounts' && canManageAccounts ? <AccountsPanel/> : <div className="content"><div className="page-heading"><div><div className="eyebrow">AMAZON US / DE / JP / MX · DAILY TRACKER</div><h1>每日总览</h1><p>同一商品的价格、活动、评分和评价，一眼看全。</p></div><div className="heading-actions"><button className="button perm-add" onClick={() => openAdd(false)}><Icon name="plus" size={17}/>添加 ASIN</button><button className="button primary perm-collect" disabled={busy || Boolean(run) || Boolean(data?.reviewBusy) || !activeProducts.length} onClick={() => action(() => api('/api/runs', 'POST', {}))}><Icon name="play" size={16}/>{run?.status === 'running' ? '正在采集' : run?.status === 'paused' ? '采集已暂停' : '立即采集'}</button></div></div>
        {data && data.settings.priceIntervalHours == null && <div className="restart-alert">页面已更新，后台仍是旧版。请在原 iTerm2 启动窗口停止并重新运行启动脚本；重启后高频巡检和“当日曾有”活动汇总才会生效。</div>}
        {data && data.queueDeferralVersion !== 2 && !collectorNeedsRestart && <div className="restart-alert">德国站访问验证流程已更新，后台仍是旧版本。请在原 iTerm2 窗口停止并重新运行“启动亚马逊监控-局域网.command”；重启后才能暂停供人工验证并沿用同一浏览器继续采集。</div>}
        {data && data.checkoutDetectionVersion !== 1 && <div className="restart-alert">结账优惠识别已修正，当前后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行“启动亚马逊监控-局域网.command”；历史修正已保存，重启后新采集才会使用修正后的规则。</div>}
        {data && data.dailyLowestPriceVersion !== 1 && <div className="restart-alert">当天最低价口径已更新，后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本；重启后历史每日表和 Excel 会按当天最低价显示。</div>}
        {data && data.marketsVersion === 1 && data.brandVersion !== 2 && <div className="restart-alert">品牌识别已更新（日文“アイライフ”算作 ILIFE，标题以我方品牌开头的商品自动归入我方），后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本。</div>}
        {data && data.marketsVersion !== 1 && <div className="restart-alert">多站点（日本、墨西哥）已更新，后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本；重启后才能添加日本站和墨西哥站商品，历史记录不受影响。</div>}
        {data && data.germanVisibleVersion !== 1 && <div className="restart-alert">德国站可见采集已更新，但后台仍是旧版本。请在原 iTerm2 窗口按 Ctrl+C，再运行原启动脚本；重启后德国站价格采集将使用可见 Chrome。</div>}
        {collectorNeedsRestart && <div className="restart-alert">验证采集逻辑已更新，当前后台仍在运行旧版本。请在原 iTerm2 窗口按 Ctrl+C，再重新运行“启动亚马逊监控-局域网.command”；暂停任务和已有数据会保留。</div>}
        {error && <div className="alert error" role="alert">{error}<button onClick={() => setError('')} aria-label="关闭错误提示">×</button></div>}
        <nav className="market-tabs" aria-label="站点">{markets.map(m => <button key={m} type="button" className={market === m ? 'selected' : ''} aria-current={market === m ? 'page' : undefined} onClick={() => { setMarket(m); setBrand(''); }}>{marketConfig[m].shortLabel}<span>{marketCount(m)}</span></button>)}</nav>
        <section className="status-strip"><span><b>{marketProducts.length}</b>/ 50 启用</span><span><b>{marketProducts.filter(p => cellMap.get(`${p.asin}:${to}`)?.selected?.status === 'complete').length}</b>{to === data?.today ? '今日' : '末日'}完整记录</span><span><b>{marketProducts.filter(p => { const cell = cellMap.get(`${p.asin}:${to}`); return cell?.observedPromotions ? cell.observedPromotions.length > 0 : cell?.selected?.activity === 'active'; }).length}</b>观察到活动</span><span><b>{marketProducts.filter(p => cellMap.get(`${p.asin}:${to}`)?.selected?.rating != null).length}</b>已取得评分</span>{last && !showRunPanel && <span className="strip-run"><Icon name="clock" size={14}/>{last.status === 'cancelled' ? '上次采集已结束' : '最近一轮采集已完成'} · 完整 {last.successes} · 部分 {last.partials} · 失败 {last.failures}</span>}</section>
        {last && showRunPanel && <section className={`run-panel ${run?.status === 'paused' ? 'paused-run' : ''}`}>
          <div className="run-icon"><Icon name="clock"/></div>
          <div className="run-info">
            <strong>{last.status === 'running' ? '正在更新观察记录' : last.status === 'paused' ? last.pauseReason === 'verification' ? '等待站点访问验证' : '采集已暂停' : last.status === 'cancelled' ? '上次采集已结束' : '最近一轮采集已完成'}</strong>
            <p>{last.message} <span>完整 {last.successes} · 部分 {last.partials} · 失败 {last.failures}</span></p>
            {pendingDeferredAsins.length > 0 && <p className="deferred-context">排在本轮末尾再试：{pendingDeferredAsins.join('、')}。每个商品最多延后一次；德国站若再次出现访问验证，会暂停等待一次人工处理。</p>}
            {pausedAsin && <p className="verification-context">当前商品：{pausedProduct ? marketConfig[pausedProduct.market].label : '美国站'} <b>{pausedAsin}</b>。验证窗口只会在运行服务的 Mac 上打开；从其他电脑访问时，请先解锁那台 Mac。若看到“继续购物”或验证码，请在该窗口手动处理；随后点“检查采集窗口”，确认采集器看到目标商品页，再继续采集。{pausedProduct?.market === 'DE' && '本轮后续德国商品会沿用这个可见浏览器。'}</p>}
            {currentBrowserStatus && <div className="browser-status"><strong>采集器实际看到：{!currentBrowserStatus.open ? '浏览器未打开' : !currentBrowserStatus.visible ? '当前仍是静默窗口' : verificationReady ? '已找到目标商品页，可以继续' : currentBrowserStatus.pages.some(page => page.state === 'verification') ? '仍有访问验证页，请检查下方标签' : '尚未找到目标商品页'}</strong>{currentBrowserStatus.pages.map(page => <p key={page.index}>标签 {page.index}{page.selected ? '（当前采集标签）' : ''}：{page.state === 'product' ? '目标商品页' : page.state === 'verification' ? '访问验证页' : page.state === 'loading' ? '加载中' : '其他页面'}{page.asin && ` · ${page.asin}`}{page.price && ` · ${page.price}`}{page.location && ` · ${page.location}`}{page.url && <small>{page.url}</small>}</p>)}</div>}
            {run && <div className="progress"><i style={{ width: `${run.nextIndex / run.asins.length * 100}%` }}/></div>}
          </div>
          <div className="run-actions perm-collect">
            {last.failures > 0 && <button className="button small-button" disabled={busy || Boolean(run) || Boolean(data?.reviewBusy) || !retryAsins.length} title={run ? '本轮结束后可重采失败项' : !retryAsins.length ? '失败商品已暂停或移除，没有可重采项' : `仅重采失败项：${retryAsins.join('、')}`} onClick={() => action(() => api('/api/runs/retry-failed', 'POST', { runId: last.id }), '已开始重采失败 ASIN')}>重采失败 ASIN（{retryAsins.length}）</button>}
            {run?.status === 'paused' && <>
              {pausedProduct && <button className="button small-button" onClick={() => inspect(pausedProduct, run.day)}>查看受阻截图</button>}
              <button className="button small-button" disabled={busy || collectorNeedsRestart} onClick={() => action(async () => { await api('/api/browser/open', 'POST'); setBrowserStatus(await api<BrowserStatus>('/api/browser/status')); }, `已请求在服务 Mac 打开 ${pausedAsin || '采集'} 验证页`)}>在服务 Mac 打开验证页</button>
              <button className="button small-button" disabled={busy || collectorNeedsRestart} onClick={() => action(async () => setBrowserStatus(await api<BrowserStatus>('/api/browser/status')))}>检查采集窗口</button>
              <button className="button primary small-button" disabled={busy || collectorNeedsRestart || run.pauseReason === 'verification' && !verificationReady} title={run.pauseReason === 'verification' && !verificationReady ? '先打开采集浏览器，手动处理验证并点“检查采集窗口”' : ''} onClick={() => action(async () => { setBrowserStatus(null); await api('/api/runs/resume', 'POST'); })}>处理后继续采集</button>
            </>}
            {run && <button className="text-button" disabled={busy} onClick={() => action(() => api('/api/runs/cancel', 'POST'))}>取消本轮</button>}
          </div>
        </section>}
        <section className={`table-section ${tableFocused ? 'table-focused' : ''} ${compact ? 'compact-table' : ''} ${optionsOpen ? 'options-open' : ''}`}><div className="table-toolbar"><div className="table-title"><h2>{marketConfig[market].label} · {sideLabel(side)}</h2><span>{products.length} 个商品</span><button type="button" className="button options-toggle" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(v => !v)}>筛选{optionsOpen ? ' ▴' : ' ▾'}</button></div><div className="table-controls"><label className="search-field"><span>⌕</span><input placeholder="搜索 ASIN / 商品" value={search} onChange={e => setSearch(e.target.value)} aria-label="搜索商品"/></label><div className="date-range"><input aria-label="开始日期" type="date" value={from} max={to} onChange={e => { if(e.target.value) setFrom(e.target.value); }}/><span>—</span><input aria-label="结束日期" type="date" value={to} min={from} max={today()} onChange={e => { if(e.target.value) setTo(e.target.value); }}/></div><a className="button export-button perm-export" href={`/api/export?${query}&market=${market}&side=${encodeURIComponent(side)}&brand=${encodeURIComponent(brand)}`}><Icon name="download" size={17}/>导出 Excel</a><button className="button focus-button" type="button" aria-pressed={tableFocused} onClick={() => setTableFocused(value => !value)}><Icon name={tableFocused ? 'close' : 'expand'} size={16}/>{tableFocused ? '退出放大' : '放大表格'}</button></div></div>
          <div className="table-filters"><div className="segmented side-toggle" role="group" aria-label="我方、竞品或分组">{(['own', 'competitor', ...groups.map(g => `group:${g}` as const)] as TableSide[]).map(value => <button key={value} type="button" className={side === value ? 'selected' : ''} aria-pressed={side === value} onClick={() => { setSide(value); setBrand(''); }}>{sideLabel(value)}<span>{sideCount(value)}</span></button>)}</div><label className="filter-select"><span>品牌</span><select value={brand} onChange={e => setBrand(e.target.value)} aria-label="按品牌筛选"><option value="">全部品牌</option>{brandOptions.map(name => <option key={name} value={name}>{name}</option>)}</select></label><label className="filter-select"><span>排序</span><select value={sort} onChange={e => setSort(e.target.value as 'default' | 'bsr')} aria-label="排序方式"><option value="default">默认顺序</option><option value="bsr">BSR 排名（{to.slice(5).replace('-', '/')}）</option></select></label><div className="filter-spacer"/><button type="button" className="text-button caption-toggle" aria-expanded={captionOpen} onClick={() => setCaptionOpen(v => !v)}>口径说明</button><div className="segmented view-toggle" role="group" aria-label="表格密度"><button type="button" className={compact ? 'selected' : ''} aria-pressed={compact} onClick={() => setCompact(true)}>紧凑</button><button type="button" className={!compact ? 'selected' : ''} aria-pressed={!compact} onClick={() => setCompact(false)}>详细</button></div><div className="segmented view-toggle" role="group" aria-label="日期顺序"><button type="button" className={newestFirst ? 'selected' : ''} aria-pressed={newestFirst} onClick={() => setNewestFirst(true)}>最新在左</button><button type="button" className={!newestFirst ? 'selected' : ''} aria-pressed={!newestFirst} onClick={() => setNewestFirst(false)}>最早在左</button></div></div>
          {captionOpen && <div className="table-caption"><span>BSR 取 Robotic Vacuums（德国站 Staubsaugroboter）小类排名，箭头对比前一天；美德两站分开排序，没有该榜单排名的商品排在最后。每个日期格只显示当天有效采集中的最低观察价，评分取当天最近完整记录。Coupon、CODE、结账优惠分别估算，选择最低一项，不叠加；估算不是已验证结算价。LD 等短时活动仍保留类型和时间，页面报价及优惠原文可点日期查看；Excel 保留明细。配送邮编：US {data?.settings.zip || '10001'} / DE {data?.settings.deZip || '10115'}。</span><span className="legend"><i/>颜色区分活动 <b/>数值有变化</span><span className="swipe-hint">表格可左右滑动查看日期 →</span></div>}
          <div className="table-scroll" ref={scrollRef}><table className="data-table unified-table"><thead><tr><th scope="col" className="product-cell">关注商品 <span>ASIN / 商品名称</span></th>{shownDays.map(day => <th scope="col" className={day === data?.today ? 'today-column' : ''} key={day}><strong>{day.slice(5).replace('-', ' / ')}</strong><span>{day === data?.today ? '今天' : new Date(`${day}T12:00:00`).toLocaleDateString('zh-CN', { weekday: 'short' })}</span></th>)}</tr></thead><tbody>
            {products.map(product => <tr key={product.asin}>{productCell(product)}{shownDays.map(day => dailyCell(product, day))}</tr>)}
          </tbody></table>{!data && <div className="empty-message">正在读取本地记录…</div>}{data && !products.length && <div className="empty-message">没有匹配的商品。可以添加 ASIN 或调整搜索。</div>}</div>
          <div className="table-bottom"><span>记录时间：北京时间 · 主价格取当天最低有效采集 · 评分取最近完整记录</span><span>失败不会覆盖已有有效记录</span></div>
        </section><footer>本地观察记录 · 采集时点的价格与活动，不代表全天所有变化。电脑休眠或程序退出时无法采集。</footer>
      </div>}
    </main>{notice && <div className="toast" role="status">{notice}</div>}
    {dialog === 'add' && <Modal title="新增关注商品" close={closeAdd}>
      <p className="muted">输入 ASIN 或商品链接，每行一个。链接按域名自动识别站点（amazon.com / .de / .co.jp / .com.mx）；只填 ASIN 的按下方站点添加。品牌默认由采集时的店铺链接自动识别。重复项会自动合并，已移除的商品会恢复关注。</p>
      <form onSubmit={async e => {
        e.preventDefault();
        if (await action(async () => { const result = await api<{ capture?: { started: boolean } }>('/api/products', 'POST', { input, market: addMarket, brand: addBrand.trim(), group: addGroup.trim() }); setNotice(result.capture?.started ? '已加入关注清单，正在采集新商品的价格，并在后台获取主图' : result.capture ? '已加入关注清单；当前采集结束后会自动采集新商品' : '已加入关注清单，正在后台获取主图'); })) {
          setInput(''); setAddBrand(''); setCustomBrand(false); setAddGroup(''); setDialog(addFromManage ? 'manage' : null);
        }
      }}>
        <textarea autoFocus rows={7} placeholder={'B0GDXV2KJ4\nhttps://www.amazon.com/dp/B0GGRSMXKN\nhttps://www.amazon.de/dp/B0HGG56797'} value={input} onChange={e => setInput(e.target.value)} required aria-label="ASIN 或商品链接"/>
        <label className="field-label add-market">只填 ASIN 时的站点<select value={addMarket} onChange={e => setAddMarket(e.target.value as Market)}>{markets.map(m => <option key={m} value={m}>{marketConfig[m].label} · {marketConfig[m].host.replace('www.', '')}</option>)}</select></label>
        <label className="field-label add-market">品牌<select value={customBrand ? '__custom' : addBrand} onChange={e => { const value = e.target.value; setCustomBrand(value === '__custom'); setAddBrand(value === '__custom' ? '' : value); }}><option value="">自动识别（推荐）</option>{allBrands.map(name => <option key={name} value={name}>{name}</option>)}<option value="__custom">自定义…</option></select></label>
        {customBrand && <input className="add-brand-input" value={addBrand} maxLength={40} placeholder="输入品牌名" onChange={e => setAddBrand(e.target.value)} aria-label="自定义品牌"/>}
        <label className="field-label add-market">分组<input list="product-groups" value={addGroup} maxLength={40} placeholder="留空 = 主表（我方 / 竞品）" onChange={e => setAddGroup(e.target.value)} aria-label="分组"/><small>填写分组名（如 乐谱灯）会在站点下单独成表</small></label>
        {detectedMarkets(input, addMarket).length > 0 && <p className="muted small">识别结果：{detectedMarkets(input, addMarket).map(([m, count]) => `${marketConfig[m].label} ${count} 个`).join('，')}</p>}
        {error && <p className="error">{error}</p>}
        <div className="modal-actions"><span className="muted small">每个站点最多关注 50 个 ASIN</span><div className="modal-actions-buttons"><button className="button" type="button" onClick={closeAdd}>{addFromManage ? '返回清单' : '取消'}</button><button className="button primary" disabled={busy}>确认新增</button></div></div>
      </form>
    </Modal>}
    {dialog === 'manage' && <Modal title="关注清单" close={() => setDialog(null)} wide>
      <div className="manage-toolbar"><div><strong>{marketConfig[market].label} · 已关注 {data?.products.filter(p => !p.removed && p.market === market).length ?? 0} / 50</strong><p>监控中 {marketProducts.length} · 已暂停 {data?.products.filter(p => !p.removed && !p.active && p.market === market).length ?? 0} · 切换页面上的站点标签可查看其他站点</p></div><button className="button primary perm-add" onClick={() => openAdd(true)}><Icon name="plus" size={16}/>新增关注</button></div>
      <div className="row-between manage-options"><p className="muted">暂停停止采集；移除后历史记录仍会保留。</p><label className="check-label"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)}/>显示已移除</label></div>
      <div className="manage-list">{data?.products.filter(p => p.market === market).map(p => <div className="manage-row" key={p.asin}>{p.image ? <img src={thumbUrl(p.image)!} alt="" loading="lazy"/> : <span className="image-placeholder">待获取</span>}<div><strong>{p.asin}</strong><p>{p.title || p.note || '尚未采集商品名'}</p>{p.note && p.title && <small>{p.note}</small>}</div><label className="brand-field perm-edit"><input key={`${p.asin}:${p.brand}`} defaultValue={p.brand} placeholder="品牌" maxLength={40} disabled={busy || p.removed} aria-label={`${p.asin} 品牌`} onBlur={e => { const value = e.target.value.trim(); if (value !== p.brand) void action(() => api(`/api/products/${p.asin}`, 'PATCH', { brand: value }), value ? `${p.asin} 品牌已设为 ${value}` : `已清除手动品牌，下次采集自动识别`); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/><small>{p.brandSource === 'manual' ? '手动' : p.brandSource === 'auto' ? '自动识别' : '待识别'}</small></label><label className="brand-field perm-edit"><input key={`${p.asin}:group:${p.productGroup || ''}`} list="product-groups" defaultValue={p.productGroup || ''} placeholder="主表" maxLength={40} disabled={busy || p.removed} aria-label={`${p.asin} 分组`} onBlur={e => { const value = e.target.value.trim(); if (value !== (p.productGroup || '')) void action(() => api(`/api/products/${p.asin}`, 'PATCH', { productGroup: value }), value ? `${p.asin} 已移到分组 ${value}` : `${p.asin} 已移回主表`); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/><small>分组</small></label>{p.removed ? <button className="button small-button perm-add" disabled={busy} onClick={() => action(() => api('/api/products', 'POST', { input: p.asin }), '已恢复关注')}>恢复</button> : <><button className="button small-button perm-edit" disabled={busy} onClick={() => action(() => api(`/api/products/${p.asin}`, 'PATCH', { active: !p.active }), p.active ? '已暂停' : '已启用')}>{p.active ? '暂停' : '启用'}</button><button className="text-button danger perm-remove" disabled={busy} onClick={() => action(() => api(`/api/products/${p.asin}`, 'PATCH', { removed: true }), '已移除，历史保留')}>移除</button></>}</div>)}</div>
      {error && <p className="error">{error}</p>}
    </Modal>}
    {dialog === 'settings' && settings && <Modal title="采集设置" close={() => setDialog(null)}><form onSubmit={async e => { e.preventDefault(); if (await action(() => api('/api/settings', 'PUT', settings), '设置已保存')) setDialog(null); }}>{markets.map(m => <label className="field-label" key={m}>{marketConfig[m].label}配送邮编<input value={settings.zips?.[m] ?? ''} required pattern={marketConfig[m].zipPattern.source.replace(/^\^|\$$/g, '')} aria-label={`${marketConfig[m].label}配送邮编`} onChange={e => setSettings({ ...settings, zips: { ...settings.zips, [m]: e.target.value } })}/><small>{marketConfig[m].zipHint}</small></label>)}<label className="field-label">评论采集时间<input value={reviewTimesText ?? settings.reviewTimes.join(', ')} required pattern="^\s*([01]\d|2[0-3]):[0-5]\d(\s*[,，、]\s*([01]\d|2[0-3]):[0-5]\d){0,3}\s*$" aria-label="评论采集时间" onChange={e => { setReviewTimesText(e.target.value); setSettings({ ...settings, reviewTimes: e.target.value.split(/[,，、\s]+/).filter(Boolean) }); }}/><small>北京时间，最多 4 个，用逗号分隔，默认 08:00, 20:00。每个时段每个商品采集一次。</small></label><label className="field-label">巡检基准时间<input type="time" value={settings.time} required onChange={e => setSettings({ ...settings, time: e.target.value })}/><small>每天一次时按此时间采集；高频巡检全天以此时间对齐，北京时间。</small></label><label className="field-label">价格巡检间隔<select value={settings.priceIntervalHours || 24} onChange={e => setSettings({ ...settings, priceIntervalHours: Number(e.target.value) as Settings['priceIntervalHours'] })}><option value={24}>每天一次</option><option value={4}>每 4 小时</option><option value={2}>每 2 小时</option><option value={1}>每 1 小时</option></select><small>仅价格与活动按此间隔巡检；评论按上方“评论采集时间”采集。电脑休眠时不会补齐漏掉的时段。</small></label><label className="check-label setting-check"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })}/>启用自动采集</label><label className="check-label setting-check"><input type="checkbox" checked={settings.silent} onChange={e => setSettings({ ...settings, silent: e.target.checked })}/>静默采集美国站、日本站价格和评论（德国站、墨西哥站价格使用可见 Chrome）</label><div className="info-box">价格采集浏览器保持未登录状态；评论采集使用独立的登录浏览器。Prime 仅记录页面公开展示的信息。关闭网页不会停止后台程序；退出启动程序或电脑休眠会中断采集，恢复后补采当天尚未完成的任务。</div>{run && <p className="warning-text">请先结束当前采集任务，再修改设置。</p>}{error && <p className="error">{error}</p>}<div className="modal-actions"><button className="button" type="button" onClick={() => action(() => api('/api/browser/open', 'POST'))}>打开采集浏览器</button><button className="button primary" disabled={busy || Boolean(run) || Boolean(data?.reviewBusy) || data?.settings.priceIntervalHours == null} title={data?.settings.priceIntervalHours == null ? "后台服务重启后可保存巡检间隔" : undefined}>保存设置</button></div></form><SalesSettings/></Modal>}
    <datalist id="product-groups">{allGroups.map(g => <option key={g} value={g}/>)}</datalist>
    {history && <History {...history} close={() => setHistory(null)}/>}
    {passwordOpen && account && <PasswordDialog role={account.role} close={() => setPasswordOpen(false)}/>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
