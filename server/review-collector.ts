import { chromium } from 'playwright';
import type { BrowserContext, Page } from 'playwright';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { ReviewEntry, ReviewFilters, ReviewLinkStatus, ReviewPage, ReviewSummary } from '../shared/reviews.ts';
import type { ReviewMarket } from '../shared/reviews.ts';
import { allReviewFilters, exactReviewCount, expandAllReviews, incrementalDone, reviewMode, reviewSignature, ratingOnlyEstimate, reviewDate, reviewHost, reviewKind, reviewLinkStatus, reviewStars, reviewUrl, starShares, verifiedPurchase } from './review-domain.ts';
import { marketConfig } from '../shared/markets.ts';
import { showWindowBanner } from './window-banner.ts';
import { dayInShanghai } from './domain.ts';
import { chromeCacheLimit } from './collector.ts';
import { activatePid, chromePid, frontmostPid, hidePid } from './focus.ts';

interface RawReviewEntry { reviewId: string; author: string; title: string; body: string; ratingRaw: string; dateRaw: string; variant: string; badges: string; hasMedia: boolean }
export interface RawReviewPage { status: ReviewPage['status']; title: string; productAsin: string | null; averageRaw: string; ratingsRaw: string; writtenRaw: string; filters: ReviewFilters; histogram: string[]; entries: RawReviewEntry[]; hasNext: boolean; listLoaded: boolean }
// Each marketplace's own language and time zone, as a shopper there would have.
const browserOptions = (market: ReviewMarket, visible: boolean) => ({ channel: 'chrome', headless: !visible, locale: marketConfig[market].locale, timezoneId: marketConfig[market].timezoneId, viewport: { width: 1440, height: 1000 }, chromiumSandbox: true, args: [chromeCacheLimit] });
export const captchaText = /enter the characters you see|verify you are (?:a )?human|robot check|automated access|Geben Sie die Zeichen|bestätigen Sie.*Mensch|表示されている文字を入力|ロボットではないこと|Introduce los caracteres|Escribe los caracteres|no eres un robot/i;

// Only semantic fields are returned. Page URLs, HTML, account navigation and voting
// attributes can contain login/CSRF tokens and are deliberately never retained.
export function readReviewPage(): RawReviewPage {
  const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const find = (selector: string, root: ParentNode = document) => [...root.querySelectorAll(selector)].find(visible) as HTMLElement | undefined;
  const text = (selector: string, root: ParentNode = document) => find(selector, root)?.innerText.trim() || '';
  const select = (id: string, name: string) => ((document.getElementById(id) || document.querySelector(`select[name="${name}"]`)) as HTMLSelectElement | null)?.value || '';
  const firstText = document.body.innerText.slice(0, 1500);
  const captcha = Boolean(find('#captchacharacters, form[action*="validateCaptcha"], #challenge-container')) || /enter the characters you see|verify you are (?:a )?human|robot check|automated access|Geben Sie die Zeichen|bestätigen Sie.*Mensch|表示されている文字を入力|ロボットではないこと|Introduce los caracteres|Escribe los caracteres|no eres un robot/i.test(firstText);   // same as captchaText: this runs inside the page
  const login = Boolean(find('#ap_email, #ap_password, #ap_email_login')) || /\/ap\/(?:signin|sign-in)/.test(location.pathname);
  const histContainer = find('#histogramTable') || find('[data-testid="ratings-histogram-view"]');
  const histogram = [...histContainer?.querySelectorAll('[aria-label]') || []].map(row => row.getAttribute('aria-label') || '');
  const info = document.getElementById('cm_cr-product_info');
  const productLink = info?.querySelector<HTMLAnchorElement>('a[href*="/dp/"]')
    || document.querySelector<HTMLAnchorElement>('[data-testid="arp-product"] .arp-product-title a[href*="/dp/"]')
    || document.querySelector<HTMLAnchorElement>('[data-testid="arp-product"] a[href*="/dp/"]');
  const arpSummaryLabel = [...document.querySelectorAll('[data-testid="ratings-histogram-view"] [role="img"][aria-label], [data-testid="ratings-histogram-view"] [aria-label]')]
    .map(e => e.getAttribute('aria-label') || '')
    .find(l => /5つ星の中|5つ星のうち|out of\s*5|von\s*5|de\s*5/i.test(l)) || '';
  const entries = [...document.querySelectorAll('[data-hook="review"], article.arp-review')].filter(visible).map(card => {
    const titleNode = find('[data-hook="review-title"]', card)?.cloneNode(true) as HTMLElement | undefined;
    titleNode?.querySelectorAll('i, .a-icon-alt, .a-letter-space').forEach(e => e.remove());
    const bodyNode = find('[data-hook="review-body"], .arp-review-body', card)?.cloneNode(true) as HTMLElement | undefined;
    bodyNode?.querySelectorAll('.video-block, .review-video-container, video, script, style').forEach(e => e.remove());
    bodyNode?.querySelectorAll('br').forEach(e => e.replaceWith(document.createTextNode('\n')));
    const body = bodyNode?.textContent?.split('\n').map(line => line.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() || '';
    const badges = [...card.querySelectorAll('.review-format-strip, [data-hook="avp-badge"], [data-hook="vine-review-badge"], .arp-verified, .arp-review-badge')].filter(visible).map(e => (e as HTMLElement).innerText.trim()).join(' · ');
    const reviewId = card.getAttribute('data-review-id') || card.id.replace(/^arp-review-/, '');
    const ratingRaw = text('[data-hook="review-star-rating"] .a-icon-alt, [data-hook="cmps-review-star-rating"] .a-icon-alt', card)
      || card.querySelector('[data-hook="review-star-rating"], [data-hook="cmps-review-star-rating"]')?.textContent?.trim()
      || find('.arp-stars [aria-label]', card)?.getAttribute('aria-label')?.trim() || '';
    return { reviewId, author: text('.a-profile-name', card), title: titleNode?.textContent?.trim() || text('.arp-review-title-content', card), body,
      ratingRaw, dateRaw: text('[data-hook="review-date"], .arp-review-date', card), variant: text('[data-hook="format-strip"], .arp-review-variation', card), badges,
      hasMedia: Boolean(card.querySelector('.review-image-tile, .review-image-tile-section, [data-hook="review-image-tile"], [data-testid^="arp-media-"], [data-testid^="arp-image-"], [data-testid^="arp-video-"], video, .review-video-container, .video-block')) };
  });
  return { status: captcha ? 'captcha' : login ? 'login' : 'ready', title: productLink?.innerText.trim() || '', productAsin: productLink?.getAttribute('href')?.match(/\/dp\/([A-Z0-9]{10})/)?.[1] || null,
    averageRaw: text('[data-hook="rating-out-of-text"], [data-hook="cr-average-stars-rating-text"]', info || document) || info?.innerText.match(/[\d.,]+\s*(?:out of\s+5|von\s+5\s+Sternen?|de\s+5\b|\/\s*5\b)|5つ星のうち\s*[\d.]+/i)?.[0] || arpSummaryLabel,
    ratingsRaw: text('[data-hook="total-review-count"]') || arpSummaryLabel, writtenRaw: text('[data-hook="cr-filter-info-review-rating-count"], .arp-review-count'), histogram,
    filters: { sort: select('sort-order-dropdown', 'sortBy'), reviewer: select('reviewer-type-dropdown', 'reviewerType'), star: select('star-count-dropdown', 'filterByStar'), media: select('media-type-dropdown', 'mediaType'), format: select('format-type-dropdown', 'formatType') || null },
    entries, hasNext: Boolean(find('.a-pagination .a-last a, li.a-last a')), listLoaded: Boolean(find('#cm_cr-review_list, #customerReviews, [data-testid="arp-reviews"]')) };
}

export class ReviewCollector {
  directory: string; context: BrowserContext | null = null; page: Page | null = null; visible: boolean | null = null; market: ReviewMarket | null = null;
  constructor(directory: string) { this.directory = directory; }
  async open(visible = true, market: ReviewMarket = 'US') {
    if (this.context && this.page && !this.page.isClosed() && this.visible === visible && this.market === market) { if (visible) await this.page.bringToFront(); return; }
    await this.close();
    const context = await chromium.launchPersistentContext(path.join(this.directory, 'review-browser-profile'), browserOptions(market, visible));
    this.context = context; this.visible = visible; this.market = market; this.page = context.pages()[0] || await context.newPage();
    context.on('close', () => { if (this.context === context) { this.context = null; this.page = null; this.visible = null; this.market = null; } });
  }
  async close() { const context = this.context; this.context = null; this.page = null; this.visible = null; this.market = null; await context?.close().catch(() => {}); }
  async openForLogin(asin: string, page = 1, market: ReviewMarket = 'US') {
    await this.open(true, market); await this.page!.goto(reviewUrl(asin, page, market), { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await showWindowBanner(this.page!, `星图 · 评论浏览器：在这里登录亚马逊（${marketConfig[market].label}）`);
  }
  async image(asin: string, locator: import('playwright').Locator, capturedAt: string) {
    const image = `${dayInShanghai(new Date(capturedAt))}/${asin}-${randomUUID()}.png`;
    const filename = path.join(this.directory, 'review-screenshots', image);
    await mkdir(path.dirname(filename), { recursive: true });
    await locator.screenshot({ path: filename, animations: 'disabled', timeout: 15000 }); return image;
  }
  // Opens /gp/customer-reviews/<id>. A removed review answers 404 with the "Dogs of Amazon" page,
  // which is screenshotted as the evidence of removal.
  async checkReview(asin: string, reviewId: string, market: ReviewMarket = 'US', silent = true): Promise<{ status: ReviewLinkStatus; image: string | null }> {
    if (!/^R[A-Z0-9]+$/.test(reviewId)) return { status: 'unknown', image: null };
    await this.open(!silent, market);
    const page = this.page!;
    const response = await page.goto(`https://${reviewHost(market)}/gp/customer-reviews/${reviewId}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator(`[id="${reviewId}"], [id="arp-review-${reviewId}"], [data-review-id="${reviewId}"], #ap_email, #ap_email_login, #ap_password, #captchacharacters, #challenge-container, img[alt*="Dogs of Amazon" i], a[href*="dogsofamazon" i]`).first().waitFor({ timeout: 8000 }).catch(() => {});
    const seen = await page.evaluate(({ id, captcha }) => {
      const firstText = document.body?.innerText.slice(0, 1500) || '';
      return {
        hasReview: Boolean(document.getElementById(id) || document.getElementById(`arp-review-${id}`) || document.querySelector(`[data-review-id="${id}"]`)),
        login: Boolean(document.querySelector('#ap_email, #ap_password, #ap_email_login')) || /\/ap\/(?:signin|sign-in)/.test(location.pathname),
        captcha: Boolean(document.querySelector('#captchacharacters, form[action*="validateCaptcha"], #challenge-container')) || new RegExp(captcha, 'i').test(firstText),
        notFound: /^(?:Page Not Found|Seite wurde nicht gefunden|Amazon\.de: Seite nicht gefunden|.*ページが見つかりません|.*P[áa]gina no encontrada)/i.test(document.title) || Boolean(document.querySelector('img[alt*="Dogs of Amazon" i], a[href*="dogsofamazon" i]')),
      };
    }, { id: reviewId, captcha: captchaText.source });
    const status = reviewLinkStatus({ httpStatus: response?.status() ?? null, ...seen });
    let image: string | null = null;
    if (status === 'gone') {
      try {
        image = `${dayInShanghai(new Date())}/${asin}-${randomUUID()}.png`;
        const filename = path.join(this.directory, 'review-screenshots', image);
        await mkdir(path.dirname(filename), { recursive: true });
        await page.screenshot({ path: filename, animations: 'disabled', timeout: 15000 });
      } catch { image = null; }
    }
    return { status, image };
  }
  // Amazon treats the background (headless) browser as signed out some hours after the last real-browser
  // visit, while a real Chrome with the same profile is still signed in and renews the session. So a silent
  // run that lands on the sign-in page first renews the session in a hidden real Chrome, then tries again.
  async capture(asin: string, pageNumber: number, silent: boolean, market: ReviewMarket = 'US', options: { known?: Map<string, string> } = {}): Promise<ReviewPage> {
    const first = await this.captureOnce(asin, pageNumber, silent, market, options);
    if (first.status !== 'login' || !silent) return first;
    const renewed = await this.refreshSession(asin, market);
    console.log(`评论登录状态${renewed === 'ready' ? '已在隐藏浏览器中自动续期' : '续期失败（需要人工登录）'}：${asin}`);
    return renewed === 'ready' ? this.captureOnce(asin, pageNumber, silent, market, options) : first;
  }
  async refreshSession(asin: string, market: ReviewMarket = 'US'): Promise<ReviewPage['status']> {
    await this.close();
    const profile = path.join(this.directory, 'review-browser-profile');
    const front = await frontmostPid();
    const context = await chromium.launchPersistentContext(profile, browserOptions(market, true));
    try {
      const page = context.pages()[0] || await context.newPage();
      // Out of sight at once: off the screen edge, hidden like ⌘H, and focus back to the user's app.
      try { const cdp = await context.newCDPSession(page); const { windowId } = await cdp.send('Browser.getWindowForTarget'); await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 20000, top: 20000 } }); await cdp.detach(); } catch { /* cosmetic */ }
      const pid = await chromePid(profile); if (pid) await hidePid(pid); if (front) await activatePid(front);
      await page.goto(reviewUrl(asin, 1, market), { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.locator('[data-hook="review"], article.arp-review, #cm_cr-review_list, #customerReviews, [data-testid="arp-reviews"], #ap_email, #ap_email_login, #ap_password, #captchacharacters, #challenge-container').first().waitFor({ timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(3000);
      return (await page.evaluate(readReviewPage)).status;
    } catch { return 'login'; }
    finally { await context.close().catch(() => {}); }
  }
  async captureOnce(asin: string, pageNumber: number, silent: boolean, market: ReviewMarket = 'US', options: { known?: Map<string, string> } = {}): Promise<ReviewPage> {
    const known = options.known ?? new Map<string, string>();
    await this.open(!silent, market);
    const page = this.page!;
    const response = await page.goto(reviewUrl(asin, pageNumber, market), { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (response && response.status() >= 500) throw new Error(`HTTP ${response.status()}`);
    await page.locator('[data-hook="review"], article.arp-review, #cm_cr-review_list, #customerReviews, [data-testid="arp-reviews"], #ap_email, #ap_email_login, #ap_password, #captchacharacters, #challenge-container').first().waitFor({ timeout: 12000 }).catch(() => {});
    let raw = await page.evaluate(readReviewPage);
    if (raw.status !== 'ready') return { status: raw.status, title: '', summary: null, entries: [], hasNext: false, listLoaded: false };
    const actualUrl = new URL(page.url());
    if (actualUrl.hostname !== reviewHost(market) || actualUrl.pathname.match(/\/product-reviews\/([A-Z0-9]{10})/)?.[1] !== asin || (raw.productAsin && raw.productAsin !== asin)) throw new Error('评论页站点或 ASIN 不符，已停止记录');
    const controls: [string, string, string][] = [['sort-order-dropdown', 'sortBy', 'recent'], ['reviewer-type-dropdown', 'reviewerType', 'all_reviews'], ['star-count-dropdown', 'filterByStar', 'all_stars'], ['media-type-dropdown', 'mediaType', 'all_contents'], ['format-type-dropdown', 'formatType', 'current_format']];
    for (const [id, name, value] of controls) {
      const select = page.locator(`#${id}, select[name="${name}"]`).first();
      if (await select.count() && await select.inputValue() !== value) {
        await select.selectOption(value); await page.waitForTimeout(1200);
      }
    }
    // Load every review of the current variant: Amazon now appends 10 at a time behind "Show 10 more reviews".
    // Above 100 written reviews only the newest are read, down to reviews already known (incremental mode).
    const cards = page.locator('[data-hook="review"], article.arp-review');
    const writtenNow = exactReviewCount((await page.locator('[data-hook="cr-filter-info-review-rating-count"], .arp-review-count').first().innerText({ timeout: 5000 }).catch(() => '')).trim(), 'reviews');
    const mode = reviewMode(writtenNow);
    let before = 0;
    await expandAllReviews({
      count: () => cards.count(),
      click: async () => {
        if (mode === 'incremental' && incrementalDone(await cards.evaluateAll(els => els.map(e => e.getAttribute('data-review-id') || e.id.replace(/^arp-review-/, ''))), known)) return false;
        const more = page.locator('[data-hook="show-more-button"]:visible, [data-testid="arp-load-more-reviews"]:visible').first();
        if (!await more.isVisible().catch(() => false)) return false;
        before = await cards.count(); await more.click(); return true;
      },
      pause: async () => {
        for (let waited = 0; waited < 8000 && await cards.count() <= before; waited += 300) await page.waitForTimeout(300);
        await page.waitForTimeout(5000 + Math.floor(Math.random() * 4001));
      },
    });
    // Expand collapsed review bodies before text extraction and screenshot capture.
    for (const card of await page.locator('[data-hook="review"]:visible, article.arp-review:visible').all()) {
      const expand = card.locator('[data-hook="review-body"] .a-expander-prompt, .review-text .a-expander-prompt, .reviewText .a-expander-prompt').first();
      if (await expand.isVisible().catch(() => false)) await expand.click().catch(() => {});
    }
    raw = await page.evaluate(readReviewPage);
    if (!allReviewFilters(raw.filters)) throw new Error('未能核对评论筛选，请在评论浏览器中选择 All reviewers / All stars / Text, image, video / 当前款式');
    const capturedAt = new Date().toISOString();
    const summary: ReviewSummary = { asin, capturedAt, average: reviewStars(raw.averageRaw),
      ratingsTotal: exactReviewCount(raw.ratingsRaw, 'ratings'), ratingsRaw: raw.ratingsRaw, writtenTotal: exactReviewCount(raw.writtenRaw, 'reviews'), writtenRaw: raw.writtenRaw,
      stars: starShares(raw.histogram), filters: raw.filters, filtersVerified: true, ratingOnlyEstimate: null, image: null, warning: null };
    summary.ratingOnlyEstimate = ratingOnlyEstimate(summary);
    if (summary.ratingsTotal == null || summary.writtenTotal == null) summary.warning = '未取得准确的 ratings 或文字评论总数，新增数量保持未知';
    if (pageNumber === 1) {
      try {
        // Mark the smallest visible ancestor holding the histogram and ratings heading (or ARP summary block).
        await page.evaluate(() => {
          const histogram = [...document.querySelectorAll('#histogramTable')].find(e => e.getClientRects().length > 0);
          let node = histogram?.parentElement;
          while (node && !node.querySelector('[data-hook="total-review-count"]')) node = node.parentElement;
          const arp = [...document.querySelectorAll('[data-testid="ratings-histogram-view"]')].find(e => e.getClientRects().length > 0);
          (node || arp)?.setAttribute('data-review-summary-capture', 'true');
        });
        summary.image = await this.image(asin, page.locator('[data-review-summary-capture="true"]').first(), capturedAt);
      } catch { summary.warning = [summary.warning, '星级分布截图保存失败'].filter(Boolean).join('；'); }
    }
    const entries: ReviewEntry[] = [];
    for (const r of raw.entries) {
      if (!/^R[A-Z0-9]+$/.test(r.reviewId)) throw new Error('评论缺少可靠的唯一 ID，已停止翻页');
      const kind = reviewKind(r.badges, r.body, r.title);
      const entry: ReviewEntry = { ...r, asin, capturedAt, rating: reviewStars(r.ratingRaw), date: reviewDate(r.dateRaw),
        kind, vine: kind === 'VINE', verifiedPurchase: verifiedPurchase(r.badges),
        url: `https://${reviewHost(market)}/gp/customer-reviews/${r.reviewId}`, image: null, warning: null };
      const missing = [entry.rating == null ? '星级' : '', !entry.date ? '日期' : '', !entry.title ? '标题' : '', !entry.body && !entry.hasMedia ? '正文' : ''].filter(Boolean);
      if (missing.length) entry.warning = `未取得：${missing.join('、')}`;
      // Incremental mode: an unchanged known review keeps its earlier screenshot.
      if (mode === 'incremental' && known.get(r.reviewId) === reviewSignature(entry)) { entries.push(entry); continue; }
      try { entry.image = await this.image(asin, page.locator(`[data-hook="review"][id="${r.reviewId}"], [data-review-id="${r.reviewId}"], [id="arp-review-${r.reviewId}"]`).first(), capturedAt); }
      catch { entry.warning = [entry.warning, '本次评论截图保存失败，文字记录保留'].filter(Boolean).join('；'); }
      entries.push(entry);
    }
    // Merged listings: ratings are family-wide, so also read the family's written-review count once.
    if (raw.filters.format === 'current_format') {
      try {
        const written = page.locator('[data-hook="cr-filter-info-review-rating-count"], .arp-review-count').first();
        const currentText = (await written.innerText()).trim();
        await page.locator('#format-type-dropdown, select[name="formatType"]').first().selectOption('all_formats');
        for (let waited = 0; waited < 10000 && (await written.innerText().catch(() => currentText)).trim() === currentText; waited += 300) await page.waitForTimeout(300);
        summary.familyWrittenRaw = (await written.innerText()).trim();
        summary.familyWrittenTotal = exactReviewCount(summary.familyWrittenRaw, 'reviews');
        summary.ratingOnlyEstimate = ratingOnlyEstimate(summary);
      } catch { summary.warning = [summary.warning, '未取得同系列文字评论总数，点星数量保持未知'].filter(Boolean).join('；'); }
    }
    // Every review is on this one page now; there is no next page to visit.
    return { status: 'ready', title: raw.title, summary, entries, hasNext: false, listLoaded: raw.listLoaded, mode };
  }
}
