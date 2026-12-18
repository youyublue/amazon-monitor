import { parseEgoOutput, runEgo } from './ego-collector.ts';
import { slickdealsSource, slickdealsUrl, slickdealsWindowHeld, type OffsiteInput } from '../shared/offsite.ts';

export { slickdealsSource };
export class SlickdealsVerification extends Error {
  constructor(pageDetail = '') { super('Slickdeals 等待人工验证' + pageDetail); }
}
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

function readPageStatus() {
  if (location.hostname !== 'slickdeals.net' && location.hostname !== 'www.slickdeals.net') {
    return { kind: 'other', detail: '' };
  }
  const title = document.title.trim();
  const headings = Array.from(document.querySelectorAll('h1,h2,#challenge-stage'), node => node.textContent?.trim() || '');
  const text = [title,...headings].join(' ');
  const human = /verification required|(?:verify|confirm|prove) (?:that )?you (?:are|’re|'re) (?:a )?human|(?:验证|驗證|确认|確認)(?:您|你)(?:是|是否为|是否為)?(?:真人|人类|人類)/i.test(text);
  const checking = /^(?:just a moment\b|[请請]稍[候等])/i.test(title) || /review the security of your connection|checking your browser|(?:正在|请稍候).*?(?:检查|檢查)(?:您的?|你的?)(?:浏览器|瀏覽器|连接|連線)/i.test(text);
  const detail = [...new Set([title,headings.find(Boolean)])].filter(Boolean).join(' / ').replace(/\s+/g,' ').slice(0,100);
  return { kind: human ? 'verification' : checking ? 'checking' : 'other', detail: detail ? ' · 页面显示 ' + detail : '' };
}

type SlickdealsResult = { pages?: SearchPage[]; error?: string; needsVerification?: boolean; pageDetail?: string };

export function slickdealsScript(brand: string, mode: 'collect' | 'inspect' | 'resume') {
  const spaceName = '星图站外推广 · Slickdeals';
  const pages = [1,2,3].map(n => slickdealsUrl(brand,n));
  return `
  async function main() {
    const out = value => console.log('__STARMAP_EGO__' + JSON.stringify(value));
    const name = ${JSON.stringify(spaceName)};
    const mode = ${JSON.stringify(mode)};
    const urls = ${JSON.stringify(pages)};
    try {
      const existing = (await listTaskSpaces()).find(s => s.name === name);
      const delegated = existing?.ownership === 'agentDelegatedToUser';
      if (delegated && mode !== 'resume') {
        out(mode === 'inspect' ? {} : {error:${JSON.stringify(slickdealsWindowHeld)}});
        return;
      }
      if (existing && existing.ownership !== 'agent' && !delegated)
        throw new Error('请先在 ego-lite 关闭当前无法接管的 Slickdeals 采集窗口');
      const task = delegated ? await takeOverTaskSpace(existing.id) : await taskSpace(existing?.id ?? name);
      try {
        const userPage = delegated ? task.userPage() : null;
        const page = userPage ? (userPage.label ? userPage : await task.adopt(userPage)) : (await task.pages())[0] || await task.newPage();
        const navigate = url => page.goto(url, {waitUntil:'domcontentloaded',timeout:14000});
        if (mode === 'inspect') {
          await navigate(urls[0]).catch(() => {});
          await task.handOff();
          out({});
          return;
        }
        const pageStatus = () => page.evaluate(${readPageStatus.toString()}).catch(() => null);
        const handOff = async result => {
          await task.handOff();
          out(result);
        };
        const previousStatus = delegated ? await pageStatus() : null;
        if (previousStatus?.kind === 'verification') {
          await handOff({needsVerification:true,pageDetail:previousStatus.detail});
          return;
        }
        const results = [];
        const ids = new Set();
        for (const url of urls) {
          try {
            if (mode !== 'resume' || await page.url() !== url) await navigate(url);
            await page.waitForFunction(() => {
              const h = document.querySelector('h1')?.textContent || '';
              return /Results for/i.test(h) && (/\\(0\\)/.test(h) || Boolean(document.querySelector('#searchPageGrid [data-threadid]')));
            },undefined,{timeout:8000});
          } catch (error) {
            const status = await pageStatus();
            if (status?.kind === 'verification') {
              await handOff({needsVerification:true,pageDetail:status.detail});
              return;
            }
            if (status?.kind === 'checking') {
              await handOff({error:'Slickdeals 访问检查仍未完成' + status.detail});
              return;
            }
            if (!/timeout|timed out/i.test(String(error?.message || error))) throw error;
            throw new Error('Slickdeals 搜索结果未加载（等待超时）' + (status?.detail || ''));
          }
          const current = new URL(await page.url());
          if (current.origin !== 'https://slickdeals.net' || current.searchParams.get('q') !== ${JSON.stringify(brand)} || current.searchParams.get('sort') !== 'recent')
            throw new Error('Slickdeals 未返回最新排序的品牌搜索页');
          const result = await page.evaluate(${snapshot.toString()});
          const count = result.heading.match(/\\(([\\d,]+)\\)\\s*$/);
          if (!count) throw new Error('Slickdeals 搜索结果格式未识别');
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
  }
  await main();
  `;
}

async function runSlickdeals(brand: string, mode: 'collect' | 'inspect' | 'resume', signal: AbortSignal) {
  signal.throwIfAborted();
  const result = parseEgoOutput(await runEgo(slickdealsScript(brand,mode), mode === 'inspect' ? 25000 : 75000, signal)) as SlickdealsResult;
  signal.throwIfAborted();
  if (result.error) throw new Error(result.error);
  return result;
}

export async function inspectSlickdeals(brand: string, signal: AbortSignal) {
  await runSlickdeals(brand, 'inspect', signal);
}

export async function collectSlickdeals(brand: string, signal: AbortSignal, resume = false): Promise<OffsiteInput[]> {
  const result = await runSlickdeals(brand, resume ? 'resume' : 'collect', signal);
  if (result.needsVerification) throw new SlickdealsVerification(result.pageDetail);
  if (!result.pages?.length) throw new Error('Slickdeals 站内查询没有返回结果');
  return result.pages.flatMap(page => parseSlickdeals(page,brand).rows);
}
