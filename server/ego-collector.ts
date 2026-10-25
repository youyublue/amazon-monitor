import { spawn } from 'node:child_process';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Market, Observation, RawPage, Settings } from '../shared/types.ts';
import { marketConfig, pageRules, productUrl } from '../shared/markets.ts';
import { parseObservation } from './domain.ts';
import { zipFor } from './settings.ts';
import { Collector, readProductPage } from './collector.ts';

// Price pages for the markets switched to ego: opened in the ego browser (ego lite) the user already runs,
// in one task space of a profile that is never signed in to Amazon. No second Chrome process is started.
// One space per profile: a space keeps the profile it was created in, so the name carries the profile.
export const egoSpaceName = (profile: string) => `星图采集-${profile}`;
const marker = '__STARMAP_EGO__';

export interface EgoRequest { asin: string; market: Market; zip: string; profile: string; shot: string }
export interface EgoResult { raw?: RawPage; error?: string; httpStatus?: number; zipError?: string }

// The script runs inside `ego-browser nodejs`, not in this process: everything it needs is written into it.
export function egoScript({ asin, market, zip, profile, shot }: EgoRequest): string {
  const url = productUrl(market, asin);
  const read = `(${readProductPage.toString()})(${JSON.stringify(pageRules[market])})`;
  const reject = marketConfig[market].cookieRejectLabel;
  return `
const out = (value) => console.log(${JSON.stringify(marker)} + JSON.stringify(value));
try {
  const profile = (await profiles()).find(p => p.name === ${JSON.stringify(profile)});
  if (!profile) { out({ error: ${JSON.stringify(`ego 浏览器里没有名为「${profile}」的资料，请先新建（不要登录亚马逊）`)} }); }
  else {
    // A profile can only be given when the space is created; later runs resume the space by its id.
    const space = (await listTaskSpaces()).find(s => s.name === ${JSON.stringify(egoSpaceName(profile))});
    if (space && (space.ownership !== "agent" || space.profileId !== profile.id)) throw new Error(${JSON.stringify(`ego 里的「${egoSpaceName(profile)}」空间已交给你操作或不在「${profile}」资料里；处理完后请在 ego 里关闭这个空间，下次采集会自动重建`)});
    const task = space ? await taskSpace(space.id) : await taskSpace(${JSON.stringify(egoSpaceName(profile))}, { profileId: profile.id });
    const page = task.page("p1");
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }).catch(() => {});
    const open = async () => {
      await page.goto(${JSON.stringify(url)}, { waitUntil: "domcontentloaded", timeout: 45000 });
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
    await open();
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
        await open();
        raw = await read();
      } catch (error) { zipError = String(error && error.message || error).split("\\n")[0]; raw = await read(); }
    }
    await page.screenshot({ path: ${JSON.stringify(shot)} });
    out({ raw, zipError });
  }
} catch (error) { out({ error: String(error && error.message || error).split("\\n")[0] }); }
`;
}

export function parseEgoOutput(output: string): EgoResult {
  const line = output.split('\n').reverse().find(l => l.startsWith(marker));
  if (!line) throw new Error(`ego 浏览器没有返回结果：${output.trim().split('\n').pop()?.slice(0, 200) || '无输出'}`);
  return JSON.parse(line.slice(marker.length));
}

export function runEgo(script: string, timeoutMs = 150000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('ego-browser', ['nodejs'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('ego 浏览器采集超时（timed out）')); }, timeoutMs);
    child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
    child.on('error', error => { clearTimeout(timer); reject(new Error(`无法启动 ego-browser：${error.message}`)); });
    child.on('close', () => { clearTimeout(timer); resolve(output); });
    child.stdin.end(script);
  });
}

export class EgoCollector extends Collector {
  run = runEgo;
  // PNG written by ego for the observation being finished.
  pendingShot: string | null = null;
  async capture(asin: string, settings: Settings, market: Market = 'US'): Promise<Observation> {
    const zip = zipFor(settings, market);
    const remaining = 10000 - (Date.now() - this.lastVisit);
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
    this.lastVisit = Date.now();
    const shot = path.join(this.directory, 'screenshots', `.ego-${randomUUID()}.png`);
    await mkdir(path.dirname(shot), { recursive: true });
    const result = parseEgoOutput(await this.run(egoScript({ asin, market, zip, profile: settings.egoProfile || '采集专用', shot })));
    if (result.error || !result.raw) { await rm(shot, { force: true }); throw new Error(result.error || 'ego 浏览器没有读到页面'); }
    const observation = parseObservation(asin, zip, result.raw, new Date().toISOString(), market);
    if (result.zipError && !result.raw.blocked && !new RegExp(`\\b${zip}\\b`).test(result.raw.locationText)) observation.error = `配送邮编设置未完成：${result.zipError}`;
    this.pendingShot = shot;
    try { return await this.finish(observation); } finally { this.pendingShot = null; await rm(shot, { force: true }); }
  }
  async takeScreenshot(filename: string) {
    if (!this.pendingShot) throw new Error('ego 截图缺失');
    await rename(this.pendingShot, filename);
  }
  async open() {}
  async close() {}
  async shutdown() {}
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
