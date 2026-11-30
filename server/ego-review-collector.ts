import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { ReviewEntry, ReviewLinkStatus, ReviewMarket, ReviewPage, ReviewSummary } from '../shared/reviews.ts';
import { allReviewFilters, exactReviewCount, expandAllReviews, fullReviewLimit, incrementalDone, ratingOnlyEstimate, reviewDate, reviewHost, reviewKind, reviewLinkStatus, reviewMode, reviewSignature, reviewStars, reviewUrl, starShares, verifiedPurchase } from './review-domain.ts';
import { captchaText, readReviewPage, type RawReviewPage } from './review-collector.ts';
import { dayInShanghai } from './domain.ts';
import { egoSpaceScript, finishSpace, parseEgoOutput, runEgo } from './ego-collector.ts';

// Review pages need a signed-in Amazon account, so they use their own ego profile (never the price profile).
export const egoReviewSpaceName = (profile: string) => `星图评论-${profile}`;
export const reviewHandedOffMessage = (profile: string) => `ego 的「${egoReviewSpaceName(profile)}」空间正在由你操作：登录或处理验证后，请点页面底部的「交还给 Agent」`;
const missingProfile = (profile: string) => `ego 浏览器里没有名为「${profile}」的资料，请先新建并登录亚马逊`;
const script = (profile: string, body: string) => egoSpaceScript(profile, egoReviewSpaceName(profile), body, missingProfile(profile));
const readRaw = `(${readReviewPage.toString()})()`;
// Waits for any of the selectors without requiring a single match (ego's waitForSelector does).
const waitAny = (selectors: string, timeout: number) => `await page.waitForFunction(${JSON.stringify(`!!document.querySelector(${JSON.stringify(selectors)})`)}, undefined, { timeout: ${timeout} }).catch(() => {});`;
const listSelectors = '[data-hook="review"], article.arp-review, #cm_cr-review_list, #customerReviews, [data-testid="arp-reviews"], #ap_email, #ap_email_login, #ap_password, #captchacharacters, #challenge-container';

// Opens the review list, sets the filters and loads every review of the current variant (or, above
// 100 written reviews, the newest down to known ones), expands bodies, then returns the raw page.
export function loadScript(profile: string, asin: string, market: ReviewMarket, pageNumber: number, knownIds: string[]): string {
  return script(profile, `
    const fullReviewLimit = ${fullReviewLimit};
    const reviewMode = ${reviewMode.toString()};
    const incrementalDone = ${incrementalDone.toString()};
    const expandAllReviews = ${expandAllReviews.toString()};
    const exactReviewCount = ${exactReviewCount.toString()};
    const known = new Map(${JSON.stringify(knownIds)}.map(id => [id, ""]));
    const read = () => page.evaluate(${JSON.stringify(readRaw)});
    await page.goto(${JSON.stringify(reviewUrl(asin, pageNumber, market))}, { waitUntil: "domcontentloaded", timeout: 45000 });
    ${waitAny(listSelectors, 12000)}
    let raw = await read();
    if (raw.status !== "ready") out({ raw, url: await page.url() });
    else {
      for (const [id, name, value] of ${JSON.stringify([['sort-order-dropdown', 'sortBy', 'recent'], ['reviewer-type-dropdown', 'reviewerType', 'all_reviews'], ['star-count-dropdown', 'filterByStar', 'all_stars'], ['media-type-dropdown', 'mediaType', 'all_contents'], ['format-type-dropdown', 'formatType', 'current_format']])}) {
        const sel = await page.evaluate("(document.getElementById(" + JSON.stringify(id) + ") ? '#' + " + JSON.stringify(id) + " : (document.querySelector('select[name=\\\"' + " + JSON.stringify(name) + " + '\\\"]') ? 'select[name=\\\"' + " + JSON.stringify(name) + " + '\\\"]' : null))");
        if (sel) {
          const current = await page.evaluate("(document.querySelector(" + JSON.stringify(sel) + ") || {}).value || null");
          if (current !== null && current !== value) { await page.selectOption(sel, value); await page.waitForTimeout(1200); }
        }
      }
      const cardSel = '[data-hook="review"], article.arp-review';
      const count = () => page.evaluate("document.querySelectorAll(" + JSON.stringify(cardSel) + ").length");
      const writtenNow = exactReviewCount(String(await page.evaluate("(document.querySelector('[data-hook=\\"cr-filter-info-review-rating-count\\"], .arp-review-count') || {}).innerText || ''")).trim(), "reviews");
      const mode = reviewMode(writtenNow);
      let before = 0;
      await expandAllReviews({
        count,
        click: async () => {
          if (mode === "incremental" && incrementalDone(await page.evaluate("[...document.querySelectorAll(" + JSON.stringify(cardSel) + ")].map(e => e.getAttribute('data-review-id') || e.id.replace(/^arp-review-/, ''))"), known)) return false;
          const moreSel = '[data-hook="show-more-button"], [data-testid="arp-load-more-reviews"]';
          const shown = await page.evaluate("[...document.querySelectorAll(" + JSON.stringify(moreSel) + ")].some(e => e.getClientRects().length > 0)");
          if (!shown) return false;
          before = await count();
          await page.evaluate("[...document.querySelectorAll(" + JSON.stringify(moreSel) + ")].find(e => e.getClientRects().length > 0)?.click()");
          return true;
        },
        pause: async () => {
          for (let waited = 0; waited < 8000 && await count() <= before; waited += 300) await page.waitForTimeout(300);
          await page.waitForTimeout(5000 + Math.floor(Math.random() * 4001));
        },
      });
      // Expand collapsed review bodies before text extraction and screenshots.
      await page.evaluate("[...document.querySelectorAll('[data-hook=\\"review\\"] [data-hook=\\"review-body\\"] .a-expander-prompt, [data-hook=\\"review\\"] .review-text .a-expander-prompt, [data-hook=\\"review\\"] .reviewText .a-expander-prompt')].filter(e => e.getClientRects().length > 0).forEach(e => e.click())");
      await page.waitForTimeout(500);
      raw = await read();
      out({ raw, url: await page.url(), mode });
    }`);
}

// On the page loadScript left open: screenshots of the rating summary and the listed reviews, then the
// written-review count of the whole listing family (format filter switched to all formats).
export function shotScript(profile: string, shots: { summary: string | null; reviews: [string, string][] }, family: boolean): string {
  return script(profile, `
    // ego screenshot clips are in page (document) coordinates, not window coordinates.
    const clip = async (selector, file) => {
      const box = await page.evaluate("(() => { const e = [...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(x => x.getClientRects().length > 0); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()");
      if (!box || box.width <= 0) return false;
      // An element taller than the window gets a taller viewport for its screenshot.
      if (box.height > 960) {
        await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: Math.ceil(box.height) + 40, deviceScaleFactor: 1, mobile: false });
        const again = await page.evaluate("(() => { const e = [...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(x => x.getClientRects().length > 0); e.scrollIntoView({ block: 'start' }); const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()");
        await page.screenshot({ path: file, clip: again });
        await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
      } else await page.screenshot({ path: file, clip: box });
      return true;
    };
    const done = {};
    ${shots.summary ? `
    await page.evaluate("(() => { const h = [...document.querySelectorAll('#histogramTable')].find(e => e.getClientRects().length > 0); let n = h && h.parentElement; while (n && !n.querySelector('[data-hook=\\"total-review-count\\"]')) n = n.parentElement; const arp = [...document.querySelectorAll('[data-testid=\\"ratings-histogram-view\\"]')].find(e => e.getClientRects().length > 0); const target = n || arp; if (target) target.setAttribute('data-review-summary-capture', 'true'); })()");
    done.summary = await clip('[data-review-summary-capture="true"]', ${JSON.stringify(shots.summary)}).catch(() => false);` : ''}
    for (const [id, file] of ${JSON.stringify(shots.reviews)}) done[id] = await clip('[data-hook="review"][id="' + id + '"], [data-review-id="' + id + '"], [id="arp-review-' + id + '"]', file).catch(() => false);
    let familyWrittenRaw = null;
    ${family ? `
    try {
      const writtenText = () => page.evaluate("((document.querySelector('[data-hook=\\"cr-filter-info-review-rating-count\\"], .arp-review-count') || {}).innerText || '').trim()");
      const formatSel = await page.evaluate("document.getElementById('format-type-dropdown') ? '#format-type-dropdown' : (document.querySelector('select[name=\\\"formatType\\\"]') ? 'select[name=\\\"formatType\\\"]' : null)");
      if (formatSel) {
        const current = await writtenText();
        await page.selectOption(formatSel, "all_formats");
        for (let waited = 0; waited < 10000 && await writtenText() === current; waited += 300) await page.waitForTimeout(300);
        familyWrittenRaw = await writtenText();
      }
    } catch {}` : ''}
    out({ done, familyWrittenRaw });`);
}

// A review's own link: a removed review answers 404 with the "Dogs of Amazon" page, kept as evidence.
export function checkScript(profile: string, market: ReviewMarket, reviewId: string, shot: string): string {
  return script(profile, `
    await page.goto(${JSON.stringify(`https://${reviewHost(market)}/gp/customer-reviews/${reviewId}`)}, { waitUntil: "domcontentloaded", timeout: 45000 });
    ${waitAny(`[id="${reviewId}"], [id="arp-review-${reviewId}"], [data-review-id="${reviewId}"], #ap_email, #ap_email_login, #ap_password, #captchacharacters, #challenge-container, img[alt*="Dogs of Amazon" i], a[href*="dogsofamazon" i]`, 8000)}
    const seen = await page.evaluate(${JSON.stringify(`(() => {
      const firstText = document.body?.innerText.slice(0, 1500) || '';
      return {
        httpStatus: performance.getEntriesByType('navigation')[0]?.responseStatus || null,
        hasReview: Boolean(document.getElementById(${JSON.stringify(reviewId)}) || document.getElementById(${JSON.stringify(`arp-review-${reviewId}`)}) || document.querySelector('[data-review-id="' + ${JSON.stringify(reviewId)} + '"]')),
        login: Boolean(document.querySelector('#ap_email, #ap_password, #ap_email_login')) || /\\/ap\\/(?:signin|sign-in)/.test(location.pathname),
        captcha: Boolean(document.querySelector('#captchacharacters, form[action*="validateCaptcha"], #challenge-container')) || new RegExp(${JSON.stringify(captchaText.source)}, 'i').test(firstText),
        notFound: /^(?:Page Not Found|Seite wurde nicht gefunden|Amazon\\.de: Seite nicht gefunden|.*ページが見つかりません|.*P[áa]gina no encontrada)/i.test(document.title) || Boolean(document.querySelector('img[alt*="Dogs of Amazon" i], a[href*="dogsofamazon" i]')),
      };
    })()`)});
    let shot = false;
    if (!seen.hasReview && !seen.login && !seen.captcha && (seen.httpStatus === 404 || seen.notFound)) { await page.screenshot({ path: ${JSON.stringify(shot)} }); shot = true; }
    out({ seen, shot });`);
}

// Leaves the review page of the product open and hands the space to the user to sign in or pass a check.
export function loginScript(profile: string, asin: string, market: ReviewMarket, pageNumber: number): string {
  return script(profile, `
    await page.goto(${JSON.stringify(reviewUrl(asin, pageNumber, market))}, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
    await task.handOff();
    out({ ok: true });`);
}

export class EgoReviewCollector {
  directory: string; profile: () => string; run = runEgo;
  constructor(directory: string, profile: () => string = () => '星图评论') { this.directory = directory; this.profile = profile; }
  async ask(source: string) {
    const result = parseEgoOutput(await this.run(source)) as Record<string, any>;
    if (result.error) throw new Error(result.error);
    return result;
  }
  shotName(asin: string, capturedAt: string) { return `${dayInShanghai(new Date(capturedAt))}/${asin}-${randomUUID()}.png`; }
  shotPath(image: string) { return path.join(this.directory, 'review-screenshots', image); }
  async openForLogin(asin: string, page = 1, market: ReviewMarket = 'US') {
    const result = await this.ask(loginScript(this.profile(), asin, market, page));
    if (result.handedOff) throw new Error(reviewHandedOffMessage(this.profile()));
  }
  async close() { await finishSpace(this.run, egoReviewSpaceName(this.profile())); }
  async checkReview(asin: string, reviewId: string, market: ReviewMarket = 'US'): Promise<{ status: ReviewLinkStatus; image: string | null }> {
    if (!/^R[A-Z0-9]+$/.test(reviewId)) return { status: 'unknown', image: null };
    const image = this.shotName(asin, new Date().toISOString());
    await mkdir(path.dirname(this.shotPath(image)), { recursive: true });
    const result = await this.ask(checkScript(this.profile(), market, reviewId, this.shotPath(image)));
    if (result.handedOff) return { status: 'login', image: null };
    const status = reviewLinkStatus(result.seen);
    return { status, image: status === 'gone' && result.shot ? image : null };
  }
  async capture(asin: string, pageNumber: number, _silent: boolean, market: ReviewMarket = 'US', options: { known?: Map<string, string> } = {}): Promise<ReviewPage> {
    const known = options.known ?? new Map<string, string>();
    const profile = this.profile();
    const loaded = await this.ask(loadScript(profile, asin, market, pageNumber, [...known.keys()]));
    // A space the user is still operating counts as a sign-in wait: the run stops for this product.
    if (loaded.handedOff) return { status: 'login', title: '', summary: null, entries: [], hasNext: false, listLoaded: false };
    const raw = loaded.raw as RawReviewPage;
    if (raw.status !== 'ready') return { status: raw.status, title: '', summary: null, entries: [], hasNext: false, listLoaded: false };
    const actualUrl = new URL(loaded.url);
    if (actualUrl.hostname !== reviewHost(market) || actualUrl.pathname.match(/\/product-reviews\/([A-Z0-9]{10})/)?.[1] !== asin || (raw.productAsin && raw.productAsin !== asin)) throw new Error('评论页站点或 ASIN 不符，已停止记录');
    if (!allReviewFilters(raw.filters)) throw new Error('未能核对评论筛选，请在评论浏览器中选择 All reviewers / All stars / Text, image, video / 当前款式');
    const mode = loaded.mode as ReviewPage['mode'];
    const capturedAt = new Date().toISOString();
    const summary: ReviewSummary = { asin, capturedAt, average: reviewStars(raw.averageRaw),
      ratingsTotal: exactReviewCount(raw.ratingsRaw, 'ratings'), ratingsRaw: raw.ratingsRaw, writtenTotal: exactReviewCount(raw.writtenRaw, 'reviews'), writtenRaw: raw.writtenRaw,
      stars: starShares(raw.histogram), filters: raw.filters, filtersVerified: true, ratingOnlyEstimate: null, image: null, warning: null };
    summary.ratingOnlyEstimate = ratingOnlyEstimate(summary);
    if (summary.ratingsTotal == null || summary.writtenTotal == null) summary.warning = '未取得准确的 ratings 或文字评论总数，新增数量保持未知';
    const entries: ReviewEntry[] = []; const wanted: [string, string][] = [];
    for (const r of raw.entries) {
      if (!/^R[A-Z0-9]+$/.test(r.reviewId)) throw new Error('评论缺少可靠的唯一 ID，已停止翻页');
      const kind = reviewKind(r.badges, r.body, r.title);
      const entry: ReviewEntry = { ...r, asin, capturedAt, rating: reviewStars(r.ratingRaw), date: reviewDate(r.dateRaw),
        kind, vine: kind === 'VINE', verifiedPurchase: verifiedPurchase(r.badges),
        url: `https://${reviewHost(market)}/gp/customer-reviews/${r.reviewId}`, image: null, warning: null };
      const missing = [entry.rating == null ? '星级' : '', !entry.date ? '日期' : '', !entry.title ? '标题' : '', !entry.body && !entry.hasMedia ? '正文' : ''].filter(Boolean);
      if (missing.length) entry.warning = `未取得：${missing.join('、')}`;
      // Incremental mode: an unchanged known review keeps its earlier screenshot.
      if (!(mode === 'incremental' && known.get(r.reviewId) === reviewSignature(entry))) { entry.image = this.shotName(asin, capturedAt); wanted.push([r.reviewId, this.shotPath(entry.image)]); }
      entries.push(entry);
    }
    const summaryImage = pageNumber === 1 ? this.shotName(asin, capturedAt) : null;
    for (const file of [summaryImage && this.shotPath(summaryImage), ...wanted.map(([, f]) => f)].filter(Boolean) as string[]) await mkdir(path.dirname(file), { recursive: true });
    const shots = await this.ask(shotScript(profile, { summary: summaryImage && this.shotPath(summaryImage), reviews: wanted }, raw.filters.format === 'current_format'));
    if (shots.handedOff) throw new Error(reviewHandedOffMessage(profile));
    if (summaryImage) { if (shots.done.summary) summary.image = summaryImage; else summary.warning = [summary.warning, '星级分布截图保存失败'].filter(Boolean).join('；'); }
    for (const entry of entries) if (entry.image && !shots.done[entry.reviewId]) { entry.image = null; entry.warning = [entry.warning, '本次评论截图保存失败，文字记录保留'].filter(Boolean).join('；'); }
    if (raw.filters.format === 'current_format') {
      if (shots.familyWrittenRaw) {
        summary.familyWrittenRaw = shots.familyWrittenRaw;
        summary.familyWrittenTotal = exactReviewCount(shots.familyWrittenRaw, 'reviews');
        summary.ratingOnlyEstimate = ratingOnlyEstimate(summary);
      } else summary.warning = [summary.warning, '未取得同系列文字评论总数，点星数量保持未知'].filter(Boolean).join('；');
    }
    return { status: 'ready', title: raw.title, summary, entries, hasNext: false, listLoaded: raw.listLoaded, mode };
  }
}

interface ReviewClient {
  openForLogin(asin: string, page: number, market: ReviewMarket): Promise<void>; close(): Promise<void>;
  checkReview?(asin: string, reviewId: string, market: ReviewMarket, silent: boolean): Promise<{ status: ReviewLinkStatus; image: string | null }>;
  capture(asin: string, page: number, silent: boolean, market: ReviewMarket, options?: { known?: Map<string, string> }): Promise<ReviewPage>;
}
// Reviews follow the current settings per marketplace: the ego review profile when switched on, otherwise the review Chrome.
export class ReviewRouter implements ReviewClient {
  chrome: ReviewClient; ego: ReviewClient; useEgo: (market: ReviewMarket) => boolean;
  constructor(chrome: ReviewClient, ego: ReviewClient, useEgo: (market: ReviewMarket) => boolean) { this.chrome = chrome; this.ego = ego; this.useEgo = useEgo; }
  client(market: ReviewMarket) { return this.useEgo(market) ? this.ego : this.chrome; }
  openForLogin(asin: string, page: number, market: ReviewMarket) { return this.client(market).openForLogin(asin, page, market); }
  async close() { await this.chrome.close(); await this.ego.close(); }
  checkReview(asin: string, reviewId: string, market: ReviewMarket, silent: boolean) { return this.client(market).checkReview!(asin, reviewId, market, silent); }
  capture(asin: string, page: number, silent: boolean, market: ReviewMarket, options?: { known?: Map<string, string> }) { return this.client(market).capture(asin, page, silent, market, options); }
}
