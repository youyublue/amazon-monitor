import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { logisticsSyncTime, type LogisticsBook, type LogisticsSnapshot, type LogisticsSyncStatus } from '../shared/logistics/types';
import { marketConfig, markets } from '../shared/markets';
import type { Permissions } from '../shared/roles';
import type { Market } from '../shared/types';
import { clearApiCache, fetchCached, getCached, prefetchCached, setCached } from './api-cache';
import { formatShanghaiShort } from './format';

type LogisticsDashboardProps = {
  market: Market;
  initial: LogisticsSnapshot;
  canEdit: boolean;
  canExport: boolean;
  persist: (revision: number, book: LogisticsBook) => Promise<LogisticsSnapshot>;
};
let LoadedLogisticsDashboard: ComponentType<LogisticsDashboardProps> | null = null;
let logisticsDashboardPromise: Promise<{ default: ComponentType<LogisticsDashboardProps> }> | null = null;
const loadLogisticsDashboard = () => {
  if (!logisticsDashboardPromise) {
    logisticsDashboardPromise = import('./logistics/DashboardContent.jsx').then(({ LogisticsDashboard: Comp }) => {
      LoadedLogisticsDashboard = Comp as ComponentType<LogisticsDashboardProps>;
      return { default: LoadedLogisticsDashboard };
    });
  }
  return logisticsDashboardPromise;
};
const LazyLogisticsDashboard = lazy(loadLogisticsDashboard);
const LogisticsDashboard = (props: LogisticsDashboardProps) => LoadedLogisticsDashboard
  ? <LoadedLogisticsDashboard {...props}/>
  : <LazyLogisticsDashboard {...props}/>;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const result = await response.json().catch(() => null);
  if (response.status === 401 && result?.login) { clearApiCache(); location.href = '/login'; }
  if (!response.ok || !result) throw new Error(result?.error || '请求物流台账失败，请重试。');
  return result;
}
const bookUrl = (market: Market) => `/api/logistics/book?market=${market}`;
const syncUrl = (market: Market) => `/api/logistics/sync?market=${market}`;
const formatSyncTime = formatShanghaiShort;

async function saveBook(market: Market, revision: number, book: LogisticsBook) {
  const saved = await request<LogisticsSnapshot>(bookUrl(market), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, book }) });
  setCached(bookUrl(market), saved, null);
  return saved;
}

export function LogisticsPanel({ permissions }: { permissions?: Permissions }) {
  const [market, setMarket] = useState<Market>('US');
  const prefetchMarket = (code: Market) => {
    void loadLogisticsDashboard();
    prefetchCached(bookUrl(code));
    prefetchCached(syncUrl(code));
  };
  return <div className="content">
    <div className="page-heading"><div><h1>物流</h1><p>FBA 机型库存与在途货件</p></div></div>
    <nav className="market-tabs" aria-label="物流站点">{markets.map(code => <button key={code} type="button"
      className={code === market ? 'selected' : ''} aria-current={code === market ? 'page' : undefined} onMouseEnter={() => prefetchMarket(code)} onFocus={() => prefetchMarket(code)} onClick={() => setMarket(code)}>{marketConfig[code].label}</button>)}</nav>
    <MarketLogistics key={market} market={market} permissions={permissions}/>
  </div>;
}

function MarketLogistics({ market, permissions }: { market: Market; permissions?: Permissions }) {
  const syncPath = syncUrl(market);
  const bookPath = bookUrl(market);
  const [data, setData] = useState<LogisticsSnapshot | null>(() => getCached<LogisticsSnapshot>(bookPath) ?? null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [sync, setSync] = useState<LogisticsSyncStatus | null>(() => getCached<LogisticsSyncStatus>(syncPath) ?? null);
  const [syncError, setSyncError] = useState('');
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const check = (ignoreHidden = false) => {
      if (!ignoreHidden && document.hidden) return;
      fetchCached<LogisticsSyncStatus>(syncPath, { signal: controller.signal, fallbackError: '请求物流台账失败，请重试。' }).then(result => {
        if (!controller.signal.aborted) setSync(result);
      }).catch(() => {});
    };
    const onVisible = () => { if (!document.hidden) check(true); };
    document.addEventListener('visibilitychange', onVisible);
    check(true);
    const timer = setInterval(() => check(), sync?.busy ? 1500 : 30000);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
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
    const warm = reload === 0 ? getCached<LogisticsSnapshot>(bookPath) ?? null : null;
    if (reload > 0) setData(null);
    else if (warm) setData(warm);
    setError('');
    fetchCached<LogisticsSnapshot>(bookPath, { signal: controller.signal, fallbackError: '请求物流台账失败，请重试。' }).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch((cause: Error) => {
      if (!controller.signal.aborted && cause.name !== 'AbortError') setError(cause.message);
    });
    return () => controller.abort();
  }, [bookPath, reload]);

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
