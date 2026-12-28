import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import seed from '../shared/seed.json' with { type: 'json' };
import type { DailyCell, DashboardStatus } from '../shared/types.ts';
import { catalogVersion } from '../shared/dashboard-refresh.ts';
import { compactDashboardCell } from './dashboard-compact.ts';
import { ResponseCache, sendCachedJson } from './response-cache.ts';
import { Store } from './store.ts';
import { Collector } from './collector.ts';
import { EgoCollector, LookupRouter, MarketRouter, handedOffMessage } from './ego-collector.ts';
import { Queue } from './queue.ts';
import { dayInShanghai, parseProductInput } from './domain.ts';
import { exportWorkbook } from './export.ts';
import { accessConfig, allowedRequestOrigin } from './access.ts';
import { evidenceImagePattern } from './screenshot-store.ts';
import { loadPublicAccess, verifyAccessJwt } from './cloudflare-access.ts';
import { Accounts, permissionFor, permissionLabels, tabsForPath, type Account } from './auth.ts';
import { accountsApi } from './accounts-api.ts';
import { loginPage } from './login-page.ts';
import { syncOwnCatalog } from './catalog-sync.ts';
import { cachePolicy, thumbnailFile } from './http-cache.ts';
import compression from 'compression';
import { cacheProductImage, cacheReviewProductImage, ProductImageWorker } from './product-images.ts';
import { VisitGate } from './visit-gate.ts';
import { ReviewStore } from './review-store.ts';
import { ReviewCollector } from './review-collector.ts';
import { EgoReviewCollector, ReviewRouter } from './ego-review-collector.ts';
import { ReviewQueue } from './review-queue.ts';
import { ReviewImageWorker } from './review-images.ts';
import { reviewApi } from './review-api.ts';
import { LogisticsStore, logisticsApi } from './logistics.ts';
import { LogisticsSync } from './logistics-sync.ts';
import { OffsiteMonitor, offsiteApi } from './offsite.ts';
import { SalesStore } from './sales.ts';
import { SalesSync } from './sales-sync.ts';
import { salesApi, salesProducts } from './sales-api.ts';
import { LingXing, lingxingConfig } from './lingxing.ts';
import { publicSite } from './public-site.ts';
import { ReviewEvents } from './review-events.ts';
import { AliStore } from './aliexpress-store.ts';
import { AliQueue } from './aliexpress-queue.ts';
import { EgoAliClient } from './ego-aliexpress.ts';
import { aliexpressApi } from './aliexpress-api.ts';
import { aliStorefrontMonitoringEnabled } from '../shared/aliexpress.ts';
import { filterProducts, tableProducts, type BrandGroup, type TableSide } from '../shared/catalog.ts';
import { isMarket, marketConfig } from '../shared/markets.ts';
import type { Market } from '../shared/types.ts';
import { tabLabels, type AccountAccess } from '../shared/roles.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.MONITOR_DATA_DIR || path.join(root, 'data');
const port = Number(process.env.PORT || 4317);
const automaticCollection = process.env.MONITOR_NO_SCHEDULE !== '1';
// The Mac's Bonjour name, so LAN devices can use http://<name>.local:4317 instead of the IP.
const access = accessConfig(process.env, (() => { try { return execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 3000 }).trim(); } catch { return undefined; } })());
const store = new Store(path.join(dataDir, 'monitor.sqlite')); store.seed(seed); const resumeAfterRestart = store.recover();
const saveImage = (asin: string, screenshot: Uint8Array) => cacheProductImage(dataDir, asin, screenshot);
const visitGate = new VisitGate(10000);
const collector = new Collector(dataDir);
const ego = new EgoCollector(dataDir, () => store.settings().egoProfile || '采集专用');
const onEgo = (market: Market) => Boolean(store.settings().egoMarkets?.includes(market));
// Verification pages are handled in the browser that collects that marketplace.
const browserFor = (market: Market) => onEgo(market) ? ego : collector;
const queue = new Queue(store, new MarketRouter(collector, ego), saveImage, visitGate);
const reviews = new ReviewStore(store.db); const resumeReviews = reviews.recover();
const reviewQueue = new ReviewQueue(store, reviews, new ReviewRouter(new ReviewCollector(dataDir), new EgoReviewCollector(dataDir, () => store.settings().egoReviewProfile || '星图评论'), (market) => Boolean(store.settings().egoReviewMarkets?.includes(market))), visitGate, () => Boolean(store.activeRun() || queue.processing));
queue.otherBusy = () => Boolean(reviews.activeRun() || reviewQueue.processing);
const reviewEvents = new ReviewEvents(store.db, reviews); reviewQueue.events = reviewEvents;
const offsite = new OffsiteMonitor(store.db);
const logistics = new LogisticsStore(store.db);
const logisticsSync = new LogisticsSync({ store: logistics, configured: () => Boolean(lingxingConfig(dataDir)), client: signal => {
  const config = lingxingConfig(dataDir);
  return config ? new LingXing(config, fetch, signal) : null;
} });
const sales = new SalesStore(store.db);
const salesSync = new SalesSync({ sales, events: reviewEvents, products: () => salesProducts(store), rules: () => sales.rules(), client: () => { const config = lingxingConfig(dataDir); return config ? new LingXing(config) : null; } });
const imageWorker = new ProductImageWorker(store, new LookupRouter(new Collector(path.join(dataDir, 'image-worker')), ego, () => store.settings().egoMarkets || []), saveImage, visitGate);
const reviewImageWorker = new ReviewImageWorker(store, reviews, new LookupRouter(new Collector(path.join(dataDir, 'review-image-worker')), ego, () => store.settings().egoMarkets || []), (asin, market, screenshot) => cacheReviewProductImage(dataDir, asin, market, screenshot), visitGate);
// AliExpress prices: read in ego with the price profile, after the Amazon and review runs (same visit gate).
const aliQueue = aliStorefrontMonitoringEnabled ? new AliQueue(
  new AliStore(store.db), new EgoAliClient(dataDir, () => store.settings().egoProfile || '采集专用'), visitGate,
  { otherBusy: () => Boolean(store.activeRun() || queue.processing || reviews.activeRun() || reviewQueue.processing) },
) : null;
const publicAccess = loadPublicAccess(dataDir); access.publicHost = publicAccess?.publicHost ?? null;
const accounts = new Accounts(store.db);
// What the page needs to know about who is signed in: role and switched-on permissions.
const accountView = (a: Pick<Account,'username'|'role'> & { local?: boolean }): AccountAccess => {
  const access = accounts.roleAccess();
  const { label, tabs } = access[a.role];
  return { username: a.username, role: a.role, roleLabel: label, local: Boolean(a.local), permissions: accounts.rolePermissions(access)[a.role], tabs };
};
function attachAccount(res: express.Response, actor: Pick<Account,'username'|'role'> & { local?: boolean }) {
  const access = accountView(actor);
  res.locals.account = actor;
  res.locals.accountAccess = access;
  res.locals.notificationScope = { reviews: access.tabs.reviews, sales: access.tabs.sales, system: actor.role === 'super_admin' };
  return access;
}
const sessionCookie = 'asin_session';
const cookie = (req: express.Request, name: string) => req.headers.cookie?.split(';').map(c => c.trim().split('=')).find(([k]) => k === name)?.[1];
const isPublic = (req: express.Request) => Boolean(publicAccess && req.headers.host?.split(':')[0].toLowerCase() === publicAccess.publicHost);
// Opened on this Mac itself (loopback listener, loopback address, not through Cloudflare): the owner, no sign-in.
const isOwner = (req: express.Request) => !req.headers['cf-connecting-ip'] && !req.headers['cf-ray']
  && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.localAddress || '') && /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host || '');
const clientIp = (req: express.Request) => { const forwarded = req.headers['cf-connecting-ip']; return typeof forwarded === 'string' && isPublic(req) ? forwarded : req.socket.remoteAddress || ''; };
const sessionCookieFor = (req: express.Request, value: string, maxAge: number) => `${sessionCookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isPublic(req) ? '; Secure' : ''}`;
// Own-brand products added on either list also go onto the other one (see catalog-sync.ts).
function syncCatalog() {
  try {
    const { toReviews, toPrices } = syncOwnCatalog(store, reviews);
    if (toReviews.length) { reviewImageWorker.enqueue(toReviews); console.log(`已同步到评论监控：${toReviews.join(' ')}`); }
    if (toPrices.length) { imageWorker.enqueue(toPrices); queue.collectNew(toPrices); console.log(`已同步到关注清单：${toPrices.join(' ')}`); }
  } catch (error) { console.error('我方产品同步失败', error instanceof Error ? error.message : error); }
}
if (automaticCollection) setInterval(syncCatalog, 60000).unref();
const app = express(); app.disable('x-powered-by'); app.use(compression()); const parseJson = express.json({ limit: '64kb' });
app.use((req, res, next) => {
  if (req.method === 'PUT' && req.path === '/api/logistics/book') return next();
  parseJson(req, res, next);
});
app.use((req, res, next) => {
  // Browser hardening: no framing, no type sniffing, no referrer leaks; https-only on the public address.
  res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
  if (isPublic(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.use(async (req, res, next) => {
  if (!allowedRequestOrigin(access, req.headers.host, req.headers.origin, req.method, port)) { res.status(403).json({ error: '访问地址或请求来源不符' }); return; }
  res.setHeader('Cache-Control', cachePolicy(req.path));
  if (publicAccess?.team && publicAccess.aud && isPublic(req)) {
    const header = req.headers['cf-access-jwt-assertion'];
    if (!await verifyAccessJwt(typeof header === 'string' ? header : undefined, { publicHost: publicAccess.publicHost, team: publicAccess.team, aud: publicAccess.aud })) { res.status(403).json({ error: '请通过 Cloudflare 登录后访问' }); return; }
  }
  if (isOwner(req)) { attachAccount(res, { username: '本机', role: 'super_admin', local: true }); next(); return; }
  // Everyone else (LAN and the public address) signs in with an account and gets that role's permissions.
  if ((req.method === 'GET' && (req.path === '/login' || req.path === '/logo.svg')) || (req.method === 'POST' && req.path === '/api/login')) { next(); return; }
  const account = accounts.session(cookie(req, sessionCookie));
  if (!account) {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) { res.redirect(302, '/login'); return; }
    res.status(401).json({ error: '登录已失效，请重新登录', login: true }); return;
  }
  const viewer = attachAccount(res, account);
  const requiredTabs = tabsForPath(req.path);
  if (requiredTabs.length && !requiredTabs.some(tab => viewer.tabs[tab])) {
    res.status(403).json({ error: `当前账号无法访问「${requiredTabs.map(tab => tabLabels[tab]).join(' / ')}」` });
    return;
  }
  const needed = permissionFor(req.method, req.path, req.body);
  if (needed && account.role !== 'super_admin' && (needed === 'unknown' || !viewer.permissions[needed])) { res.status(403).json({ error: `当前账号（${viewer.roleLabel}）没有权限：${needed === 'unknown' ? '此操作仅超级管理员可用' : permissionLabels[needed]}` }); return; }
  next();
});
const range = (query: express.Request['query']) => {
  const today = dayInShanghai(new Date());
  const from = typeof query.from === 'string' ? query.from : today;
  const to = typeof query.to === 'string' ? query.to : today;
  for (const d of [from, to]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d) throw new Error('日期格式错误');
  const diff = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (diff < 0 || diff > 92) throw new Error('请选择正序日期区间，每次最多查看 93 天');
  const days = Array.from({ length: diff + 1 }, (_, i) => new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10));
  return { from, to, days, today };
};
app.get('/login', (req, res) => { if (isOwner(req)) { res.redirect(302, '/'); return; } res.type('html').send(loginPage); });
app.post('/api/login', async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase().slice(0, 64) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const ip = clientIp(req);
  if (accounts.blocked(ip, username)) { res.status(429).json({ error: '尝试次数过多，请 15 分钟后再试' }); return; }
  const account = await accounts.login(username, password);
  accounts.logLogin(username || '(空)', ip, Boolean(account));
  if (!account) {
    // Many failures across accounts within an hour: tell the super admin once every 6 hours.
    const failures = accounts.recentFailures(60);
    if (failures >= 20) reviewEvents.addOnce('login_failures', '-', dayInShanghai(new Date()), { failures, minutes: 60 }, 6 * 3600000);
    res.status(401).json({ error: '用户名或密码错误，或账号已停用' }); return;
  }
  res.setHeader('Set-Cookie', sessionCookieFor(req, accounts.createSession(account.username), 7 * 86400));
  res.json({ username: account.username, role: account.role });
});
app.post('/api/logout', (req, res) => {
  accounts.endSession(cookie(req, sessionCookie));
  res.setHeader('Set-Cookie', sessionCookieFor(req, '', 0)); res.json({ ok: true });
});
accountsApi(app, accounts, (req, token) => sessionCookieFor(req, token, 7 * 86400));
app.get('/api/account', (_req, res) => res.json({
  account: res.locals.accountAccess, reviewUnread: reviewEvents.unreadCount(res.locals.notificationScope),
}));
app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'amazon-local-monitor', version: '1.0.0' }));
const dashboardGeneration = randomUUID();
const dashboardResponseCache = new ResponseCache(48, 24 * 1024 * 1024);
const compactCellsCache = new Map<string, DailyCell[]>();
function dashboardCompactCells(from: string, to: string, today: string, todayRev: number, historyRev: number, dataVer: number): DailyCell[] {
  const key = `${from}:${to}:${today}:${todayRev}:${historyRev}:${dataVer}`;
  const hit = compactCellsCache.get(key);
  if (hit) {
    compactCellsCache.delete(key);
    compactCellsCache.set(key, hit);
    return hit;
  }
  const cells = store.daily(from, to, undefined, 'summary').map(compactDashboardCell);
  compactCellsCache.set(key, cells);
  while (compactCellsCache.size > 24) {
    const oldest = compactCellsCache.keys().next().value;
    if (oldest === undefined) break;
    compactCellsCache.delete(oldest);
  }
  return cells;
}
function dashboardStatus({ from, to, today }: ReturnType<typeof range>, res: express.Response): DashboardStatus {
  const revisions = { generation: dashboardGeneration, ...store.dashboardRevisions(from, to, today) };
  const run = store.activeRun(); const lastRun = store.lastRun(); const source = run || lastRun;
  return {
    today, revisions, settings: store.settings(), run, lastRun, retryAsins: source ? store.failedAsins(source.id) : [],
    reviewBusy: Boolean(reviews.activeRun() || reviewQueue.processing), collectorVerificationVersion: 3, queueDeferralVersion: 2,
    checkoutDetectionVersion: 1, dailyLowestPriceVersion: 1, germanVisibleVersion: 1, catalogVersion: 3, marketsVersion: 1,
    brandVersion: 2, reviewEventsVersion: 2, reviewUnread: reviewEvents.unreadCount(res.locals.notificationScope), account: res.locals.accountAccess,
  };
}
app.get('/api/dashboard/status', (req, res) => {
  const status = dashboardStatus(range(req.query), res);
  const products = typeof req.query.catalog === 'string' && req.query.catalog !== catalogVersion(status)
    ? store.products(req.query.archived === 'true') : undefined;
  res.json({ ...status, products });
});
app.get('/api/dashboard', (req, res) => {
  const dates = range(req.query);
  const archived = req.query.archived === 'true';
  const status = dashboardStatus(dates, res);
  const dataVer = store.dataVersion();
  const responseKey = JSON.stringify([dates.from, dates.to, archived, dataVer, status]);
  sendCachedJson(req, res, dashboardResponseCache, responseKey, () => ({
    ...status,
    products: store.products(archived),
    days: dates.days,
    cells: dashboardCompactCells(dates.from, dates.to, dates.today, status.revisions!.today, status.revisions!.history, dataVer),
  }));
});
app.get('/api/history/:asin', (req, res) => {
  const { from } = range({ from: req.query.day, to: req.query.day });
  res.json(store.observations(String(req.params.asin), from));
});
app.get('/api/evidence/:id/image', (req, res) => {
  const id = Number(req.params.id); if (!Number.isSafeInteger(id)) throw new Error('记录编号不正确');
  const row = store.db.prepare('SELECT * FROM observations WHERE id=?').get(id);
  const image = row ? store.decodeObservation(row).evidence?.image : null;
  if (!image || !evidenceImagePattern.test(image)) { res.status(404).json({ error: '这次记录没有保存截图' }); return; }
  res.sendFile(path.join(dataDir, 'screenshots', image), { cacheControl: false });
});
app.post('/api/products', (req, res) => {
  if (req.body?.brand !== undefined && typeof req.body.brand !== 'string') throw new Error('品牌格式错误');
  const entries = parseProductInput(req.body?.input, req.body?.market ?? 'US');
  const asins = entries.map(e => e.asin);
  if (req.body?.group !== undefined && typeof req.body.group !== 'string') throw new Error('分组名称格式错误');
  store.addProducts(asins, Object.fromEntries(entries.map(e => [e.asin, e.market])), req.body?.brand ?? '', req.body?.group ?? ''); imageWorker.enqueue(asins);
  const capture = queue.collectNew(asins); syncCatalog();
  res.json({ added: asins.length, markets: entries, capture });
});
app.patch('/api/products/:asin', (req, res) => {
  const patch: { active?: boolean; removed?: boolean; brand?: string; productGroup?: string } = {};
  if (typeof req.body.active === 'boolean') patch.active = req.body.active;
  if (req.body.removed === true) patch.removed = true;
  if (req.body.brand !== undefined) { if (typeof req.body.brand !== 'string') throw new Error('品牌格式错误'); patch.brand = req.body.brand; }
  if (req.body.productGroup !== undefined) { if (typeof req.body.productGroup !== 'string') throw new Error('分组名称格式错误'); patch.productGroup = req.body.productGroup; }
  if (!Object.keys(patch).length) throw new Error('请指定暂停、启用、移除、品牌或分组');
  store.updateProduct(String(req.params.asin), patch); if (patch.brand !== undefined || patch.productGroup !== undefined || patch.active || patch.removed === false) syncCatalog(); res.json({ ok: true });
});
app.put('/api/settings', (req, res) => { if (store.activeRun() || reviews.activeRun()) throw new Error('请先结束当前采集任务，再修改采集设置'); res.json(store.setSettings(req.body)); });
app.post('/api/runs', (req, res) => { const asins: unknown = req.body?.asins; if (asins !== undefined && (!Array.isArray(asins) || asins.some(a => typeof a !== 'string'))) throw new Error('ASIN 清单格式错误'); res.json(queue.start('manual', asins ? [...new Set(asins as string[])] : undefined)); });
app.post('/api/runs/retry-failed', (req, res) => res.json(queue.retryFailed(req.body?.runId)));
app.post('/api/runs/resume', async (_req, res) => {
  const run = store.activeRun();
  if (run?.pauseReason === 'verification') {
    const asin = run.asins[run.nextIndex];
    const market = store.products(true).find(product => product.asin === asin)?.market || 'US';
    const browser = await browserFor(market).verificationStatus(asin, market);
    if ('handedOff' in browser && browser.handedOff) throw new Error(handedOffMessage(store.settings().egoProfile || '采集专用'));
    if (!browser.open || !browser.visible || !browser.pages.some(page => page.state === 'product' && page.asin === asin)) {
      throw new Error('采集浏览器尚未显示目标商品页，请先在服务 Mac 处理验证并点击“检查采集窗口”');
    }
  }
  queue.resume(); res.json({ ok: true });
});
app.post('/api/runs/cancel', async (_req, res) => { await queue.cancel(); res.json({ ok: true }); });
app.post('/api/browser/open', async (_req, res) => {
  const run = store.activeRun();
  if (reviews.activeRun() || reviewQueue.processing) throw new Error('请先结束评论采集任务');
  if (run?.status === 'running') throw new Error('正在采集，请等待任务暂停或完成后打开采集浏览器');
  const asin = run?.asins[run.nextIndex];
  const market = store.products(true).find(p => p.asin === asin)?.market || 'US';
  if (run?.status === 'paused' && asin) {
    res.json({ ok: true, asin, market, ...await browserFor(market).openForVerification(asin, market) });
    return;
  }
  await collector.open(market, true);
  await collector.page?.bringToFront();
  res.json({ ok: true });
});
app.get('/api/browser/status', async (_req, res) => {
  const run = store.activeRun();
  if (run?.status !== 'paused') throw new Error('当前没有等待验证的采集任务');
  const asin = run.asins[run.nextIndex];
  const market = store.products(true).find(p => p.asin === asin)?.market || 'US';
  res.json({ runId: run.id, asin, market, ...await browserFor(market).verificationStatus(asin, market) });
});
app.get('/api/export', async (req, res) => {
  const { from, to, days } = range(req.query);
  const group = typeof req.query.group === 'string' ? req.query.group : 'all';
  if (!['all', 'own', 'competitor'].includes(group)) throw new Error('筛选分组错误');
  const market = req.query.market === undefined ? null : isMarket(req.query.market) ? req.query.market : (() => { throw new Error('站点错误'); })();
  const side = req.query.side === undefined ? null : typeof req.query.side === 'string' && (req.query.side === 'own' || req.query.side === 'competitor' || /^group:.{1,40}$/.test(req.query.side)) ? req.query.side as TableSide : (() => { throw new Error('我方、竞品或分组参数错误'); })();
  let products = store.products(req.query.archived === 'true');
  if (market && side) products = tableProducts(products, market, side);
  products = filterProducts(products, { group: market && side ? 'all' : group as BrandGroup, brand: typeof req.query.brand === 'string' ? req.query.brand : '' });
  const buffer = await exportWorkbook(products, days, store.daily(from, to));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="amazon-monitor-${from}-${to}.xlsx"`); res.send(buffer);
});
reviewApi(app, store, reviews, reviewQueue, reviewImageWorker, dataDir, reviewEvents, syncCatalog);
offsiteApi(app, offsite);
logisticsApi(app, logistics, logisticsSync);
salesApi(app, { store, reviews, sales, sync: salesSync, dataDir });
if (aliQueue) aliexpressApi(app, aliQueue.store, aliQueue, dataDir);
app.get(/^\/thumb\/([^/]+)\/(.+)$/, async (req, res) => {
  const file = await thumbnailFile(dataDir, String(req.params[0]), String(req.params[1]));
  if (!file) { res.status(404).json({ error: '图片不存在' }); return; }
  res.sendFile(file, { cacheControl: false });
});
// Cache-Control comes from cachePolicy (set in the access middleware), not from the static handler.
app.use('/product-images', express.static(path.join(dataDir, 'product-images'), { cacheControl: false }));
app.use('/review-product-images', express.static(path.join(dataDir, 'review-product-images'), { cacheControl: false }));
app.use(express.static(path.join(root, 'public'), { cacheControl: false }));
app.use(express.static(path.join(root, 'dist'), { cacheControl: false }));
app.get('/', (_req, res) => existsSync(path.join(root, 'dist/index.html')) ? res.sendFile(path.join(root, 'dist/index.html'), { cacheControl: false }) : res.status(503).send('请先运行 npm run build'));
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error(error.message); res.status(400).json({ error: error.message.includes('UNIQUE constraint') ? '该任务已经创建，请勿重复启动' : error.message }); });
let listenersReady = 0;
const onListening = () => {
  if (++listenersReady < (access.lan ? 2 : 1)) return;
  console.log(`本机访问：http://127.0.0.1:${port}（本机免登录，视为超级管理员）${access.lan ? `\n局域网访问：http://${access.host}:${port}${access.names.map(name => ` 或 http://${name}:${port}`).join('')}（账号登录）` : ''}${publicAccess ? `\n公网访问：https://${publicAccess.publicHost}（账号登录）` : ''}\n账号 ${accounts.list().length} 个；管理账号：本机打开页面后进入“账号管理”，或 node scripts/accounts.ts\n本地数据：${dataDir}\n保持此进程运行，定时采集才会执行。`);
  if (!automaticCollection) return;
  imageWorker.enqueue(store.products().filter(p => !p.image).map(p => p.asin));
  reviewImageWorker.enqueue(reviews.targets().filter(t => !t.image).map(t => t.asin));
  if (resumeAfterRestart) { try { queue.resume(); } catch (e) { console.error('恢复未完成任务失败', e); } }
  if (resumeReviews) { try { reviewQueue.resume(); } catch (e) { console.error('恢复评论任务失败', e); } }
  // Prepare the shared Chrome for markets still configured to use it.
  const settings = store.settings();
  const parkedMarkets = [...new Set(store.products(false).filter(p => p.active && marketConfig[p.market].requiresVisible && !onEgo(p.market)).map(p => p.market))];
  if (settings.enabled && settings.silent) for (const market of parkedMarkets) void visitGate.run(async () => { if (!store.activeRun()) { await collector.open(market, true, true); await collector.close(); } }).catch(e => console.error('预先打开后台浏览器失败', e instanceof Error ? e.message.split('\n')[0] : e));
  syncCatalog();
  // Every new product is checked once, however it was added.
  try { queue.collectNew(store.neverCaptured()); } catch (e) { console.error('新商品首次采集未能启动', e instanceof Error ? e.message : e); }
  queue.startScheduler(); reviewQueue.startScheduler(); aliQueue?.startScheduler(); salesSync.start(); offsite.start(); logisticsSync.start();
  setTimeout(() => { try { queue.tick(); reviewQueue.tick(); } catch (e) { console.error(e); } }, 2000).unref();
};
const server = app.listen(port, access.host, onListening);
const localServer = access.lan ? app.listen(port, '127.0.0.1', onListening) : null;
// The public product page, reached only through the tunnel (deals.youyublue.top); a failure here never stops the monitor.
const siteServer = publicSite(path.join(root, 'site')).listen(Number(process.env.PUBLIC_SITE_PORT || 4320), '127.0.0.1');
siteServer.on('error', error => console.error('公开主页未能启动', error instanceof Error ? error.message : error));
const onServerError = (error: Error) => { console.error('启动失败：', error.message); store.close(); process.exit(1); };
server.on('error', onServerError);
localServer?.on('error', onServerError);
let exiting = false;
async function shutdown() { if (exiting) return; exiting = true; salesSync.stop(); await Promise.all([offsite.stop(), queue.stop(), imageWorker.stop(), reviewImageWorker.stop(), reviewQueue.stop(), aliQueue?.stop(), logisticsSync.stop()]); server.close(); siteServer.close(); localServer?.close(); store.close(); process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
