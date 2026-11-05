import type express from 'express';
import path from 'node:path';
import { aliSites, parseAliLinks } from '../shared/aliexpress.ts';
import { AliStore } from './aliexpress-store.ts';
import { AliQueue, aliIntervals } from './aliexpress-queue.ts';
import { aliShotPattern } from './ego-aliexpress.ts';

const id = (value: unknown) => { const n = Number(value); if (!Number.isSafeInteger(n) || n < 1) throw new Error('编号不正确'); return n; };

export function aliexpressApi(app: express.Express, store: AliStore, queue: AliQueue, dataDir: string) {
  app.get('/api/aliexpress', (_req, res) => {
    res.json({ products: store.products(), latest: store.latest(), state: queue.state, processing: Boolean(queue.processing), intervalHours: queue.interval(), intervals: aliIntervals, sites: aliSites });
  });
  app.get('/api/aliexpress/products/:id/history', (req, res) => res.json(store.history(id(req.params.id))));
  app.get('/api/aliexpress/shots/:id', (req, res) => {
    const shot = store.observationById(id(req.params.id))?.shot;
    if (!shot || !aliShotPattern.test(shot)) { res.status(404).json({ error: '这次记录没有截图' }); return; }
    res.sendFile(path.join(dataDir, 'aliexpress-shots', shot), { cacheControl: false });
  });
  app.post('/api/aliexpress/products', (req, res) => {
    if (req.body?.model !== undefined && typeof req.body.model !== 'string') throw new Error('型号格式错误');
    const added = store.add(parseAliLinks(req.body?.input), req.body?.model ?? '');
    let started = false;
    if (added.length && !queue.busy()) { try { queue.start(added.map(p => p.id)); started = true; } catch { /* the next scheduled run covers it */ } }
    res.json({ added: added.length, started });
  });
  app.patch('/api/aliexpress/products/:id', (req, res) => {
    const patch: { active?: boolean; model?: string } = {};
    if (typeof req.body?.active === 'boolean') patch.active = req.body.active;
    if (typeof req.body?.model === 'string') patch.model = req.body.model;
    if (!Object.keys(patch).length) throw new Error('请指定暂停、启用或型号');
    store.update(id(req.params.id), patch); res.json({ ok: true });
  });
  app.delete('/api/aliexpress/products/:id', (req, res) => {
    if (queue.busy()) throw new Error('请等速卖通本轮采集结束后再删除');
    store.remove(id(req.params.id)); res.json({ ok: true });
  });
  app.post('/api/aliexpress/runs', (_req, res) => res.json(queue.start()));
  app.post('/api/aliexpress/runs/cancel', (_req, res) => { queue.cancel(); res.json({ ok: true }); });
  app.post('/api/aliexpress/verify', async (_req, res) => {
    const blocked = queue.blocked();
    if (!blocked) throw new Error('当前没有等待验证的速卖通采集');
    await queue.gate.run(() => queue.client.handOff(blocked.site, blocked.itemId));
    res.json({ ok: true });
  });
  app.post('/api/aliexpress/runs/resume', async (_req, res) => {
    if (await queue.client.held?.()) throw new Error('ego 的「星图速卖通」空间还在你手上：拖完滑块后，请先点页面底部的「交还给 Agent」');
    queue.resume(); res.json({ ok: true });
  });
  app.put('/api/aliexpress/settings', (req, res) => { queue.setInterval(Number(req.body?.intervalHours)); res.json({ intervalHours: queue.interval() }); });
}
