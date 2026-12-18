import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Market, Observation, RawPage, Settings } from '../shared/types.ts';
import { marketConfig, marketFromHost, pageRules, productUrl } from '../shared/markets.ts';
import { failedObservation, parseObservation } from './domain.ts';
import { zipFor } from './settings.ts';
import { Collector, readProductPage } from './collector.ts';

// Amazon pages for the markets switched to ego are opened in the ego browser (ego lite) the user already runs,
// in one task space of a profile that is never signed in to Amazon. No second Chrome process is started.
// One space per profile: a space keeps the profile it was created in, so the name carries the profile.
export const egoSpaceName = (profile: string) => `星图采集-${profile}`;
const marker = '__STARMAP_EGO__';
export const handedOffMessage = (profile: string) => `ego 的「${egoSpaceName(profile)}」空间正在由你操作：处理完验证后，请点页面底部的「交还给 Agent」`;

export interface EgoRequest { asin: string; market: Market; zip: string; profile: string; shot: string }
export interface EgoResult { raw?: RawPage; error?: string; zipError?: string; handedOff?: boolean; shot?: boolean; shotError?: string; url?: string }

// Every script runs inside `ego-browser nodejs`, not in this process: everything it needs is written into it.
// The prelude finds (or creates) the space and its page; a space the user controls is left alone.
export function egoSpaceScript(profile: string, spaceName: string, body: string, missingProfile = `ego 浏览器里没有名为「${profile}」的资料，请先新建`): string {
  return `
const out = (value) => console.log(${JSON.stringify(marker)} + JSON.stringify(value));
try {
  const profile = (await profiles()).find(p => p.name === ${JSON.stringify(profile)});
  if (!profile) throw new Error(${JSON.stringify(missingProfile)});
  // A profile can only be given when the space is created; later runs resume the space by its id.
  const space = (await listTaskSpaces()).find(s => s.name === ${JSON.stringify(spaceName)});
  if (space && space.profileId !== profile.id) throw new Error(${JSON.stringify(`ego 里的「${spaceName}」空间不在「${profile}」资料里，请在 ego 里关闭这个空间，下次采集会自动重建`)});
  if (space && space.ownership !== "agent") out({ handedOff: true });
  else {
    const task = space ? await taskSpace(space.id) : await taskSpace(${JSON.stringify(spaceName)}, { profileId: profile.id });
    const pages = await task.pages();
    const page = pages.find(p => p.label === "p1") || pages[0] || await task.newPage();
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }).catch(() => {});
${body}
  }
} catch (error) { out({ error: String(error && error.message || error).split("\\n")[0] }); }
`;
}

// Ends the space after a run: its last Amazon page would otherwise keep running scripts until the next run.
// A space the user holds is left alone, and a missing one is not created.
export function finishScript(spaceName: string): string {
  return `
const out = (value) => console.log(${JSON.stringify(marker)} + JSON.stringify(value));
try {
  const space = (await listTaskSpaces()).find(s => s.name === ${JSON.stringify(spaceName)});
  if (space && space.ownership === "agent") await (await taskSpace(space.id)).finish({ keep: [] });
  out({ ok: true });
} catch (error) { out({ error: String(error && error.message || error).split("\\n")[0] }); }
`;
}
// Closing must never fail a run: an ego that is not running has nothing left open.
export const finishSpace = (run: (script: string) => Promise<string>, spaceName: string) => run(finishScript(spaceName)).then(() => {}, () => {});

function egoScript(profile: string, market: Market, body: string): string {
  const read = `(${readProductPage.toString()})(${JSON.stringify(pageRules[market])})`;
  const reject = marketConfig[market].cookieRejectLabel;
  return egoSpaceScript(profile, egoSpaceName(profile), `
    const open = async (url) => {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForLoadState().catch(() => {});
      await page.waitForTimeout(1200);
      ${reject ? `await page.click(${JSON.stringify(`text="${reject}"`)}).catch(() => {});` : ''}
    };
    const read = async () => {
      for (let attempt = 0; ; attempt++) {
        try { const raw = await page.evaluate(${JSON.stringify(read)}); if (raw.productLoaded || raw.blocked || attempt >= 7) return raw; }
        catch (error) { if (attempt >= 7) throw error; }
        await page.waitForTimeout(900);
      }
    };
${body}`, `ego 浏览器里没有名为「${profile}」的资料，请先新建（不要登录亚马逊）`);
}

export function captureScript({ asin, market, zip, profile, shot }: EgoRequest): string {
  return egoScript(profile, market, `
    const url = ${JSON.stringify(productUrl(market, asin))};
    await open(url);
    let raw = await read();
    let zipError = "";
    const zipShown = (r) => new RegExp("\\\\b${zip}\\\\b").test(r.locationText);
    // Never change the address of a signed-in account; the record is rejected as signed in instead.
    if (raw.productLoaded && !raw.blocked && !raw.signedIn && !zipShown(raw)) {
      try {
        await page.click("#nav-global-location-popover-link");
        await page.waitForSelector("#GLUXZipUpdateInput, #GLUXZipUpdateInput_0", { state: "visible", timeout: 10000 });
        await page.waitForTimeout(800);
        if (${JSON.stringify(zip.includes('-'))}) {
          await page.fill("#GLUXZipUpdateInput_0", ${JSON.stringify(zip.split('-')[0])});
          await page.fill("#GLUXZipUpdateInput_1", ${JSON.stringify(zip.split('-')[1] || '')});
        } else await page.fill("#GLUXZipUpdateInput", ${JSON.stringify(zip)});
        await page.click("#GLUXZipUpdate");
        await page.waitForTimeout(2500);
        await page.click("#GLUXConfirmClose").catch(() => {});
        await open(url);
        raw = await read();
        // Amazon.co.jp can apply the new address only after a later page load; reload up to twice.
        for (let retry = 0; retry < 2 && raw.productLoaded && !raw.blocked && !zipShown(raw); retry++) { await page.waitForTimeout(3000); await open(url); raw = await read(); }
      } catch (error) { zipError = String(error && error.message || error).split("\\n")[0]; raw = await read(); }
    }
    // Amazon can show another currency (amazon.de once showed JPY in ego); switch once to the marketplace
    // currency through the page's own currency menu, as a shopper would. Amazon keeps the choice afterwards.
    const currency = ${JSON.stringify(marketConfig[market].currency)};
    const shown = await page.evaluate(${JSON.stringify(`document.querySelector('a[href^="#switch-currency="][aria-current="true"]')?.getAttribute('href') || ''`)});
    if (raw.productLoaded && !raw.blocked && shown && shown !== "#switch-currency=" + currency) {
      try {
        await page.hover("#icp-nav-flyout", { label: "open currency menu" });
        await page.waitForTimeout(800);
        await page.click('a[href="#switch-currency=' + currency + '"]', { label: "choose marketplace currency" });
        await page.waitForURL(u => String(u).includes("currency=" + currency), { timeout: 20000 });
        await page.waitForTimeout(1500);
        raw = await read();
      } catch {}
    }
    const captureShot = async () => {
      try {
        await page.screenshot({ path: ${JSON.stringify(shot)} });
        return "";
      } catch (error) {
        return String(error && error.message || error).split("\\n")[0];
      }
    };
    let shotError = await captureShot();
    // A responsive page can time out while rendering its screenshot. Retry once
    // before returning the DOM evidence that was already read.
    if (/Page\\.captureScreenshot.*still answers JavaScript/i.test(shotError)) shotError = await captureShot();
    out({ raw, zipError, shot: !shotError, shotError });`);
}

// Main product image for a product without one: the visible #landingImage, clipped from the page.
export function lookupScript({ asin, market, profile, shot }: Omit<EgoRequest, 'zip'>): string {
  return egoScript(profile, market, `
    await open(${JSON.stringify(productUrl(market, asin))});
    const raw = await read();
    let shot = false;
    if (raw.productLoaded && !raw.blocked && raw.selectedAsin === ${JSON.stringify(asin)} && raw.image) {
      const box = await page.evaluate("(() => { const e = [...document.querySelectorAll('#landingImage')].find(i => i.getBoundingClientRect().width > 0); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()");
      if (box && box.width > 0) { await page.screenshot({ path: ${JSON.stringify(shot)}, clip: box }); shot = true; }
    }
    out({ raw, shot });`);
}

// What the collection page shows now, without navigating (used after the user handled a verification).
export function statusScript(profile: string, market: Market): string {
  return egoScript(profile, market, `
    out({ raw: await read(), url: await page.url() });`);
}

// Shows the product (or keeps the verification page already shown) and hands the space to the user.
export function verifyScript(profile: string, market: Market, asin: string): string {
  return egoScript(profile, market, `
    let raw = null; try { raw = await read(); } catch {}
    let host = ""; try { host = new URL(await page.url()).hostname; } catch {}
    if (!(raw && raw.blocked && host === ${JSON.stringify(marketConfig[market].host)})) await open(${JSON.stringify(productUrl(market, asin))});
    const url = await page.url();
    await task.handOff();
    out({ url });`);
}

export function parseEgoOutput(output: string): EgoResult {
  const line = output.split('\n').reverse().find(l => l.startsWith(marker));
  if (!line) throw new Error(`ego 浏览器没有返回结果：${output.trim().split('\n').pop()?.slice(0, 200) || '无输出'}`);
  return JSON.parse(line.slice(marker.length));
}

// The ego lite installer links its CLI into ~/.local/bin. Background launches may
// inherit a minimal PATH (e.g. when monitor.sh is opened from Finder).
export function egoSearchPath(inheritedPath = process.env.PATH ?? ''): string {
  const userBin = path.join(homedir(), '.local', 'bin');
  if (inheritedPath.split(path.delimiter).includes(userBin)) return inheritedPath;
  return [inheritedPath, userBin].filter(Boolean).join(path.delimiter);
}

export function runEgo(script: string, timeoutMs = 150000, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PATH: egoSearchPath() };
    const child = spawn('ego-browser', ['nodejs'], { stdio: ['pipe', 'pipe', 'pipe'], signal, env });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('ego 浏览器采集超时（timed out）')); }, timeoutMs);
    child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
    child.on('error', error => { clearTimeout(timer); reject(new Error(`无法启动 ego-browser：${error.message}`)); });
    child.on('close', () => { clearTimeout(timer); resolve(output); });
    child.stdin.end(script);
  });
}

type PageState = { index: number; selected: boolean; state: string; url: string; asin: string | null; location: string; price: string };
export class EgoCollector extends Collector {
  run = runEgo;
  // Profile for work outside a price run (verification, main images); a run uses its own settings.
  profile: () => string;
  // PNG written by ego for the observation being finished.
  pendingShot: string | null = null;
  constructor(directory: string, profile: () => string = () => '采集专用') { super(directory); this.profile = profile; }
  async pace() {
    const remaining = 10000 - (Date.now() - this.lastVisit);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    this.lastVisit = Date.now();
  }
  async ask(script: string) {
    const result = parseEgoOutput(await this.run(script));
    if (result.error) throw new Error(result.error);
    return result;
  }
  tempShot() { return path.join(this.directory, 'screenshots', `.ego-${randomUUID()}.png`); }
  async capture(asin: string, settings: Settings, market: Market = 'US'): Promise<Observation> {
    const zip = zipFor(settings, market); const profile = settings.egoProfile || this.profile();
    await this.pace();
    const shot = this.tempShot();
    await mkdir(path.dirname(shot), { recursive: true });
    try {
      const result = await this.ask(captureScript({ asin, market, zip, profile, shot }));
      // The space still waits for the user: treated like a verification page so the run defers, then pauses.
      if (result.handedOff) return failedObservation(asin, zip, handedOffMessage(profile), 'blocked', new Date().toISOString(), market);
      if (!result.raw) throw new Error('ego 浏览器没有读到页面');
      const observation = parseObservation(asin, zip, result.raw, new Date().toISOString(), market);
      if (result.zipError && !result.raw.blocked && !new RegExp(`\\b${zip}\\b`).test(result.raw.locationText)) observation.error = `配送邮编设置未完成：${result.zipError}`;
      this.pendingShot = result.shot === false ? null : shot;
      const recorded = await this.finish(observation);
      if (result.shotError && recorded.evidence?.warning && !recorded.evidence.image) {
        recorded.evidence.warning += `（${result.shotError.slice(0, 240)}）`;
      }
      return recorded;
    } finally { this.pendingShot = null; await rm(shot, { force: true }); }
  }
  async takeScreenshot(filename: string) {
    if (!this.pendingShot) throw new Error('ego 截图缺失');
    await rename(this.pendingShot, filename);
  }
  async lookupImage(asin: string, market: Market): Promise<{ image: Buffer; title: string; bylineText?: string } | null> {
    await this.pace();
    const shot = this.tempShot();
    await mkdir(path.dirname(shot), { recursive: true });
    try {
      const result = await this.ask(lookupScript({ asin, market, profile: this.profile(), shot }));
      if (result.handedOff || !result.raw || !result.shot) return null;
      try { if (marketFromHost(new URL(result.raw.url).hostname) !== market) return null; } catch { return null; }
      return { image: await readFile(shot), title: result.raw.title, bylineText: result.raw.bylineText };
    } finally { await rm(shot, { force: true }); }
  }
  async verificationStatus(asin: string, market: Market): Promise<{ open: boolean; visible: boolean; pages: PageState[]; handedOff?: boolean }> {
    const result = await this.ask(statusScript(this.profile(), market));
    if (result.handedOff) return { open: true, visible: true, handedOff: true, pages: [{ index: 1, selected: true, state: 'verification', url: '', asin: null, location: '', price: '' }] };
    const raw = result.raw!;
    let sameSite = false; try { sameSite = marketFromHost(new URL(raw.url).hostname) === market; } catch { /* not an Amazon page */ }
    const state = !sameSite ? 'other' : raw.blocked ? 'verification' : raw.productLoaded && raw.selectedAsin === asin ? 'product' : raw.productLoaded ? 'other' : 'loading';
    return { open: true, visible: true, pages: [{ index: 1, selected: true, state, url: sameSite ? raw.url : '', asin: raw.selectedAsin, location: raw.locationText, price: raw.priceText }] };
  }
  async openForVerification(asin: string, market: Market): Promise<{ url: string }> {
    const result = await this.ask(verifyScript(this.profile(), market, asin));
    return { url: result.url || '' };
  }
  async captureMainImage(): Promise<Buffer> { throw new Error('ego 采集的主图由主图任务单独获取'); }
  async open() {}
  async close() { await finishSpace(this.run, egoSpaceName(this.profile())); }
  async shutdown() { await this.close(); }
}

interface CaptureClient { capture(asin: string, settings: Settings, market: Market): Promise<Observation>; captureMainImage?(): Promise<Uint8Array>; open(market?: Market, visible?: boolean): Promise<void>; close(): Promise<void>; shutdown?(): Promise<void> }
// Sends each product to ego when its marketplace is switched to ego in the run's settings, otherwise to Chrome.
export class MarketRouter implements CaptureClient {
  chrome: CaptureClient; ego: CaptureClient; last: CaptureClient;
  constructor(chrome: CaptureClient, ego: CaptureClient) { this.chrome = chrome; this.ego = ego; this.last = chrome; }
  capture(asin: string, settings: Settings, market: Market) {
    this.last = settings.egoMarkets?.includes(market) ? this.ego : this.chrome;
    return this.last.capture(asin, settings, market);
  }
  captureMainImage() { if (!this.last.captureMainImage) throw new Error('当前采集浏览器不支持截取主图'); return this.last.captureMainImage(); }
  open(market?: Market, visible?: boolean) { return this.chrome.open(market, visible); }
  async close() { await this.chrome.close(); await this.ego.close(); }
  async shutdown() { await (this.chrome.shutdown?.() ?? this.chrome.close()); await (this.ego.shutdown?.() ?? this.ego.close()); }
}

interface LookupClient { lookupImage(asin: string, market: Market): Promise<{ image: Uint8Array; title: string; bylineText?: string } | null>; close(): Promise<void> }
// Main-image lookups follow the current settings: ego for the markets switched to ego.
export class LookupRouter implements LookupClient {
  chrome: LookupClient; ego: LookupClient; egoMarkets: () => Market[];
  constructor(chrome: LookupClient, ego: LookupClient, egoMarkets: () => Market[]) { this.chrome = chrome; this.ego = ego; this.egoMarkets = egoMarkets; }
  lookupImage(asin: string, market: Market) { return (this.egoMarkets().includes(market) ? this.ego : this.chrome).lookupImage(asin, market); }
  async close() { await this.chrome.close(); await this.ego.close(); }
}
