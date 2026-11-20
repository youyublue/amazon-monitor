import { Fragment, useEffect, useMemo, useState } from 'react';
import { offsiteQueries, slickdealsUrl, type OffsiteView } from '../shared/offsite';
import type { Permissions } from '../shared/roles';
import './offsite.css';

type Entry = OffsiteView['entries'][number];
type Section = 'entries' | 'queries' | 'runs';
const sections: { key: Section; label: string }[] = [
  { key: 'entries', label: '推广记录' }, { key: 'queries', label: '搜索词' }, { key: 'runs', label: '采集日志' },
];
const runLabels: Record<string, string> = {
  running: '采集中', completed: '已完成', partial: '部分来源失败', failed: '采集失败', interrupted: '已中断',
};
const localTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

function timestamp(raw: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? localTime.format(date) : raw;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => null);
  if (response.status === 401 && result?.login) location.href = '/login';
  if (!response.ok || result === null) throw new Error(result?.error || '读取站外推广失败，请重试');
  return result;
}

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
      <span className="offsite-run-total">新增 {run.details.reduce((n, source) => n + source.added, 0)} 条</span>
    </summary>
    {run.details.length ? <ul>{run.details.map(source => <li key={source.source}>
      <b>{source.source}</b><span>{source.error ? <span className="warning-text">{source.error}</span> : `发现 ${source.found} 条，新增 ${source.added} 条`}</span>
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

function publicationTime(entry: Entry) {
  const date = entry.publishedAt;
  if (!date) return NaN;
  // Place day-only posts on their displayed calendar day alongside Beijing timestamps.
  return Date.parse(date.length === 10 ? date + 'T00:00:00+08:00' : date);
}

function EntryList({ entries, brand }: { entries: Entry[]; brand: string }) {
  const [platform, setPlatform] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(50);
  const [expanded, setExpanded] = useState<number | null>(null);
  const platforms = useMemo(() => [...new Set(entries.map(entry => entry.platform))].sort(), [entries]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matches = entries.filter(entry => (!platform || entry.platform === platform) && (!query ||
      [entry.title, entry.platform, entry.code, entry.asin, entry.evidence, entry.priceText].some(field => field?.toLowerCase().includes(query))));
    return matches.sort((a, b) => {
      const left = publicationTime(a), right = publicationTime(b);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number(Number.isFinite(right)) - Number(Number.isFinite(left));
      return newestFirst ? right - left : left - right;
    });
  }, [entries, platform, search, newestFirst]);
  return <>
    <div className="offsite-filters">
      <label>平台<select value={platform} onChange={e => { setPlatform(e.target.value); setLimit(50); }}>
        <option value="">全部平台</option>{platforms.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <input type="search" aria-label="搜索推广记录" placeholder="搜索标题、折扣码或 ASIN" value={search} onChange={e => { setSearch(e.target.value); setLimit(50); }}/>
      {platform === 'Slickdeals' && <a className="offsite-inline" href={slickdealsUrl(brand)} target="_blank" rel="noreferrer">查看站内最新 ↗</a>}
      <span className="offsite-count">{filtered.length} 条记录</span>
    </div>
    {!entries.length ? <p className="empty-message">尚未发现这个品牌的公开推广。</p>
      : !filtered.length ? <p className="empty-message">当前筛选没有匹配记录。 <button type="button" className="text-button" onClick={() => { setSearch(''); setPlatform(''); }}>清除筛选</button></p>
      : <div className="offsite-scroll"><table className="offsite-table">
        <thead><tr><th scope="col">推广平台</th><th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'}>
          <button type="button" className="offsite-sort" title={newestFirst ? '切换为最早优先' : '切换为最新优先'} onClick={() => { setNewestFirst(!newestFirst); setLimit(50); }}>
            发布时间 <span aria-hidden="true">{newestFirst ? '↓' : '↑'}</span>
          </button>
        </th><th scope="col">推广价</th><th scope="col">帖子与优惠</th></tr></thead>
        <tbody>{filtered.slice(0, limit).map(entry => <Fragment key={entry.id}>
          <tr>
            <td data-label="平台"><span className="offsite-platform">{entry.platform}</span></td>
            <td data-label="发布时间">{entry.publishedAt ? <time dateTime={entry.publishedAt}>{timestamp(entry.publishedAt)}</time> : <span className="offsite-unknown">未注明</span>}</td>
            <td data-label="推广价" className="offsite-price"><Price entry={entry}/></td>
            <td className="offsite-post">
              <a className="offsite-post-link" href={entry.url} target="_blank" rel="noreferrer">{entry.title}<span aria-hidden="true"> ↗</span></a>
              <div className="offsite-meta">
                {facebookReference(entry) && <a className="offsite-inline" href={facebookReference(entry)} target="_blank" rel="noreferrer">引用的 Facebook 帖 ↗</a>}
                {entry.code && <span>折扣码 <code>{entry.code}</code></span>}
                {entry.related > 0 && entry.code && <button type="button" className="offsite-inline" title="按折扣码查看各平台记录" onClick={() => { setSearch(entry.code!); setPlatform(''); setLimit(50); }}>另有 {entry.related} 条跨平台记录</button>}
                <button type="button" className="offsite-inline" aria-expanded={expanded === entry.id} aria-controls={`offsite-evidence-${entry.id}`} onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}>{expanded === entry.id ? '收起原文' : '查看原文摘录'}</button>
              </div>
            </td>
          </tr>
          {expanded === entry.id && <tr className="offsite-evidence" id={`offsite-evidence-${entry.id}`}><td colSpan={4}>
            <blockquote>{entry.evidence || '来源未提供原文摘录。'}</blockquote>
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
  const [view, setView] = useState<OffsiteView | null>(null);
  const [section, setSection] = useState<Section>('entries');
  const [revision, setRevision] = useState(0);
  const [requestError, setRequestError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let wasBusy = false;
    const load = async () => {
      try {
        const result = await request<OffsiteView>(`/api/offsite${brandId == null ? '' : `?brandId=${brandId}`}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setView(result); setRequestError(''); wasBusy = result.busy;
      } catch (error) {
        if (controller.signal.aborted) return;
        setRequestError((error as Error).message);
      }
      timer = setTimeout(load, wasBusy ? 2500 : 60000);
    };
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [brandId, revision]);

  const brand = view?.brands.find(item => item.id === (brandId ?? view.brandId));
  const ready = view && (brandId === null || view.brandId === brandId);
  const last = ready && view.runs[0];
  async function act(work: () => Promise<unknown>) {
    setSaving(true); setActionError('');
    try { await work(); setRevision(n => n + 1); }
    catch (error) { setActionError((error as Error).message); }
    finally { setSaving(false); }
  }
  async function addBrand() {
    const result = await save<{ id: number }>('/api/offsite/brands', 'POST', { name: name.trim() });
    setBrandId(result.id); setAdding(false); setName(''); setSection('entries');
  }
  return <div className="content offsite">
    <div className="page-heading">
      <div><h1>站外推广</h1>{last && <p className="offsite-last">最近采集 {timestamp(last.startedAt)} · {runLabels[last.status] || last.status}</p>}</div>
      <div className="heading-actions">
        {permissions?.add && <button className="button" type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>添加品牌</button>}
        {permissions?.collect && <button className="button primary" type="button" disabled={!brand?.active || !ready || view.busy || saving}
          onClick={() => act(() => save('/api/offsite/scan', 'POST', { brandId: brand!.id }))}>{view?.busy ? '采集中…' : '立即采集'}</button>}
      </div>
    </div>
    {(requestError || actionError) && <div role="alert" className="alert">{actionError || requestError}<button aria-label="重试" onClick={() => { setActionError(''); setRevision(n => n + 1); }}>重试</button></div>}
    {adding && permissions?.add && <form className="offsite-add" onSubmit={event => { event.preventDefault(); if (!saving && name.trim()) void act(addBrand); }}>
      <label>品牌名称 <input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)}/></label>
      <button className="button primary small-button" type="submit" disabled={saving || !name.trim()}>保存品牌</button>
      <button className="text-button" type="button" disabled={saving} onClick={() => setAdding(false)}>取消</button>
    </form>}
    {view && <div className="offsite-brand">
      <label>监控品牌 <select disabled={saving} value={brand?.id ?? ''} onChange={e => { setBrandId(Number(e.target.value)); setActionError(''); }}>
        {view.brands.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {brand && <><span className={`offsite-state${brand.active ? ' active' : ''}`}>{brand.active ? '每 6 小时采集' : '已暂停'}</span>
        {permissions?.edit && <button className="text-button" type="button" disabled={!ready || saving || view.busy} onClick={() => act(() => save(`/api/offsite/brands/${brand.id}`, 'PATCH', { active: !brand.active }))}>{brand.active ? '暂停监控' : '恢复监控'}</button>}</>}
    </div>}
    {!ready && !requestError && <div className="loading-bar" role="progressbar" aria-label="正在读取站外推广"><i/></div>}
    {ready && brand && <section className="offsite-results">
      <div className="offsite-tabs" role="group" aria-label="站外推广视图">{sections.map(item => <button type="button" key={item.key} aria-pressed={section === item.key} onClick={() => setSection(item.key)}>{item.label}</button>)}</div>
      {section === 'entries' && <>
        {permissions?.add && <PostForm key={'post' + brand.id} brandId={brand.id} onSaved={() => setRevision(n => n + 1)}/>}
        <EntryList key={brand.id} entries={view.entries} brand={brand.name}/>
      </>}
      {section === 'queries' && <div className="offsite-queries"><p className="muted small">点击搜索词，在 Google 查看公开结果。</p>
        <ul>{offsiteQueries(brand.name).map(item => <li key={item.query}><a href={`https://www.google.com/search?q=${encodeURIComponent(item.query)}`} target="_blank" rel="noreferrer"><b>{item.label}</b><span>{item.query}</span><i aria-hidden="true">↗</i></a></li>)}</ul>
      </div>}
      {section === 'runs' && <RunHistory runs={view.runs}/>}
    </section>}
  </div>;
}
