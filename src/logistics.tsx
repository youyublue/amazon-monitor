import { lazy, Suspense, useEffect, useState } from 'react';
import { logisticsSyncTime, type LogisticsBook, type LogisticsSnapshot, type LogisticsSyncStatus } from '../shared/logistics/types';
import { marketConfig, markets } from '../shared/markets';
import type { Permissions } from '../shared/roles';
import type { Market } from '../shared/types';

const LogisticsDashboard = lazy(() => import('./logistics/DashboardContent.jsx').then(({ LogisticsDashboard }) => ({ default: LogisticsDashboard })));

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const result = await response.json().catch(() => null);
  if (response.status === 401 && result?.login) location.href = '/login';
  if (!response.ok || !result) throw new Error(result?.error || '请求物流台账失败，请重试。');
  return result;
}
const getBook = (market: Market, options?: RequestInit) => request<LogisticsSnapshot>(`/api/logistics/book?market=${market}`, options);
const formatSyncTime = (value: string) => new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(value));

function saveBook(market: Market, revision: number, book: LogisticsBook) {
  return getBook(market, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, book }) });
}

export function LogisticsPanel({ permissions }: { permissions?: Permissions }) {
  const [market, setMarket] = useState<Market>('US');
  return <div className="content">
    <div className="page-heading"><div><h1>物流</h1><p>FBA 机型库存与在途货件</p></div></div>
    <nav className="market-tabs" aria-label="物流站点">{markets.map(code => <button key={code} type="button"
      className={code === market ? 'selected' : ''} aria-current={code === market ? 'page' : undefined} onClick={() => setMarket(code)}>{marketConfig[code].label}</button>)}</nav>
    <MarketLogistics key={market} market={market} permissions={permissions}/>
  </div>;
}

function MarketLogistics({ market, permissions }: { market: Market; permissions?: Permissions }) {
  const syncPath = `/api/logistics/sync?market=${market}`;
  const [data, setData] = useState<LogisticsSnapshot | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [sync, setSync] = useState<LogisticsSyncStatus | null>(null);
  const [syncError, setSyncError] = useState('');
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const check = () => request<LogisticsSyncStatus>(syncPath, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setSync(result);
    }).catch(() => {});
    void check();
    const timer = setInterval(check, sync?.busy ? 1500 : 30000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [syncPath, sync?.busy, reload]);

  async function refreshLingxing() {
    setStarting(true);
    setSyncError('');
    try { setSync(await request<LogisticsSyncStatus>(syncPath, { method: 'POST' })); }
    catch (cause) { setSyncError((cause as Error).message); }
    finally { setStarting(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    getBook(market, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [market, reload]);

  const updateAvailable = Boolean(data && !sync?.busy && sync?.lastSuccess && sync.lastAttempt &&
    sync.lastSuccess >= sync.lastAttempt && sync.lastAttempt > (data.updatedAt ?? ''));
  return <section aria-label={`${marketConfig[market].label}物流`}>
    <div className="page-heading">
      <div>{sync && <p className="muted small" role="status">{sync.configured ? `领星每日 ${logisticsSyncTime} 同步 · 北京时间` : '领星接口待配置'}
        {sync.authorized === false && ' · 领星暂无本站授权店铺'}
        {sync.busy && ' · 同步中'}{sync.lastSuccess && ` · 本站上次成功 ${formatSyncTime(sync.lastSuccess)}`}
        {updateAvailable && ' · 已同步新数据，重新加载台账可查看'}
      </p>}</div>
      <div className="heading-actions">
        {data && <button className="button" type="button" title="读取星图服务器上已保存的台账" onClick={() => setReload(n => n + 1)}>重新加载台账</button>}
        {permissions?.logisticsSync && sync?.configured && <button className="button primary" type="button" disabled={starting || sync.busy} onClick={() => void refreshLingxing()}>{starting || sync.busy ? '正在同步领星…' : '立即同步领星'}</button>}
      </div>
    </div>
    {(syncError || sync?.error) && <p className="error small" role="alert">领星同步失败 · {syncError || sync?.error}</p>}
    {error ? <div className="alert" role="alert">{error}
      <button className="text-button" type="button" onClick={() => setReload(n => n + 1)}>重试</button>
    </div> : !data ? <p className="empty-message">正在读取物流台账…</p>
      : <Suspense fallback={<p className="empty-message">正在加载物流看板…</p>}>
          <LogisticsDashboard market={market} initial={data} canEdit={Boolean(permissions?.logisticsEdit)}
            canExport={Boolean(permissions?.logisticsExport)} persist={(revision, book) => saveBook(market, revision, book)}/>
        </Suspense>}
  </section>;
}
