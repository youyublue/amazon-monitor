import type { Page } from 'playwright';

// A strip across the top of a page the user is about to handle, saying which of 星图's browsers it is.
// It lives in that page only (gone after the next navigation), lets clicks through, and is never read by
// the collectors. Red when the window must not be signed in to.
export async function showWindowBanner(page: Page, text: string) {
  await Promise.resolve().then(() => page.evaluate((label: string) => {
    document.getElementById('xingtu-window-banner')?.remove();
    const bar = document.createElement('div'); bar.id = 'xingtu-window-banner'; bar.textContent = label;
    bar.style.cssText = `position:fixed;top:0;left:0;right:0;z-index:2147483647;pointer-events:none;padding:8px 16px;font:600 14px/20px -apple-system,"PingFang SC",sans-serif;text-align:center;color:#fff;background:${label.includes('不要登录') ? '#c4242a' : '#141414'}`;
    document.documentElement.appendChild(bar);
  }, text)).catch(() => {});
}
