import { useEffect, useState } from 'react';
import type { BriefOffer, BriefPost, MorningBrief } from '../shared/offsite-brief';
import { offsiteActivity } from '../shared/offsite-activity';
import { PostHeat, Validity } from './offsite-activity';
import { request, timestamp } from './offsite-api';
import { fetchCached, getCached } from './api-cache';

const kinds = { published:'新发布', updated:'报价更新', discovered:'发布时间待确认', older:'历史补录' };

function OfferTable({ offers, onPost }: { offers: BriefOffer[]; onPost: (post: BriefPost) => void }) {
  return <div className="offsite-scroll"><table className="offsite-table brief-table">
    <thead><tr><th>品牌 / 商品</th><th>帖子推广价（USD）</th><th>推广平台 / 原帖</th><th>帖子热度</th></tr></thead>
    <tbody>{offers.map(offer => {
      const post = offer.posts[offer.posts.length-1];
      const posts = [...new Map(offer.posts.map(p => [p.entryId,p])).values()];
      const platforms = [...new Set(offer.posts.map(p=>p.platform))].join('、');
      return <tr key={offer.posts[0].eventId}><td>
        <small>{offer.brand} · {kinds[offer.kind]}</small>
        <strong>{offer.product}</strong>{post.asin && <small>{post.asin}</small>}
        <small>{offer.kind === 'published' || offer.kind === 'older' ? '发布 ' + timestamp(post.publishedAt!) : (offer.kind === 'updated' ? '采到改价 ' : '首次发现 ') + timestamp(post.observedAt)}</small>
      </td><td><b>{offer.price || '待核实'}</b>{offer.conditions && <small>{offer.conditions}</small>}
        {posts.map(p=><div className="brief-platform-activity" key={p.entryId}>
          {posts.length > 1 && <small>{p.platform}</small>}<Validity activity={p.activity ?? offsiteActivity(p.platform,p.evidence)}/>
        </div>)}
        {offer.windowLow !== null && post.amount !== null && offer.windowLow < post.amount && <small>本期同款最低 ${offer.windowLow.toFixed(2)}</small>}
        {offer.previous !== null && post.amount !== null && <small>上次可比价 ${offer.previous.toFixed(2)}{offer.previous > post.amount && <em> · 降 ${(offer.previous-post.amount).toFixed(2)}</em>}</small>}
      </td><td><details><summary>{platforms} · {offer.posts.length} 条记录</summary>
        {offer.posts.map(p=><div className="brief-post" key={p.eventId}><a href={p.url} target="_blank" rel="noreferrer">{p.title} ↗</a>
          <small>{p.platform} · {p.publishedAt ? '发布 '+timestamp(p.publishedAt) : '发布时间待确认'} · 首次发现 {timestamp(p.firstSeen)}</small>
          {offer.posts.length > 1 && <button type="button" className="offsite-inline brief-record-link" onClick={()=>onPost(p)}>查看此条推广记录</button>}
          <p>{p.evidence}</p>{p.engagement?.length > 1 && <PostHeat activity={p.activity ?? offsiteActivity(p.platform,p.evidence)} samples={p.engagement ?? []} detailed/>}</div>)}
      </details>{offer.posts.length === 1 && <button type="button" className="offsite-inline brief-record-link" onClick={()=>onPost(post)}>查看推广记录</button>}</td>
      <td>{posts.map(p=><div className="brief-platform-activity" key={p.entryId}>
        {posts.length > 1 && <small>{p.platform}</small>}<PostHeat activity={p.activity ?? offsiteActivity(p.platform,p.evidence)} samples={p.engagement ?? []}/>
      </div>)}</td></tr>;
    })}</tbody></table></div>;
}

export function MorningReport({ onLogs, onRecord }: {
  onLogs: (brandId: number) => void;
  onRecord: (brandId: number, entryId: number) => void;
}) {
  const [range,setRange] = useState('');
  const [revision,setRevision] = useState(0);
  const briefUrl = '/api/offsite/brief'+(range?'?days='+range:'');
  const [loaded,setLoaded] = useState<{range:string;data:MorningBrief}|null>(() => {
    const warm = getCached<MorningBrief>('/api/offsite/brief');
    return warm ? { range: '', data: warm } : null;
  });
  const data = loaded?.range === range ? loaded.data : null;
  const [error,setError] = useState('');
  const [readError,setReadError] = useState('');
  useEffect(()=>{
    const controller = new AbortController();
    const warm = getCached<MorningBrief>(briefUrl);
    setLoaded(warm ? { range, data: warm } : null); setReadError(''); setError('');
    fetchCached<MorningBrief>(briefUrl,{signal:controller.signal,fallbackError:'读取站外推广失败，请重试'}).then(result=>{
      if (!controller.signal.aborted) setLoaded({range,data:result});
    }).catch(e=>{if (!controller.signal.aborted && (e as Error).name !== 'AbortError') setError((e as Error).message);});
    return ()=>controller.abort();
  },[revision,range,briefUrl]);
  useEffect(()=>{
    if (!data || range) return;
    const snapshot = data;
    let sent = false;
    const controller = new AbortController();
    function remember() {
      if (document.visibilityState !== 'visible' || sent) return;
      sent = true;
      request('/api/offsite/brief/read',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({cursor:snapshot.cursor,until:snapshot.until})}).catch(()=>{
        if (!controller.signal.aborted) setReadError('阅读位置保存失败，下次打开可能再次看到这些帖子。');
      });
    }
    remember();
    document.addEventListener('visibilitychange',remember);
    return ()=>{controller.abort(); document.removeEventListener('visibilitychange',remember);};
  },[data,range]);
  useEffect(()=>{
    if (!data) return;
    const fetched = Date.parse(data.until);
    function refreshOnReturn() {
      if (document.visibilityState === 'visible' && Date.now()-fetched > 5*60_000) setRevision(n=>n+1);
    }
    window.addEventListener('focus',refreshOnReturn);
    document.addEventListener('visibilitychange',refreshOnReturn);
    return ()=>{
      window.removeEventListener('focus',refreshOnReturn);
      document.removeEventListener('visibilitychange',refreshOnReturn);
    };
  },[data]);
  const current = data?.offers.filter(o=>o.kind==='published'||o.kind==='updated') || [];
  const priced = current.filter(o=>o.price);
  const unpriced = current.filter(o=>!o.price);
  const late = data?.offers.filter(o=>o.kind==='older'||o.kind==='discovered') || [];
  const coverage = data?.coverage || [];
  const slickdealsIssues = coverage.filter(item=>item.slickdealsIssue);
  function openRecord(post: BriefPost) {
    const brand = coverage.find(item => item.brand === post.brand);
    if (brand) onRecord(brand.brandId, post.entryId);
  }
  const incomplete = coverage.filter(c=>c.status!=='completed' || !c.at || (data && Date.parse(data.until)-Date.parse(c.at)>8*3600000));
  return <div className="morning-report"><div className="brief-heading"><div><h2>美国推广晨报</h2>
    {data && <small>{timestamp(data.since)} 至 {timestamp(data.until)} · 北京时间</small>}</div>
    <label>查看范围 <select aria-label="晨报范围" value={range} onChange={e=>setRange(e.target.value)}>
      <option value="">自上次查看</option><option value="1">近 24 小时</option><option value="7">近 7 天</option><option value="30">近 30 天</option>
    </select></label>
    <button type="button" className="button small-button" disabled={!data} onClick={()=>setRevision(n=>n+1)}>刷新晨报</button>
  </div>
    {readError && <p role="status" className="brief-note">{readError}</p>}
    {error && <p role="alert">{error} <button className="text-button" onClick={()=>setRevision(n=>n+1)}>重试</button></p>}
    {!data && !error && <p className="empty-message">正在读取晨报…</p>}
    {data && <>
      {slickdealsIssues.length>0 && <div className="offsite-source-alert">
        <strong>Slickdeals 采集有缺口</strong>
        <p>各品牌共用一个采集窗口。点击品牌可查看最近的采集日志。</p>
        <div className="offsite-source-actions">{slickdealsIssues.map(c=><button key={c.brandId} type="button" className="offsite-inline" aria-label={`${c.brand} 采集日志`} onClick={()=>onLogs(c.brandId)}>
          {c.brand}
        </button>)}</div>
      </div>}
      <details className="brief-coverage"><summary>{coverage.length} 个监控品牌 · {incomplete.length ? incomplete.length+' 个品牌的采集有缺口' : '最近采集均已完成'}</summary>
      {coverage.map(c=><div key={c.brand}><b>{c.brand}</b> · {c.at ? timestamp(c.at) : '尚未完成采集'} {c.at && Date.parse(data.until)-Date.parse(c.at)>8*3600000 ? ' · 超过 8 小时未更新' : ''} {c.failed.length ? ' · 失败来源 '+c.failed.join('、') : c.status==='interrupted'?' · 中断':''}
        <button className="text-button" onClick={()=>onLogs(c.brandId)}>采集日志</button></div>)}</details>
      {priced.length ? <OfferTable offers={priced} onPost={openRecord}/> : <p className="empty-message">{unpriced.length ? '本期发现了推广帖，原帖价格待确认。' : '这段时间已采到的美国帖子中，暂无新发布或报价更新。'}</p>}
      {unpriced.length>0 && <details className="brief-late"><summary>本期价格待确认（{unpriced.length}）</summary><OfferTable offers={unpriced} onPost={openRecord}/></details>}
      {late.length>0 && <details className="brief-late"><summary>补发现的旧帖和发布时间待确认的推广（{late.length}）</summary><OfferTable offers={late} onPost={openRecord}/></details>}
      {data.unassigned>0 && <p className="brief-note">另有 {data.unassigned} 条原帖的购买地区待确认，可在「推广记录」查看。</p>}
    </>}
  </div>;
}
