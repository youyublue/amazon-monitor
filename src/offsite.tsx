import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { offsiteQueries, slickdealsUrl, slickdealsWindowHeld, type OffsiteView } from '../shared/offsite';
import { request, timestamp } from './offsite-api';
import { offsiteActivity } from '../shared/offsite-activity';
import { PostHeat, Validity } from './offsite-activity';
import { MorningReport } from './offsite-brief';
import type { Permissions } from '../shared/roles';
import { fetchCached, getCached, invalidateCache, prefetchCached } from './api-cache';
import './offsite.css';

type Entry = OffsiteView['entries'][number];
type Section = 'brief' | 'entries' | 'queries' | 'runs';
const sections: { key: Section; label: string }[] = [
  { key: 'brief', label: '美国晨报' }, { key: 'entries', label: '推广记录' }, { key: 'queries', label: '搜索词' }, { key: 'runs', label: '采集日志' },
];
const runLabels: Record<string, string> = {
  running: '采集中', completed: '已完成', partial: '部分来源失败', failed: '采集失败', interrupted: '已中断',
};
function save<T>(path: string, method: string, body: unknown) {
  return request<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

function Price({ entry }: { entry: Entry }) {
  const price = entry.priceText || (entry.amount == null ? null : String(entry.amount));
  return price ? <><strong>{price}</strong><small>{entry.currency || '币种未注明'}</small></>
    : <span className="offsite-unknown">未注明</span>;
}

function RunHistory({ runs }: { runs: OffsiteView['runs'] }) {
  if (!runs.length) return <p className="empty-message">这个品牌还没有采集日志。</p>;
  return <div className="offsite-history">{runs.map(run => <details key={run.id}>
    <summary>
      <span>{timestamp(run.startedAt)}</span>
      <span className={run.status === 'partial' || run.status === 'failed' ? 'warning-text' : ''}>{runLabels[run.status] || run.status}</span>
      {run.source && <span>仅重试 Slickdeals</span>}
      <span className="offsite-run-total">新增 {run.details.reduce((n, source) => n + source.added, 0)} 条</span>
    </summary>
    {run.details.length ? <ul>{run.details.map(source => <li key={source.source}>
      <b>{source.source}</b><span>{source.error ? <span className="warning-text">{
        source.error === slickdealsWindowHeld ? '共用窗口等待人工处理，本轮未访问 Slickdeals' : source.error
      }</span> : `发现 ${source.found} 条，新增 ${source.added} 条`}</span>
    </li>)}</ul> : <p className="muted small">暂时没有来源明细。</p>}
  </details>)}</div>;
}

function PostForm({ brandId, onSaved }: { brandId: number; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  return <div className="offsite-manual">
    <button type="button" className="text-button" aria-expanded={open} onClick={() => { setMessage(''); setOpen(!open); }}>补录原帖</button>
    {open && <form onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      const form = e.currentTarget;
      setBusy(true); setMessage('');
      try {
        const result = await save<{added:boolean}>('/api/offsite/entries','POST',{ ...Object.fromEntries(new FormData(form)), brandId });
        setMessage(result.added ? '原帖已保存' : '已更新已有原帖'); setOpen(false); onSaved();
      } catch (error) { setMessage((error as Error).message); }
      finally { setBusy(false); }
    }}>
      <label>公开原帖链接<input name="url" type="url" required maxLength={4096} placeholder="https://…"/></label>
      <label>帖子标题<input name="title" required maxLength={300}/></label>
      <label>原帖发布日期<input name="publishedAt" type="date"/></label>
      <label>推广价与币种<input name="priceText" placeholder="例如 USD 59.99" maxLength={80}/></label>
      <label>折扣码<input name="code" maxLength={60}/></label>
      <label>原文摘录<input name="evidence" maxLength={1200}/></label>
      <button className="button" disabled={busy}>保存原帖</button>
    </form>}
    {message && <span role="status">{message}</span>}
  </div>;
}

function facebookReference(entry: Entry) {
  if (entry.platform !== 'Telegram') return;
  return entry.evidence.match(/https:\/\/(?:www\.)?facebook\.com\/(?:permalink\.php\?[^\s]+|[0-9]+\/posts\/[0-9]+)/i)?.[0];
}

function recordDateTime(date: string) {
  // Place day-only posts on their displayed calendar day alongside Beijing timestamps.
  return Date.parse(date.length === 10 ? date + 'T00:00:00+08:00' : date);
}

function EntryList({ entries, brand, entryId, clearEntry }: {
  entries: Entry[]; brand: string; entryId: number | null; clearEntry: () => void;
}) {
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState('');
  const [sortBy, setSortBy] = useState<'published' | 'discovered'>('published');
  const [newestFirst, setNewestFirst] = useState(true);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [limit, setLimit] = useState(50);
  const [expanded, setExpanded] = useState<number | null>(entryId);
  const focusedRecord = useRef<HTMLDivElement>(null);
  useEffect(() => { if (entryId !== null) focusedRecord.current?.focus(); }, [entryId]);
  const platforms = useMemo(() => [...new Set(entries.map(entry => entry.platform))].sort(), [entries]);
  const filtered = useMemo(() => {
    if (entryId !== null) return entries.filter(entry => entry.id === entryId);
    const query = deferredSearch.trim().toLowerCase();
    const matches = entries.filter(entry => (!status || entry.activity.status === status) && (!platform || entry.platform === platform) && (!query ||
      [entry.title, entry.platform, entry.code, entry.asin, entry.evidence, entry.priceText].some(field => field?.toLowerCase().includes(query))));
    return matches.sort((a, b) => {
      const left = recordDateTime((sortBy === 'published' && a.publishedAt) || a.firstSeen);
      const right = recordDateTime((sortBy === 'published' && b.publishedAt) || b.firstSeen);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number(Number.isFinite(right)) - Number(Number.isFinite(left));
      return newestFirst ? right - left : left - right;
    });
  }, [entries, entryId, platform, status, deferredSearch, sortBy, newestFirst]);
  const sortLabel = sortBy === 'published' ? '记录日期' : '首次发现时间';
  return <>
    {entryId !== null ? <div className="offsite-filters offsite-record-focus" ref={focusedRecord} tabIndex={-1}>
      <span>{filtered.length ? '已定位到晨报中的记录' : '找不到这条晨报记录'}</span>
      <button type="button" className="offsite-inline" onClick={clearEntry}>查看全部记录</button>
    </div> : <div className="offsite-filters">
      <label>平台<select value={platform} onChange={e => { setPlatform(e.target.value); setLimit(50); }}>
        <option value="">全部平台</option>{platforms.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <input type="search" aria-label="搜索推广记录" placeholder="搜索标题、折扣码或 ASIN" value={search} onChange={e => { setSearch(e.target.value); setLimit(50); }}/>
      {platform === 'Slickdeals' && <a className="offsite-inline" href={slickdealsUrl(brand)} target="_blank" rel="noreferrer">查看站内最新 ↗</a>}
      <label>优惠状态<select value={status} onChange={e => { setStatus(e.target.value); setLimit(50); }}>
        <option value="">全部状态</option><option value="expired">已过期</option>
        <option value="scheduled">截止日未过</option><option value="unknown">有效期未知</option>
      </select></label>
      <label>排序依据<select value={sortBy} onChange={e => {
        setSortBy(e.target.value === 'discovered' ? 'discovered' : 'published'); setNewestFirst(true); setLimit(50);
      }}><option value="published">发布时间优先</option><option value="discovered">首次发现时间</option></select></label>
      <span className="offsite-count">{filtered.length} 条记录</span>
    </div>}
    {entryId !== null && !filtered.length ? null : !entries.length ? <p className="empty-message">尚未发现这个品牌的公开推广。</p>
      : !filtered.length ? <p className="empty-message">当前筛选没有匹配记录。 <button type="button" className="text-button" onClick={() => { setSearch(''); setPlatform(''); setStatus(''); }}>清除筛选</button></p>
      : <div className="offsite-scroll"><table className="offsite-table">
        <thead><tr><th scope="col">推广平台</th><th scope="col" aria-sort={entryId !== null ? undefined : newestFirst ? 'descending' : 'ascending'}>
          {entryId !== null ? '记录日期' : <button type="button" className="offsite-sort" title={newestFirst ? '切换为最早优先' : '切换为最新优先'} onClick={() => { setNewestFirst(!newestFirst); setLimit(50); }}>
            {sortLabel} <span aria-hidden="true">{newestFirst ? '↓' : '↑'}</span>
          </button>}
        </th><th scope="col">推广价</th><th scope="col">帖子与优惠</th><th scope="col">帖子热度</th></tr></thead>
        <tbody>{filtered.slice(0, limit).map(entry => <Fragment key={entry.id}>
          <tr>
            <td data-label="平台"><span className="offsite-platform">{entry.platform}</span></td>
            <td data-label={sortLabel}>
              {sortBy === 'published' && entry.publishedAt
                ? <time dateTime={entry.publishedAt}>{timestamp(entry.publishedAt)}</time>
                : <time dateTime={entry.firstSeen}>{timestamp(entry.firstSeen)}</time>}
              <small className="offsite-entry-date">
                {!entry.publishedAt ? (sortBy === 'published' ? '首次发现 · 发布时间未注明' : '发布时间未注明')
                  : sortBy === 'discovered' ? <>发布 {timestamp(entry.publishedAt)}</>
                  : <>首次发现 {timestamp(entry.firstSeen)}</>}
              </small>
            </td>
            <td data-label="推广价" className="offsite-price"><Price entry={entry}/><Validity activity={entry.activity}/></td>
            <td className="offsite-post">
              <a className="offsite-post-link" href={entry.url} target="_blank" rel="noreferrer">{entry.title}<span aria-hidden="true"> ↗</span></a>
              <div className="offsite-meta">
                {facebookReference(entry) && <a className="offsite-inline" href={facebookReference(entry)} target="_blank" rel="noreferrer">引用的 Facebook 帖 ↗</a>}
                {entry.code && <span>折扣码 <code>{entry.code}</code></span>}
                {entry.related > 0 && entry.code && <button type="button" className="offsite-inline" title="按折扣码查看各平台记录" onClick={() => { clearEntry(); setSearch(entry.code!); setPlatform(''); setStatus(''); setLimit(50); }}>另有 {entry.related} 条跨平台记录</button>}
                <button type="button" className="offsite-inline" aria-expanded={expanded === entry.id} aria-controls={`offsite-evidence-${entry.id}`} onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}>{expanded === entry.id ? '收起原文' : '查看原文摘录'}</button>
              </div>
            </td>
            <td><PostHeat activity={entry.activity} samples={entry.engagement}/></td>
          </tr>
          {expanded === entry.id && <tr className="offsite-evidence" id={`offsite-evidence-${entry.id}`}><td colSpan={5}>
            <blockquote>{entry.evidence || '来源未提供原文摘录。'}</blockquote>
            {entry.engagement.length > 1 && <PostHeat activity={entry.activity} samples={entry.engagement} detailed/>}
            <div className="offsite-facts">
              {entry.asin && <span>ASIN <b>{entry.asin}</b></span>}
              <span>首次发现 <b>{timestamp(entry.firstSeen)}</b></span><span>最近发现 <b>{timestamp(entry.lastSeen)}</b></span>
              {entry.discovery && <span>发现渠道 <b>{entry.discovery}</b></span>}
            </div>
          </td></tr>}
        </Fragment>)}</tbody>
      </table></div>}
    {filtered.length > limit && <button type="button" className="button offsite-more" onClick={() => setLimit(limit + 50)}>再显示 {Math.min(50, filtered.length - limit)} 条</button>}
  </>;
}

export function OffsitePanel({ permissions }: { permissions?: Permissions }) {
  const [brandId, setBrandId] = useState<number | null>(null);
  const offsiteUrl = `/api/offsite${brandId == null ? '' : `?brandId=${brandId}`}`;
  const hydrateOffsite = (result: OffsiteView): OffsiteView => ({
    ...result,
    entries: result.entries.map(entry => ({
      ...entry, activity: entry.activity ?? offsiteActivity(entry.platform, entry.evidence), engagement: entry.engagement ?? [],
    })),
  });
  const [view, setView] = useState<OffsiteView | null>(() => { const hit = getCached<OffsiteView>(offsiteUrl); return hit ? hydrateOffsite(hit) : null; });
  const [entryId, setEntryId] = useState<number | null>(null);
  const [section, setSection] = useState<Section>('brief');
  const [revision, setRevision] = useState(0);
  const [requestError, setRequestError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const showBrand = section !== 'brief';
  useEffect(() => {
    if (!showBrand) return;
    const warm = getCached<OffsiteView>(offsiteUrl);
    if (warm) setView(hydrateOffsite(warm));
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let wasBusy = false;
    const load = async (ignoreHidden = false) => {
      if (!ignoreHidden && document.hidden) {
        timer = setTimeout(() => void load(), 60000);
        return;
      }
      try {
        const result = await fetchCached<OffsiteView>(offsiteUrl, { signal: controller.signal, fallbackError: '读取站外推广失败，请重试' });
        if (controller.signal.aborted) return;
        setView(hydrateOffsite(result)); setRequestError(''); wasBusy = result.busy;
      } catch (error) {
        if (controller.signal.aborted || (error as Error).name === 'AbortError') return;
        setRequestError((error as Error).message);
      }
      timer = setTimeout(() => void load(), wasBusy ? 2500 : 60000);
    };
    const onVisible = () => { if (!document.hidden) { clearTimeout(timer); void load(true); } };
    document.addEventListener('visibilitychange', onVisible);
    void load(true);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [offsiteUrl, revision, showBrand]);

  const brand = view?.brands.find(item => item.id === (brandId ?? view.brandId));
  const ready = view && (brandId === null || view.brandId === brandId);
  const last = ready && view.runs[0];
  async function act(work: () => Promise<unknown>) {
    setSaving(true); setActionError('');
    try { await work(); invalidateCache('/api/offsite'); setRevision(n => n + 1); }
    catch (error) { setActionError((error as Error).message); }
    finally { setSaving(false); }
  }
  async function addBrand() {
    const result = await save<{ id: number }>('/api/offsite/brands', 'POST', { name: name.trim() });
    setEntryId(null); setBrandId(result.id); setAdding(false); setName(''); setSection('entries');
  }
  return <div className="content offsite">
    <div className="page-heading">
      <div><h1>站外推广</h1>{section !== 'brief' && last && <p className="offsite-last">最近采集 {timestamp(last.startedAt)} · {runLabels[last.status] || last.status}</p>}</div>
      <div className="heading-actions">
        {permissions?.add && <button className="button" type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>添加品牌</button>}
        {section !== 'brief' && permissions?.collect && <button className="button primary" type="button" disabled={!brand?.active || !ready || view.busy || saving}
          onClick={() => act(() => save('/api/offsite/scan', 'POST', { brandId: brand!.id }))}>{view?.busy ? '采集中…' : '立即采集'}</button>}
      </div>
    </div>
    {((showBrand && requestError) || actionError) && <div role="alert" className="alert">{actionError || requestError}<button aria-label="重试" onClick={() => { setActionError(''); setRevision(n => n + 1); }}>重试</button></div>}
    {adding && permissions?.add && <form className="offsite-add" onSubmit={event => { event.preventDefault(); if (!saving && name.trim()) void act(addBrand); }}>
      <label>品牌名称 <input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)}/></label>
      <button className="button primary small-button" type="submit" disabled={saving || !name.trim()}>保存品牌</button>
      <button className="text-button" type="button" disabled={saving} onClick={() => setAdding(false)}>取消</button>
    </form>}
    <section className="offsite-results">
      <div className="offsite-tabs" role="group" aria-label="站外推广视图">{sections.map(item => <button type="button" key={item.key} aria-pressed={section === item.key} onMouseEnter={() => prefetchCached(item.key === 'brief' ? '/api/offsite/brief' : offsiteUrl)} onFocus={() => prefetchCached(item.key === 'brief' ? '/api/offsite/brief' : offsiteUrl)} onClick={() => setSection(item.key)}>{item.label}</button>)}</div>
      {section === 'brief' && <MorningReport onLogs={id => {
        setEntryId(null); setBrandId(id); setSection('runs');
      }} onRecord={(id, recordId) => {
        setBrandId(id); setEntryId(recordId); setSection('entries');
      }} />}
    {section !== 'brief' && view && <div className="offsite-brand">
      <label>监控品牌 <select disabled={saving} value={brand?.id ?? ''} onChange={e => { setEntryId(null); setBrandId(Number(e.target.value)); setActionError(''); }}>
        {view.brands.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {brand && <><span className={`offsite-state${brand.active ? ' active' : ''}`}>{brand.active ? '每 6 小时采集' : '已暂停'}</span>
        {permissions?.edit && <button className="text-button" type="button" disabled={!ready || saving || view.busy} onClick={() => act(() => save(`/api/offsite/brands/${brand.id}`, 'PATCH', { active: !brand.active }))}>{brand.active ? '暂停监控' : '恢复监控'}</button>}</>}
    </div>}
    {showBrand && !ready && !requestError && <div className="loading-bar" role="progressbar" aria-label="正在读取站外推广"><i/></div>}
    {ready && brand && <>
      {section === 'entries' && <>
        {permissions?.add && <PostForm key={'post' + brand.id} brandId={brand.id} onSaved={() => { invalidateCache('/api/offsite'); setRevision(n => n + 1); }}/>}
        <EntryList key={brand.id} entries={view.entries} brand={brand.name} entryId={entryId} clearEntry={() => setEntryId(null)}/>
      </>}
      {section === 'queries' && <div className="offsite-queries"><p className="muted small">点击搜索词，在 Google 查看公开结果。</p>
        <ul>{offsiteQueries(brand.name).map(item => <li key={item.query}><a href={`https://www.google.com/search?q=${encodeURIComponent(item.query)}`} target="_blank" rel="noreferrer"><b>{item.label}</b><span>{item.query}</span><i aria-hidden="true">↗</i></a></li>)}</ul>
      </div>}
      {section === 'runs' && <>
        {view.slickdealsIssue && <SlickdealsIssue key={brand.id} issue={view.slickdealsIssue} canCollect={Boolean(permissions?.collect && brand.active)}
          busy={view.busy || saving} onInspect={async () => { await save('/api/offsite/slickdeals/inspect','POST',{brandId:brand.id}); }}
          onRetry={() => act(() => save('/api/offsite/scan','POST',{brandId:brand.id,slickdealsOnly:true}))}/>}
        <RunHistory runs={view.runs}/>
      </>}
    </>}
    </section>
  </div>;
}

function SlickdealsIssue({ issue, canCollect, busy, onInspect, onRetry }: {
  issue: NonNullable<OffsiteView['slickdealsIssue']>; canCollect: boolean; busy: boolean;
  onInspect: () => Promise<void>; onRetry: () => Promise<void>;
}) {
  const [opening,setOpening] = useState(false);
  const [opened,setOpened] = useState(false);
  const [error,setError] = useState('');
  const windowHeld = issue.error === slickdealsWindowHeld;
  return <div className="offsite-source-alert">
    <strong>Slickdeals 采集未完成</strong>
    <p>{windowHeld ? '上次采集时，共用窗口在等待人工处理，该品牌没有访问 Slickdeals。' : issue.error}</p>
    {canCollect && <>
      <p>在运行监控的 Mac 上检查 ego-lite 的 Slickdeals 采集窗口。页面要求验证时，请手动完成后再重试。</p>
      <div className="offsite-source-actions">
        <button type="button" className="button small-button" disabled={busy || opening} onClick={async ()=>{
          setOpening(true); setError('');
          try { await onInspect(); setOpened(true); }
          catch (e) { setError((e as Error).message); }
          finally { setOpening(false); }
        }}>{opening ? '正在打开…' : '打开共用采集窗口'}</button>
        <button type="button" className="button small-button" disabled={busy || opening} onClick={()=>{
          setOpened(false); setError(''); void onRetry();
        }}>{busy ? '采集中…' : '仅重试 Slickdeals'}</button>
      </div>
      {opened && <p role="status">采集窗口已交给你。看到搜索结果后，可以点击「仅重试 Slickdeals」。</p>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
