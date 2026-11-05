import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { aliSites, aliUrl, parseAliPage, type AliRaw, type AliSite } from '../shared/aliexpress.ts';
import { egoSpaceScript, finishSpace, parseEgoOutput, runEgo } from './ego-collector.ts';
import type { AliClient } from './aliexpress-queue.ts';
import { dayInShanghai } from './domain.ts';

// AliExpress pages are read in their own ego space of the price profile, apart from the Amazon space.
export const aliSpaceName = (profile: string) => `星图速卖通-${profile}`;
export const aliShotPattern = /^\d{4}-\d{2}-\d{2}\/\d{6,20}-[a-f0-9]{8}\.png$/;

// Reads the top of the product page: the lines around the price and coupons, the title and main image.
// A slider shown as an overlay on the product page counts as a verification too.
const readPage = `(() => {
  const text = document.body ? document.body.innerText : '';
  const top = text.split(/\\nCustomer Reviews|\\nSpecifications|\\nDescription\\n/)[0];
  const lines = top.split('\\n').map(l => l.trim()).filter(Boolean).slice(0, 120);
  if (document.querySelector('iframe[src*="punish"], .baxia-dialog, #baxia-dialog-content, #nocaptcha')) lines.push('slide to verify');
  const image = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
  return { url: location.href, title: document.title, image, lines };
})()`;

export function visitScript(profile: string, site: AliSite, itemId: string, shot: string): string {
  return egoSpaceScript(profile, aliSpaceName(profile), `
    await page.cdp("Network.setCookie", { name: "aep_usuc_f", value: ${JSON.stringify(aliSites[site].cookie)}, domain: ".aliexpress.com", path: "/" });
    await page.goto(${JSON.stringify(aliUrl(site, itemId))}, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForLoadState().catch(() => {});
    let raw = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      await page.waitForTimeout(1500);
      raw = await page.evaluate(${JSON.stringify(readPage)});
      if (/punish/.test(raw.url) || raw.lines.some(l => /\\d\\s*${aliSites[site].symbol}/i.test(l)) || raw.lines.includes('slide to verify')) break;
    }
    await page.screenshot({ path: ${JSON.stringify(shot)} }).catch(() => {});
    out({ raw });`, `ego 浏览器里没有名为「${profile}」的资料，请先新建`);
}

export function handOffScript(profile: string, site: AliSite, itemId: string): string {
  return egoSpaceScript(profile, aliSpaceName(profile), `
    if (!/punish/.test(await page.url())) await page.goto(${JSON.stringify(aliUrl(site, itemId))}, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await task.handOff();
    out({ ok: true });`);
}

export function heldScript(profile: string): string {
  return `
const space = (await listTaskSpaces()).find(s => s.name === ${JSON.stringify(aliSpaceName(profile))});
console.log("__STARMAP_EGO__" + JSON.stringify({ handedOff: Boolean(space && space.ownership !== "agent") }));`;
}

export class EgoAliClient implements AliClient {
  run = runEgo; dataDir: string; profile: () => string;
  constructor(dataDir: string, profile: () => string) { this.dataDir = dataDir; this.profile = profile; }
  async ask(script: string) { const result = parseEgoOutput(await this.run(script)); if (result.error) throw new Error(result.error); return result as typeof result & { raw?: AliRaw }; }
  async visit(site: AliSite, itemId: string) {
    const name = `${dayInShanghai(new Date())}/${itemId}-${randomUUID().slice(0, 8)}.png`;
    const file = path.join(this.dataDir, 'aliexpress-shots', name);
    await mkdir(path.dirname(file), { recursive: true });
    const result = await this.ask(visitScript(this.profile(), site, itemId, file));
    if (result.handedOff) return { page: parseAliPage({ url: '/_____tmd_____/punish', title: '', image: '', lines: [] }, site), shot: null };
    if (!result.raw) throw new Error('ego 浏览器没有读到页面');
    const page = parseAliPage(result.raw, site);
    // A slider screenshot is not kept: it shows nothing about the price.
    if (page.status === 'verification') { await rm(file, { force: true }); return { page, shot: null }; }
    return { page, shot: name };
  }
  async handOff(site: AliSite, itemId: string) { return this.ask(handOffScript(this.profile(), site, itemId)); }
  async held() { return Boolean((await this.ask(heldScript(this.profile()))).handedOff); }
  async close() { await finishSpace(this.run, aliSpaceName(this.profile())); }
}
