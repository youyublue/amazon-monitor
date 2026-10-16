import React, { useEffect, useRef, useState } from 'react';
import type { ReviewMarket } from '../shared/reviews';
import type { ReviewCapture, ReviewDashboard, ReviewEntry, ReviewKind, ReviewOverviewRow, ReviewSnapshot, ReviewTarget } from '../shared/reviews';
import { reviewKindLabels } from '../shared/reviews';

const stamp = (s: string) => new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
const count = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString();
const delta = (n: number | null) => n == null ? '基线 / 未取得' : `${n > 0 ? '+' : ''}${n}`;
const imageUrl = (file: string) => `/api/reviews/image?file=${encodeURIComponent(file)}`;
const marketLabel = (market: ReviewMarket) => market === 'DE' ? '德国站' : '美国站';
const productUrl = (target: ReviewTarget) => `https://www.amazon.${target.market === 'DE' ? 'de' : 'com'}/dp/${target.asin}`;
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}
function ReviewCard({ entry }: { entry: ReviewEntry }) {
  const [captures, setCaptures] = useState<ReviewCapture[] | null>(null); const [error, setError] = useState('');
  async function loadHistory() { try { setCaptures(await request<ReviewCapture[]>(`/api/reviews/history/${entry.asin}/${entry.reviewId}`)); } catch (e) { setError((e as Error).message); } }
  return <article className="review-card">
    <div className="row-between"><span className={`review-kind kind-${entry.kind.toLowerCase()}`}>{reviewKindLabels[entry.kind]}</span><a href={entry.url} target="_blank" rel="noreferrer">打开原评论 ↗</a></div>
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
      {captures && <div className="capture-links">{captures.map(c => <div key={c.id}><span>{stamp(c.capturedAt)} · {c.rating ?? '—'}★ · {reviewKindLabels[c.kind]}</span>{c.image ? <a href={imageUrl(c.image)} target="_blank" rel="noreferrer">查看截图 ↗</a> : <span>截图缺失</span>}</div>)}</div>}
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
function ReviewOverviewTable({ targets, rows, choose }: { targets: ReviewTarget[]; rows: ReviewOverviewRow[]; choose: (asin: string) => void }) {
  const byAsin = new Map(rows.map(row => [row.target.asin, row]));
  return <section className="review-overview"><div className="review-section-heading"><div><h2>新品汇总</h2><p>每个 ASIN 一行；变化与上次有效采集相比。— 表示未取得，窄屏可左右滑动。</p></div><span>{targets.length} 个商品</span></div>
    <div className="review-overview-scroll"><table><thead><tr><th>商品 / SKU</th><th>综合评分</th><th>全部 ratings</th><th>文字评论</th><th>疑似点星</th><th>最新文字评论日期</th><th>本机留存</th><th>最近采集</th></tr></thead><tbody>{targets.map(target => {
      const row = byAsin.get(target.asin); const snapshot = row?.snapshot;
      return <tr key={target.asin}><td><button className="review-overview-product" onClick={() => choose(target.asin)}><span className="review-target-image">{target.image ? <img src={target.image} alt="" loading="lazy"/> : '待获取'}</span><span><strong>{target.sku || target.asin}</strong><small>{target.sku ? `${target.asin} · ` : ''}{marketLabel(target.market)}{target.active ? '' : ' · 已暂停'}</small><em>{target.title || '商品名称待获取'}</em></span><b aria-hidden="true">↘</b></button></td><td>{snapshot?.average == null ? '—' : `${snapshot.average.toFixed(1)} ★`}</td><td>{count(snapshot?.ratingsTotal)}{snapshot && <small>{snapshot.ratingsDelta == null ? '基线 / 未取得' : `较上次 ${delta(snapshot.ratingsDelta)}`}</small>}</td><td>{count(snapshot?.writtenTotal)}{snapshot && <small>{snapshot.writtenDelta == null ? '基线 / 未取得' : `较上次 ${delta(snapshot.writtenDelta)}`}</small>}</td><td>{count(snapshot?.ratingOnlyEstimate)}{snapshot && <small>估算 · {snapshot.ratingOnlyDelta == null ? '基线' : `较上次 ${delta(snapshot.ratingOnlyDelta)}`}</small>}</td><td>{snapshot?.latestReviewDate || '—'}</td><td>{row ? `${row.storedReviews} 条` : '读取中'}</td><td>{snapshot ? <>{stamp(snapshot.capturedAt)}<small>{snapshot.coverage === 'complete' ? '全部留存' : snapshot.coverage === 'collecting' ? '采集中' : '部分留存'}</small></> : '未采集'}</td></tr>;
    })}</tbody></table>{!targets.length && <div className="empty-message">还没有关注的新品 ASIN。</div>}</div>
  </section>;
}
export function ReviewPanel() {
  const [asin, setAsin] = useState('B0HB8ZSCD2'); const [data, setData] = useState<ReviewDashboard | null>(null);
  const [expandedAsin, setExpandedAsin] = useState<string | null>('B0HB8ZSCD2');
  const [overviewRows, setOverviewRows] = useState<ReviewOverviewRow[]>([]);
  const overviewRefresh = useRef({ key: '', at: 0 });
  const [loadedAsin, setLoadedAsin] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [revision, setRevision] = useState(0);
  const [add, setAdd] = useState(false); const [input, setInput] = useState(''); const [market, setMarket] = useState<ReviewMarket>('US'); const [sku, setSku] = useState(''); const [editingSku, setEditingSku] = useState(false); const [skuDraft, setSkuDraft] = useState(''); const [filter, setFilter] = useState<ReviewKind | 'ALL'>('ALL');
  const [search, setSearch] = useState(''); const [snapshotId, setSnapshotId] = useState<number | null>(null);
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
  const reviewServerReady = Boolean(data && data.targets.every(t => t.market === 'US' || t.market === 'DE'));
  const current = selectedData?.snapshots[0]; const snapshot = selectedData?.snapshots.find(s => s.runId === snapshotId) || current;
  const entries = selectedData?.entries.filter(e => (filter === 'ALL' || e.kind === filter) && (!search || `${e.author} ${e.title} ${e.body} ${e.reviewId}`.toLowerCase().includes(search.toLowerCase()))) || [];
  const lastDay = selectedData?.days[0];
  const selectTarget = (next: string, scroll = false) => {
    setAsin(next); setExpandedAsin(next); setSnapshotId(null); setEditingSku(false); setFilter('ALL'); setSearch('');
    if (scroll) requestAnimationFrame(() => document.getElementById(`review-detail-${next}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const detailBody = <div className="review-detail-body">
    <div className="review-detail-actions">{target && <a href={productUrl(target)} target="_blank" rel="noreferrer">打开商品页 ↗</a>}{target && reviewServerReady && <button className="button small-button" disabled={busy} onClick={() => { setSkuDraft(target.sku); setEditingSku(v => !v); }}>编辑 SKU</button>}{target && reviewServerReady && !target.image && <button className="button small-button" disabled={busy} onClick={() => action(`/api/reviews/targets/${asin}/image`, {})}>重试主图</button>}<button className="button small-button" disabled={busy || !target} onClick={() => action(`/api/reviews/targets/${asin}`, { active: !target?.active }, 'PATCH')}>{target?.active ? '暂停自动记录' : '启用自动记录'}</button><button className="button primary small-button" disabled={busy || Boolean(run) || Boolean(data?.mainBusy) || !selectedData || !target?.active} onClick={() => action('/api/reviews/runs', { asin })}>{run ? '评论任务进行中' : '采集此 ASIN'}</button></div>
    {editingSku && target && <form className="review-sku-edit" onSubmit={async e => { e.preventDefault(); if (await action(`/api/reviews/targets/${asin}`, { sku: skuDraft }, 'PATCH')) setEditingSku(false); }}><label>自定义 SKU 名称<input aria-label="编辑 SKU 名称" maxLength={80} value={skuDraft} onChange={e => setSkuDraft(e.target.value)}/></label><button className="button primary small-button" disabled={busy}>保存</button><button className="button small-button" type="button" onClick={() => setEditingSku(false)}>取消</button></form>}
    <section className="stat-grid review-stats"><div><span>全部 ratings</span><strong>{count(current?.ratingsTotal)}</strong><small>含点星 · 当日变化 {lastDay ? delta(lastDay.ratingsDelta) : '—'}</small></div><div><span>前台文字评论</span><strong>{count(current?.writtenTotal)}</strong><small>本机已留存 {selectedData?.entries.length || 0} 条</small></div><div><span>疑似点星数量</span><strong>{count(current?.ratingOnlyEstimate)}<small>估算</small></strong><small>首次作为基线，后续记录发现日期</small></div><div><span>最新文字评论日期</span><strong className="review-latest-date">{current?.latestReviewDate || '—'}</strong><small>平均星级 {current?.average ?? '—'} ★ · 商品页公开日期</small></div></section>
    <section className="review-daily"><div className="row-between"><h2>每日变化记录</h2><span className="muted small">{data?.schedule.enabled ? `每天北京时间 ${(data.schedule.times || []).join('、')} 采集，与价格任务依次进行` : '自动采集已关闭'}</span></div><div className="review-daily-scroll"><table><thead><tr><th>发现日期</th><th>综合评分</th><th>最新文字评论日期</th><th>ratings 总数 / 净变化</th><th>文字评论 / 净变化</th><th>疑似点星 / 净变化</th><th>留存情况</th></tr></thead><tbody>{selectedData?.days.map(day => <tr key={day.day}><td><button className="text-button" onClick={() => setSnapshotId(day.snapshot.runId)}>{day.day}</button><small>{day.attempts} 次记录</small></td><td>{day.snapshot.average == null ? '—' : `${day.snapshot.average.toFixed(1)} ★`}</td><td>{day.snapshot.latestReviewDate || '—'}</td><td>{count(day.snapshot.ratingsTotal)} <b className={day.ratingsDelta ? 'review-change' : ''}>{delta(day.ratingsDelta)}</b></td><td>{count(day.snapshot.writtenTotal)} <b className={day.writtenDelta ? 'review-change' : ''}>{delta(day.writtenDelta)}</b></td><td>{count(day.snapshot.ratingOnlyEstimate)} <b className={day.ratingOnlyDelta ? 'review-change' : ''}>{delta(day.ratingOnlyDelta)}</b></td><td>{day.snapshot.capturedReviews} 条 · {day.snapshot.coverage === 'complete' ? '全部留存' : day.snapshot.coverage === 'collecting' ? '采集中' : '部分留存'}</td></tr>)}</tbody></table>{!selectedData?.days.length && <div className="empty-message">首次采集将建立基线；既有的疑似点星不补历史日期。</div>}</div></section>
    {snapshot && <><div className="review-snapshot-select"><label>查看采集快照 <select aria-label="评论分布快照" value={snapshot.runId} onChange={e => setSnapshotId(Number(e.target.value))}>{selectedData?.snapshots.map(s => <option key={s.runId} value={s.runId}>{stamp(s.capturedAt)} · {s.coverage === 'complete' ? '全部留存' : '部分 / 进行中'}</option>)}</select></label><span className="muted small">{snapshot.previousCapturedAt ? `对比 ${stamp(snapshot.previousCapturedAt)}：ratings ${delta(snapshot.ratingsDelta)} · 疑似点星 ${delta(snapshot.ratingOnlyDelta)}` : '首次有效记录为基线，不给已有点星追补日期'}</span></div><Distribution snapshot={snapshot}/></>}
    <section className="review-list"><div className="review-list-toolbar"><div><h2>逐条评论</h2><span className="muted small">同一评论 ID 合并展示，每次截图单独保留。</span></div><input aria-label="搜索评论" placeholder="搜索昵称、标题或正文" value={search} onChange={e => setSearch(e.target.value)}/></div><div className="review-filters">{(['ALL', 'VINE', 'VP', 'DIRECT', 'UNKNOWN'] as const).map(kind => <button key={kind} aria-pressed={filter === kind} className={filter === kind ? 'selected' : ''} onClick={() => setFilter(kind)}>{kind === 'ALL' ? '全部' : reviewKindLabels[kind]} <span>{selectedData?.entries.filter(e => kind === 'ALL' || e.kind === kind).length || 0}</span></button>)}</div><div className="review-cards">{entries.map(e => <ReviewCard entry={e} key={`${asin}:${e.reviewId}`}/>)}</div>{!entries.length && <div className="empty-message">{selectedData?.entries.length ? '没有符合筛选的评论' : '点击“采集此 ASIN”开始；登录提示出现时打开独立评论浏览器。'}</div>}</section>
    <div className="review-bottom"><span>网页刷新只读取本机数据，不会重新访问亚马逊。静默模式也会留存截图。</span><button className="button small-button" disabled={busy || Boolean(run?.status === 'running') || Boolean(data?.mainBusy)} onClick={() => action('/api/reviews/browser/open', { asin })}>打开独立评论浏览器</button></div>
  </div>;
  return <div className="content reviews-content">
    <div className="page-heading"><div><div className="eyebrow">AMAZON US / DE · NEW PRODUCT REVIEWS</div><h1>新品评论记录</h1><p>先看全部关注商品，再展开各 ASIN 的每日变化和评论证据。</p></div><div className="heading-actions"><button className="button" disabled={!reviewServerReady} onClick={() => setAdd(v => !v)}>＋ 新增 ASIN</button></div></div>
    {error && <div className="alert error" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}
    {data && !reviewServerReady && <div className="alert warning-text" role="status">后台仍在运行旧版代码。请在 item2 中停止并重新启动监控程序，然后再添加站点或 SKU；现有评论记录仍可查看。</div>}
    {add && <form className="review-add" onSubmit={async e => { e.preventDefault(); if (!reviewServerReady) return; const next = input.trim().toUpperCase(); if (await action('/api/reviews/targets', { asin: next, market, sku })) { selectTarget(next); setAdd(false); setInput(''); setSku(''); } }}><label>新增 ASIN<input autoFocus aria-label="新增评论 ASIN" placeholder="B0HB8ZSCD2" pattern="[A-Za-z0-9]{10}" maxLength={10} required value={input} onChange={e => setInput(e.target.value)}/></label><label>站点<select aria-label="评论站点" value={market} onChange={e => setMarket(e.target.value as ReviewMarket)}><option value="US">美国站</option><option value="DE">德国站</option></select></label><label>自定义 SKU（可选）<input aria-label="自定义 SKU 名称" placeholder="例如：V2-Black" maxLength={80} value={sku} onChange={e => setSku(e.target.value)}/></label><button className="button primary" disabled={busy || !reviewServerReady}>添加</button><button className="button" type="button" onClick={() => setAdd(false)}>取消</button><p>添加后在后台获取商品主图；评论采集仍需单独启动。</p></form>}
    {last && <section className={`run-panel ${last.status === 'paused' ? 'paused-run' : ''}`}><div className="run-info"><strong>{last.asin} · {({ running: '正在采集', paused: '需要处理', completed: '本轮全部留存', partial: '部分留存', failed: '本轮失败', cancelled: '已取消' })[last.status]}</strong><p>{last.message}</p></div><div className="run-actions">{run?.status === 'paused' && <><button className="button small-button" disabled={busy} onClick={() => action('/api/reviews/browser/open', { asin: run.asin })}>打开评论浏览器</button><button className="button primary small-button" disabled={busy} onClick={() => action('/api/reviews/runs/resume')}>登录 / 验证后继续</button></>}{run && <button className="text-button" disabled={busy} onClick={() => action('/api/reviews/runs/cancel')}>取消本轮</button>}</div></section>}
    <ReviewOverviewTable targets={data?.targets || []} rows={overviewRows} choose={next => selectTarget(next, true)}/>
    <p className="review-scope">固定选择 All reviewers · All stars · Text, image, video · Most recent，翻页至可访问末页。VP / Vine 依据页面标签；“直评”表示未显示 VP。疑似点星 = ratings − 文字评论，只记录总数和净变化，不生成虚构的个人评论。发现日期使用北京时间。</p>
    <section className="review-details"><div className="review-section-heading"><div><h2>每个商品的明细</h2><p>点击商品展开每日记录、星级分布和逐条评论；截图保留在对应记录中。</p></div></div>{(data?.targets || []).map(item => {
      const row = overviewRows.find(value => value.target.asin === item.asin); const open = expandedAsin === item.asin;
      return <article className={`review-target-detail${open ? ' expanded' : ''}`} id={`review-detail-${item.asin}`} key={item.asin}><button className="review-detail-heading" aria-expanded={open} onClick={() => open ? setExpandedAsin(null) : selectTarget(item.asin)}><span className="review-target-image">{item.image ? <img src={item.image} alt="" loading="lazy"/> : '待获取'}</span><span className="review-target-names"><strong>{item.sku || item.asin}</strong><small>{item.sku ? `${item.asin} · ` : ''}{marketLabel(item.market)}{item.active ? '' : ' · 已暂停'}</small><em>{item.title || '商品名称待获取'}</em></span><span className="review-detail-brief">{row?.snapshot?.average == null ? '—' : `${row.snapshot.average.toFixed(1)} ★`}<small>{count(row?.snapshot?.ratingsTotal)} ratings · {count(row?.snapshot?.writtenTotal)} 条文字评论</small></span><span className="review-detail-chevron" aria-hidden="true">{open ? '⌃' : '⌄'}</span></button>{open && (asin === item.asin && selectedData ? detailBody : <div className="empty-message">正在读取 {item.asin} 的明细…</div>)}</article>;
    })}</section>
    <footer>评论登录资料与未登录价格采集浏览器分开保存。公开页面可能限制评论数量或合并变体；数量不符、截图缺失或访问受限时标为部分留存。负数表示前台数量下调，不能断定某条评论被删除。</footer>
  </div>;
}
