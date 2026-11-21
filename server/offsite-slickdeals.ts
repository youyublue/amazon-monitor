import { parseEgoOutput, runEgo } from './ego-collector.ts';
import { slickdealsUrl, type OffsiteInput } from '../shared/offsite.ts';

export const slickdealsSource = 'Slickdeals · 站内最新';
interface Card { id: string; url: string; title: string; price: string; posted: string; iso?: string; badge: string; votes?: string; comments?: string; views?: string }
interface SearchPage { heading: string; cards: Card[] }

// This function runs in the page. Read original dates only for threads displayed
// in the search grid: the page also embeds unrelated recommendation carousels.
function snapshot(): SearchPage {
  const dates = new Map<number, string>();
  try {
    const data = JSON.parse(document.getElementById('__NUXT_DATA__')?.textContent || '[]');
    for (const item of data) {
      if (item && Number.isInteger(item.threadId) && Number.isInteger(item.threadIsoDatetime)) {
        dates.set(data[item.threadId], data[item.threadIsoDatetime]);
      }
    }
  } catch { /* Date text on the card is still available. */ }
  const cards = [...document.querySelectorAll('#searchPageGrid > li [data-threadid]')].map(el => {
    const id = el.getAttribute('data-threadid') || '';
    const field = (name: string) => el.querySelector('[data-qa="deal-card-' + name + '"]');
    // Only use labelled counters inside this deal's card. A missing badge is
    // unknown, including on pages that show icons without accessible labels.
    const labels = [...el.querySelectorAll('[aria-label],[title]')].flatMap(node =>
      [node.getAttribute('aria-label') || '', node.getAttribute('title') || '']);
    const counter = (pattern: RegExp) => {
      for (const label of labels) {
        const match = label.trim().match(pattern);
        if (match) return match[1];
      }
    };
    return { id, votes:counter(/^([+-]?[\d,]+(?:\.\d+)?[KM]?)\s+(?:votes?|thumbs up)$/i),
      comments:counter(/^([\d,]+(?:\.\d+)?[KM]?)\s+comments?$/i),
      views:counter(/^([\d,]+(?:\.\d+)?[KM]?)\s+views?$/i), title: field('title')?.textContent?.trim() || '', url: field('title')?.getAttribute('href') || '',
      price: field('price')?.textContent?.trim() || '', posted: field('timestamp')?.getAttribute('title') || '',
      badge: field('badge')?.textContent?.trim() || '', iso: dates.get(Number(id)) };
  });
  return { heading: document.querySelector('h1')?.textContent?.trim() || '', cards };
}

function published(card: Card) {
  if (typeof card.iso === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(card.iso) && Number.isFinite(Date.parse(card.iso))) return new Date(card.iso).toISOString();
  const match = card.posted.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})\b/);
  if (match) return [match[3], String('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(match[1]) + 1).padStart(2,'0'),match[2].padStart(2,'0')].join('-');
}
export function parseSlickdeals(page: SearchPage, brand: string) {
  const match = page.heading.match(/^Results for\s+["“](.+)["”]\s*\(([\d,]+)\)$/i);
  if (!match || match[1].toLowerCase() !== brand.toLowerCase()) throw new Error('Slickdeals 未返回该品牌的搜索结果');
  const total = Number(match[2].replaceAll(',',''));
  if (total && !page.cards.length) throw new Error('Slickdeals 匹配列表未加载');
  const brandPattern = new RegExp('(?:^|[^\\p{L}\\p{N}])'+brand.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^\\p{L}\\p{N}])','iu');
  const rows: OffsiteInput[] = [];
  for (const card of page.cards) {
    const url = new URL(card.url,'https://slickdeals.net');
    if (!card.title || !/^\d+$/.test(card.id) || url.origin !== 'https://slickdeals.net' || url.pathname.match(/^\/f\/(\d+)(?:-|$)/)?.[1] !== card.id) throw new Error('Slickdeals 搜索卡片格式发生变化');
    if (!brandPattern.test(card.title + ' ' + url.pathname.replaceAll('-', ' '))) continue;
    const money = card.title.match(/\$[\d,]+(?:\.\d\d)?\b/g) || [];
    const titlePrice = money.length === 1 && !/\$[\d,.]+\s*(?:off\b|coupon\b|gift card\b)/i.test(card.title) ? money[0] : undefined;
    const priceText = titlePrice || (/^\$[\d,]+(?:\.\d\d)?$/.test(card.price) ? card.price : undefined);
    rows.push({ url:url.origin+url.pathname, title:card.title, platform:'Slickdeals', publishedAt:published(card),
      votes:card.votes,comments:card.comments,views:card.views,priceText, amount:priceText ? Number(priceText.slice(1).replaceAll(',','')) : undefined, currency:priceText ? 'USD' : undefined,
      evidence:[card.title,card.badge,card.iso || card.posted].filter(Boolean).join(' · '), discovery:slickdealsSource });
  }
  return { total, rows };
}

export async function collectSlickdeals(brand: string, signal: AbortSignal): Promise<OffsiteInput[]> {
  // One isolated task space for this source. Stop on a verification page or
  // a page the user has taken over. No interaction with login or verification.
  const spaceName = '星图站外推广 · Slickdeals';
  const pages = [1,2,3].map(n => slickdealsUrl(brand,n));
  const script = `
    const out = value => console.log('__STARMAP_EGO__' + JSON.stringify(value));
    const name = ${JSON.stringify(spaceName)};
    try {
      const existing = (await listTaskSpaces()).find(s => s.name === name);
      if (existing && existing.ownership !== 'agent') throw new Error('站外推广浏览器窗口正由用户操作');
      const task = await taskSpace(existing?.id ?? name);
      try {
        const page = task.page('p1');
        const results = [];
        const ids = new Set();
        for (const url of ${JSON.stringify(pages)}) {
          await page.goto(url, {waitUntil:'domcontentloaded',timeout:14000});
          await page.waitForFunction(() => {
            const h = document.querySelector('h1')?.textContent || '';
            return /Just a moment|Verification Required|Access Denied/i.test(document.title)
              || (/Results for/i.test(h) && (/\\(0\\)/.test(h) || document.querySelector('#searchPageGrid [data-threadid]')));
          },undefined,{timeout:8000});
          const current = new URL(await page.url());
          if (current.origin !== 'https://slickdeals.net' || current.searchParams.get('q') !== ${JSON.stringify(brand)} || current.searchParams.get('sort') !== 'recent')
            throw new Error('Slickdeals 未返回最新排序的品牌搜索页');
          const result = await page.evaluate(${snapshot.toString()});
          const count = result.heading.match(/\\(([\\d,]+)\\)\\s*$/);
          if (!count) throw new Error('Slickdeals 需要访问验证或搜索页面未加载');
          const previous = ids.size;
          for (const card of result.cards) ids.add(card.id);
          if (Number(count[1].replaceAll(',','')) && ids.size === previous) throw new Error('Slickdeals 结果页没有返回新的帖子');
          results.push(result);
          if (ids.size >= Number(count[1].replaceAll(',',''))) break;
        }
        out({pages:results});
      } finally {
        if ((await listTaskSpaces()).find(s=>s.id===task.spaceId)?.ownership === 'agent') await task.finish({keep:[]});
      }
    } catch(error) { out({error:String(error?.message || error).slice(0,200)}); }
  `;
  signal.throwIfAborted();
  const result = parseEgoOutput(await runEgo(script, 75000, signal)) as {pages?:SearchPage[];error?:string};
  signal.throwIfAborted();
  if (result.error || !result.pages?.length) throw new Error(result.error || 'Slickdeals 站内查询没有返回结果');
  return result.pages.flatMap(page => parseSlickdeals(page,brand).rows);
}
