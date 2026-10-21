import React, { useEffect, useRef, useState } from 'react';
import { isReviewMarket, reviewMarkets, type ReviewMarket } from '../shared/reviews';
import { marketConfig } from '../shared/markets';
import type { ReviewCapture, ReviewDashboard, ReviewDay, ReviewEntry, ReviewKind, ReviewOverviewRow, ReviewRun, ReviewSnapshot, ReviewTarget } from '../shared/reviews';
import { reviewKindLabels } from '../shared/reviews';
import { linkReasons } from '../shared/review-event-text';
import { monthGrid, shiftMonth } from '../shared/calendar';
import { thumbUrl } from '../shared/thumb';

const stamp = (s: string) => new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const count = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString();
const delta = (n: number | null) => n == null ? '基线 / 未取得' : `${n > 0 ? '+' : ''}${n}`;
const imageUrl = (file: string) => `/api/reviews/image?file=${encodeURIComponent(file)}`;
const productName = (t: ReviewTarget) => t.model ? `${t.model}${t.color ? ` · ${t.color}` : ''}` : t.sku || t.asin;
const marketLabel = (market: ReviewMarket) => marketConfig[market].label;
const productUrl = (target: ReviewTarget) => `https://${marketConfig[target.market].host}/dp/${target.asin}`;
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}
const statusLabels = { active: '在线', suspected: '待核对', removed: '已掉评' } as const;
function ReviewCard({ entry }: { entry: ReviewEntry }) {
  const [captures, setCaptures] = useState<ReviewCapture[] | null>(null); const [captureCount, setCaptureCount] = useState(5); const [error, setError] = useState('');
  async function loadHistory() { try { setCaptures(await request<ReviewCapture[]>(`/api/reviews/history/${entry.asin}/${entry.reviewId}`)); } catch (e) { setError((e as Error).message); } }
  const status = entry.status || 'active';
  return <article className={`review-card status-${status}${entry.rating != null && entry.rating <= 3 ? ' negative' : ''}`} id={`review-${entry.asin}-${entry.reviewId}`}>
    <div className="row-between"><span><span className={`review-kind kind-${entry.kind.toLowerCase()}`}>{reviewKindLabels[entry.kind]}</span>{status !== 'active' && <span className={`review-status status-${status}`}>{statusLabels[status]}</span>}</span><a href={entry.url} target="_blank" rel="noreferrer">打开原评论 ↗</a></div>
    {status === 'removed' && <p className="review-missing">原评论链接已打不开{entry.linkCheckedAt ? `（核对于 ${stamp(entry.linkCheckedAt)}）` : ''} · 最后一次看到 {entry.lastSeen ? stamp(entry.lastSeen) : '—'}{entry.linkImage && <> · <a href={imageUrl(entry.linkImage)} target="_blank" rel="noreferrer">查看失效页面截图 ↗</a></>}</p>}
    {status === 'suspected' && <p className="review-missing">评论列表中找不到（首次未见 {entry.missingSince ? stamp(entry.missingSince) : '—'}），{entry.linkStatus ? `${linkReasons[entry.linkStatus] || '原链接暂时无法核对'}，下次采集后再核对原链接` : '采集结束后会打开原链接核对'}</p>}
    {status === 'active' && entry.missingSince && entry.linkStatus === 'live' && <p className="review-missing muted">评论列表中未显示，但原链接仍可打开（核对于 {entry.linkCheckedAt ? stamp(entry.linkCheckedAt) : '—'}），不算掉评</p>}
    <div className="review-stars">{entry.rating == null ? '星级未取得' : `${entry.rating} ★`}<span>{entry.date || entry.dateRaw || '评论日期未知'} · {entry.author || '昵称未取得'}</span>{entry.hasMedia && <span className="tag">含图片 / 视频</span>}</div>
    <h3>{entry.title || '未取得标题'}</h3>
    <p className="review-body">{entry.body || '本次未取得正文，请核对截图'}</p>
    {entry.variant && <p className="muted small">变体：{entry.variant}</p>}
    <div className="review-foot"><span>首次发现 {entry.firstSeen ? stamp(entry.firstSeen) : '—'}<br/>最近采集 {stamp(entry.capturedAt)} · 留存 {entry.captures || 1} 次</span><span>{entry.reviewId}</span></div>
    {entry.warning && <p className="warning-text small">{entry.warning}</p>}
    <details className="review-evidence"><summary>查看评论截图与采集历史</summary>
      {entry.image && <a href={imageUrl(entry.image)} target="_blank" rel="noreferrer"><img className="evidence-image" loading="lazy" src={imageUrl(entry.image)} alt={`${entry.reviewId} 的评论截图`}/></a>}
      <p className="muted small">标签原文：{entry.badges || '未显示 VP / Vine 标记'}</p><p className="muted small">日期原文：{entry.dateRaw || '未取得'}</p>
      <button className="button small-button" onClick={loadHistory}>读取历史截图</button>
      {error && <p className="error">{error}</p>}
      {captures && <div className="capture-links">{captures.slice(0, captureCount).map(c => <div key={c.id}><span>{stamp(c.capturedAt)} · {c.rating ?? '—'}★ · {reviewKindLabels[c.kind]}</span>{c.image ? <a href={imageUrl(c.image)} target="_blank" rel="noreferrer">查看截图 ↗</a> : <span>截图缺失</span>}</div>)}{captures.length > captureCount && <button className="text-button" onClick={() => setCaptureCount(n => n + 20)}>更多（还有 {captures.length - captureCount} 次）</button>}</div>}
    </details>
  </article>;
}
function Distribution({ snapshot }: { snapshot: ReviewSnapshot }) {
  return <section className="review-distribution">
    <div className="row-between"><h2>星级分布</h2><span className="muted small">采集于 {stamp(snapshot.capturedAt)}</span></div>
    <div className="review-distribution-inner"><div className="star-bars">{[5, 4, 3, 2, 1].map(star => <div key={star}><span>{star} ★</span><div className="star-track"><i style={{ width: `${snapshot.stars[star] ?? 0}%` }}/></div><b>{snapshot.stars[star] == null ? '—' : `${snapshot.stars[star]}%`}</b></div>)}</div><div className="review-distribution-notes"><p>{snapshot.ratingsRaw || 'ratings 总数未取得'}<br/>{snapshot.writtenRaw || '文字评论总数未取得'}</p><p className="muted small">保存前台原始比例，不按比例反推各星级条数。</p>{snapshot.image && <details><summary>查看原始分布截图</summary><a href={imageUrl(snapshot.image)} target="_blank" rel="noreferrer"><img className="evidence-image" src={imageUrl(snapshot.image)} loading="lazy" alt="全部星级的 ratings 分布截图"/></a></details>}</div></div>
    {snapshot.warning && <p className="warning-text small">{snapshot.warning}</p>}
  </section>;
}
const runLabels: Record<ReviewRun['status'], string> = { running: '正在采集', paused: '需要处理', completed: '全部留存', partial: '部分留存', failed: '失败', cancelled: '已取消' };
const coverageLabel = (c: ReviewSnapshot['coverage']) => ({ complete: '全部留存', incremental: '增量更新', collecting: '采集中', partial: '部分留存' })[c];
const runLabel = (r: ReviewRun) => r.status === 'completed' && r.mode === 'incremental' ? '增量更新' : runLabels[r.status];
const signed = (n: number | null | undefined) => n == null ? '—' : n > 0 ? `+${n}` : String(n);
const trend = (n: number | null | undefined) => n == null || n === 0 ? '' : n > 0 ? ' up' : ' down';
const shortStamp = (s: string) => new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
// Next collection time from the Beijing-time list, e.g. "今天 20:00" or "明天 08:00".
function nextSlot(times: string[], now = new Date()) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const sorted = [...times].sort(); const today = sorted.find(t => t > clock);
  return today ? `今天 ${today}` : sorted.length ? `明天 ${sorted[0]}` : '—';
}
function ReviewHealth({ data, rows, openBrowser, busy }: { data: ReviewDashboard | null; rows: ReviewOverviewRow[]; openBrowser: () => void; busy: boolean }) {
  const health = data?.browser; const runs = rows.map(r => r.lastRun).filter((r): r is ReviewRun => Boolean(r));
  const latest = runs.reduce<string | null>((max, r) => { const at = r.finishedAt || r.startedAt; return at && (!max || at > max) ? at : max; }, null);
  const tally = (status: ReviewRun['status']) => runs.filter(r => r.status === status).length;
  return <section className="rv-health">
    <div className={`rv-health-tile${health?.loginNeeded ? ' alert' : ' ok'}`}><span className="rv-dot"/><div><small>评论浏览器</small><strong>{!health ? '—' : health.loginNeeded ? '需要登录亚马逊' : '已登录，可正常采集'}</strong>{health?.loginNeeded && <p>自 {health.since ? shortStamp(health.since) : '—'} 起 {health.failures} 次采集因登录失败</p>}</div>{health?.loginNeeded && <button className="button primary small-button perm-collect" disabled={busy} onClick={openBrowser}>去登录</button>}</div>
    <div className="rv-health-tile"><span className={`rv-dot${data?.schedule.enabled ? '' : ' off'}`}/><div><small>自动采集</small><strong>{data?.schedule.enabled ? `下次 ${nextSlot(data.schedule.times)}` : '已关闭'}</strong><p>每天北京时间 {(data?.schedule.times || []).join('、') || '—'}</p></div></div>
    <div className="rv-health-tile"><span className={`rv-dot${tally('failed') ? ' warn' : ''}`}/><div><small>最近一次采集</small><strong>{latest ? shortStamp(latest) : '还没有记录'}</strong><p>{runs.length ? `全部留存 ${tally('completed')} · 部分 ${tally('partial')} · 失败 ${tally('failed')}` : '—'}</p></div></div>
  </section>;
}
// Colours of one model sit together under the model's name; models with a single colour share one grid.
function ReviewProductGrid({ rows, selected, choose }: { rows: ReviewOverviewRow[]; selected: string; choose: (asin: string) => void }) {
  const groups = new Map<string, ReviewOverviewRow[]>();
  for (const row of rows) { const key = row.target.model || `asin:${row.target.asin}`; groups.set(key, [...(groups.get(key) || []), row]); }
  const multi = [...groups.values()].filter(g => g.length > 1); const singles = [...groups.values()].filter(g => g.length === 1).flat();
  const card = ({ target, snapshot, negative = 0, removed = 0, suspected = 0, lastRun }: ReviewOverviewRow, inGroup: boolean) => <button type="button" key={target.asin} className={`rv-card${selected === target.asin ? ' selected' : ''}${target.active ? '' : ' paused'}`} onClick={() => choose(target.asin)} aria-pressed={selected === target.asin}>
    <div className="rv-card-head"><span className="rv-thumb">{target.image || target.listImage ? <img src={thumbUrl(target.image || target.listImage)!} alt="" loading="lazy"/> : '待获取'}</span><span className="rv-name"><strong>{inGroup ? target.color || target.sku || '颜色待识别' : productName(target)}</strong><small>{target.asin}{target.sku && (inGroup || target.model) ? ` · ${target.sku}` : ''}{target.active ? '' : ' · 已暂停'}</small></span><span className="rv-score">{snapshot?.average == null ? '—' : snapshot.average.toFixed(1)}<small>★</small></span></div>
    <div className="rv-metrics">
      <div><small>ratings</small><b>{count(snapshot?.ratingsTotal)}</b><i className={trend(snapshot?.ratingsDelta)}>{signed(snapshot?.ratingsDelta)}</i></div>
      <div><small>文字评论</small><b>{count(snapshot?.writtenTotal)}</b><i className={trend(snapshot?.writtenDelta)}>{signed(snapshot?.writtenDelta)}</i></div>
      <div><small>点星（估算）</small><b>{count(snapshot?.ratingOnlyEstimate)}</b><i className={trend(snapshot?.ratingOnlyDelta)}>{signed(snapshot?.ratingOnlyDelta)}</i></div>
    </div>
    <div className="rv-chips">{negative > 0 && <span className="rv-chip bad">差评 {negative}</span>}{removed > 0 && <span className="rv-chip bad">已掉评 {removed}</span>}{suspected > 0 && <span className="rv-chip warn">待核对 {suspected}</span>}{!negative && !removed && !suspected && <span className="rv-chip calm">无异常</span>}</div>
    <div className="rv-card-foot"><span>最新评论 {snapshot?.latestReviewDate || '—'}</span><span className={`rv-run ${lastRun?.status || 'none'}`}>{lastRun ? `${runLabel(lastRun)} · ${shortStamp(lastRun.finishedAt || lastRun.startedAt)}` : '未采集'}</span></div>
  </button>;
  return <div className="rv-groups">
    {multi.map(members => { const lead = members.find(m => m.snapshot)?.snapshot; return <section className="rv-group" key={members[0].target.model}>
      <header className="rv-group-head"><strong>{members[0].target.model}</strong><span>{members.length} 个颜色</span>{lead && <span className="muted">综合评分 {lead.average == null ? '—' : lead.average.toFixed(1)}★ · ratings {count(lead.ratingsTotal)}（各颜色通常共享同系列评分）</span>}</header>
      <div className="rv-grid">{members.map(row => card(row, true))}</div>
    </section>; })}
    {singles.length > 0 && <div className="rv-grid">{singles.map(row => card(row, false))}</div>}
    {!rows.length && <div className="empty-message">这个站点还没有关注的 ASIN。</div>}
  </div>;
}
// Daily changes as a month calendar: one cell per day, details of the picked day underneath.
function ReviewCalendar({ days, today, schedule, onSnapshot }: { days: ReviewDay[]; today: string; schedule?: ReviewDashboard['schedule']; onSnapshot: (runId: number) => void }) {
  const byDay = new Map(days.map(d => [d.day, d]));
  const latest = days[0]?.day; const earliest = days.at(-1)?.day;
  const [month, setMonth] = useState((latest || today).slice(0, 7));
  const [picked, setPicked] = useState<string | null>(latest ?? null);
  const [mode, setMode] = useState<'calendar' | 'list'>('calendar');
  const monthDays = days.filter(d => d.day.startsWith(month));
  const sum = (key: 'ratingsDelta' | 'writtenDelta' | 'ratingOnlyDelta' | 'negative' | 'removed') => monthDays.reduce((total, d) => total + (d[key] ?? 0), 0);
  const day = picked ? byDay.get(picked) : undefined;
  const canBack = Boolean(earliest && month > earliest.slice(0, 7)); const canForward = month < today.slice(0, 7);
  const [y, m] = month.split('-');
  const changes = (d: ReviewDay) => [['ratings', d.ratingsDelta], ['文字', d.writtenDelta], ['点星', d.ratingOnlyDelta]].filter(([, v]) => v != null && v !== 0) as [string, number][];
  return <section className="rv-cal">
    <div className="rv-cal-head">
      <div><h2>每日变化</h2><p>{schedule?.enabled ? `每天北京时间 ${(schedule.times || []).join('、')} 采集` : '自动采集已关闭'} · 点日期看当天详情</p></div>
      <div className="rv-cal-nav"><button type="button" className="icon-button" disabled={!canBack} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="上个月">‹</button><strong>{y} 年 {Number(m)} 月</strong><button type="button" className="icon-button" disabled={!canForward} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="下个月">›</button>
        <div className="segmented" role="group" aria-label="显示方式"><button type="button" className={mode === 'calendar' ? 'selected' : ''} aria-pressed={mode === 'calendar'} onClick={() => setMode('calendar')}>日历</button><button type="button" className={mode === 'list' ? 'selected' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')}>列表</button></div></div>
    </div>
    <div className="rv-cal-summary"><span>本月 {monthDays.length} 天有记录</span><span>ratings <b className={trend(sum('ratingsDelta'))}>{signed(sum('ratingsDelta'))}</b></span><span>文字评论 <b className={trend(sum('writtenDelta'))}>{signed(sum('writtenDelta'))}</b></span><span>点星 <b className={trend(sum('ratingOnlyDelta'))}>{signed(sum('ratingOnlyDelta'))}</b></span><span className={sum('negative') ? 'bad' : ''}>新增差评 <b>{sum('negative')}</b></span><span className={sum('removed') ? 'bad' : ''}>掉评 <b>{sum('removed')}</b></span></div>
    {mode === 'calendar' ? <div className="rv-cal-grid">
      {['一', '二', '三', '四', '五', '六', '日'].map(w => <span key={w} className="rv-cal-weekday">{w}</span>)}
      {monthGrid(month).map((date, i) => {
        if (!date) return <span key={`blank-${i}`} className="rv-cal-cell blank"/>;
        const rec = byDay.get(date); const moved = rec ? changes(rec) : []; const alert = rec && ((rec.negative ?? 0) > 0 || (rec.removed ?? 0) > 0);
        const gap = !rec && earliest && date >= earliest && date <= today;
        return <button type="button" key={date} disabled={!rec} onClick={() => setPicked(date)} aria-pressed={picked === date}
          className={`rv-cal-cell${rec ? ' has' : ''}${moved.length ? ' moved' : ''}${alert ? ' alert' : ''}${picked === date ? ' picked' : ''}${date === today ? ' today' : ''}`}>
          <span className="rv-cal-date">{Number(date.slice(8))}{rec?.snapshot.average != null && <em>{rec.snapshot.average.toFixed(1)}★</em>}</span>
          {rec ? <span className="rv-cal-lines">{moved.length ? moved.map(([label, v]) => <i key={label} className={trend(v)}>{label} {signed(v)}</i>) : <i className="calm">无变化</i>}{(rec.negative ?? 0) > 0 && <i className="bad">差评 {rec.negative}</i>}{(rec.removed ?? 0) > 0 && <i className="bad">掉评 {rec.removed}</i>}</span> : gap ? <span className="rv-cal-lines"><i className="calm">无记录</i></span> : null}
        </button>;
      })}
    </div> : <div className="review-daily-scroll"><table><thead><tr><th>日期</th><th>综合评分</th><th>最新文字评论日期</th><th>ratings / 变化</th><th>文字评论 / 变化</th><th>疑似点星 / 变化</th><th>新增差评</th><th>掉评</th><th>留存情况</th></tr></thead><tbody>{monthDays.map(d => <tr key={d.day} className={picked === d.day ? 'picked' : ''} onClick={() => setPicked(d.day)}><td>{d.day}<small>{d.attempts} 次记录</small></td><td>{d.snapshot.average == null ? '—' : `${d.snapshot.average.toFixed(1)} ★`}</td><td>{d.snapshot.latestReviewDate || '—'}</td><td>{count(d.snapshot.ratingsTotal)} <b className={d.ratingsDelta ? 'review-change' : ''}>{delta(d.ratingsDelta)}</b></td><td>{count(d.snapshot.writtenTotal)} <b className={d.writtenDelta ? 'review-change' : ''}>{delta(d.writtenDelta)}</b></td><td>{count(d.snapshot.ratingOnlyEstimate)} <b className={d.ratingOnlyDelta ? 'review-change' : ''}>{delta(d.ratingOnlyDelta)}</b></td><td className={d.negative ? 'review-alert-cell' : ''}>{d.negative ?? '—'}</td><td className={d.removed ? 'review-alert-cell' : ''}>{d.removed ?? '—'}</td><td>{d.snapshot.capturedReviews} 条 · {coverageLabel(d.snapshot.coverage)}</td></tr>)}</tbody></table>{!monthDays.length && <div className="empty-message">这个月没有记录</div>}</div>}
    {day ? <div className="rv-cal-day">
      <div className="rv-cal-day-title"><strong>{Number(day.day.slice(5, 7))} 月 {Number(day.day.slice(8))} 日</strong><span>{day.attempts} 次记录 · {coverageLabel(day.snapshot.coverage)} {day.snapshot.capturedReviews} 条</span><button type="button" className="button small-button" onClick={() => onSnapshot(day.snapshot.runId)}>查看当天星级分布</button></div>
      <dl><div><dt>综合评分</dt><dd>{day.snapshot.average == null ? '—' : `${day.snapshot.average.toFixed(1)} ★`}</dd></div><div><dt>ratings</dt><dd>{count(day.snapshot.ratingsTotal)} <b className={trend(day.ratingsDelta)}>{delta(day.ratingsDelta)}</b></dd></div><div><dt>文字评论</dt><dd>{count(day.snapshot.writtenTotal)} <b className={trend(day.writtenDelta)}>{delta(day.writtenDelta)}</b></dd></div><div><dt>疑似点星</dt><dd>{count(day.snapshot.ratingOnlyEstimate)} <b className={trend(day.ratingOnlyDelta)}>{delta(day.ratingOnlyDelta)}</b></dd></div><div><dt>新增差评 / 掉评</dt><dd className={(day.negative ?? 0) + (day.removed ?? 0) ? 'bad' : ''}>{day.negative ?? 0} / {day.removed ?? 0}</dd></div><div><dt>最新文字评论日期</dt><dd>{day.snapshot.latestReviewDate || '—'}</dd></div></dl>
    </div> : !days.length && <div className="empty-message">首次采集将建立基线；既有的疑似点星不补历史日期。</div>}
  </section>;
}
export function ReviewPanel({ focus }: { focus?: { asin: string; reviewId: string | null; nonce: number } | null }) {
  const [asin, setAsin] = useState('B0HB8ZSCD2'); const [data, setData] = useState<ReviewDashboard | null>(null);
  // Marketplace tab; remembered per browser.
  const [site, setSite] = useState<ReviewMarket>(() => { try { const saved = localStorage.getItem('asin-diary:review-site'); return isReviewMarket(saved) ? saved : 'US'; } catch { return 'US'; } });
  useEffect(() => { try { localStorage.setItem('asin-diary:review-site', site); } catch { /* per-browser convenience only */ } }, [site]);
  const [overviewRows, setOverviewRows] = useState<ReviewOverviewRow[]>([]);
  const overviewRefresh = useRef({ key: '', at: 0 });
  const [loadedAsin, setLoadedAsin] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const [add, setAdd] = useState(false); const [input, setInput] = useState(''); const [market, setMarket] = useState<ReviewMarket>('US'); const [sku, setSku] = useState(''); const [editingSku, setEditingSku] = useState(false); const [skuDraft, setSkuDraft] = useState(''); const [modelDraft, setModelDraft] = useState(''); const [colorDraft, setColorDraft] = useState(''); const [filter, setFilter] = useState<ReviewKind | 'ALL'>('ALL');
  const [search, setSearch] = useState(''); const [snapshotId, setSnapshotId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspected' | 'removed'>('all'); const [starFilter, setStarFilter] = useState<'all' | 'negative' | 'positive'>('all');
  const pendingReview = useRef<string | null>(null);
  // The product whose detail should be scrolled to once its data has loaded (before that the detail is
  // still short, so the page cannot scroll far enough and the first click stopped half way).
  const pendingDetail = useRef<string | null>(null);
  useEffect(() => {
    if (!focus) return;
    setAsin(focus.asin); setSnapshotId(null); setFilter('ALL'); setSearch(''); setStatusFilter('all'); setStarFilter('all');
    pendingReview.current = focus.reviewId; pendingDetail.current = focus.asin;
  }, [focus?.nonce]);
  useEffect(() => {
    let disposed = false; let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      let delay = 20000;
      try {
        const result = await request<ReviewDashboard>(`/api/reviews/dashboard?asin=${asin}`);
        if (!disposed) { setData(result); setLoadedAsin(asin); }
        if (result.run) delay = 4000;
        if (result.overview) { if (!disposed) setOverviewRows(result.overview); }
        else {
          const key = result.targets.map(target => `${target.asin}:${target.sku}:${target.image}`).join('|');
          if (key !== overviewRefresh.current.key || Date.now() - overviewRefresh.current.at > 20000) {
            overviewRefresh.current = { key, at: Date.now() };
            const rows = await Promise.all(result.targets.map(async target => {
              const detail = target.asin === asin ? result : await request<ReviewDashboard>(`/api/reviews/dashboard?asin=${target.asin}`);
              return { target, snapshot: detail.snapshots[0] || null, storedReviews: detail.entries.length };
            }));
            if (!disposed) setOverviewRows(rows);
          }
        }
      }
      catch (e) { if (!disposed) setError((e as Error).message); }
      if (!disposed) timer = setTimeout(refresh, delay);
    };
    void refresh(); return () => { disposed = true; clearTimeout(timer); };
  }, [asin, revision]);
  async function action(url: string, body?: unknown, method = 'POST') {
    setError(''); setBusy(true);
    try { await request(url, method, body); setRevision(v => v + 1); return true; }
    catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const target = data?.targets.find(t => t.asin === asin);
  const selectedData = loadedAsin === asin ? data : null;
  const run = data?.run; const last = run || selectedData?.lastRun;
  const reviewServerReady = Boolean(data && data.targets.every(t => isReviewMarket(t.market)));
  const current = selectedData?.snapshots[0]; const snapshot = selectedData?.snapshots.find(s => s.runId === snapshotId) || current;
  const isNegative = (e: ReviewEntry) => e.rating != null && e.rating <= 3;
  const entries = selectedData?.entries.filter(e => (filter === 'ALL' || e.kind === filter)
    && (statusFilter === 'all' || (e.status || 'active') === statusFilter)
    && (starFilter === 'all' || (starFilter === 'negative' ? isNegative(e) : !isNegative(e)))
    && (!search || `${e.author} ${e.title} ${e.body} ${e.reviewId}`.toLowerCase().includes(search.toLowerCase()))) || [];
  const statusRank = { removed: 0, suspected: 1, active: 2 } as const;
  const attention = (selectedData?.entries || []).filter(e => (e.status || 'active') !== 'active' || isNegative(e))
    .sort((a, b) => statusRank[a.status || 'active'] - statusRank[b.status || 'active'] || (b.firstSeen || '').localeCompare(a.firstSeen || ''));
  const allEntries = selectedData?.entries || [];
  const removedCount = allEntries.filter(e => e.status === 'removed').length;
  const removedVine = allEntries.filter(e => e.status === 'removed' && e.kind === 'VINE').length;
  useEffect(() => {
    const next = pendingDetail.current; if (!next || next !== asin || !selectedData) return;
    pendingDetail.current = null; document.getElementById(`review-detail-${next}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selectedData, asin]);
  const jumpTo = (reviewId: string) => { setStatusFilter('all'); setStarFilter('all'); setFilter('ALL'); setSearch(''); pendingReview.current = reviewId; setRevision(v => v + 1); };
  useEffect(() => {
    const reviewId = pendingReview.current; if (!reviewId || !selectedData) return;
    const node = document.getElementById(`review-${asin}-${reviewId}`);
    if (!node) return;
    pendingReview.current = null; node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.add('review-highlight'); setTimeout(() => node.classList.remove('review-highlight'), 4000);
  }, [selectedData, asin, entries.length]);
  const lastDay = selectedData?.days[0];
  const selectTarget = (next: string, scroll = false) => {
    setAsin(next); setSnapshotId(null); setEditingSku(false); setFilter('ALL'); setSearch(''); setStatusFilter('all'); setStarFilter('all');
    // Already shown: nothing will load, so scroll now; otherwise once its data is in.
    if (scroll && next === asin && selectedData) document.getElementById(`review-detail-${next}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (scroll) pendingDetail.current = next;
  };
  const detailBody = <div className="review-detail-body">
    <div className="review-detail-actions">{target && <a href={productUrl(target)} target="_blank" rel="noreferrer">打开商品页 ↗</a>}{target && reviewServerReady && <button className="button small-button perm-edit" disabled={busy} onClick={() => { setSkuDraft(target.sku); setModelDraft(target.modelSet || ''); setColorDraft(target.colorSet || ''); setEditingSku(v => !v); }}>编辑名称</button>}{target && reviewServerReady && !target.image && <button className="button small-button perm-collect" disabled={busy} onClick={() => action(`/api/reviews/targets/${asin}/image`, {})}>重试主图</button>}<button className="button small-button perm-edit" disabled={busy || !target} onClick={() => action(`/api/reviews/targets/${asin}`, { active: !target?.active }, 'PATCH')}>{target?.active ? '暂停自动记录' : '启用自动记录'}</button><button className="button primary small-button perm-collect" disabled={busy || Boolean(run) || Boolean(data?.mainBusy) || !selectedData || !target?.active} onClick={() => action('/api/reviews/runs', { asin })}>{run ? '评论任务进行中' : '采集此 ASIN'}</button></div>
    {editingSku && target && <form className="review-sku-edit" onSubmit={async e => { e.preventDefault(); if (await action(`/api/reviews/targets/${asin}`, { sku: skuDraft, model: modelDraft, color: colorDraft }, 'PATCH')) setEditingSku(false); }}><label>型号<input aria-label="型号" maxLength={40} placeholder={target.model || '未识别'} value={modelDraft} onChange={e => setModelDraft(e.target.value)}/></label><label>颜色<input aria-label="颜色" maxLength={40} placeholder={target.color || '未识别'} value={colorDraft} onChange={e => setColorDraft(e.target.value)}/></label><label>自定义 SKU 名称<input aria-label="编辑 SKU 名称" maxLength={80} value={skuDraft} onChange={e => setSkuDraft(e.target.value)}/></label><button className="button primary small-button" disabled={busy}>保存</button><button className="button small-button" type="button" onClick={() => setEditingSku(false)}>取消</button><p className="muted small">型号、颜色留空则自动识别（灰色提示为当前识别结果）；同型号的不同颜色会在卡片区排在一起。</p></form>}
    <section className="stat-grid review-stats"><div><span>全部 ratings</span><strong>{count(current?.ratingsTotal)}</strong><small>含点星 · 当日变化 {lastDay ? delta(lastDay.ratingsDelta) : '—'}</small></div><div><span>前台文字评论</span><strong>{count(current?.writtenTotal)}</strong><small>本机已留存 {allEntries.length} 条 · 其中 Vine {allEntries.filter(e => e.kind === 'VINE').length} 条</small></div><div><span>疑似点星数量</span><strong>{count(current?.ratingOnlyEstimate)}<small>估算</small></strong><small>今日变化 {lastDay ? delta(lastDay.ratingOnlyDelta) : '—'}{current?.familyWrittenTotal != null ? ' · 按同系列口径' : ''}</small></div><div className={attention.some(isNegative) ? 'stat-alert' : ''}><span>差评（≤3 星）</span><strong>{allEntries.filter(isNegative).length}</strong><small>其中仍在线 {allEntries.filter(e => isNegative(e) && (e.status || 'active') === 'active').length} 条</small></div><div className={removedCount ? 'stat-alert' : ''}><span>已掉评</span><strong>{removedCount}</strong><small>其中 Vine {removedVine} 条 · 待核对 {allEntries.filter(e => e.status === 'suspected').length} 条</small></div><div><span>最新文字评论日期</span><strong className="review-latest-date">{current?.latestReviewDate || '—'}</strong><small>平均星级 {current?.average ?? '—'} ★ · 商品页公开日期</small></div></section>
    {attention.length > 0 && <section className="review-attention"><div className="row-between"><h2>需要关注</h2><span className="muted small">差评、待核对与已掉评；点击跳到对应评论</span></div><div className="review-attention-list">{attention.map(e => <button type="button" key={e.reviewId} className={`attention-row status-${e.status || 'active'}`} onClick={() => jumpTo(e.reviewId)}><span className={`review-status status-${e.status || 'active'}`}>{(e.status || 'active') === 'active' ? '差评' : statusLabels[e.status || 'active']}</span><b>{e.rating ?? '—'}★</b><span>{reviewKindLabels[e.kind]}</span><span className="attention-title">{e.title || '未取得标题'}</span><span className="muted small">{e.author || '—'} · {e.date || e.dateRaw || '日期未知'}{(e.status || 'active') !== 'active' && e.lastSeen ? ` · 最后看到 ${stamp(e.lastSeen)}` : ''}</span></button>)}</div></section>}
    <ReviewCalendar key={asin} days={selectedData?.days || []} today={data?.today || new Date().toISOString().slice(0, 10)} schedule={data?.schedule} onSnapshot={id => { setSnapshotId(id); requestAnimationFrame(() => document.querySelector('.review-distribution')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }}/>
    {snapshot && <><div className="review-snapshot-select"><label>查看采集快照 <select aria-label="评论分布快照" value={snapshot.runId} onChange={e => setSnapshotId(Number(e.target.value))}>{selectedData?.snapshots.map(s => <option key={s.runId} value={s.runId}>{stamp(s.capturedAt)} · {coverageLabel(s.coverage)}</option>)}</select></label><span className="muted small">{snapshot.previousCapturedAt ? `对比 ${stamp(snapshot.previousCapturedAt)}：ratings ${delta(snapshot.ratingsDelta)} · 疑似点星 ${delta(snapshot.ratingOnlyDelta)}` : '首次有效记录为基线，不给已有点星追补日期'}</span></div><Distribution snapshot={snapshot}/></>}
    <section className="review-list"><div className="review-list-toolbar"><div><h2>逐条评论</h2><span className="muted small">同一评论 ID 合并展示，每次截图单独保留。</span></div><input aria-label="搜索评论" placeholder="搜索昵称、标题或正文" value={search} onChange={e => setSearch(e.target.value)}/></div><div className="review-filters">{(['ALL', 'VINE', 'VP', 'DIRECT', 'UNKNOWN'] as const).map(kind => <button key={kind} aria-pressed={filter === kind} className={filter === kind ? 'selected' : ''} onClick={() => setFilter(kind)}>{kind === 'ALL' ? '全部' : reviewKindLabels[kind]} <span>{selectedData?.entries.filter(e => kind === 'ALL' || e.kind === kind).length || 0}</span></button>)}</div><div className="review-filters review-filters-secondary"><label>状态<select value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="按状态筛选"><option value="all">全部</option><option value="active">在线</option><option value="suspected">待核对</option><option value="removed">已掉评</option></select></label><label>星级<select value={starFilter} onChange={e => setStarFilter(e.target.value as typeof starFilter)} aria-label="按星级筛选"><option value="all">全部</option><option value="negative">差评（≤3 星）</option><option value="positive">4–5 星</option></select></label></div><div className="review-cards">{entries.map(e => <ReviewCard entry={e} key={`${asin}:${e.reviewId}`}/>)}</div>{!entries.length && <div className="empty-message">{selectedData?.entries.length ? '没有符合筛选的评论' : '点击“采集此 ASIN”开始；登录提示出现时打开独立评论浏览器。'}</div>}</section>
    <div className="review-bottom"><span>网页刷新只读取本机数据，不会重新访问亚马逊。静默模式也会留存截图。</span><button className="button small-button perm-collect" disabled={busy || Boolean(run?.status === 'running') || Boolean(data?.mainBusy)} onClick={() => action('/api/reviews/browser/open', { asin })}>打开独立评论浏览器</button></div>
  </div>;
  // Keep the selected product inside the current marketplace tab (and follow notifications to theirs).
  const targets = data?.targets || [];
  useEffect(() => { const t = targets.find(x => x.asin === asin); if (t && focus?.asin === asin && t.market !== site) setSite(t.market); }, [focus?.nonce, targets.length]);
  useEffect(() => { if (targets.length && !targets.some(t => t.asin === asin && t.market === site)) { const first = targets.find(t => t.market === site); if (first) selectTarget(first.asin); } }, [site, targets.map(t => t.asin + t.market).join('|')]);
  const siteRows = targets.filter(t => t.market === site).map(t => overviewRows.find(r => r.target.asin === t.asin) || { target: t, snapshot: null, storedReviews: 0 });
  const siteCount = (m: ReviewMarket) => targets.filter(t => t.market === m).length;
  const selectedTarget = targets.find(t => t.asin === asin && t.market === site);
  return <div className="content reviews-content">
    <div className="page-heading"><div><div className="eyebrow">AMAZON US / DE / JP / MX · REVIEW MONITOR</div><h1>评论监控</h1><p>按站点查看商品的评分、评论变化和需要关注的评论。</p></div><div className="heading-actions"><button className="button perm-collect" disabled={busy || Boolean(run) || Boolean(data?.mainBusy) || !asin} title="在服务 Mac 上打开独立的评论浏览器，用于登录亚马逊或处理验证码" onClick={() => action('/api/reviews/browser/open', { asin: run?.asin || asin })}>打开评论浏览器</button><button className="button primary perm-collect" disabled={busy || Boolean(run) || Boolean(data?.mainBusy) || !targets.some(t => t.active)} onClick={() => action('/api/reviews/runs/all', {})}>{run ? '评论任务进行中' : '采集全部 ASIN'}</button><button className="button perm-add" disabled={!reviewServerReady} onClick={() => setAdd(v => !v)}>＋ 新增 ASIN</button></div></div>
    {error && <div className="alert error" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
    {data && !reviewServerReady && <div className="alert warning-text" role="status">后台仍在运行旧版代码。请在 iTerm2 中停止并重新启动监控程序，然后再添加站点或 SKU；现有评论记录仍可查看。</div>}
    {add && <form className="review-add" onSubmit={async e => { e.preventDefault(); if (!reviewServerReady) return; const next = input.trim().toUpperCase(); if (await action('/api/reviews/targets', { asin: next, market, sku })) { setSite(market); selectTarget(next); setAdd(false); setInput(''); setSku(''); } }}><label>新增 ASIN<input autoFocus aria-label="新增评论 ASIN" placeholder="B0HB8ZSCD2" pattern="[A-Za-z0-9]{10}" maxLength={10} required value={input} onChange={e => setInput(e.target.value)}/></label><label>站点<select aria-label="评论站点" value={market} onChange={e => setMarket(e.target.value as ReviewMarket)}>{reviewMarkets.map(m => <option key={m} value={m}>{marketLabel(m)}</option>)}</select></label><label>自定义 SKU（可选）<input aria-label="自定义 SKU 名称" placeholder="例如：V2-Black" maxLength={80} value={sku} onChange={e => setSku(e.target.value)}/></label><button className="button primary" disabled={busy || !reviewServerReady}>添加</button><button className="button" type="button" onClick={() => setAdd(false)}>取消</button><button className="button perm-add" type="button" disabled={busy} title="把关注清单里所有 ILIFE / EASINE 产品加入评论监控，已在监控的不重复添加" onClick={async () => { setError(''); setBusy(true); try { const r = await request<{ added: string[]; skipped: number }>('/api/reviews/targets/import-own', 'POST', {}); setError(r.added.length ? '' : '我方产品都已在评论监控中'); setRevision(v => v + 1); if (r.added.length) setAdd(false); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}>导入我方全部产品</button><p>添加后在后台获取商品主图；评论采集仍需单独启动。“导入我方全部产品”会加入关注清单里所有 ILIFE / EASINE 产品。每个站点第一次采集前，需要在评论浏览器里登录一次该站点的亚马逊账号。</p></form>}
    {run && <section className={`run-panel ${run.status === 'paused' ? 'paused-run' : ''}`}><div className="run-info"><strong>{run.asin} · {runLabels[run.status]}</strong><p>{run.message}{data?.pending ? ` · 全部采集：之后还有 ${data.pending} 个商品` : ''}</p></div><div className="run-actions perm-collect">{run.status === 'paused' && <><button className="button small-button" disabled={busy} onClick={() => action('/api/reviews/browser/open', { asin: run.asin })}>打开评论浏览器</button><button className="button primary small-button" disabled={busy} onClick={() => action('/api/reviews/runs/resume')}>登录 / 验证后继续</button></>}<button className="text-button" disabled={busy} onClick={() => action('/api/reviews/runs/cancel')}>取消本轮</button></div></section>}
    <ReviewHealth data={data} rows={overviewRows} busy={busy || Boolean(run) || Boolean(data?.mainBusy)} openBrowser={() => action('/api/reviews/browser/open', { asin })}/>
    <div className="rv-toolbar"><div className="segmented" role="group" aria-label="站点">{reviewMarkets.map(m => <button key={m} type="button" className={site === m ? 'selected' : ''} aria-pressed={site === m} onClick={() => setSite(m)}>{marketLabel(m)}<span>{siteCount(m)}</span></button>)}</div><span className="muted small">变化与上一次有效采集相比 · 点卡片查看明细</span></div>
    <ReviewProductGrid rows={siteRows} selected={asin} choose={next => selectTarget(next, true)}/>
    {selectedTarget && <section className="rv-detail" id={`review-detail-${selectedTarget.asin}`}>
      <header className="rv-detail-head"><span className="rv-thumb large">{selectedTarget.image || selectedTarget.listImage ? <img src={thumbUrl(selectedTarget.image || selectedTarget.listImage)!} alt="" loading="lazy"/> : '待获取'}</span><div><h2>{productName(selectedTarget)}</h2><p>{selectedTarget.asin}{selectedTarget.sku ? ` · ${selectedTarget.sku}` : ''} · {marketLabel(selectedTarget.market)}{selectedTarget.active ? '' : ' · 已暂停自动记录'}</p><em>{selectedTarget.title || '商品名称待获取'}</em></div></header>
      {selectedData ? detailBody : <div className="empty-message">正在读取 {selectedTarget.asin} 的明细…</div>}
    </section>}
    <details className="rv-scope"><summary>采集口径说明</summary><p>固定选择 All reviewers · All stars · Text, image, video · Most recent · 当前款式，点“Show more”加载到底。VP / Vine 依据页面标签；“直评”表示未显示 VP。掉评以原评论链接打不开（亚马逊 404 狗狗页）为准：列表里找不到的评论会在采集后逐条打开原链接核对。疑似点星 = ratings − 文字评论，只记录总数和净变化，不生成虚构的个人评论。发现日期使用北京时间。评论登录资料与未登录价格采集浏览器分开保存。数量不符、截图缺失或访问受限时标为部分留存。</p></details>
  </div>;
}
