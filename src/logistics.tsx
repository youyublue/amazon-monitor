import { lazy, Suspense, useEffect, useState } from 'react';
import type { LogisticsBook, LogisticsSnapshot } from '../shared/logistics/types';
import type { Permissions } from '../shared/roles';

const LogisticsDashboard = lazy(() => import('./logistics/DashboardContent.jsx').then(({ LogisticsDashboard }) => ({ default: LogisticsDashboard })));

async function getBook(options?: RequestInit): Promise<LogisticsSnapshot> {
  const response = await fetch('/api/logistics/book', options);
  const result = await response.json().catch(() => null);
  if (response.status === 401 && result?.login) location.href = '/login';
  if (!response.ok || !result?.book) throw new Error(result?.error || '读取物流台账失败，请重试。');
  return result;
}

function saveBook(revision: number, book: LogisticsBook) {
  return getBook({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, book }) });
}

export function LogisticsPanel({ permissions }: { permissions?: Permissions }) {
  const [data, setData] = useState<LogisticsSnapshot | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    getBook({ signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch((cause: Error) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => controller.abort();
  }, [reload]);

  return <div className="content">
    <div className="page-heading">
      <div><h1>物流</h1><p>美国站 FBA 货件与库存</p></div>
      {data && <button className="button" type="button" onClick={() => setReload(n => n + 1)}>重新加载台账</button>}
    </div>
    {error ? <div className="alert" role="alert">{error}
      <button className="text-button" type="button" onClick={() => setReload(n => n + 1)}>重试</button>
    </div> : !data ? <p className="empty-message">正在读取物流台账…</p>
      : <Suspense fallback={<p className="empty-message">正在加载物流看板…</p>}>
          <LogisticsDashboard initial={data} canEdit={Boolean(permissions?.edit)}
            canExport={Boolean(permissions?.export)} persist={saveBook}/>
        </Suspense>}
  </div>;
}
