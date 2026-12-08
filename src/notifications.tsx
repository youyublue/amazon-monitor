import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ReviewEvent, ReviewTarget } from '../shared/reviews';
import { describeEvent } from '../shared/review-event-text';
import { fetchCached, getCached, invalidateCache, prefetchCached } from './api-cache';
import { formatShanghaiNotify } from './format';

const stamp = formatShanghaiNotify;
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || '请求失败'); return result;
}

// In-app notifications for review events (new negative reviews, removals, login prompts, daily summaries).
export function NotificationBell({ unread, onOpenEvent, onChanged, readOnly = false }: { unread: number; onOpenEvent: (event: ReviewEvent) => void; onChanged: () => void; readOnly?: boolean }) {
  const [open, setOpen] = useState(false); const [showRead, setShowRead] = useState(false);
  const eventsUrl = `/api/review-events?${showRead ? 'read' : 'unread'}=1`;
  const [events, setEvents] = useState<ReviewEvent[] | null>(() => getCached<{ events: ReviewEvent[]; targets: ReviewTarget[] }>(eventsUrl)?.events ?? null);
  const [targets, setTargets] = useState<ReviewTarget[]>(() => getCached<{ events: ReviewEvent[]; targets: ReviewTarget[] }>(eventsUrl)?.targets ?? []);
  const [error, setError] = useState(''); const wrap = useRef<HTMLDivElement>(null);
  async function load() {
    const warm = getCached<{ events: ReviewEvent[]; targets: ReviewTarget[] }>(eventsUrl);
    if (warm) { setEvents(warm.events); setTargets(warm.targets); }
    try { const result = await fetchCached<{ events: ReviewEvent[]; targets: ReviewTarget[] }>(eventsUrl, { fallbackError: '请求失败' }); setEvents(result.events); setTargets(result.targets); setError(''); }
    catch (e) { setError((e as Error).message); }
  }
  async function markRead(ids: number[] | 'all') {
    try { await request('/api/review-events/read', 'POST', ids === 'all' ? { all: true } : { ids }); invalidateCache('/api/review-events'); onChanged(); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  useEffect(() => { if (open) void load(); }, [open, showRead, unread]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  const targetMap = useMemo(() => new Map(targets.map(t => [t.asin, t])), [targets]);
  const label = (asin: string) => { const target = targetMap.get(asin); return target?.sku ? `${target.sku} · ${asin}` : asin; };
  return <div className="bell-wrap" ref={wrap}>
    <button type="button" className="bell-button" aria-label={`通知，${unread} 条未读`} aria-expanded={open} onMouseEnter={() => prefetchCached(eventsUrl)} onFocus={() => prefetchCached(eventsUrl)} onClick={() => setOpen(v => !v)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
      {unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
    </button>
    {open && <div className="bell-panel" role="dialog" aria-label="通知">
      <div className="bell-head"><strong>通知</strong><div className="segmented" role="group" aria-label="通知范围"><button type="button" className={!showRead ? 'selected' : ''} aria-pressed={!showRead} onClick={() => setShowRead(false)}>未读 <span>{unread}</span></button><button type="button" className={showRead ? 'selected' : ''} aria-pressed={showRead} onClick={() => setShowRead(true)}>已读</button></div><button type="button" className="text-button" disabled={!unread} onClick={() => markRead('all')}>全部已读</button></div>
      {error && <p className="error small">{error}</p>}
      <div className="bell-list">{events?.map(event => {
        const text = describeEvent(event);
        return <div className={`bell-item severity-${event.severity}${event.readAt ? ' read' : ''}`} key={event.id}>
          <button type="button" className="bell-item-main" onClick={() => { if (!event.readAt && !readOnly) void markRead([event.id]); onOpenEvent(event); setOpen(false); }}>
            <strong>{text.title}</strong><span>{event.asin && event.asin !== '-' ? `${label(event.asin)} · ` : ''}{stamp(event.createdAt)}</span><p>{text.detail}</p>
          </button>
          {!event.readAt && <button type="button" className="text-button" onClick={() => markRead([event.id])}>标为已读</button>}
        </div>;
      })}{events && !events.length && <p className="empty-message">{showRead ? '还没有已读通知' : '没有未读通知'}</p>}{!events && !error && <p className="empty-message">正在读取…</p>}</div>
    </div>}
  </div>;
}
