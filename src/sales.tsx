import React, { useEffect, useMemo, useRef, useState } from 'react';
import { marketConfig, markets } from '../shared/markets';
import { isStoreChannel, salesAlertLabels, salesMoney, salesPlatforms, salesSyncChoices, type SalesChannel, type SalesMetrics, type SalesRow, type SalesRules, type SalesView } from '../shared/sales';
import { heatCompare, heatPeriods, heatValues, type HeatRange, type HeatValue } from '../shared/sales-heat';
import { thumbUrl } from '../shared/thumb';
import { clearApiCache, fetchCached, getCached, invalidateCache, prefetchCached } from './api-cache';
import { formatNumber, formatShanghaiShort } from './format';

async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && result.login) { clearApiCache(); location.href = '/login'; throw new Error(result.error); }
  if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}
const remembered = (key: string, fallback: string) => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`;
const stamp = formatShanghaiShort;
const pct = (n: number | null) => n == null ? '—' : `${(n * 100).toFixed(1)}%`;
const salesUrl = (market: SalesChannel, days: number) => `/api/sales?market=${encodeURIComponent(market)}&days=${days}`;
function cachedSalesView(market: SalesChannel, minDays: number): SalesView | null {
  for (const days of [366, 91, 30]) {
    if (days < minDays) continue;
    const hit = getCached<SalesView>(salesUrl(market, days));
    if (hit) return hit;
  }
  return getCached<SalesView>(salesUrl(market, 30)) ?? null;
}

function Spark({ values }: { values: number[] }) {
  const w = 120, h = 30, max = Math.max(...values, 1);
  const points = values.map((v, i) => `${(i / Math.max(values.length - 1, 1) * w).toFixed(1)},${(h - 3 - v / max * (h - 6)).toFixed(1)}`).join(' ');
  return <svg className="sales-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="currentColor" strokeWidth="1.6" points={points}/></svg>;
}

// Sums over complete days (today is still in progress and left out).
function totals(row: SalesRow, days: string[]) {
  const pick = (k: keyof SalesMetrics) => days.reduce((s, d) => s + (Number(row.days[d]?.[k]) || 0), 0);
  return { units: pick('units'), sales: pick('sales'), spend: pick('adSpend'), sessions: pick('sessions') };
}
function Change({ now, before }: { now: number; before: number }) {
  if (!before) return <span className="muted">—</span>;
  const p = (now - before) / before;
  return <span className={p >= 0 ? 'sales-up' : 'sales-down'}>{p >= 0 ? '▲' : '▼'} {Math.abs(p * 100).toFixed(0)}%</span>;
}

export function SalesPanel({ market, onMarket }: { market: SalesChannel; onMarket: (m: SalesChannel) => void }) {
  const [mode, setMode] = useState(() => remembered('asin-diary:sales-view', 'table'));
  const [heatRange, setHeatRange] = useState<HeatRange>(14);
  const historyDays = mode === 'heat' && heatRange === 90 ? 91 : mode === 'heat' && heatRange === 365 ? 366 : 30;
  const [view, setView] = useState<SalesView | null>(() => cachedSalesView(market, historyDays)); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const [visibleRange, setVisibleRange] = useState<HeatRange>(14); const [historyLoading, setHistoryLoading] = useState(false);
  const loadedKey = useRef('');
  // The heatmap opens on the latest days (its right end) when it is wider than the screen.
  const heatRef = useRef<HTMLDivElement>(null); const [metric, setMetric] = useState<'units' | 'sales' | 'adSpend'>('units');
  // A remembered store that is no longer known falls back to the US site.
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const key = `${market}:${revision}`;
    const warm = cachedSalesView(market, historyDays);
    if (warm && warm.days.length >= historyDays) {
      setView(warm);
      setVisibleRange(heatRange);
    }
    if (view?.market === market && view.days.length >= historyDays && loadedKey.current === key) {
      setVisibleRange(heatRange); setHistoryLoading(false);
    } else {
      setError(''); setHistoryLoading(!(warm && warm.days.length >= historyDays));
      fetchCached<SalesView>(salesUrl(market, historyDays), { signal: controller.signal, fallbackError: '请求失败' }).then(v => {
        if (!live) return;
        loadedKey.current = key; setView(v); setVisibleRange(heatRange); setHistoryLoading(false);
      }).catch(e => {
        if (!live || (e as Error).name === 'AbortError') return;
        setHistoryLoading(false); setHeatRange(visibleRange);
        if (isStoreChannel(market) && /站点不正确/.test((e as Error).message)) onMarket('US'); else setError((e as Error).message);
      });
    }
    return () => { live = false; controller.abort(); };
  }, [market, revision, historyDays, heatRange, mode]);
  const shown = view?.market === market ? view : null;
  const { complete, last7, prev7, names, rows } = useMemo(() => {
    const complete = shown ? shown.days.slice(-30, -1) : [];
    const last7 = complete.slice(-7), prev7 = complete.slice(-14, -7);
    const names = new Map(shown?.rows.map(r => [r.asin, r]) || []);
    // Best sellers of the last 7 complete days first.
    const rows = shown ? [...shown.rows].sort((a, b) => totals(b, last7).units - totals(a, last7).units) : [];
    return { complete, last7, prev7, names, rows };
  }, [shown]);
  const money = (v: number | null) => salesMoney(v, shown?.currency || '');
  useEffect(() => { const el = heatRef.current; if (el) el.scrollLeft = el.scrollWidth; }, [mode, metric, view, visibleRange]);
  const refresh = async () => { setBusy(true); setError(''); try { await request('/api/sales/refresh', 'POST', { market }); invalidateCache('/api/sales'); setRevision(v => v + 1); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const jump = (asin: string) => document.getElementById(`sales-row-${asin}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const { periods, heatRows, comparison } = useMemo(() => {
    const firstSalesDay = shown ? shown.rows.flatMap(r => Object.keys(r.days)).sort()[0] || shown.today : '';
    const periods = shown ? heatPeriods(shown.today, visibleRange, firstSalesDay) : [];
    const heatRows = mode === 'heat' ? rows.map(row => ({ row, values: heatValues(periods, row.days) })) : [];
    const comparison = visibleRange >= 90 ? heatCompare(periods) : null;
    return { periods, heatRows, comparison };
  }, [shown, visibleRange, mode, rows]);
  const heatMax = useMemo(() => Math.max(1, ...heatRows.flatMap(({ values }) => periods.map(p => values[p.key]?.[metric] ?? 0))), [heatRows, periods, metric]);
  const heatSummary = (row: SalesRow, values: Record<string, HeatValue>) => {
    if (comparison) return {
      now: comparison.now.reduce((n, key) => n + (values[key]?.[metric] ?? 0), 0),
      before: comparison.before.reduce((n, key) => n + (values[key]?.[metric] ?? 0), 0),
    };
    const now = totals(row, last7), before = totals(row, prev7);
    return { now: metric === 'adSpend' ? now.spend : now[metric], before: metric === 'adSpend' ? before.spend : before[metric] };
  };
  const heatTotal = (key: string) => {
    const values = heatRows.map(({ values }) => values[key]?.[metric]).filter((value): value is number => value !== undefined);
    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  };
  const cellValue = (value: number | null) => value == null ? '' : metric === 'units' ? formatNumber(value) : money(value);
  const choose = (m: SalesChannel) => { remember('asin-diary:sales-site', m); onMarket(m); };
  const prefetchMarket = (m: SalesChannel) => { prefetchCached(salesUrl(m, historyDays)); };
  const prefetchRange = (range: HeatRange) => { prefetchCached(salesUrl(market, range === 90 ? 91 : range === 365 ? 366 : 30)); };
  // Tabs come from the server (stores are found in LingXing); the previous list stays up while a tab loads.
  const channels = view?.channels || []; const current = channels.find(c => c.id === market);
  const platforms = salesPlatforms.map(p => ({ ...p, channels: channels.filter(c => c.platform === p.id) })).filter(p => p.channels.length);
  const platform = platforms.find(p => p.id === current?.platform);
  // Columns LingXing has no figures for on this channel are left out (traffic, ads, stock).
  const traffic = current?.traffic !== false, ads = current?.ads !== false, stock = current?.stock !== false;
  const columns = 4 + Number(traffic) + Number(ads) + Number(stock);
  const sub = (r: { asin: string; note?: string | null }) => r.note ?? (isStoreChannel(market) ? '' : r.asin);

  return <div className="content sales-content">
    <div className="page-heading"><div><h1>销量罗盘</h1>
      <p>{shown?.lastError ? <span className="error">领星更新失败：{shown.lastError}{shown.updatedAt ? ` · 上次成功 ${stamp(shown.updatedAt)}` : ''}</span> : shown?.updatedAt ? `领星数据更新于 ${stamp(shown.updatedAt)}` : shown ? `每 ${shown.rules.syncHours} 小时从领星更新` : ''}</p></div>
      <div className="heading-actions"><button className="button perm-collect" disabled={busy || !shown?.configured} onClick={refresh}>{busy ? '正在更新…' : '立即更新'}</button></div></div>
    <div className="sales-nav">
      <div className="segmented" role="group" aria-label="平台">{platforms.map(p => { const alerts = p.channels.reduce((n, c) => n + (view?.alertCounts[c.id] || 0), 0);
        return <button key={p.id} type="button" className={p.id === platform?.id ? 'selected' : ''} aria-pressed={p.id === platform?.id} onMouseEnter={() => prefetchMarket(p.channels[0].id)} onFocus={() => prefetchMarket(p.channels[0].id)} onClick={() => choose(p.channels[0].id)}>{p.label}{alerts ? <b className="sales-badge">⚠ {alerts}</b> : null}</button>; })}</div>
      <div className="sales-tabs" role="group" aria-label="站点">{platform?.channels.map(c => <button key={c.id} type="button" className={c.id === market ? 'selected' : ''} aria-pressed={c.id === market} onMouseEnter={() => prefetchMarket(c.id)} onFocus={() => prefetchMarket(c.id)} onClick={() => choose(c.id)}>{c.siteLabel}{view?.alertCounts[c.id] ? <b className="sales-badge">⚠ {view.alertCounts[c.id]}</b> : null}</button>)}</div>
    </div>
    {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
    {!shown && !error && <div className="loading-bar" role="progressbar" aria-label="正在读取销量"><i/></div>}
    {shown && !shown.configured && <div className="info-box sales-gap">尚未配置领星接口，请在“采集设置”中填写。</div>}

    {shown && <section className="sales-section"><h2>需要注意 <small>{shown.alerts.length ? `${new Set(shown.alerts.map(a => a.asin)).size} 个产品` : ''}</small></h2>
      {shown.alerts.length ? <div className="sales-alerts">{shown.alerts.map((a, i) => { const row = names.get(a.asin); return <button type="button" key={`${a.asin}-${a.type}-${i}`} className={`sales-alert ${a.type}`} onClick={() => jump(a.asin)}>
        <span className="sales-alert-type">{salesAlertLabels[a.type]}</span>
        <strong>{row?.label || a.asin}</strong><small>{row ? sub(row) : a.asin}</small>
        <p>{a.summary}</p>
        {row && <Spark values={complete.slice(-14).map(d => row.days[d]?.units ?? 0)}/>}
        {a.context.length > 0 && <ul>{a.context.map(c => <li key={c}>{c}</li>)}</ul>}
      </button>; })}</div> : <div className="empty-message">近期没有需要注意的产品</div>}
    </section>}

    {shown && <section className="sales-section">
      <div className="row-between"><h2>全部产品 <small>近 7 天 = {last7[0] ? `${md(last7[0])}–${md(last7.at(-1)!)}` : '—'}，对比前 7 天</small></h2>
        <div className="segmented" role="group" aria-label="视图">{([['table', '表格'], ['heat', '热力表']] as const).map(([k, label]) => <button key={k} type="button" className={mode === k ? 'selected' : ''} onClick={() => { setMode(k); remember('asin-diary:sales-view', k); }}>{label}</button>)}</div></div>
      {!shown.rows.length && <div className="empty-message">{platform?.id === 'amazon' ? '这个站点还没有监控中的我方产品' : '近 30 天没有销量'}</div>}
      {shown.rows.length > 0 && mode !== 'heat' && <div className="sales-scroll"><table className="sales-table"><thead><tr><th>产品</th><th>近 7 天销量</th><th>环比</th><th>30 天走势</th><th>销售额</th>{ads && <th>ACoAS</th>}{traffic && <th>转化率</th>}{stock && <th>可售天数</th>}</tr></thead><tbody>
        {rows.map(r => { const t = totals(r, last7), p = totals(r, prev7); const has = Object.keys(r.days).length > 0;
          const days = [...complete].reverse().map(d => r.days[d]?.stockDays).find(v => v != null) ?? null;
          return <tr key={r.asin} id={`sales-row-${r.asin}`}><td className="sales-name"><span className="sales-product">{r.image ? <img src={thumbUrl(r.image)!} alt="" loading="lazy"/> : <i/>}<span><strong>{r.label}</strong><small>{sub(r)}</small></span></span></td>
            {has ? <><td data-label="近 7 天"><b>{formatNumber(t.units)}</b></td><td data-label="环比"><Change now={t.units} before={p.units}/></td><td className="sales-trend" data-label="30 天走势"><Spark values={complete.map(d => r.days[d]?.units ?? 0)}/></td><td data-label="销售额">{money(t.sales)}</td>{ads && <td data-label="ACoAS">{t.sales ? pct(t.spend / t.sales) : '—'}</td>}{traffic && <td data-label="转化率">{t.sessions ? pct(t.units / t.sessions) : '—'}</td>}{stock && <td data-label="可售天数" className={days != null && days < shown.rules.stockDays ? 'sales-warn' : ''}>{days ?? '—'}</td>}</>
              : <td colSpan={columns - 1} className="muted sales-empty">暂无领星数据</td>}</tr>; })}
      </tbody></table></div>}
      {shown.rows.length > 0 && mode === 'heat' && <>
        <div className="sales-heat-controls">
          <div className="segmented sales-metric" role="group" aria-label="指标">{([['units', '销量'], ['sales', '销售额'], ...(ads ? [['adSpend', '广告花费']] as const : [])] as const).map(([k, label]) => <button key={k} type="button" className={metric === k ? 'selected' : ''} onClick={() => setMetric(k)}>{label}</button>)}</div>
          <div className="segmented sales-range" role="group" aria-label="热力表日期范围">{([[14, '近14天'], [30, '近30天'], [90, '近90天·按周'], [365, '近1年·按月']] as const).map(([range, label]) => <button key={range} type="button" className={heatRange === range ? 'selected' : ''} aria-pressed={heatRange === range} onMouseEnter={() => prefetchRange(range)} onFocus={() => prefetchRange(range)} onClick={() => { setError(''); setHeatRange(range); }}>{label}</button>)}</div>
        </div>
        <p className="muted small sales-heat-hint">较长区间可左右滑动查看；周、月汇总按最近两个完整周期比较，进行中的周期不参与环比。</p>
        <div className="sales-scroll sales-heat-scroll" ref={heatRef} tabIndex={0} aria-label="销量热力表，可左右滚动" aria-busy={historyLoading}><table className="sales-heat"><thead><tr><th>产品</th>{periods.map(period => <th key={period.key} className="sales-day" title={`${period.from} 至 ${period.to}`}>
          {period.label}{period.partial && <small>{period.current ? '进行中' : '数据不完整'}</small>}</th>)}<th>{visibleRange === 90 ? '上周' : visibleRange === 365 ? '上月' : '近 7 天'}</th><th>环比</th></tr></thead><tbody>
          {heatRows.map(({ row, values }) => { const summary = heatSummary(row, values);
            return <tr key={row.asin} id={`sales-row-${row.asin}`}><td><strong>{row.label}</strong></td>{periods.map(period => { const value = values[period.key]?.[metric] ?? null; const intensity = value != null && value > 0 ? Math.round(12 + 78 * Math.sqrt(value / heatMax)) : 0;
              return <td key={period.key} className={`sales-cell${intensity >= 86 ? ' intense' : ''}`} title={`${period.from} 至 ${period.to}：${value == null ? '暂无数据' : cellValue(value)}`} style={{ '--heat-level': intensity / 100 } as React.CSSProperties}>{cellValue(value)}</td>; })}
              <td><b>{cellValue(summary.now)}</b></td><td><Change now={summary.now} before={summary.before}/></td></tr>; })}
          <tr className="sales-total"><td>合计</td>{periods.map(period => <td key={period.key}>{cellValue(heatTotal(period.key))}</td>)}{(() => { const summaries = heatRows.map(({ row, values }) => heatSummary(row, values)); const now = summaries.reduce((sum, item) => sum + item.now, 0); const before = summaries.reduce((sum, item) => sum + item.before, 0);
            return <><td><b>{cellValue(now)}</b></td><td><Change now={now} before={before}/></td></>; })()}</tr>
        </tbody></table></div></>}
    </section>}
  </div>;
}

// 「采集设置」 section: LingXing config and alert thresholds (needs the settings permission).
export function SalesSettings() {
  const [status, setStatus] = useState<{ configured: boolean; host: string | null } | null>(null); const [text, setText] = useState('');
  const [rules, setRules] = useState<SalesRules | null>(null); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { request<{ configured: boolean; host: string | null }>('/api/sales/lingxing').then(setStatus).catch(e => setError(e.message)); request<SalesRules>('/api/sales/rules').then(setRules).catch(e => setError(`读取提醒规则失败：${e.message}`)); }, []);
  const run = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setError(''); setMessage(''); try { await fn(); invalidateCache('/api/sales'); setMessage(done); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const num = (key: keyof SalesRules, scale = 1) => <input type="number" min="0" step="any" value={Number(rules?.[key]) * scale} onChange={e => setRules({ ...rules!, [key]: Number(e.target.value) / scale })}/>;
  return <section className="sales-settings">
    <h3>领星与销量提醒</h3>
    <p className="muted small">领星接口：{status == null ? '读取中…' : status.configured ? `已配置（${status.host}）` : '未配置'}。更换密钥时粘贴新的配置或密钥，验证通过才保存。</p>
    <textarea rows={3} value={text} placeholder='{"mcpServers": {"LingXing-MCP": {"url": "https://openmcp.lingxing.com/…", "headers": {"X-Mcp-Key": "…"}}}}' onChange={e => setText(e.target.value)} aria-label="领星配置"/>
    <div className="modal-actions"><span/><button type="button" className="button" disabled={busy || !text.trim()} onClick={() => run(async () => { await request('/api/sales/lingxing', 'PUT', { text }); setText(''); setStatus(await request('/api/sales/lingxing')); }, '领星配置已验证并保存')}>验证并保存</button></div>
    {rules && <div className="sales-rule-grid">
      <label>领星更新频率<select value={rules.syncHours} onChange={e => setRules({ ...rules, syncHours: Number(e.target.value) })} aria-label="领星更新频率">{salesSyncChoices.map(h => <option key={h} value={h}>{h === 24 ? '每天一次' : `每 ${h} 小时`}</option>)}</select></label>
      <label>销量下跌提醒：低于平时的<span>{num('dropRatio', 100)}%</span></label>
      <label>销量上涨提醒：达到平时的<span>{num('surgeRatio')}倍</span></label>
      <label>平时每天少于<span>{num('minBaseline')}件</span>不提醒涨跌</label>
      <label>可售天数少于<span>{num('stockDays')}天</span></label>
      <label>连续 0 单<span>{num('idleDays')}天</span>且广告花费达到：</label>
      <div className="sales-money">{markets.map(m => <label key={m}>{marketConfig[m].shortLabel}<input type="number" min="0" value={rules.idleSpend[m]} onChange={e => setRules({ ...rules, idleSpend: { ...rules.idleSpend, [m]: Number(e.target.value) } })}/>{marketConfig[m].currency}</label>)}</div>
      <label>ACoAS 上升至少<span>{num('acosRisePoints')}个百分点</span></label>
    </div>}
    <div className="modal-actions"><span>{message && <span className="muted small">{message}</span>}{error && <span className="error">{error}</span>}</span><button type="button" className="button primary" disabled={busy || !rules} onClick={() => run(async () => setRules(await request<SalesRules>('/api/sales/rules', 'PUT', { rules })), '提醒规则已保存')}>保存提醒规则</button></div>
  </section>;
}
