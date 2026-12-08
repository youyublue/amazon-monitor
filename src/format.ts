import type { Observation } from '../shared/types';

const moneyFormatters = new Map<string, Intl.NumberFormat>();
const shanghaiDateTimeFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const shanghaiShortFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
const shanghaiNotifyFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
const shanghaiClockFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
});
const shanghaiDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' });
const shanghaiHour24Fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const numberFmt = new Intl.NumberFormat('en-US');
const plnFmt = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatMoney(cents: number | null | undefined, currency: Observation['currency'] = 'USD'): string {
  if (cents == null) return '—';
  const code = currency || 'USD';
  let fmt = moneyFormatters.get(code);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
    moneyFormatters.set(code, fmt);
  }
  return fmt.format(cents / 100);
}

export function formatShanghaiDateTime(iso: string): string {
  return shanghaiDateTimeFmt.format(new Date(iso));
}

export function formatShanghaiShort(iso: string): string {
  return shanghaiShortFmt.format(new Date(iso));
}

export function formatShanghaiNotify(iso: string): string {
  return shanghaiNotifyFmt.format(new Date(iso));
}

export function formatShanghaiClock(iso: string): string {
  return shanghaiClockFmt.format(new Date(iso));
}

export function formatShanghaiDay(date: Date = new Date()): string {
  return shanghaiDayFmt.format(date);
}

export function formatShanghaiHour24(date: Date = new Date()): string {
  return shanghaiHour24Fmt.format(date);
}

export function formatNumber(n: number): string {
  return numberFmt.format(n);
}

export function formatPln(n: number): string {
  return plnFmt.format(n);
}
