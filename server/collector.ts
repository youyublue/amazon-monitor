import { chromium } from 'playwright';
import type { BrowserContext, Page } from 'playwright';
import path from 'node:path';
import { cpSync, existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { Market, Observation, RawPage, Settings } from '../shared/types.ts';
import { marketConfig, marketFromHost, pageRules, productUrl, type PageRules } from '../shared/markets.ts';
import { failedObservation, pageShowsMarketCurrency, parseObservation } from './domain.ts';
import { showWindowBanner } from './window-banner.ts';
import { recognize, supplementFromOcr } from './ocr.ts';
import { zipFor } from './settings.ts';
import { evidenceName, storeJpeg } from './screenshot-store.ts';
import { activatePid, chromePid, frontmostPid, hidePid, unhidePid } from './focus.ts';

// Runs in the page. Only visible product/offer regions are read; hidden variants,
// recommendations and credit-card offers are excluded. Reference prices are kept separately.
export function readProductPage(rules: PageRules): RawPage {
  const money = new RegExp(rules.currencyToken, 'i');
  const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const find = (selector: string, root: ParentNode = document) => [...root.querySelectorAll(selector)].find(visible) as HTMLElement | undefined;
  const text = (selector: string, root: ParentNode = document) => find(selector, root)?.innerText.trim() || '';
  const priceIn = (root?: Element) => {
    if (!root) return '';
    const el = [...root.querySelectorAll('.a-price:not(.a-text-price)')].find(visible);
    const accessible = el?.querySelector('.a-offscreen')?.textContent?.trim();
    if (accessible) return accessible;
    const symbol = el?.querySelector('.a-price-symbol')?.textContent?.trim();
    const whole = el?.querySelector('.a-price-whole')?.textContent?.replace(/[^\d,]/g, '').replace(/,$/, '');
    const fraction = el?.querySelector('.a-price-fraction')?.textContent?.trim();
    // Yen prices have no fraction element; other currencies always show two digits.
    return symbol && whole && (!fraction || /^\d{2}$/.test(fraction)) ? `${symbol}${whole}${fraction ? '.' + fraction : ''}` : '';
  };
  const buybox = find('#buybox');
  const regular = buybox && [...buybox.querySelectorAll('[data-a-accordion-row-name], .a-accordion-row-container')].find(e => visible(e) && new RegExp(`^(?:${rules.regularLabels})`, 'i').test((e as HTMLElement).innerText.trim()));
  const prime = find('#primeSavingsUpsellAccordionRow');
  const priceRoot = find('#corePriceDisplay_desktop_feature_div') || find('#corePrice_feature_div');
  const isStruck = (el: Element) => [el, ...el.querySelectorAll('span, s, del')].some(node =>
    node.matches('s, del') || node.getAttribute('data-a-strike') === 'true' || getComputedStyle(node).textDecorationLine.includes('line-through'));
  const references = priceRoot ? [...priceRoot.querySelectorAll('.a-text-price, [data-a-strike="true"], [style*="line-through"], s, del')].filter(el => visible(el) && isStruck(el)).map(el => {
    let row = el.parentElement;
    let label: string | undefined;
    for (let depth = 0; row && depth < 4; depth++, row = row.parentElement) {
      const rowText = (row as HTMLElement).innerText.trim().replace(/\s+/g, ' ');
      if (rowText.length > 220) continue;
      label = rowText.match(new RegExp(`(${rules.referenceLabels})\\s*[:：]`, 'iu'))?.[1]
        || rowText.match(new RegExp(`^([\\p{L}\\p{M}\\s.\\-]{2,40})[:：]\\s*(?:${rules.currencyToken})`, 'iu'))?.[1].trim();
      if (label) break;
    }
    return { label, text: el.querySelector('.a-offscreen')?.textContent?.trim() || (el as HTMLElement).innerText.trim() };
  }).filter(item => item.text && money.test(item.text)) : [];
  const reference = references.find(item => item.label) || references[0];
  const dealSelectors = '[id*="dealBadge"], [id*="DealBadge"], #primeSavingsUpsellCaption_feature_div, #primeExclusivePricingMessage_feature_div, .dealBadge';
  const dealTexts = [...document.querySelectorAll(dealSelectors)].filter(visible).map(e => (e as HTMLElement).innerText.trim()).filter(t => new RegExp(rules.dealWords, 'i').test(t) && t.length < 350);
  const buyboxDealLabels = buybox ? [...buybox.querySelectorAll('strong, span, div, h4, h5, h6')]
    .filter(visible).map(e => (e as HTMLElement).innerText.trim())
    .filter(t => /^(?:Lightning Deal|Best Deal|7[- ]Day Deal|Prime Member Price)$/i.test(t)) : [];
  dealTexts.push(...buyboxDealLabels);
  if (prime && !dealTexts.some(t => /prime/i.test(t))) dealTexts.push('Prime Member Price');
  // Short texts in the product block that may be a deal's countdown or claimed share (classified in classifyPromotions).
  const productBlock = document.querySelector('#ppd') || document.querySelector('#centerCol');
  const dealSignals = dealTexts.length && productBlock ? [...new Set([...productBlock.querySelectorAll('span, div')].filter(visible)
    .map(e => (e as HTMLElement).innerText.trim().replace(/\s+/g, ' ')).filter(t => t.length > 0 && t.length < 60 && /%|\d:\d\d|ends|endet|termina|終了/i.test(t)))].slice(0, 12) : [];
  const couponTexts = [...document.querySelectorAll('#couponTextpctch, .couponLabelText, #vpcButton, #promoPriceBlockMessage_feature_div, #couponsInBuybox_feature_div')].filter(visible).map(e => (e as HTMLElement).innerText.trim().replace(/\s+/g, ' ')).filter(t => new RegExp(rules.couponWords, 'i').test(t) && t.length < 800);
  const uniqueCoupons = [...new Set(couponTexts)].filter((t, _, all) => !all.some(other => other !== t && other.includes(t)));
  const codeTexts = [...document.querySelectorAll('#promotions_feature_div, #promoPriceBlockMessage_feature_div, #promotionPriceBlockMessage_feature_div, #applicablePromotionList')]
    .filter(visible).map(e => (e as HTMLElement).innerText.trim().replace(/\s+/g, ' '))
    .filter(t => /\b(?:promo(?:tion)?|claim|discount)\s+code\b|\b(?:with|use|apply|enter)\s+(?:the\s+)?(?:promo(?:tion)?\s+)?code\b|优惠码|折扣码|Aktionscode|Gutscheincode/i.test(t) && t.length < 800);
  // Amazon also shows automatic checkout discounts without a literal code.
  // Keep the exact visible offer text, scoped to this product's centre column.
  const checkoutOffers = new Map<string, string>();
  for (const el of document.querySelectorAll('#centerCol span, #centerCol div, #centerCol li, #centerCol p')) {
    if (!visible(el)) continue;
    const offer = (el as HTMLElement).innerText.trim().replace(/\s+/g, ' ');
    const match = offer.match(/^(?:Save\s+(\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout(?:\s+Terms|\s+Shop items\s*[>›»]?)?|(?:Spare|Sparen Sie)\s+(\d+(?:[.,]\d+)?\s*%|\d+(?:[.,]\d{1,2})?\s*€)\s+an der Kasse(?:\s+Bedingungen)?)$/i);
    const amount = match?.[1] || match?.[2];
    if (amount && offer.length > (checkoutOffers.get(amount)?.length || 0)) checkoutOffers.set(amount, offer);
  }
  const checkoutTexts = [...checkoutOffers.values()];
  // "Free bonus item when you buy 1 select item(s)": keep the whole offer line around the green label.
  // The green badge is a <label> inside the promotion item; read the whole item line.
  const giftTexts = [...new Set([...document.querySelectorAll('#centerCol label, #centerCol span')].filter(visible)
    .filter(e => /^free bonus item$/i.test((e as HTMLElement).innerText.trim()))
    .map(e => ((e.closest('[data-csa-c-type="item"]') || e.parentElement) as HTMLElement).innerText.trim().replace(/\s+/g, ' ').slice(0, 200)))];
  const body = document.body.innerText.slice(0, 1500);
  const blocked = Boolean(find('#captchacharacters, form[action*="validateCaptcha"], #challenge-container')) || /enter the characters you see|verify you are (?:a )?human|robot check|automated access|入力された文字|ロボットではありません|no soy un robot|introduce los caracteres/i.test(body);
  const title = text('#productTitle');
  // Best Sellers Rank sits in a collapsed product-details expander, so it is read
  // from the DOM text rather than requiring the row to be visible.
  const bsrRow = [...document.querySelectorAll('#prodDetails tr, #productDetails_detailBullets_sections1 tr, #detailBulletsWrapper_feature_div li, #detailBullets_feature_div li')]
    .find(e => new RegExp(rules.bsrLabel, 'i').test(e.textContent || ''));
  // Japanese product points look like "218pt (1%)"; site-wide point campaign banners never match.
  const pointsText = rules.readPoints
    ? [...document.querySelectorAll('#points_feature_div, #pointsInsideBuyBox_feature_div, #buybox [id*="points"], #corePriceDisplay_desktop_feature_div')]
        .map(e => (e as HTMLElement).innerText.replace(/\s+/g, ' ').match(/[\d,]+\s*pt\s*\(\d+(?:\.\d+)?%\)/)?.[0] || '')
        .find(Boolean) || ''
    : '';
  const account = text('#nav-link-accountList-nav-line-1');
  // This function is serialized into Chrome by page.evaluate, so offer selection
  // must stay inside it rather than reference a server-side helper.
  const selectedPrice = prime
    ? { priceText: priceIn(regular), priceBasis: 'regular' as const }
    : { priceText: priceIn(priceRoot), priceBasis: 'display' as const };
  return {
    url: location.href, selectedAsin: (document.querySelector('#ASIN') as HTMLInputElement | null)?.value || null,
    title, image: (find('#landingImage') as HTMLImageElement | undefined)?.src || null,
    locationText: text('#nav-global-location-popover-link'),
    ...selectedPrice, memberPriceText: priceIn(prime),
    referencePriceText: reference?.text || '', referencePriceLabel: reference?.label, strikethroughPresent: priceRoot && priceIn(priceRoot) ? Boolean(reference) : null,
    ratingText: find('#acrPopover')?.getAttribute('title') || text('#averageCustomerReviews .a-icon-alt'),
    countText: text('#acrCustomerReviewText'), bylineText: text('#bylineInfo'), bsrText: (bsrRow?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 600), pointsText, couponTexts: uniqueCoupons, dealTexts: [...new Set(dealTexts)], dealSignals, codeTexts: [...new Set(codeTexts)], checkoutTexts, giftTexts,
    availabilityText: text('#availability'), productLoaded: Boolean(title),
    promotionRegionLoaded: Boolean(buybox && priceRoot), blocked,
    signedIn: Boolean(account && !/sign in|anmelden|ログイン|identif[ií]cate/i.test(account)),
  };
}

// Chrome's page cache otherwise grows to about 1 GB per profile; logins live elsewhere and are kept.
export const chromeCacheLimit = '--disk-cache-size=104857600';
// Profile of the real Chrome shared by the marketplaces that need one (Germany, Mexico).
export const sharedProfileDir = 'browser-profile-real';
// Amazon's sign-in cookies (at-, sess-at-, x-, sst- for each site's acbXX or .com's main). Prices are read as a
// buyer who is not signed in, and a bot visiting while signed in puts the account at risk, so the price
// browsers drop them before every product; the review browser keeps its own sign-in.
export const amazonSignInCookie = /^(?:at|sess-at|x|sst)-(?:acb[a-z]{2}|main)$/;
export class Collector {
  context: BrowserContext | null = null;
  page: Page | null = null;
  market: Market | null = null;
  visible: boolean | null = null;
  // A real (non-headless) Chrome kept hidden like ⌘H: Amazon.de gets a normal browser, the user sees
  // no window. Hidden windows are not drawn, so screenshots are rendered from a page snapshot instead.
  background = false;
  // The real Chrome needed by Germany and Mexico: one hidden browser for both, one tab per marketplace,
  // kept between runs (each launch shows a window for a moment and takes focus).
  shared: { context: BrowserContext; pages: Map<Market, Page>; background: boolean } | null = null;
  focus = { frontmost: frontmostPid, activate: activatePid, hide: hidePid, unhide: unhidePid, pidOf: chromePid };
  renderer: import('playwright').Browser | null = null;
  verificationAsin: string | null = null;
  directory: string;
  lastVisit = 0;
  constructor(directory: string) { this.directory = directory; }
  async open(market: Market = 'US', visible = true, background = false) {
    if (this.context && this.market === market && this.visible === visible) {
      if (!this.page || this.page.isClosed()) this.page = this.context.pages().find(page => !page.isClosed()) || await this.context.newPage();
      if (visible && this.background !== background) await this.setBackground(background);
      if (visible && !background) await this.page.bringToFront();
      return;
    }
    if (this.context) await this.close();
    const useShared = visible && marketConfig[market].requiresVisible;
    if (useShared && this.shared) {
      this.context = this.shared.context; this.market = market; this.visible = true; this.background = this.shared.background;
      this.page = await this.marketTab(market);
      if (this.background !== background) await this.setBackground(background);
      if (!background) await this.page.bringToFront();
      return;
    }
    const front = visible && background ? await this.focus.frontmost() : null;
    const context = await this.launch(market, visible);
    this.context = context; this.market = market; this.visible = visible; this.background = false;
    if (useShared) {
      this.shared = { context, pages: new Map(), background: false };
      this.page = await this.marketTab(market);
    } else this.page = context.pages()[0] || await context.newPage();
    if (visible && background) { await this.setBackground(true); if (front) await this.focus.activate(front); }
    context.on('close', () => {
      if (this.context === context) { this.context = null; this.page = null; this.market = null; this.visible = null; this.verificationAsin = null; }
      if (this.shared?.context === context) this.shared = null;
    });
  }
  // The shared browser's tab for a marketplace, with that marketplace's language and timezone.
  async marketTab(market: Market): Promise<Page> {
    const shared = this.shared!; const existing = shared.pages.get(market);
    if (existing && !existing.isClosed()) return existing;
    const used = new Set(shared.pages.values());
    let page = shared.context.pages().find(p => !p.isClosed() && !used.has(p));
    if (!page) {
      // A new tab brings Chrome to the front and unhides it: hide it again and give focus back.
      const front = shared.background ? await this.focus.frontmost() : null;
      page = await shared.context.newPage();
      if (shared.background) { const pid = await this.focus.pidOf(path.join(this.directory, sharedProfileDir)); if (pid) await this.focus.hide(pid); if (front) await this.focus.activate(front); }
    }
    const { locale, timezoneId } = marketConfig[market];
    await page.setExtraHTTPHeaders({ 'Accept-Language': `${locale},${locale.split('-')[0]};q=0.9` });
    // Kept attached: the overrides last as long as this session does.
    const cdp = await shared.context.newCDPSession(page);
    await cdp.send('Emulation.setLocaleOverride', { locale }).catch(() => {});
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId }).catch(() => {});
    shared.pages.set(market, page); return page;
  }
  // A failure here never stops a visit: a page still signed in is rejected by the price check anyway.
  async signOut() { await Promise.resolve().then(() => this.context?.clearCookies({ name: amazonSignInCookie })).catch(() => {}); }
  profileDir(market: Market, visible: boolean) { return visible && marketConfig[market].requiresVisible ? sharedProfileDir : marketConfig[market].profileDir; }
  async launch(market: Market, visible: boolean): Promise<BrowserContext> {
    const config = marketConfig[market]; const dir = path.join(this.directory, this.profileDir(market, visible));
    if (dir.endsWith(sharedProfileDir)) {
      // First use: start from the German profile so its cookies and delivery address carry over.
      const seed = path.join(this.directory, marketConfig.DE.profileDir);
      if (!existsSync(dir) && existsSync(seed)) cpSync(seed, dir, { recursive: true, filter: source => !/(?:^|\/)(?:Singleton\w*|Cache|Code Cache)$/.test(source) });
      return chromium.launchPersistentContext(dir, { channel: 'chrome', headless: false, viewport: { width: 1440, height: 1000 }, chromiumSandbox: true, args: [chromeCacheLimit] });
    }
    return chromium.launchPersistentContext(dir, {
      channel: 'chrome', headless: !visible, locale: config.locale, timezoneId: config.timezoneId,
      viewport: { width: 1440, height: 1000 }, chromiumSandbox: true, args: [chromeCacheLimit],
    });
  }
  // Ends a visit. The shared hidden browser stays (its tab parked on a blank page) for the next run.
  async close() {
    const context = this.context; const page = this.page; const background = this.background;
    const shared = Boolean(context && this.shared?.context === context);
    this.context = null; this.page = null; this.market = null; this.visible = null; this.background = false; this.verificationAsin = null;
    const renderer = this.renderer; this.renderer = null; await renderer?.close().catch(() => {});
    if (shared && background) {
      // Leave the heavy product page so the idle hidden browser holds little memory until the next run.
      if (page && !page.isClosed()) await page.goto('about:blank', { timeout: 10000 }).catch(() => {});
      return;
    }
    if (shared) this.shared = null;
    await context?.close().catch(() => {});
  }
  async shutdown() { await this.close(); const shared = this.shared; this.shared = null; await shared?.context.close().catch(() => {}); }
  // Background: hide the browser app (and park its window at the screen edge in case it is ever unhidden).
  // Foreground (verification): unhide it and put the window back on screen.
  async setBackground(background: boolean) {
    if (!this.context || !this.page || !this.market) return;
    const pid = await this.focus.pidOf(path.join(this.directory, this.profileDir(this.market, true)));
    if (!background && pid) await this.focus.unhide(pid);
    try {
      const cdp = await this.context.newCDPSession(this.page);
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: background ? { left: 20000, top: 20000 } : { left: 80, top: 60 } });
      await cdp.detach().catch(() => {});
    } catch { /* Placement is cosmetic; collection continues in whatever window position Chrome keeps. */ }
    if (background && pid) await this.focus.hide(pid);
    this.background = background; if (this.shared?.context === this.context) this.shared.background = background;
  }
  // A hidden window is not drawn, so the page is saved as a self-contained snapshot (MHTML) and a
  // headless Chrome renders that local file; it never contacts Amazon (scripts off, network blocked).
  async snapshotScreenshot(filename: string) {
    const cdp = await this.context!.newCDPSession(this.page!);
    const { data } = await cdp.send('Page.captureSnapshot', { format: 'mhtml' });
    await cdp.detach().catch(() => {});
    const archive = `${filename}.mhtml`;
    try {
      await writeFile(archive, data);
      this.renderer ??= await chromium.launch({ channel: 'chrome', headless: true });
      const view = await this.renderer.newPage({ viewport: { width: 1440, height: 1000 }, javaScriptEnabled: false });
      try {
        await view.route('**/*', route => /^(?:file|cid|data):/.test(route.request().url()) ? route.continue() : route.abort());
        await view.goto(pathToFileURL(archive).href, { waitUntil: 'load', timeout: 30000 });
        await view.screenshot({ path: filename, animations: 'disabled' });
      } finally { await view.close().catch(() => {}); }
    } finally { await rm(archive, { force: true }); }
  }
  async openForVerification(asin: string, market: Market): Promise<{ url: string }> {
    this.verificationAsin = null;
    const host = marketConfig[market].host;
    const targetUrl = productUrl(market, asin);
    const previousUrl = this.page && !this.page.isClosed() ? this.page.url() : undefined;
    const wasVisible = this.visible === true && this.market === market;
    const relevantUrl = (value: string | undefined) => {
      try {
        const url = new URL(value || '');
        return url.protocol === 'https:' && url.hostname === host &&
          (url.pathname.includes(`/dp/${asin}`) || /captcha|challenge/i.test(url.pathname));
      } catch { return false; }
    };
    await this.open(market, true);
    await this.signOut();
    const page = this.page;
    if (!page || page.isClosed()) throw new Error('采集浏览器未能打开页面，请重试');
    const currentText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    if (!wasVisible || !relevantUrl(page.url()) || !currentText.trim()) {
      const target = relevantUrl(previousUrl) ? previousUrl! : targetUrl;
      try { await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 20000 }); }
      catch (error) { throw new Error(`验证页打开失败（${market} ${asin}）：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`); }
    }
    await page.bringToFront();
    const visibleText = await page.locator('body').innerText({ timeout: 10000 }).catch(() => '');
    if (!visibleText.trim()) throw new Error(`验证窗口仍是空白页（${market} ${asin}）；请稍后重试或查看本次留存截图`);
    await showWindowBanner(page, '星图 · 价格采集窗口：只处理验证码，不要登录亚马逊账号');
    this.verificationAsin = asin;
    return { url: page.url() };
  }
  async finish(observation: Observation): Promise<Observation> {
    // OCR reads the lossless PNG; only the compressed JPEG is kept as evidence.
    const shots = path.join(this.directory, 'screenshots');
    const filename = path.join(shots, observation.day, `.capture-${randomUUID()}.png`);
    try {
      await mkdir(path.dirname(filename), { recursive: true });
      await this.takeScreenshot(filename);
      const image = evidenceName(observation.day, observation.asin, await readFile(filename));
      await storeJpeg(filename, path.join(shots, image));
      observation.evidence = { image, ocr: [], warning: null, sources: {} };
    } catch { await rm(filename, { force: true }); observation.evidence = { image: '', ocr: [], warning: '本次截图保存失败；网页字段记录仍保留', sources: {} }; return observation; }
    try { return await this.recognizeEvidence(observation, filename); } finally { await rm(filename, { force: true }); }
  }
  async takeScreenshot(filename: string) {
    if (this.background) await this.snapshotScreenshot(filename);
    else await this.page!.screenshot({ path: filename, animations: 'disabled' });
  }
  async recognizeEvidence(observation: Observation, filename: string): Promise<Observation> {
    const image = observation.evidence!.image;
    if (observation.raw && ['complete', 'partial'].includes(observation.status)) {
      try {
        const lines = await recognize(filename, this.directory);
        const { raw, sources } = supplementFromOcr(observation.raw, lines);
        const result = parseObservation(observation.asin, observation.zip, raw, observation.capturedAt, observation.market);
        result.raw = raw;
        result.evidence = { image, ocr: lines, sources, warning: result.missing.length ? '截图识别未能可靠补齐所有字段，缺失值保持未知' : null };
        return result;
      } catch (error) { observation.evidence!.warning = `截图已保存，本地 OCR 暂不可用：${error instanceof Error ? error.message.split('\n')[0] : '识别失败'}`; }
    }
    return observation;
  }
  async navigate(url: string) {
    const remaining = 10000 - (Date.now() - this.lastVisit);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    this.lastVisit = Date.now();
    return this.page!.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  }
  async readPage(): Promise<RawPage> {
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        const raw = await this.page!.evaluate(readProductPage, pageRules[this.market ?? 'US']);
        if (raw.productLoaded || raw.blocked || attempt === 7) return raw;
      } catch (error) {
        if (!/Execution context was destroyed|navigation/i.test(error instanceof Error ? error.message : String(error)) || attempt === 7) throw error;
      }
      await this.page!.waitForTimeout(900);
    }
    throw new Error('商品页面读取失败');
  }
  async readVerificationPage(asin: string, market: Market): Promise<RawPage | null> {
    const started = Date.now();
    let challenge: { page: Page; raw: RawPage } | null = null;
    do {
      const tabs = [...new Set([this.page, ...(this.context?.pages?.() || [])])];
      for (const tab of tabs) {
        if (!tab || tab.isClosed()) continue;
        let raw: RawPage;
        try { raw = tab === this.page ? await this.readPage() : await tab.evaluate(readProductPage, pageRules[market]); }
        catch { continue; }
        let correctSite = false;
        try {
          const current = new URL(raw.url);
          correctSite = current.protocol === 'https:' && marketFromHost(current.hostname) === market;
        } catch { /* Ignore unrelated tabs. */ }
        if (raw.productLoaded && correctSite && raw.selectedAsin === asin) {
          this.page = tab;
          return raw;
        }
        if (raw.blocked && correctSite && !challenge) challenge = { page: tab, raw };
      }
      if (Date.now() - started >= 15000) break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    } while (true);
    if (challenge) { this.page = challenge.page; return challenge.raw; }
    return null;
  }
  async verificationStatus(asin: string, market: Market) {
    if (this.context && (!this.page || this.page.isClosed())) this.page = this.context.pages().find(page => !page.isClosed()) || null;
    const open = Boolean(this.context && this.page && !this.page.isClosed());
    if (!open) return { open: false, visible: false, pages: [] };
    const pages = await Promise.all(this.context!.pages().filter(page => !page.isClosed()).map(async (page, index) => {
      try {
        const raw = await page.evaluate(readProductPage, pageRules[market]);
        const url = new URL(raw.url);
        if (url.protocol !== 'https:' || marketFromHost(url.hostname) !== market) return { index: index + 1, selected: page === this.page, state: 'other', url: '', asin: null, location: '', price: '' };
        return {
          index: index + 1, selected: page === this.page,
          state: raw.blocked ? 'verification' : raw.productLoaded && raw.selectedAsin === asin ? 'product' : raw.productLoaded ? 'other' : 'loading',
          url: raw.url, asin: raw.selectedAsin, location: raw.locationText, price: raw.priceText,
        };
      } catch { return { index: index + 1, selected: page === this.page, state: 'loading', url: '', asin: null, location: '', price: '' }; }
    }));
    return { open: true, visible: this.visible === true, pages };
  }
  // Amazon can show another currency (e.g. USD on amazon.de); switch once to the marketplace currency.
  async ensureCurrency(market: Market) {
    const page = this.page!; const currency = marketConfig[market].currency;
    if (await page.locator(`a[href="#switch-currency=${currency}"][aria-current="true"]`).count()) return;
    await page.locator('#icp-nav-flyout').hover({ timeout: 7000 });
    await page.locator(`a[href="#switch-currency=${currency}"]:visible`).first().click({ timeout: 7000 });
    await page.waitForURL(url => new URL(url).searchParams.get('currency') === currency, { timeout: 20000 });
    for (let attempt = 0; attempt < 20; attempt++) {
      const raw = await this.readPage();
      if (pageShowsMarketCurrency(raw.priceText, market)) return;
      if (raw.blocked) return;
      await page.waitForTimeout(900);
    }
    throw new Error(`${marketConfig[market].label}${currency} 报价尚未加载`);
  }
  async captureMainImage(): Promise<Buffer> {
    if (!this.page || this.page.isClosed()) throw new Error('商品页面尚未打开');
    return this.page.locator('#landingImage:visible').first().screenshot({ animations: 'disabled', timeout: 10000 });
  }
  async lookupImage(asin: string, market: Market): Promise<{ image: Buffer; title: string; bylineText?: string } | null> {
    await this.open(market, false);
    const response = await this.navigate(productUrl(market, asin));
    if (response && response.status() >= 400) return null;
    await this.page!.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
    await this.page!.waitForTimeout(1200);
    const raw = await this.readPage();
    if (raw.blocked || !raw.productLoaded || raw.selectedAsin !== asin || !raw.image) return null;
    try { if (marketFromHost(new URL(raw.url).hostname) !== market) return null; } catch { return null; }
    return { image: await this.captureMainImage(), title: raw.title, bylineText: raw.bylineText };
  }
  async capture(asin: string, settings: Settings, market: Market = 'US'): Promise<Observation> {
    // Amazon.de repeatedly serves its access-verification page to headless Chrome.
    // Keep German price visits in the same real-Chrome profile across scheduled runs; in silent mode
    // that browser is hidden so it does not interrupt work on the Mac.
    const visible = marketConfig[market].requiresVisible || !settings.silent;
    const background = visible && settings.silent;
    // A verification page is deliberately visible even when scheduled capture is silent.
    // Read that same page first: relaunching headless or navigating again can trigger a new challenge.
    if (this.verificationAsin === asin && this.context && this.market === market && this.visible === true && (!this.page || this.page.isClosed())) {
      this.page = this.context.pages().find(page => !page.isClosed()) || null;
    }
    const verificationWindow = this.verificationAsin === asin && this.context && this.page && !this.page.isClosed() && this.market === market && this.visible === true;
    // Keep the same visible context for later products in this marketplace
    // after the user has opened the dedicated verification browser.
    const manualVisibleContext = this.verificationAsin !== null && this.context && this.page && !this.page.isClosed() && this.market === market && this.visible === true;
    if (!manualVisibleContext && (!this.context || !this.page || this.page.isClosed() || this.market !== market || this.visible !== visible || this.background !== background)) await this.open(market, visible, background);
    const page = this.page!;
    await this.signOut();
    const zip = zipFor(settings, market);
    const url = productUrl(market, asin);
    const rejectCookies = async () => { const label = marketConfig[market].cookieRejectLabel; if (label) await page.getByRole('button', { name: label, exact: true }).first().click({ timeout: 2500 }).catch(() => {}); };
    let raw: RawPage | null = verificationWindow ? await this.readVerificationPage(asin, market) : null;
    if (!raw) {
      const response = await this.navigate(url);
      if (response && response.status() >= 500) throw new Error(`临时服务器错误 HTTP ${response.status()}`);
      if (response?.status() === 404) return this.finish(failedObservation(asin, zip, '商品页面不存在（HTTP 404）；请核对站点与 ASIN', 'failed', new Date().toISOString(), market));
      await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1200);
      await rejectCookies();
      raw = await this.readPage();
    }
    if (raw.blocked) return this.finish(parseObservation(asin, zip, raw, new Date().toISOString(), market));
    if (raw.productLoaded && !new RegExp(`\\b${zip}\\b`).test(raw.locationText)) {
      try {
        await page.locator('#nav-global-location-popover-link').click({ timeout: 7000 });
        // The popover builds its inputs after opening; typing earlier is lost. Japan splits the code (3 + 4 digits).
        await page.locator('#GLUXZipUpdateInput, #GLUXZipUpdateInput_0').first().waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(800);
        const single = page.locator('#GLUXZipUpdateInput');
        if (await single.isVisible().catch(() => false)) await single.fill(zip, { timeout: 7000 });
        else {
          const [first, second] = zip.split('-');
          await page.locator('#GLUXZipUpdateInput_0').fill(first, { timeout: 7000 });
          await page.locator('#GLUXZipUpdateInput_1').fill(second || '', { timeout: 7000 });
        }
        const applied = page.waitForResponse(response => /\/glow\/address-change/.test(response.url()), { timeout: 10000 }).catch(() => null);
        await page.locator('#GLUXZipUpdate').click({ timeout: 7000 });
        await applied;
        const confirm = page.locator('#GLUXConfirmClose:visible').first();
        await confirm.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
        if (await confirm.isVisible()) await confirm.click();
        await this.navigate(url);
        await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await rejectCookies();
        raw = await this.readPage();
        // Amazon.co.jp can apply the new address only after a later page load; reload up to twice.
        for (let retry = 0; retry < 2 && raw.productLoaded && !raw.blocked && !new RegExp(`\\b${zip}\\b`).test(raw.locationText); retry++) {
          await page.waitForTimeout(3000);
          await this.navigate(url);
          await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1200);
          raw = await this.readPage();
        }
      } catch (error) {
        raw = await this.readPage();
        if (!raw.blocked && !new RegExp(`\\b${zip}\\b`).test(raw.locationText)) {
          const result = parseObservation(asin, zip, raw, new Date().toISOString(), market);
          result.error = `配送邮编设置未完成：${error instanceof Error ? error.message.split('\n')[0] : '请打开采集浏览器检查'}`;
          return this.finish(result);
        }
      }
    }
    if (raw.productLoaded && !raw.blocked && raw.priceText && !pageShowsMarketCurrency(raw.priceText, market)) {
      await this.ensureCurrency(market).catch(() => {});
      raw = await this.readPage();
    }
    return this.finish(parseObservation(asin, zip, raw, new Date().toISOString(), market));
  }
  async screenshot(filename: string) {
    if (!this.page || this.page.isClosed()) return;
    await mkdir(path.dirname(filename), { recursive: true });
    await this.page.screenshot({ path: filename }).catch(() => {});
  }
}
