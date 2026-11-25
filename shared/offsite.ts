import type { OffsiteActivity, OffsiteEngagement } from './offsite-activity.ts';

export interface OffsiteInput {
  url: string;
  platform: string;
  title: string;
  evidence: string;
  publishedAt?: string;
  priceText?: string;
  currency?: string;
  amount?: number;
  code?: string;
  asin?: string;
  discovery?: string;
  views?: string;
  votes?: string;
  comments?: string;
}

export interface OffsiteEntry {
  id: number;
  url: string;
  platform: string;
  title: string;
  evidence: string;
  publishedAt: string | null;
  priceText: string | null;
  currency: string | null;
  amount: number | null;
  code: string | null;
  asin: string | null;
  firstSeen: string;
  lastSeen: string;
  related: number;
  activity: OffsiteActivity;
  engagement: OffsiteEngagement[];
  discovery: string;
}
export interface OffsiteBrand { id: number; name: string; active: boolean }
export const slickdealsSource = 'Slickdeals · 站内最新';
export const slickdealsWindowHeld = 'Slickdeals 采集窗口等待人工处理';
export interface SourceResult { source: string; found: number; added: number; error?: string; needsVerification?: boolean }
export interface OffsiteRun {
  id: number; startedAt: string; finishedAt: string | null; source: string | null;
  status: 'running' | 'completed' | 'partial' | 'failed' | 'interrupted'; details: SourceResult[];
}
export interface OffsiteView {
  brands: OffsiteBrand[]; brandId: number | null; entries: OffsiteEntry[]; runs: OffsiteRun[]; busy: boolean;
  slickdealsIssue: SourceResult | null;
}

export function slickdealsUrl(brand: string, page = 1) {
  const url = new URL('https://slickdeals.net/search');
  url.search = new URLSearchParams({ q: brand, sort: 'recent', 'filters[rating][]': 'all', 'filters[date][]': '1095', page: String(page) }).toString();
  return url.href;
}

export function offsiteQueries(brand: string) {
  const b = '"' + brand.replaceAll('"', '') + '"';
  return [
    { label: '全网优惠', query: b + ' (deal OR coupon OR "promo code" OR "at checkout") -site:amazon.com' },
    { label: 'Facebook', query: 'site:facebook.com ' + b + ' (deal OR coupon OR code OR "Amazon finds")' },
    { label: 'Facebook 群组', query: 'site:facebook.com/groups/ ' + b + ' (off OR sale OR discount)' },
    { label: '折扣社区', query: b + ' (site:slickdeals.net OR site:dealcatcher.com OR site:freestufffinder.com)' },
    { label: 'Reddit', query: 'site:reddit.com ' + b + ' (deal OR discount OR coupon)' },
    { label: 'Instagram / TikTok', query: b + ' (site:instagram.com OR site:tiktok.com) (deal OR code OR coupon)' },
    { label: 'YouTube', query: 'site:youtube.com ' + b + ' (sponsored OR discount OR coupon OR "promo code")' },
    { label: 'Telegram', query: 'site:t.me ' + b + ' (deal OR code OR oferta OR cupón)' },
    { label: '德语优惠', query: b + ' (Angebot OR Rabatt OR Gutschein OR Rabattcode)' },
    { label: '西语优惠', query: b + ' (oferta OR cupón OR "código de descuento")' },
    { label: '法语 / 葡语优惠', query: b + ' ("code promo" OR remise OR cupom OR desconto)' },
  ];
}

// Keep the original reachable link separately. Only identifiers for known post formats
// are shared between mobile, desktop and tracking variants of a URL.
export function postIdentity(raw: string) {
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.') || raw.length > 4096) throw new Error('请填写完整的公开原帖链接');
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (/^(?:(?:m|mbasic|web)\.)?facebook\.com$/.test(host)) {
    const group = path.match(/^\/groups\/([^/]+)\/(?:permalink|posts)\/([^/]+)$/i);
    const story = url.searchParams.get('story_fbid');
    const post = path.match(/^\/([^/]+)\/posts\/([^/]+)$/i);
    if (group) return 'facebook:group:' + group[1] + ':' + group[2];
    if (story && url.searchParams.get('id') && /^\/(?:story|permalink)\.php$/.test(path)) return 'facebook:post:' + url.searchParams.get('id') + ':' + story;
    if (post) return 'facebook:post:' + post[1] + ':' + post[2];
  }
  if (host === 'slickdeals.net') {
    const id = path.match(/^\/f\/(\d+)(?:-|$)/)?.[1];
    if (id) return 'slickdeals:' + id;
  }
  if (host === 't.me' || host === 'telegram.me') {
    const post = path.match(/^\/(?:s\/)?([\w]+)\/(\d+)$/);
    if (post) return 'telegram:' + post[1].toLowerCase() + ':' + post[2];
  }
  if (['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) {
    const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ? url.searchParams.get('v') : path.match(/^\/(?:shorts|live)\/([^/]+)$/)?.[1];
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return 'youtube:' + id;
  }
  if (['reddit.com', 'old.reddit.com', 'redd.it'].includes(host)) {
    const id = host === 'redd.it' ? path.slice(1) : path.match(/^\/(?:r\/[^/]+\/)?comments\/([a-z0-9]+)/i)?.[1];
    if (id && /^[a-z0-9]+$/i.test(id)) return 'reddit:' + id.toLowerCase();
  }
  for (const key of [...url.searchParams.keys()]) if (/^(?:utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return host + (url.port ? ':' + url.port : '') + path + url.search;
}

export function postPlatform(raw: string) {
  const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  const platforms: Record<string, string> = {
    'facebook.com': 'Facebook', 'instagram.com': 'Instagram', 'reddit.com': 'Reddit', 'redd.it': 'Reddit',
    'tiktok.com': 'TikTok', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 't.me': 'Telegram', 'telegram.me': 'Telegram',
    'slickdeals.net': 'Slickdeals', 'dealcatcher.com': 'DealCatcher', 'freestufffinder.com': 'Free Stuff Finder', 'thefreebieguy.com': 'The Freebie Guy',
  };
  return Object.entries(platforms).find(([domain]) => host === domain || host.endsWith('.' + domain))?.[1] || host;
}
