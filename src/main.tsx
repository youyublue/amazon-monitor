import React, { lazy, memo, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Dashboard, DashboardStatus, DailyCell, Market, Observation, Product, Run, Settings } from '../shared/types';
import { observedPromotionTypes, promotionLabels } from '../shared/promotions';
import { displayPrice, promotionColorType } from '../shared/pricing';
import { bestEstimatedOffer } from '../shared/discounts';
import { availabilitySignal } from '../shared/availability';
import { NotificationBell } from './notifications';
import { thumbUrl } from '../shared/thumb';
import { appTabs, tabLabels, type AccountAccess, type AppTab } from '../shared/roles';
import { isSalesChannel, type SalesChannel } from '../shared/sales';
import { aliStorefrontMonitoringEnabled } from '../shared/aliexpress';
import { countdownText, nextPriceSlot } from '../shared/schedule';
import { catalogVersion, dashboardRefresh, indexDailyCells, mergeTodayRefresh } from '../shared/dashboard-refresh';
import { isMarket, marketFromHost, markets, marketConfig } from '../shared/markets';
import { filterProducts, isOwnBrand, productGroups, roboticRank, sortByRoboticRank, tableProducts, type TableSide } from '../shared/catalog';
import { appearanceOptions, useAppearance } from './appearance';
import { clearApiCache, fetchCached, getCached, invalidateCache, prefetchCached, setCached } from './api-cache';
import { formatMoney, formatNumber, formatShanghaiClock, formatShanghaiDateTime, formatShanghaiDay } from './format';
import './theme.css';
import './style.css';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function preloadableLazy<T extends React.ComponentType<any>>(loader: () => Promise<{ default: T }>) {
  let Loaded: T | null = null;
  let promise: Promise<{ default: T }> | null = null;
  const preload = () => {
    if (!promise) promise = loader().then(mod => { Loaded = mod.default; return mod; });
    return promise;
  };
  const Lazy = lazy(preload);
  const Component = (props: React.ComponentProps<T>) => {
    const Target = (Loaded ?? Lazy) as React.ComponentType<React.ComponentProps<T>>;
    return <Target {...props}/>;
  };
  return { Component, preload };
}

const reviewsMod = preloadableLazy(() => import('./reviews').then(m => ({ default: m.ReviewPanel })));
const salesMod = preloadableLazy(() => import('./sales').then(m => ({ default: m.SalesPanel })));
const salesSettingsMod = preloadableLazy(() => import('./sales').then(m => ({ default: m.SalesSettings })));
const offsiteMod = preloadableLazy(() => import('./offsite').then(m => ({ default: m.OffsitePanel })));
const logisticsMod = preloadableLazy(() => import('./logistics').then(m => ({ default: m.LogisticsPanel })));
const aliMod = preloadableLazy(() => import('./aliexpress').then(m => ({ default: m.AliExpressPanel })));
const accountsMod = preloadableLazy(() => import('./accounts').then(m => ({ default: m.AccountsPanel })));
const passwordMod = preloadableLazy(() => import('./accounts').then(m => ({ default: m.PasswordDialog })));
const ReviewPanel = reviewsMod.Component;
const SalesPanel = salesMod.Component;
const SalesSettings = salesSettingsMod.Component;
const OffsitePanel = offsiteMod.Component;
const LogisticsPanel = logisticsMod.Component;
const AliExpressPanel = aliMod.Component;
const AccountsPanel = accountsMod.Component;
const PasswordDialog = passwordMod.Component;

const musicStandLightsGroup = '乐谱灯';
const musicStandLightsSide = `group:${musicStandLightsGroup}` as const;
const money = formatMoney;
const productUrl = (p: Product) => `https://${marketConfig[p.market].host}/dp/${p.asin}`;
const time = formatShanghaiDateTime;
// Pausing a marketplace until someone resumes it by hand is stored as a far-future day.
const pauseUntilResumed = '2099-12-31';
const today = () => formatShanghaiDay();
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;
const clockTime = formatShanghaiClock;
const legendTypes = ['PRIME_DISCOUNT', 'COUPON', 'LD', 'BD', 'LIMITED_DEAL', 'PROMOTION', 'CODE', 'CHECKOUT', 'GIFT', 'UNCLASSIFIED'] as const;
const legendLabels: Record<typeof legendTypes[number], string> = { PRIME_DISCOUNT: 'Prime', COUPON: 'Coupon', LD: 'LD', BD: 'BD', LIMITED_DEAL: '限时优惠', PROMOTION: '站内促销', CODE: '折扣码', CHECKOUT: '结账优惠', GIFT: '赠品', UNCLASSIFIED: '待核实' };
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
async function api<T = unknown>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { method, signal, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (response.status === 401 && data.login) { clearApiCache(); location.href = '/login'; throw new Error(data.error); }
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
  const url = `/api/history/${product.asin}?day=${day}`;
  const [items, setItems] = useState<Observation[] | null>(() => getCached<Observation[]>(url) ?? null); const [error, setError] = useState('');
  // The latest few attempts first; older ones on request so a busy day opens quickly.
  const [shownCount, setShownCount] = useState(3);
  useEffect(() => {
    const controller = new AbortController();
    fetchCached<Observation[]>(url, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setItems(result); })
      .catch(e => { if (!controller.signal.aborted && (e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => controller.abort();
  }, [url]);
  return <Modal title={`${day} · 采集记录`} close={close} wide>
    <div className="history-product">{product.image ? <img src={thumbUrl(product.image)!} alt=""/> : <span className="image-placeholder">待获取</span>}<div><strong>{product.asin}</strong><p>{product.title || product.note || '尚未取得商品名称'}</p><a href={productUrl(product)} target="_blank" rel="noreferrer">在 {marketConfig[product.market].host.replace('www.', '')} 查看</a></div></div>
    <p className="muted small">北京时间</p>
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
        <dl>{o.strikethroughPresent == null && <><dt>前台划线价</dt><dd>未核实（旧记录或价格区缺失）{o.referencePriceCents != null && `；${o.referencePriceLabel || '参考价'} ${money(o.referencePriceCents, o.currency)}，划线状态未核实`}</dd></>}{o.market === 'JP' && <><dt>积分</dt><dd>{o.pointsText || '页面未显示'}</dd></>}<dt>BSR 排名</dt><dd>{o.bsrRanks?.length ? o.bsrRanks.map(r => `#${r.rank.toLocaleString()} ${r.category}`).join(' · ') : o.bsrText === undefined ? '旧记录未采集' : '页面未显示'}</dd><dt>活动状态</dt><dd>{activity[o.activity]}</dd><dt>活动类型</dt><dd>{observedPromotionTypes(o).map(type => promotionLabels[type]).join(' · ') || '—'}</dd><dt>Deal / Prime 原文</dt><dd>{o.dealText || '—'}</dd>{o.dealSignalText ? <><dt>倒计时 / 抢购进度</dt><dd>{o.dealSignalText}</dd></> : null}<dt>Coupon 原文</dt><dd>{o.couponText || '—'}</dd><dt>折扣 CODE 原文</dt><dd>{o.codeText || '—'}</dd><dt>结账优惠原文</dt><dd>{o.checkoutText || '—'}</dd>{o.giftText ? <><dt>赠品原文</dt><dd>{o.giftText}</dd></> : null}<dt>最低单项优惠估算</dt><dd>{money(estimate?.cents, o.currency)}{estimate && `（${promotionLabels[estimate.source === 'coupon' ? 'COUPON' : estimate.source === 'code' ? 'CODE' : 'CHECKOUT']}；未验证结算，不叠加优惠）`}</dd><dt>可售状态</dt><dd>{o.availability || '未取得'}</dd></dl>
        {o.missing.length > 0 && <p className="warning-text">缺失：{o.missing.map(f => missingNames[f] || f).join('、')}</p>}
      </>}
      {o.evidence?.image && <details open={o.status === 'blocked' && o.id === items?.[0]?.id}><summary>查看本次商品截图{Object.values(o.evidence.sources).includes('ocr') ? ' · 含 OCR 补充字段' : ''}</summary><a href={`/api/evidence/${o.id}/image`} target="_blank" rel="noreferrer"><img className="evidence-image" src={`/api/evidence/${o.id}/image`} alt={`${o.asin} 于 ${time(o.capturedAt)} 的商品页面截图`} loading="lazy"/></a></details>}
      {o.evidence?.warning && <p className="muted small">{o.evidence.warning}</p>}
      {Boolean(o.evidence?.ocr.length) && <details><summary>查看截图识别原文</summary><pre>{o.evidence!.ocr.map(l => l.text).join('\n')}</pre></details>}
      {o.raw && <details><summary>查看页面字段原文</summary><pre>{JSON.stringify(o.raw, null, 2)}</pre></details>}
    </article>; })}{items && items.length > shownCount && <button type="button" className="button more-button" onClick={() => setShownCount(n => n + 10)}>显示更早的 {Math.min(10, items.length - shownCount)} 条（共 {items.length} 条）</button>}</div>
  </Modal>;
}
function NextRunHint({ monitorStatus, run }: { monitorStatus: DashboardStatus | null; run: Run | null | undefined }) {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setClock(Date.now()); }, 30000);
    return () => clearInterval(timer);
  }, []);
  if (!monitorStatus) return null;
  const every = (monitorStatus.settings.priceIntervalHours || 24) === 24 ? '每天一次' : `每 ${monitorStatus.settings.priceIntervalHours} 小时`;
  let info: { text: string; title: string };
  if (!monitorStatus.settings.enabled) info = { text: '自动采集已关闭', title: '可在“采集设置”中开启' };
  else if (run?.status === 'running') info = { text: '正在采集', title: `价格巡检${every}` };
  else if (run?.status === 'paused') info = { text: '采集已暂停', title: `价格巡检${every}` };
  else {
    const next = nextPriceSlot(new Date(clock), monitorStatus.settings.time, monitorStatus.settings.priceIntervalHours || 24);
    const tomorrow = formatShanghaiDay(next) !== today();
    info = { text: `下次巡检 ${tomorrow ? '明天 ' : ''}${clockTime(next.toISOString())}`, title: `${countdownText(next.getTime() - clock)} · 价格巡检${every} · 北京时间 · 服务 Mac 保持运行时执行` };
  }
  return <span className="next-run" title={info.title}>{info.text}</span>;
}

interface PriceRowProps {
  product: Product;
  latestObs: Observation | null;
  shownDays: string[];
  todayDay: string | undefined;
  recentDayA: string | undefined;
  recentDayB: string | undefined;
  cellMap: Map<string, DailyCell>;
  prevCellMap: Map<string, DailyCell>;
  compact: boolean;
  isEditingBrand: boolean;
  busy: boolean;
  collectDisabled: boolean;
  collectTitle: string;
  onStartEditBrand: (asin: string) => void;
  onSaveBrand: (asin: string, value: string, prevBrand: string) => void;
  onCancelEditBrand: () => void;
  onCollectOne: (asin: string) => void;
  onInspect: (product: Product, day: string) => void;
}

const PriceRow = memo(function PriceRow({
  product, latestObs, shownDays, todayDay, recentDayA, recentDayB, cellMap, prevCellMap, compact,
  isEditingBrand, busy, collectDisabled, collectTitle, onStartEditBrand, onSaveBrand, onCancelEditBrand, onCollectOne, onInspect,
}: PriceRowProps) {
  const latestRank = roboticRank(latestObs?.bsrRanks);
  const latestDay = recentDayB ?? recentDayA;
  return <tr>
    <th scope="row" className="product-cell"><div className="product-wrap">{product.image ? <img src={thumbUrl(product.image)!} alt="" loading="lazy"/> : <span className="image-placeholder">待获取</span>}<div className="product-meta"><div className="product-line"><a className="asin-link" href={productUrl(product)} target="_blank" rel="noreferrer">{product.asin}</a>{isEditingBrand
      ? <input className="brand-inline" autoFocus defaultValue={product.brand} maxLength={40} placeholder="品牌，留空则自动识别" aria-label={`${product.asin} 品牌`}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.dataset.cancel = '1'; e.currentTarget.blur(); } }}
          onBlur={e => { const cancelled = e.currentTarget.dataset.cancel === '1'; const value = e.currentTarget.value.trim(); onCancelEditBrand(); if (!cancelled && value !== product.brand) onSaveBrand(product.asin, value, product.brand); }}/>
      : <button type="button" className={`brand-chip ${product.brand ? isOwnBrand(product.brand) ? 'own' : '' : 'pending'}`} title={`${product.brandSource === 'manual' ? '手动设置' : product.brandSource === 'auto' ? '自动识别' : '尚未识别'} · 点击修改品牌`} disabled={busy || product.removed} onClick={() => onStartEditBrand(product.asin)}>{product.brand || '品牌待识别'}</button>}</div>
      <p className="product-title" title={product.title}>{product.title || product.note || '等待首次采集商品名'}</p>
      {latestObs && <div className="product-stats">★ <b>{latestObs.rating?.toFixed(1) ?? '—'}</b> · <b>{latestObs.ratingsCount == null ? '—' : `${latestObs.ratingsApproximate ? '约' : ''}${formatNumber(latestObs.ratingsCount)}`}</b> 评{latestRank ? <> · BSR <b>#{formatNumber(latestRank.rank)}</b></> : null}</div>}
      {(product.removed || !product.active) && <span className="tiny-status">{product.removed ? '已移除 · 历史保留' : product.note || '已暂停'}</span>}
      <button className="product-update perm-collect" type="button" aria-label={`只更新 ${product.asin}`} title={collectTitle} disabled={collectDisabled} onClick={() => onCollectOne(product.asin)}>单独更新</button></div></div></th>
    {shownDays.map(day => {
      const key = `${product.asin}:${day}`;
      const cell = cellMap.get(key);
      const o = cell?.selected;
      const priced = cell?.lowestPrice || o;
      const fallback = cell?.availability === undefined ? [cell?.latest, cell?.selected]
        .filter((item): item is Observation => item != null)
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
        .find(item => availabilitySignal(item) !== null) : undefined;
      const availability = cell?.availability === undefined && fallback ? { outOfStock: availabilitySignal(fallback) === true, capturedAt: fallback.capturedAt, rawText: fallback.availability } : cell?.availability;
      const outOfStock = availability?.outOfStock === true;
      const earlierPrice = outOfStock && priced && availability.capturedAt > priced.capturedAt;
      const types = priced ? observedPromotionTypes(priced) : [];
      const otherPromotions = (cell?.observedPromotions || []).filter(p => !types.includes(p.type));
      const prevCell = prevCellMap.get(key) ?? null;
      const prev = prevCell?.selected;
      const prevPriced = prevCell?.lowestPrice || prev;
      const shown = priced ? displayPrice(priced) : null;
      const tone = priced ? promotionColorType(priced) : null;
      const previousShown = prevPriced ? displayPrice(prevPriced) : null;
      const sameZip = o && prev && o.zip === prev.zip;
      const priceDelta = priced && prevPriced && priced.zip === prevPriced.zip && shown?.cents != null && previousShown?.cents != null && priced.currency === prevPriced.currency ? shown.cents - previousShown.cents : null;
      const ratingDelta = sameZip && o.rating != null && prev.rating != null ? Math.round((o.rating - prev.rating) * 10) / 10 : null;
      const countDelta = sameZip && o.ratingsCount != null && prev.ratingsCount != null && !o.ratingsApproximate && !prev.ratingsApproximate ? o.ratingsCount - prev.ratingsCount : null;
      const rank = roboticRank(o?.bsrRanks); const prevRank = roboticRank(prev?.bsrRanks);
      const rankDelta = rank && prevRank && o?.market === prev?.market ? prevRank.rank - rank.rank : null;
      const notes: React.ReactNode[] = [];
      if (o) {
        if (rank && (!compact || rankDelta)) notes.push(<span key="bsr" title={o.bsrText}>BSR #{formatNumber(rank.rank)}{rankDelta ? <b className={rankDelta > 0 ? 'pos' : 'neg'}> {rankDelta > 0 ? '▲' : '▼'}{formatNumber(Math.abs(rankDelta))}</b> : null}</span>);
        else if (!rank && !compact && o.bsrRanks?.length) notes.push(<span key="bsr" title={`不在扫地机小类榜单，不参与排序。${o.bsrText}`}>其他榜单 #{formatNumber(o.bsrRanks[o.bsrRanks.length - 1].rank)}</span>);
        if (o.pointsText) notes.push(<span key="points" title={o.pointsText}>积分 {o.pointsRate != null ? `${o.pointsRate}%` : o.pointsText}</span>);
        if (!compact) notes.push(<span key="rating">★ {o.rating?.toFixed(1) ?? '—'} · {o.ratingsCount == null ? '—' : `${o.ratingsApproximate ? '约' : ''}${formatNumber(o.ratingsCount)}`} 评</span>);
        if (ratingDelta) notes.push(<span key="rating-change">评分 {prev!.rating!.toFixed(1)} → <b className={ratingDelta > 0 ? 'pos' : 'neg'}>{o.rating!.toFixed(1)}</b></span>);
        if (countDelta) notes.push(<span key="count-change">评论 {countDelta > 0 ? '+' : '−'}{formatNumber(Math.abs(countDelta))}</span>);
      }
      const issue = cell ? !['complete', 'partial'].includes(cell.latest.status) : false;
      const showFooter = Boolean(cell && !compact && (issue || cell.selected?.status !== 'complete' || cell.attempts !== 1));
      const isRecent = day === recentDayA || day === recentDayB;
      return <td key={day} data-day={`${md(day)}${day === todayDay ? ' 今天' : ''}`} className={[day === todayDay && 'today', isRecent && 'recent', day === latestDay && 'latest', tone && `promotion-tone-${tone.toLowerCase()}`, outOfStock && 'out-of-stock-cell'].filter(Boolean).join(' ')}>
        <button className="daily-button" onClick={() => onInspect(product, day)} aria-label={`${product.asin} ${day} 查看价格、活动、评分和评价记录`}>
          {outOfStock && <span className="stockout" title={availability.rawText}>无库存 · {clockTime(availability.capturedAt)}</span>}
          {o && priced && shown ? <>
            {!compact && <span className="price-label">当天最低 · {shown.label.replace(/^当前价 · /, '')}{priced.id !== o.id ? ` · ${clockTime(priced.capturedAt)} 采集` : ''}{earlierPrice ? ' · 较早采集' : ''}</span>}
            <span className={`cell-price${shown.promoted ? ' promoted' : ''}${priceDelta ? ' changed' : ''}`}>{money(shown.cents, priced.currency)}{priceDelta ? <span className="delta">{priceDelta < 0 ? '−' : '+'}{money(Math.abs(priceDelta), priced.currency).replace(/[^\d.,]/g, '')}</span> : null}</span>
            <span className="cell-sub">{priced.strikethroughPresent === true && priced.referencePriceCents != null && <s title={priced.referencePriceLabel || '划线价'}>{money(priced.referencePriceCents, priced.currency)}</s>}
              {types.length ? <span className="offer-tags">{types.map(type => <span className={`offer-tag type-${type.toLowerCase()}`} key={type}>{promotionLabels[type]}</span>)}</span> : <span className={`no-offer${priced.activity === 'unknown' ? ' warn' : ''}`}>{priced.activity === 'unknown' ? '活动未知' : '无活动'}</span>}
              {!compact && priced.strikethroughPresent === false && <span>无划线价</span>}{!compact && priced.strikethroughPresent === true && priced.referencePriceCents == null && <span>有划线价 · 金额未取得</span>}</span>
            {otherPromotions.length > 0 && <span className="cell-notes earlier-offers"><span>另见 <span className="offer-tags">{otherPromotions.map(p => <span className={`offer-tag type-${p.type.toLowerCase()}`} key={p.type}>{promotionLabels[p.type]} {clockTime(p.observedAt)}</span>)}</span></span></span>}
            {notes.length > 0 && <span className="cell-notes">{notes}</span>}
          </> : <span className={cell ? 'no-value warning-text' : 'no-value'}>{cell ? '采集异常' : '—'}{cell && <small>点击查看原因</small>}</span>}
          {showFooter && cell && <span className={`cell-foot ${issue ? 'warning-text' : ''}`}>{issue ? '最新尝试异常 · ' : cell.selected?.status === 'partial' ? '部分缺失 · ' : ''}{cell.attempts} 次记录</span>}
        </button>
      </td>;
    })}
  </tr>;
});

function App() {
  const [appearance, chooseAppearance] = useAppearance();
  const [requestedView, setView] = useState<AppTab | 'accounts'>('overview');
  const [session, setSession] = useState<{ account: AccountAccess; reviewUnread: number } | null>(null);
  const [sessionError, setSessionError] = useState('');
  const [sessionRevision, setSessionRevision] = useState(0);
  const refreshSession = () => setSessionRevision(value => value + 1);
  const account = session?.account;
  const isSuperAdmin = account?.role === 'super_admin';
  const canManageAccounts = isSuperAdmin || (account?.role === 'admin' && account.permissions.accounts);
  const pages = appTabs.filter(tab => account?.tabs[tab]);
  const view = (requestedView === 'accounts' ? canManageAccounts : pages.includes(requestedView))
    ? requestedView : (pages[0] ?? (canManageAccounts ? 'accounts' : null));
  const overviewAllowed = Boolean(account?.tabs.overview);
  const prevAccountKey = useRef<string | null>(null);
  useEffect(() => {
    const key = account ? `${account.username}:${account.role}` : null;
    if (prevAccountKey.current !== null && key !== prevAccountKey.current) clearApiCache();
    prevAccountKey.current = key;
  }, [account?.username, account?.role]);
  useEffect(() => {
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await api<{ account: AccountAccess; reviewUnread: number }>('/api/account');
        if (!disposed) {
          setSession(current => JSON.stringify(current) === JSON.stringify(result) ? current : result);
          setSessionError('');
        }
      } catch (e) {
        if (!disposed) setSessionError((e as Error).message);
      } finally { pending = false; }
    };
    void refresh();
    const interval = setInterval(refresh, 4000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => { disposed = true; clearInterval(interval); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); };
  }, [sessionRevision]);
  useEffect(() => { if (view && view !== requestedView) setView(view); }, [view, requestedView]);
  const [monitorSection, setMonitorSection] = useState<'amazon' | 'musicStandLights' | 'aliexpress'>(() => {
    if (!aliStorefrontMonitoringEnabled) return 'amazon';
    try { return localStorage.getItem('asin-diary:ali-open') === '1' ? 'aliexpress' : 'amazon'; } catch { return 'amazon'; }
  });
  const aliOpen = monitorSection === 'aliexpress';
  const musicStandLightsOpen = monitorSection === 'musicStandLights';
  useEffect(() => {
    if (!aliStorefrontMonitoringEnabled) return;
    try { localStorage.setItem('asin-diary:ali-open', aliOpen ? '1' : '0'); } catch { /* private mode */ }
  }, [aliOpen]);
  const [salesMarket, setSalesMarket] = useState<SalesChannel>(() => { try { const saved = localStorage.getItem('asin-diary:sales-site'); return isSalesChannel(saved) ? saved : 'US'; } catch { return 'US'; } }); const [passwordOpen, setPasswordOpen] = useState(false);
  const [reviewFocus, setReviewFocus] = useState<{ asin: string; reviewId: string | null; nonce: number } | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [monitorStatus, setMonitorStatus] = useState<DashboardStatus | null>(null);
  const [catalog, setCatalog] = useState<Product[] | null>(null);
  const [dashboardError, setDashboardError] = useState('');
  const [from, setFrom] = useState(shift(today(), -29)); const [to, setTo] = useState(today());
  const [search, setSearch] = useState(''); const [archived, setArchived] = useState(false);
  const [dialog, setDialog] = useState<'add' | 'manage' | 'settings' | null>(null);
  const [addFromManage, setAddFromManage] = useState(false);
  const [history, setHistory] = useState<{ product: Product; day: string } | null>(null);
  const [browserStatus, setBrowserStatus] = useState<BrowserStatus | null>(null);
  const [tableFocused, setTableFocused] = useState(false);
  const [amazonMarket, setAmazonMarket] = useState<Market>(() => { try { const saved = localStorage.getItem('asin-diary:market'); return isMarket(saved) ? saved : 'US'; } catch { return 'US'; } });
  const [musicStandLightsMarket, setMusicStandLightsMarket] = useState<Market>('US');
  const market = musicStandLightsOpen ? musicStandLightsMarket : amazonMarket;
  const [side, setSide] = useState<TableSide>('own'); const [brand, setBrand] = useState(''); const [sort, setSort] = useState<'default' | 'bsr'>('default');
  const tableSide = musicStandLightsOpen ? musicStandLightsSide : side;
  const [compact, setCompact] = useState(() => { try { return localStorage.getItem('asin-diary:density') !== 'detail'; } catch { return true; } });
  // Newest day in the first column by default; the order is a per-browser convenience.
  const [newestFirst, setNewestFirst] = useState(() => { try { return localStorage.getItem('asin-diary:day-order') !== 'oldest'; } catch { return true; } });
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const [captionOpen, setCaptionOpen] = useState(false); const [optionsOpen, setOptionsOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<string | null>(null);
  useEffect(() => { try { localStorage.setItem('asin-diary:market', amazonMarket); } catch { /* The market tab is only a per-browser convenience. */ } }, [amazonMarket]);
  useEffect(() => { try { localStorage.setItem('asin-diary:density', compact ? 'compact' : 'detail'); } catch { /* Density is only a per-browser convenience. */ } }, [compact]);
  useEffect(() => { try { localStorage.setItem('asin-diary:day-order', newestFirst ? 'newest' : 'oldest'); } catch { /* Day order is only a per-browser convenience. */ } }, [newestFirst]);
  const [input, setInput] = useState(''); const [addGroup, setAddGroup] = useState(''); const [reviewTimesText, setReviewTimesText] = useState<string | null>(null); const [reviewMarketTimesText, setReviewMarketTimesText] = useState<Partial<Record<Market, string>>>({}); const [addMarket, setAddMarket] = useState<Market>('US'); const [addBrand, setAddBrand] = useState(''); const [customBrand, setCustomBrand] = useState(false); const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0); const scrollRef = useRef<HTMLDivElement>(null); const scrollKey = useRef('');
  const query = `from=${from}&to=${to}&archived=${archived}`;
  const dataRef = useRef<{ query: string; value: Dashboard; loadedAt: number; revision: number } | null>(null);
  const catalogRef = useRef<{ archived: boolean; version: string | null } | null>(null);
  const watchPrices = view === 'overview' && !aliOpen;
  const watchCatalog = view === 'overview' || dialog === 'manage' || dialog === 'add';
  const settingsOpen = dialog === 'settings';
  useEffect(() => {
    if (!overviewAllowed) {
      dataRef.current = null;
      catalogRef.current = null;
      setData(null);
      setCatalog(null);
      setMonitorStatus(null);
      setDashboardError('');
      setDialog(null);
      setHistory(null);
      setTableFocused(false);
      return;
    }
    if (!watchCatalog && !settingsOpen) return;
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    const receiveStatus = (next: DashboardStatus, products?: Product[]) => {
      setMonitorStatus(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
      if (settingsOpen) setSettings(draft => draft ?? { ...next.settings });
      if (!products) return;
      const version = catalogVersion(next);
      if (version && catalogRef.current?.archived === archived && catalogRef.current.version === version) return;
      catalogRef.current = { archived, version };
      setCatalog(products);
    };
    const load = async (full: boolean, day = today()): Promise<void> => {
      const search = full ? query : `from=${day}&to=${day}&archived=${archived}`;
      const url = `/api/dashboard?${search}`;
      if (full && dataRef.current?.query !== query) {
        const warm = getCached<Dashboard>(url);
        if (warm) {
          const { products, days: _d, cells: _c, ...status } = warm;
          receiveStatus(status, products);
          dataRef.current = { query, value: warm, loadedAt: Date.now(), revision };
          setData(warm);
        }
      }
      const result = await fetchCached<Dashboard>(url, { signal });
      if (signal.aborted) return;
      const current = dataRef.current;
      const next = full ? result : mergeTodayRefresh(current?.value ?? null, result, { from, to });
      if (!next) return load(true);
      if (!full) setCached(`/api/dashboard?${query}`, next, null);
      const { products, days, cells, ...status } = result;
      receiveStatus(status, products);
      dataRef.current = { query, value: next, loadedAt: full ? Date.now() : current!.loadedAt, revision };
      setData(next);
    };
    const refresh = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const current = dataRef.current;
        if (watchPrices && current?.query !== query) {
          await load(true);
        } else if (watchPrices && current && !current.value.revisions) {
          // The old backend only supports price snapshots.
          await load(current.revision !== revision || Date.now() - current.loadedAt > 5 * 60000);
        } else {
          const knownCatalog = catalogRef.current?.archived === archived ? catalogRef.current.version : null;
          const catalogQuery = watchCatalog ? `&catalog=${encodeURIComponent(knownCatalog ?? '')}` : '';
          const { products, ...status } = await api<DashboardStatus & { products?: Product[] }>(`/api/dashboard/status?${query}${catalogQuery}`, 'GET', undefined, signal);
          if (signal.aborted) return;
          const refreshPrices = watchPrices && current ? dashboardRefresh(current.value, status, { from, to }) : null;
          if (refreshPrices) await load(refreshPrices === 'full', status.today);
          else receiveStatus(status, products);
        }
        if (!signal.aborted) setDashboardError('');
      } catch (e) {
        if (!signal.aborted) setDashboardError((e as Error).message);
      } finally { pending = false; }
    };
    void refresh();
    const interval = setInterval(refresh, 4000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      controller.abort();
    };
  }, [query, from, to, archived, revision, overviewAllowed, watchPrices, watchCatalog, settingsOpen]);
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
  const action = useCallback(async (fn: () => Promise<unknown>, success = '') => {
    setBusy(true); setError('');
    try {
      await fn();
      invalidateCache('/api/dashboard');
      invalidateCache('/api/history/');
      setRevision(v => v + 1);
      if (success) setNotice(success);
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }, []);
  const deferredSearch = useDeferredValue(search);
  const { cellMap, prevCellMap, latestReadingMap } = useMemo(() => indexDailyCells(data?.cells, data?.days, to), [data?.cells, data?.days, to]);
  const amazonCatalog = useMemo(() => (catalog ?? []).filter(p => p.productGroup !== musicStandLightsGroup), [catalog]);
  const musicStandLightsCatalog = useMemo(() => (catalog ?? []).filter(p => p.productGroup === musicStandLightsGroup), [catalog]);
  const sectionCatalog = musicStandLightsOpen ? musicStandLightsCatalog : amazonCatalog;
  const marketCatalog = useMemo(() => sectionCatalog.filter(p => p.market === market), [sectionCatalog, market]);
  const searched = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return q ? marketCatalog.filter(p => `${p.asin} ${p.title} ${p.note} ${p.brand || ''}`.toLowerCase().includes(q)) : marketCatalog;
  }, [marketCatalog, deferredSearch]);
  const table = useMemo(() => tableProducts(searched, market, tableSide), [searched, market, tableSide]);
  const brandOptions = useMemo(() => {
    const brands = tableProducts(marketCatalog, market, tableSide).filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand] as const);
    return [...new Map(brands).values()].sort((a, b) => a.localeCompare(b));
  }, [marketCatalog, market, tableSide]);
  const selectedBrand = brandOptions.find(name => name.toUpperCase() === brand.toUpperCase()) ?? '';
  const allBrands = useMemo(() => [...new Map((catalog || []).filter(p => p.brand).map(p => [p.brand.toUpperCase(), p.brand])).values()].sort((a, b) => a.localeCompare(b)), [catalog]);
  const filtered = useMemo(() => filterProducts(table, { group: 'all', brand: selectedBrand }), [table, selectedBrand]);
  const products = useMemo(() => !musicStandLightsOpen && sort === 'bsr' ? sortByRoboticRank(filtered, asin => roboticRank(cellMap.get(`${asin}:${to}`)?.selected?.bsrRanks)?.rank ?? null) : filtered, [filtered, musicStandLightsOpen, sort, cellMap, to]);
  const shownDays = useMemo(() => newestFirst ? [...(data?.days || [])].reverse() : data?.days || [], [data?.days, newestFirst]);
  const marketCounts = useMemo(() => {
    const counts: Partial<Record<Market, number>> = {};
    for (const p of amazonCatalog) counts[p.market] = (counts[p.market] || 0) + 1;
    return counts;
  }, [amazonCatalog]);
  const marketCount = (m: Market) => marketCounts[m] || 0;
  const groups = useMemo(() => productGroups(amazonCatalog, amazonMarket), [amazonCatalog, amazonMarket]);
  const allGroups = useMemo(() => [...new Set([musicStandLightsGroup, ...markets.flatMap(m => productGroups(amazonCatalog, m))])], [amazonCatalog]);
  const sideOptions = useMemo<TableSide[]>(() => ['own', 'competitor', ...groups.map(g => `group:${g}` as const)], [groups]);
  const sideCounts = useMemo(() => Object.fromEntries(sideOptions.map(v => [v, tableProducts(searched, market, v).length])) as Record<TableSide, number>, [sideOptions, searched, market]);
  useEffect(() => { if (catalog && side.startsWith('group:') && !groups.includes(side.slice(6))) setSide('own'); }, [catalog, side, groups]);
  const sideLabel = (value: TableSide) => value === 'own' ? '我方' : value === 'competitor' ? '竞品' : value.slice(6);
  const marketProducts = useMemo(() => marketCatalog.filter(p => !p.removed && p.active), [marketCatalog]);
  const marketLabel = `${marketConfig[market].label}${musicStandLightsOpen ? ` · ${musicStandLightsGroup}` : ''}`;
  const openAmazonMarket = (nextMarket: Market) => {
    if (musicStandLightsOpen) setSearch('');
    setMonitorSection('amazon'); setAmazonMarket(nextMarket); setBrand('');
  };
  const openMusicStandLights = (nextMarket = musicStandLightsMarket) => {
    if (!musicStandLightsOpen) setSearch('');
    setMonitorSection('musicStandLights'); setMusicStandLightsMarket(nextMarket); setBrand('');
  };
  const run = monitorStatus?.run; const last = run || monitorStatus?.lastRun;
  const pausedAsin = run?.status === 'paused' ? run.asins[run.nextIndex] : undefined;
  const pendingDeferredAsins = run?.deferredAsins?.filter(asin => run.asins.indexOf(asin) >= run.nextIndex) || [];
  // Collection settings (and the LingXing config in them) are for the super admin only.
  useEffect(() => { if (!menu) return; const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); }; addEventListener('keydown', close); return () => removeEventListener('keydown', close); }, [menu]);
  const openMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (menu) { setMenu(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - 220, innerWidth - 228)) });
  };
  const fromMenu = (fn: () => void) => () => { setMenu(null); fn(); };
  const collectorNeedsRestart = run?.pauseReason === 'verification' && monitorStatus?.collectorVerificationVersion !== 3;
  // The page was updated but the background program still runs an older version.
  const backendOutdated = collectorNeedsRestart || Boolean(monitorStatus && (monitorStatus.reviewEventsVersion !== 2 || monitorStatus.settings.priceIntervalHours == null || monitorStatus.queueDeferralVersion !== 2 || monitorStatus.checkoutDetectionVersion !== 1 || monitorStatus.dailyLowestPriceVersion !== 1 || monitorStatus.brandVersion !== 2 || monitorStatus.marketsVersion !== 1 || monitorStatus.germanVisibleVersion !== 1));
  const currentBrowserStatus = browserStatus && browserStatus.runId === run?.id && browserStatus.asin === pausedAsin ? browserStatus : null;
  const pausedProduct = catalog?.find(p => p.asin === pausedAsin);
  const verificationReady = Boolean(currentBrowserStatus?.open && currentBrowserStatus.visible && currentBrowserStatus.pages.some(page => page.state === 'product' && page.asin === pausedAsin));
  const retryAsins = monitorStatus?.retryAsins || [];
  // On phones each product shows the two newest days of the range.
  const recentDays = useMemo(() => (data?.days || []).filter(d => d <= to).slice(-2), [data?.days, to]);
  const openSettings = () => {
    setError('');
    setSettings(null);
    setReviewTimesText(null);
    setReviewMarketTimesText({});
    setDialog('settings');
  };
  const openAdd = (fromManage: boolean) => {
    setInput(''); setError(''); setAddMarket(market); setAddGroup(musicStandLightsOpen ? musicStandLightsGroup : '');
    setAddBrand(''); setCustomBrand(false); setAddFromManage(fromManage); setDialog('add');
  };
  const closeAdd = () => { setError(''); setDialog(addFromManage ? 'manage' : null); };
  const inspect = useCallback((product: Product, day: string) => setHistory({ product, day }), []);
  const handleStartEditBrand = useCallback((asin: string) => setEditingBrand(asin), []);
  const handleCancelEditBrand = useCallback(() => setEditingBrand(null), []);
  const handleSaveBrand = useCallback((asin: string, value: string, _prevBrand: string) => {
    void action(() => api(`/api/products/${asin}`, 'PATCH', { brand: value }), value ? `${asin} 品牌已设为 ${value}` : `已清除 ${asin} 的手动品牌，下次采集自动识别`);
  }, [action]);
  const handleCollectOne = useCallback((asin: string) => {
    void action(() => api('/api/runs', 'POST', { asins: [asin] }), `已开始单独更新 ${asin}`);
  }, [action]);
  const preloadTab = useCallback((tab: AppTab | 'accounts') => {
    if (tab === 'reviews') {
      void reviewsMod.preload();
      let savedAsin = '';
      try { savedAsin = localStorage.getItem('asin-diary:review-asin') || ''; } catch { /* ignore */ }
      prefetchCached(savedAsin ? `/api/reviews/dashboard?asin=${encodeURIComponent(savedAsin)}` : '/api/reviews/dashboard');
    } else if (tab === 'sales') {
      void salesMod.preload();
      prefetchCached(`/api/sales?market=${encodeURIComponent(salesMarket)}&days=30`);
    } else if (tab === 'offsite') {
      void offsiteMod.preload();
      prefetchCached('/api/offsite/brief');
    } else if (tab === 'logistics') {
      void logisticsMod.preload();
      prefetchCached('/api/logistics/book?market=US');
      prefetchCached('/api/logistics/sync?market=US');
    } else if (tab === 'accounts') {
      void accountsMod.preload();
    }
  }, [salesMarket]);
  const preloadAli = useCallback(() => {
    void aliMod.preload();
    prefetchCached('/api/aliexpress');
  }, []);
  // Warm secondary tab code chunks in idle time after initial load so first click is instant.
  useEffect(() => {
    if (!account) return;
    const warm = () => {
      if (account.tabs.reviews) void reviewsMod.preload();
      if (account.tabs.sales) void salesMod.preload();
      if (account.tabs.offsite) void offsiteMod.preload();
      if (account.tabs.logistics) void logisticsMod.preload();
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) {
      const id = idle(warm, { timeout: 2500 });
      return () => (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warm, 1500);
    return () => clearTimeout(timer);
  }, [account]);
  // Buttons for what this account may not do are hidden (the server refuses them anyway).
  const denied = account ? (Object.entries(account.permissions) as [string, boolean][]).filter(([, on]) => !on).map(([key]) => ` no-${key}`).join('') : '';
  const failed = !run && last ? last.failures : 0;
  // Under the title: the products the last run could not collect, by site; each opens that day's record (with the reason).
  const failedProducts = useMemo(() => (catalog || []).filter(p => retryAsins.includes(p.asin)), [catalog, retryAsins]);
  const finding = failed > 0 && last && failedProducts.length ? <>上一轮采集失败：{markets.filter(m => failedProducts.some(p => p.market === m)).map((m, i) => <React.Fragment key={m}>{i ? ' · ' : ''}{marketConfig[m].shortLabel} {failedProducts.filter(p => p.market === m).map((p, j) => <React.Fragment key={p.asin}>{j ? '、' : ''}<button type="button" className="finding-link" title="查看失败原因" onClick={() => { (p.productGroup === musicStandLightsGroup ? openMusicStandLights : openAmazonMarket)(m); inspect(p, last.day); }}>{p.asin}</button></React.Fragment>)}</React.Fragment>)}</> : null;
  const tabFallback = <div className="content"><div className="loading-bar" role="progressbar" aria-label="正在加载页面"><i/></div></div>;
  return <div className={`app-shell${denied}`}>
    <header className="topbar">
      <div className="brand"><img className="brand-mark" src="/logo.svg" alt=""/>星图</div>
      <nav className="main-nav" aria-label="页面">{pages.map(key => <button key={key} type="button" className={view === key ? 'selected' : ''} aria-current={view === key ? 'page' : undefined} onMouseEnter={() => preloadTab(key)} onFocus={() => preloadTab(key)} onClick={() => { setView(key); if (key !== 'overview') setTableFocused(false); }}>{tabLabels[key]}</button>)}</nav>
      <div className="top-right">
        {account && <button type="button" className={`top-link${menu || view === 'accounts' ? ' selected' : ''}`} aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={openMenu}>设置</button>}
        {account && <span className="account-chip" title={account.local ? `本机 · ${account.roleLabel}` : account.roleLabel}>{account.local ? '本机' : account.username}</span>}
        {account && (isSuperAdmin || account.tabs.reviews || account.tabs.sales) && <NotificationBell key={`${account.tabs.reviews}:${account.tabs.sales}:${isSuperAdmin}`} readOnly={!account.permissions.notifications} unread={session?.reviewUnread ?? 0} onChanged={refreshSession} onOpenEvent={event => {
          if (event.type === 'login_failures') { if (canManageAccounts) setView('accounts'); return; }
          if (event.type.startsWith('sales_')) {
            if (account.tabs.sales) { setView('sales'); if (isSalesChannel(event.payload.market)) setSalesMarket(event.payload.market); }
            return;
          }
          if (account.tabs.reviews) { setView('reviews'); setReviewFocus({ asin: event.asin, reviewId: event.reviewId, nonce: Date.now() }); }
        }}/>}
      </div>
    </header>
    {menu && <><div className="menu-backdrop" onClick={() => setMenu(null)}/><div className="settings-menu" role="menu" style={{ top: menu.top, left: menu.left }}>
      {account && <div className="menu-who">{`${account.username} · ${account.roleLabel}`}</div>}
      {overviewAllowed && <button role="menuitem" onClick={fromMenu(() => setDialog('manage'))}>关注清单<span className="nav-count">{catalog?.filter(p => !p.removed).length ?? '—'}</span></button>}
      {isSuperAdmin && <button role="menuitem" onMouseEnter={() => void salesSettingsMod.preload()} onClick={fromMenu(openSettings)}>采集设置</button>}
      {canManageAccounts && <button role="menuitem" className={view === 'accounts' ? 'selected' : ''} onMouseEnter={() => preloadTab('accounts')} onClick={fromMenu(() => setView('accounts'))}>账号管理</button>}
      <hr/>
      <div className="segmented appearance-options" role="group" aria-label="外观">
        {appearanceOptions.map(([value, label]) => <button key={value} type="button" role="menuitemradio" aria-checked={appearance === value} className={appearance === value ? 'selected' : ''} onClick={() => chooseAppearance(value)}>{label}</button>)}
      </div>
      {account && !account.local && <><hr/><button role="menuitem" onMouseEnter={() => void passwordMod.preload()} onClick={fromMenu(() => setPasswordOpen(true))}>修改密码</button><button role="menuitem" onClick={fromMenu(async () => { clearApiCache(); await fetch('/api/logout', { method: 'POST' }).catch(() => {}); location.href = '/login'; })}>退出登录</button></>}
    </div></>}
    {backendOutdated && <div className="restart-alert top-restart">后台程序还是旧版本，部分新功能暂不可用。请在运行服务的 Mac 上执行 ~/monitor.sh restart。</div>}
    <main>
      {!account ? <div className="content">{sessionError ? <div className="alert" role="alert">{sessionError}<button type="button" onClick={refreshSession}>重试</button></div> : <div className="loading-bar" role="progressbar" aria-label="正在读取账号权限"><i/></div>}</div>
        : !view ? <div className="content"><p className="empty-message">当前角色未获准访问业务标签，请联系超级管理员。</p></div>
        : view === 'reviews' ? <Suspense fallback={tabFallback}><ReviewPanel focus={reviewFocus}/></Suspense> : view === 'sales' ? <Suspense fallback={tabFallback}><SalesPanel market={salesMarket} onMarket={setSalesMarket}/></Suspense> : view === 'offsite' ? <Suspense fallback={tabFallback}><OffsitePanel permissions={account?.permissions}/></Suspense> : view === 'logistics' ? <Suspense fallback={tabFallback}><LogisticsPanel permissions={account?.permissions}/></Suspense> : view === 'accounts' && canManageAccounts ? <Suspense fallback={tabFallback}><AccountsPanel onAccessChange={refreshSession}/></Suspense> : <div className="content">
        <div className="page-heading"><div><h1>前台监控</h1>{(monitorStatus || finding) && <p className="finding"><NextRunHint monitorStatus={monitorStatus} run={run}/>{monitorStatus && finding ? ' · ' : ''}{finding}</p>}</div>
          {!aliOpen && <div className="heading-actions">
            {failed > 0 && <button className="button perm-collect" disabled={busy || Boolean(monitorStatus?.reviewBusy) || !retryAsins.length} title={!retryAsins.length ? '失败商品已暂停或移除，没有可重采项' : `仅重采失败项：${retryAsins.join('、')}`} onClick={() => action(() => api('/api/runs/retry-failed', 'POST', { runId: last!.id }), '已开始重采失败 ASIN')}>重采失败 {retryAsins.length}</button>}
            <button className="button perm-add" onClick={() => openAdd(false)}>添加 ASIN</button>
            <button className="button primary perm-collect" disabled={busy || Boolean(run) || Boolean(monitorStatus?.reviewBusy) || !marketProducts.length} title={`采集${marketLabel}已启用的 ${marketProducts.length} 个 ASIN`} onClick={() => action(() => api('/api/runs', 'POST', { asins: marketProducts.map(p => p.asin) }), `已开始采集${marketLabel}`)}>{run?.status === 'running' ? '正在采集' : run?.status === 'paused' ? '采集已暂停' : `采集${musicStandLightsOpen ? '本站乐谱灯' : marketConfig[market].shortLabel}`}</button>
          </div>}</div>
        {(error || dashboardError) && <div className="alert" role="alert">{error || dashboardError}<button onClick={() => { setError(''); setDashboardError(''); }} aria-label="关闭错误提示">×</button></div>}
        <nav className="market-tabs" aria-label="站点与品类">
          {markets.map(m => {
            const selected = monitorSection === 'amazon' && amazonMarket === m;
            return <button key={m} type="button" className={selected ? 'selected' : ''} aria-current={selected ? 'page' : undefined} onClick={() => openAmazonMarket(m)}>{marketConfig[m].shortLabel}<span>{catalog ? marketCount(m) : '—'}</span></button>;
          })}
          <button type="button" className={musicStandLightsOpen ? 'selected' : ''} aria-current={musicStandLightsOpen ? 'page' : undefined} onClick={() => openMusicStandLights()}>{musicStandLightsGroup}<span>{catalog ? musicStandLightsCatalog.length : '—'}</span></button>
          {aliStorefrontMonitoringEnabled && <button type="button" className={aliOpen ? 'selected' : ''} aria-current={aliOpen ? 'page' : undefined} onMouseEnter={preloadAli} onFocus={preloadAli} onClick={() => { setMonitorSection('aliexpress'); setTableFocused(false); }}>速卖通</button>}
        </nav>
        {aliOpen ? <Suspense fallback={<div className="loading-bar" role="progressbar" aria-label="正在加载速卖通"><i/></div>}><AliExpressPanel superAdmin={isSuperAdmin}/></Suspense> : <>
        {run && <section className={`run-panel ${run.status === 'paused' ? 'paused-run' : ''}`}>
          <div className="run-info">
            <strong>{run.status === 'running' ? '正在更新观察记录' : run.pauseReason === 'verification' ? '等待站点访问验证' : '采集已暂停'}</strong>
            <p>{run.message} <span>完整 {run.successes} · 部分 {run.partials} · 失败 {run.failures}</span></p>
            {pendingDeferredAsins.length > 0 && <p className="deferred-context">排在本轮末尾再试：{pendingDeferredAsins.join('、')}。每个商品最多延后一次；德国站若再次出现访问验证，会暂停等待一次人工处理。</p>}
            {pausedAsin && <p className="verification-context">当前商品：{pausedProduct ? marketConfig[pausedProduct.market].label : '美国站'} <b>{pausedAsin}</b>。验证窗口只会在运行服务的 Mac 上打开；从其他电脑访问时，请先解锁那台 Mac。若看到“继续购物”或验证码，请在该窗口手动处理；随后点“检查采集窗口”，确认采集器看到目标商品页，再继续采集。{pausedProduct?.market === 'DE' && '本轮后续德国商品会沿用这个可见浏览器。'}</p>}
            {currentBrowserStatus && <div className="browser-status"><strong>采集器实际看到：{!currentBrowserStatus.open ? '浏览器未打开' : !currentBrowserStatus.visible ? '当前仍是静默窗口' : verificationReady ? '已找到目标商品页，可以继续' : currentBrowserStatus.pages.some(page => page.state === 'verification') ? '仍有访问验证页，请检查下方标签' : '尚未找到目标商品页'}</strong>{currentBrowserStatus.pages.map(page => <p key={page.index}>标签 {page.index}{page.selected ? '（当前采集标签）' : ''}：{page.state === 'product' ? '目标商品页' : page.state === 'verification' ? '访问验证页' : page.state === 'loading' ? '加载中' : '其他页面'}{page.asin && ` · ${page.asin}`}{page.price && ` · ${page.price}`}{page.location && ` · ${page.location}`}{page.url && <small>{page.url}</small>}</p>)}</div>}
            <div className="progress"><i style={{ width: `${run.nextIndex / run.asins.length * 100}%` }}/></div>
          </div>
          <div className="run-actions perm-collect">
            {run.status === 'paused' && <>
              {pausedProduct && <button className="button small-button" onClick={() => inspect(pausedProduct, run.day)}>查看受阻截图</button>}
              <button className="button small-button" disabled={busy || collectorNeedsRestart} onClick={() => action(async () => { await api('/api/browser/open', 'POST'); setBrowserStatus(await api<BrowserStatus>('/api/browser/status')); }, `已请求在服务 Mac 打开 ${pausedAsin || '采集'} 验证页`)}>在服务 Mac 打开验证页</button>
              <button className="button small-button" disabled={busy || collectorNeedsRestart} onClick={() => action(async () => setBrowserStatus(await api<BrowserStatus>('/api/browser/status')))}>检查采集窗口</button>
              <button className="button primary small-button" disabled={busy || collectorNeedsRestart || run.pauseReason === 'verification' && !verificationReady} title={run.pauseReason === 'verification' && !verificationReady ? '先打开采集浏览器，手动处理验证并点“检查采集窗口”' : ''} onClick={() => action(async () => { setBrowserStatus(null); await api('/api/runs/resume', 'POST'); })}>处理后继续采集</button>
            </>}
            <button className="text-button" disabled={busy} onClick={() => action(() => api('/api/runs/cancel', 'POST'))}>取消本轮</button>
          </div>
        </section>}
        <section className={`table-section${tableFocused ? ' table-focused' : ''}`}>
          <div className="table-toolbar">
            <strong className="focus-title">{marketLabel}</strong>
            {musicStandLightsOpen ? <label className="filter-select"><span>站点</span><select value={market} onChange={e => openMusicStandLights(e.target.value as Market)} aria-label="乐谱灯站点">{markets.map(m => <option key={m} value={m}>{marketConfig[m].label}</option>)}</select></label>
              : <div className="segmented side-toggle" role="group" aria-label="我方、竞品或分组">{sideOptions.map(value => <button key={value} type="button" className={side === value ? 'selected' : ''} aria-pressed={side === value} onClick={() => { setSide(value); setBrand(''); }}>{sideLabel(value)}<span>{sideCounts[value] ?? 0}</span></button>)}</div>}
            <label className="filter-select brand-filter"><span>品牌</span><select value={selectedBrand} onChange={e => setBrand(e.target.value)} aria-label="按品牌筛选"><option value="">全部品牌</option>{brandOptions.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
            <div className="legend" aria-label="活动类型颜色">{legendTypes.map(type => <span key={type} className={`type-${type.toLowerCase()}`}><i/>{legendLabels[type]}</span>)}</div>
            <label className="search-field"><input type="search" placeholder="搜索 ASIN / 商品" value={search} onChange={e => setSearch(e.target.value)} aria-label="搜索商品"/></label>
            <button type="button" className={`button options-toggle${optionsOpen ? ' selected' : ''}`} aria-expanded={optionsOpen} onClick={() => setOptionsOpen(v => !v)}>选项</button>
            <button type="button" className="button focus-button" aria-pressed={tableFocused} aria-label={tableFocused ? '退出放大' : '放大表格'} title={tableFocused ? '退出放大（Esc）' : '放大表格'} onClick={() => setTableFocused(value => !value)}><Icon name={tableFocused ? 'close' : 'expand'} size={16}/></button>
          </div>
          {optionsOpen && <div className="table-options">
            <div className="filter-select"><span>日期</span><span className="date-range"><input aria-label="开始日期" type="date" value={from} max={to} onChange={e => { if (e.target.value) setFrom(e.target.value); }}/>—<input aria-label="结束日期" type="date" value={to} min={from} max={today()} onChange={e => { if (e.target.value) setTo(e.target.value); }}/></span></div>
            {!musicStandLightsOpen && <label className="filter-select"><span>排序</span><select value={sort} onChange={e => setSort(e.target.value as 'default' | 'bsr')} aria-label="排序方式"><option value="default">默认顺序</option><option value="bsr">BSR 排名（{md(to)}）</option></select></label>}
            <div className="filter-select"><span>格子</span><div className="segmented" role="group" aria-label="表格密度"><button type="button" className={compact ? 'selected' : ''} aria-pressed={compact} onClick={() => setCompact(true)}>只看变化</button><button type="button" className={!compact ? 'selected' : ''} aria-pressed={!compact} onClick={() => setCompact(false)}>全部字段</button></div></div>
            <div className="filter-select"><span>日期顺序</span><div className="segmented" role="group" aria-label="日期顺序"><button type="button" className={newestFirst ? 'selected' : ''} aria-pressed={newestFirst} onClick={() => setNewestFirst(true)}>最新在左</button><button type="button" className={!newestFirst ? 'selected' : ''} aria-pressed={!newestFirst} onClick={() => setNewestFirst(false)}>最早在左</button></div></div>
            <a className="button small-button export-button perm-export" href={`/api/export?${query}&market=${market}&side=${encodeURIComponent(tableSide)}&brand=${encodeURIComponent(selectedBrand)}`}>导出 Excel</a>
            <button type="button" className="text-button" aria-expanded={captionOpen} onClick={() => setCaptionOpen(v => !v)}>口径说明</button>
          </div>}
          {optionsOpen && captionOpen && <p className="table-caption">{!musicStandLightsOpen && 'BSR 取扫地机器人小类排名，箭头对比前一天。'}每格显示当天最低观察价，评分取当天最近完整记录。Coupon、CODE、结账优惠分别估算后取最低一项，不叠加，不是已验证的结算价。</p>}
          <div className="table-scroll" ref={scrollRef}><table className="data-table"><thead><tr><th scope="col" className="product-cell">商品</th>{shownDays.map(day => <th scope="col" className={day === data?.today ? 'today' : ''} key={day}>{md(day)}{day === data?.today ? ' 今天' : ''}</th>)}</tr></thead><tbody>
            {products.map(product => {
              const collectDisabled = busy || Boolean(run) || Boolean(monitorStatus?.reviewBusy) || !product.active || product.removed;
              const collectTitle = product.removed ? '已移除商品不能采集' : !product.active ? '已暂停商品不能采集' : run || monitorStatus?.reviewBusy ? '当前采集任务结束后可单独更新' : `只采集 ${product.asin}`;
              return <PriceRow key={product.asin} product={product} latestObs={latestReadingMap.get(product.asin) ?? null} shownDays={shownDays} todayDay={data?.today} recentDayA={recentDays[0]} recentDayB={recentDays[1]} cellMap={cellMap} prevCellMap={prevCellMap} compact={compact} isEditingBrand={editingBrand === product.asin} busy={busy} collectDisabled={collectDisabled} collectTitle={collectTitle} onStartEditBrand={handleStartEditBrand} onSaveBrand={handleSaveBrand} onCancelEditBrand={handleCancelEditBrand} onCollectOne={handleCollectOne} onInspect={inspect}/>;
            })}
          </tbody></table>{!data && <div className="empty-message">正在读取…</div>}{data && !products.length && <div className="empty-message">{musicStandLightsOpen && !marketCatalog.length ? `${marketConfig[market].label}还没有关注的乐谱灯` : '没有匹配的商品'}</div>}</div>
        </section></>}
      </div>}
    </main>{notice && <div className="toast" role="status">{notice}</div>}
    {overviewAllowed && dialog === 'add' && <Modal title="新增关注商品" close={closeAdd}>
      <p className="muted">每行一个 ASIN 或商品链接；链接自动识别站点，只填 ASIN 的按下方站点添加。</p>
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
        <label className="field-label add-market">分组<input list="product-groups" value={addGroup} maxLength={40} placeholder="留空 = 主表（我方 / 竞品）" onChange={e => setAddGroup(e.target.value)} aria-label="分组"/><small>填写「乐谱灯」会加入独立标签，其他名称会按站点分组。</small></label>
        {detectedMarkets(input, addMarket).length > 0 && <p className="muted small">识别结果：{detectedMarkets(input, addMarket).map(([m, count]) => `${marketConfig[m].label} ${count} 个`).join('，')}</p>}
        {error && <p className="error">{error}</p>}
        <div className="modal-actions"><span className="muted small">每个站点最多关注 50 个 ASIN</span><div className="modal-actions-buttons"><button className="button" type="button" onClick={closeAdd}>{addFromManage ? '返回清单' : '取消'}</button><button className="button primary" disabled={busy}>确认新增</button></div></div>
      </form>
    </Modal>}
    {overviewAllowed && dialog === 'manage' && <Modal title="关注清单" close={() => setDialog(null)} wide>
      <div className="manage-toolbar"><div><strong>{marketLabel} · 已关注 {marketCatalog.filter(p => !p.removed).length}</strong><p>监控中 {marketProducts.length} · 已暂停 {marketCatalog.filter(p => !p.removed && !p.active).length} · 站点总计 {catalog?.filter(p => !p.removed && p.market === market).length ?? 0} / 50</p></div><button className="button primary perm-add" onClick={() => openAdd(true)}>新增关注</button></div>
      <div className="row-between manage-options"><span/><label className="check-label"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)}/>显示已移除</label></div>
      <div className="manage-list">{marketCatalog.map(p => <div className="manage-row" key={p.asin}>{p.image ? <img src={thumbUrl(p.image)!} alt="" loading="lazy"/> : <span className="image-placeholder">待获取</span>}<div><strong>{p.asin}</strong><p>{p.title || p.note || '尚未采集商品名'}</p>{p.note && p.title && <small>{p.note}</small>}</div><label className="brand-field perm-edit"><input key={`${p.asin}:${p.brand}`} defaultValue={p.brand} placeholder="品牌" maxLength={40} disabled={busy || p.removed} aria-label={`${p.asin} 品牌`} onBlur={e => { const value = e.target.value.trim(); if (value !== p.brand) void action(() => api(`/api/products/${p.asin}`, 'PATCH', { brand: value }), value ? `${p.asin} 品牌已设为 ${value}` : `已清除手动品牌，下次采集自动识别`); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/><small>{p.brandSource === 'manual' ? '手动' : p.brandSource === 'auto' ? '自动识别' : '待识别'}</small></label><label className="brand-field perm-edit"><input key={`${p.asin}:group:${p.productGroup || ''}`} list="product-groups" defaultValue={p.productGroup || ''} placeholder="主表" maxLength={40} disabled={busy || p.removed} aria-label={`${p.asin} 分组`} onBlur={e => { const value = e.target.value.trim(); if (value !== (p.productGroup || '')) void action(() => api(`/api/products/${p.asin}`, 'PATCH', { productGroup: value }), value ? `${p.asin} 已移到分组 ${value}` : `${p.asin} 已移回主表`); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}/><small>分组</small></label>{p.removed ? <button className="button small-button perm-add" disabled={busy} onClick={() => action(() => api('/api/products', 'POST', { input: p.asin, market: p.market }), '已恢复关注')}>恢复</button> : <><button className="button small-button perm-edit" disabled={busy} onClick={() => action(() => api(`/api/products/${p.asin}`, 'PATCH', { active: !p.active }), p.active ? '已暂停' : '已启用')}>{p.active ? '暂停' : '启用'}</button><button className="text-button danger perm-remove" disabled={busy} onClick={() => action(() => api(`/api/products/${p.asin}`, 'PATCH', { removed: true }), '已移除，历史保留')}>移除</button></>}</div>)}</div>
      {(error || dashboardError) && <p className="error">{error || dashboardError}</p>}
    </Modal>}
    {dialog === 'settings' && isSuperAdmin && <Modal title="采集设置" close={() => setDialog(null)}>
      {settings ? <><form onSubmit={async e => { e.preventDefault(); if (await action(() => api('/api/settings', 'PUT', settings), '设置已保存')) setDialog(null); }}>{markets.map(m => <label className="field-label" key={m}>{marketConfig[m].label}配送邮编<input value={settings.zips?.[m] ?? ''} required pattern={marketConfig[m].zipPattern.source.replace(/^\^|\$$/g, '')} aria-label={`${marketConfig[m].label}配送邮编`} onChange={e => setSettings({ ...settings, zips: { ...settings.zips, [m]: e.target.value } })}/><small>{marketConfig[m].zipHint}</small></label>)}<label className="field-label">评论采集时间<input value={reviewTimesText ?? settings.reviewTimes.join(', ')} required pattern="^\s*([01]\d|2[0-3]):[0-5]\d(\s*[,，、]\s*([01]\d|2[0-3]):[0-5]\d){0,3}\s*$" aria-label="评论采集时间" onChange={e => { setReviewTimesText(e.target.value); setSettings({ ...settings, reviewTimes: e.target.value.split(/[,，、\s]+/).filter(Boolean) }); }}/><small>默认北京时间，最多 4 个，用逗号分隔（建议每天 1 个，如 09:30，降低限流风险）</small></label><label className="field-label">同站评论商品间隔<select aria-label="同站评论商品间隔" value={settings.reviewGapMinutes ?? 20} onChange={e => setSettings({ ...settings, reviewGapMinutes: Number(e.target.value) })}><option value={20}>约 20 分钟（随机 15–25 分，推荐）</option><option value={30}>约 30 分钟（随机 22.5–37.5 分）</option><option value={45}>约 45 分钟（随机 34–56 分）</option><option value={60}>约 60 分钟（随机 45–75 分）</option><option value={10}>约 10 分钟（随机 7.5–12.5 分）</option><option value={0}>传统连续（30–60 秒）</option></select><small>相邻商品按 ±25% 随机错开，不同站点穿插采集，起始随机延迟 2–15 分钟</small></label><fieldset className="field-label ego-markets"><legend>按站点错开评论时间（可选，留空沿用上方默认时间）</legend>{markets.map(m => <label className="field-label" key={`review-time-${m}`} style={{ flexBasis: 'auto' }}>{marketConfig[m].shortLabel}<input value={reviewMarketTimesText[m] ?? (settings.reviewMarketTimes?.[m]?.join(', ') || '')} placeholder={settings.reviewTimes.join(', ')} pattern="^\s*([01]\d|2[0-3]):[0-5]\d(\s*[,，、]\s*([01]\d|2[0-3]):[0-5]\d){0,3}\s*$" aria-label={`${marketConfig[m].label}评论采集时间`} onChange={e => { const raw = e.target.value; setReviewMarketTimesText(prev => ({ ...prev, [m]: raw })); const parsed = raw.split(/[,，、\s]+/).filter(Boolean); const next = { ...(settings.reviewMarketTimes || {}) }; if (parsed.length) next[m] = parsed; else delete next[m]; setSettings({ ...settings, reviewMarketTimes: next }); }}/></label>)}</fieldset><label className="field-label">巡检基准时间<input type="time" value={settings.time} required onChange={e => setSettings({ ...settings, time: e.target.value })}/><small>北京时间</small></label><label className="field-label">价格巡检间隔<select value={settings.priceIntervalHours || 24} onChange={e => setSettings({ ...settings, priceIntervalHours: Number(e.target.value) as Settings['priceIntervalHours'] })}><option value={24}>每天一次</option><option value={4}>每 4 小时</option><option value={2}>每 2 小时</option><option value={1}>每 1 小时</option></select><small>只用于价格与活动</small></label><label className="check-label setting-check"><input type="checkbox" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })}/>启用自动采集</label><label className="check-label setting-check"><input type="checkbox" checked={settings.silent} onChange={e => setSettings({ ...settings, silent: e.target.checked })}/>静默采集（不弹出浏览器窗口）</label><fieldset className="field-label ego-markets"><legend>用 ego 浏览器采集价格</legend>{markets.map(m => <label className="check-label" key={m}><input type="checkbox" checked={Boolean(settings.egoMarkets?.includes(m))} onChange={e => setSettings({ ...settings, egoMarkets: e.target.checked ? [...(settings.egoMarkets || []), m] : (settings.egoMarkets || []).filter(x => x !== m) })}/>{marketConfig[m].shortLabel}</label>)}<label className="field-label">ego 资料名称<input value={settings.egoProfile ?? '采集专用'} maxLength={40} aria-label="ego 资料名称" onChange={e => setSettings({ ...settings, egoProfile: e.target.value })}/><small>不要在这个资料里登录亚马逊；没勾选的站点仍用原来的 Chrome</small></label><span className="ego-legend-line">评论用 ego 采集：</span>{markets.map(m => <label className="check-label" key={`review-${m}`}><input type="checkbox" checked={Boolean(settings.egoReviewMarkets?.includes(m))} onChange={e => setSettings({ ...settings, egoReviewMarkets: e.target.checked ? [...(settings.egoReviewMarkets || []), m] : (settings.egoReviewMarkets || []).filter(x => x !== m) })}/>{marketConfig[m].shortLabel}</label>)}<label className="field-label">ego 评论资料名称<input value={settings.egoReviewProfile ?? '星图评论'} maxLength={40} aria-label="ego 评论资料名称" onChange={e => setSettings({ ...settings, egoReviewProfile: e.target.value })}/><small>这个资料要登录各站点的亚马逊；没勾选的站点评论仍用原来的评论浏览器</small></label></fieldset><fieldset className="field-label ego-markets"><legend>评论暂停到（亚马逊限制评论访问时用，到期次日自动恢复）</legend>{markets.map(m => <label className="field-label" key={`pause-${m}`} style={{ flexBasis: 'auto' }}>{marketConfig[m].shortLabel}{settings.reviewPausedUntil?.[m] === pauseUntilResumed ? <span className="ego-legend-line">暂停中，等手动恢复</span> : <input type="date" value={settings.reviewPausedUntil?.[m] ?? ''} min={today()} max="2099-12-30" aria-label={`${marketConfig[m].label}评论暂停到`} onChange={e => setSettings({ ...settings, reviewPausedUntil: { ...settings.reviewPausedUntil, [m]: e.target.value } })}/>}<label className="check-label"><input type="checkbox" checked={settings.reviewPausedUntil?.[m] === pauseUntilResumed} onChange={e => setSettings({ ...settings, reviewPausedUntil: { ...settings.reviewPausedUntil, [m]: e.target.checked ? pauseUntilResumed : '' } })}/>暂停到手动恢复</label></label>)}</fieldset>{run && <p className="warning-text">请先结束当前采集任务，再修改设置。</p>}{error && <p className="error">{error}</p>}<div className="modal-actions"><button className="button" type="button" onClick={() => action(() => api('/api/browser/open', 'POST'))}>打开采集浏览器</button><button className="button primary" disabled={busy || Boolean(run) || Boolean(monitorStatus?.reviewBusy) || monitorStatus?.settings.priceIntervalHours == null} title={monitorStatus?.settings.priceIntervalHours == null ? "后台服务重启后可保存巡检间隔" : undefined}>保存设置</button></div></form><Suspense fallback={null}><SalesSettings/></Suspense></> : dashboardError ? <p className="error">{dashboardError}</p> : <div className="loading-bar" role="progressbar" aria-label="正在读取采集设置"><i/></div>}
    </Modal>}
    <datalist id="product-groups">{allGroups.map(g => <option key={g} value={g}/>)}</datalist>
    {overviewAllowed && history && <History {...history} close={() => setHistory(null)}/>}
    {passwordOpen && account && <Suspense fallback={null}><PasswordDialog role={account.role} close={() => setPasswordOpen(false)}/></Suspense>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
