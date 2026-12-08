import { clearApiCache } from './api-cache';

const localTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

export function timestamp(raw: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? localTime.format(date) : raw;
}

export async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => null);
  if (response.status === 401 && result?.login) { clearApiCache(); location.href = '/login'; }
  if (!response.ok || result === null) throw new Error(result?.error || '读取站外推广失败，请重试');
  return result;
}
