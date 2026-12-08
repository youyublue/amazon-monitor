import type { DatabaseSync } from 'node:sqlite';
import type { Express } from 'express';
import { postIdentity, postPlatform, type OffsiteBrand, type OffsiteEntry, type OffsiteInput, type OffsiteRun, type OffsiteView, type SourceResult } from '../shared/offsite.ts';
import { offsiteActivity } from '../shared/offsite-activity.ts';
import { recentReach } from './offsite-reach.ts';
import { initBrief, latestSlickdeals, markBriefRead, morningBrief } from './offsite-brief.ts';
import { inspectSlickdeals, slickdealsSource, SlickdealsVerification } from './offsite-slickdeals.ts';
import { offsiteSources, type OffsiteSource } from './offsite-sources.ts';
import { ropvacnicExamples } from './offsite-ropvacnic.ts';
import { ResponseCache, sendCachedJson } from './response-cache.ts';

const sixHours = 6 * 60 * 60 * 1000;
function str(value: unknown, max: number) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
function validDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
}
export class OffsiteMonitor {
  private db: DatabaseSync;
  private sources: OffsiteSource[];
  private task: Promise<void> | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private controller?: AbortController;
  private mutationVersion = 0;
  private markChanged() { this.mutationVersion++; }
  dataRevision() { return `${this.mutationVersion}:${this.db.prepare('PRAGMA data_version').get()?.data_version}`; }
  isBusy() { return Boolean(this.task); }
  constructor(db: DatabaseSync, sources = offsiteSources) {
    this.db = db;
    this.sources = sources;
    db.exec(`
      CREATE TABLE IF NOT EXISTS offsite_brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS offsite_entries (id INTEGER PRIMARY KEY, brandId INTEGER NOT NULL REFERENCES offsite_brands(id), identity TEXT NOT NULL,
        url TEXT NOT NULL, platform TEXT NOT NULL, title TEXT NOT NULL, evidence TEXT NOT NULL, publishedAt TEXT, priceText TEXT, amount REAL, currency TEXT, code TEXT, asin TEXT,
        firstSeen TEXT NOT NULL, lastSeen TEXT NOT NULL, discovery TEXT NOT NULL, UNIQUE(brandId,identity));
      CREATE INDEX IF NOT EXISTS offsite_offer ON offsite_entries(brandId,code,currency,amount);
      CREATE TABLE IF NOT EXISTS offsite_runs (id INTEGER PRIMARY KEY, brandId INTEGER NOT NULL REFERENCES offsite_brands(id), startedAt TEXT NOT NULL,
        finishedAt TEXT, status TEXT NOT NULL, details TEXT NOT NULL DEFAULT '[]', source TEXT);
      CREATE INDEX IF NOT EXISTS offsite_runs_brand ON offsite_runs(brandId,id);
    `);
    if (!db.prepare('PRAGMA table_info(offsite_runs)').all().some(c => c.name === 'source')) db.exec('ALTER TABLE offsite_runs ADD COLUMN source TEXT');
    initBrief(db);
    db.prepare("UPDATE offsite_runs SET status='interrupted',finishedAt=? WHERE status='running'").run(new Date().toISOString());
    db.exec('BEGIN');
    try {
      const inserted = db.prepare("INSERT OR IGNORE INTO offsite_brands(name) VALUES ('ROPVACNIC')").run();
      if (inserted.changes) for (const entry of ropvacnicExamples) this.record(Number(inserted.lastInsertRowid), entry);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  private brands(): OffsiteBrand[] {
    return this.db.prepare('SELECT * FROM offsite_brands ORDER BY id').all().map(r => ({ id: Number(r.id), name: String(r.name), active: Boolean(r.active) }));
  }
  brand(id: number) {
    const brand = this.brands().find(b => b.id === id);
    if (!brand) throw new Error('找不到这个监控品牌');
    return brand;
  }
  addBrand(raw: unknown) {
    const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 80 || !/^[\p{L}\p{N} .&+'’_-]+$/u.test(name)) throw new Error('请输入 1 到 80 字的品牌名称');
    const existing = this.brands().find(b => b.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    const id = Number(this.db.prepare('INSERT INTO offsite_brands(name) VALUES (?)').run(name).lastInsertRowid);
    this.markChanged();
    return id;
  }
  setActive(id: number, active: unknown) {
    this.brand(id);
    if (typeof active !== 'boolean') throw new Error('监控开关无效');
    this.db.prepare('UPDATE offsite_brands SET active=? WHERE id=?').run(Number(active), id);
    this.markChanged();
  }
  brief(username: string, days?: number) { return morningBrief(this.db, username, days); }
  readBrief(username: string, cursor: number, until: string) { markBriefRead(this.db, username, cursor, until); this.markChanged(); }
  record(id: number, item: OffsiteInput) {
    const key = postIdentity(item.url);
    const now = new Date().toISOString();
    const row = this.db.prepare('SELECT id, discovery, amount FROM offsite_entries WHERE brandId=? AND identity=?').get(id, key);
    const data = {
      platform: item.platform, title: item.title, evidence: item.evidence, publishedAt: item.publishedAt || null,
      priceText: item.priceText || null, amount: item.amount ?? null, currency: item.currency || null,
      code: item.code?.toUpperCase() || null, asin: item.asin || null, discovery: item.discovery || '公开来源', now,
    };
    if (!row) {
      const inserted = this.db.prepare(`INSERT INTO offsite_entries(brandId,identity,url,platform,title,evidence,publishedAt,priceText,amount,currency,code,asin,discovery,firstSeen,lastSeen)
        VALUES ($id,$key,$url,$platform,$title,$evidence,$publishedAt,$priceText,$amount,$currency,$code,$asin,$discovery,$now,$now)`)
        .run({...data, id, key, url: item.url});
      this.noteReach(Number(inserted.lastInsertRowid), now, item);
      this.markChanged();
      return true;
    }
    // Keep the excerpt from the primary source on a subsequent search-index hit.
    const isIndex = (name: unknown) => typeof name === 'string' && (name.startsWith('Bing') || name === '公开搜索收录');
    if (data.discovery !== '手动补录' && row.discovery !== data.discovery && (!isIndex(row.discovery) || isIndex(data.discovery))) {
      if (data.discovery === slickdealsSource && row.discovery === '公开网页核验' && item.publishedAt?.endsWith('Z')) {
        if (data.amount !== null && row.amount !== data.amount) {
          this.db.prepare(`UPDATE offsite_entries SET publishedAt=?,lastSeen=?,priceText=?,amount=?,currency=?,
            code=?,title=?,evidence=?,discovery=? WHERE id=?`).run(item.publishedAt,now,data.priceText,data.amount,data.currency,
              data.code,data.title,data.evidence,data.discovery,row.id);
        } else {
          this.db.prepare('UPDATE offsite_entries SET publishedAt=?,lastSeen=? WHERE id=?').run(item.publishedAt,now,row.id);
        }
      } else {
        this.db.prepare('UPDATE offsite_entries SET lastSeen=? WHERE id=?').run(now, row.id);
      }
    } else {
      this.db.prepare(`UPDATE offsite_entries SET platform=$platform,title=$title,evidence=COALESCE(NULLIF($evidence,''),evidence),
        publishedAt=COALESCE($publishedAt,publishedAt), amount=CASE WHEN $priceText IS NULL THEN amount ELSE $amount END,
        currency=CASE WHEN $priceText IS NULL THEN currency ELSE $currency END,priceText=COALESCE($priceText,priceText),
        code=CASE WHEN $amount IS NOT NULL AND $amount IS NOT amount THEN $code ELSE COALESCE($code,code) END,
        asin=COALESCE($asin,asin),discovery=$discovery,lastSeen=$now WHERE id=$id`).run({...data,id:row.id});
    }
    this.noteReach(Number(row.id), now, item);
    this.markChanged();
    return false;
  }
  private noteReach(entryId: number, at: string, item: OffsiteInput) {
    if (item.views || item.votes || item.comments) {
      this.db.prepare('INSERT OR REPLACE INTO offsite_reach VALUES(?,?,?,?,?)').run(entryId,at,item.views ?? null,item.votes ?? null,item.comments ?? null);
    }
  }
  view(requested?: number): OffsiteView {
    const brands = this.brands();
    const brandId = requested === undefined ? brands[0]?.id ?? null : this.brand(requested).id;
    const entries = this.db.prepare(`SELECT a.id,a.url,a.platform,a.title,a.evidence,a.publishedAt,a.priceText,a.amount,a.currency,a.code,a.asin,a.firstSeen,a.lastSeen,a.discovery,
      ${recentReach} AS reach,
      (SELECT COUNT(*) FROM offsite_entries b WHERE b.brandId=a.brandId AND b.platform!=a.platform COLLATE NOCASE
        AND b.code=a.code AND b.currency=a.currency AND b.amount=a.amount
        AND ((a.asin=b.asin) OR ((a.asin IS NULL OR b.asin IS NULL) AND length(a.code)>=7 AND a.code GLOB '*[0-9]*' AND a.code GLOB '*[A-Z]*'))
        AND (a.publishedAt IS NULL OR b.publishedAt IS NULL OR abs(julianday(a.publishedAt)-julianday(b.publishedAt))<=30)) AS related
      FROM offsite_entries a WHERE a.brandId=? ORDER BY a.publishedAt IS NULL, a.publishedAt DESC, a.id DESC`).all(brandId) as unknown as (Omit<OffsiteEntry,'activity'|'engagement'> & {reach: string})[];
    const now = new Date();
    const runs = this.db.prepare('SELECT id,startedAt,finishedAt,status,details,source FROM offsite_runs WHERE brandId=? ORDER BY id DESC LIMIT 40').all(brandId)
      .map(r => ({ ...r, details: JSON.parse(String(r.details)) })) as unknown as OffsiteRun[];
    const slickdeals = brandId === null ? null : latestSlickdeals(this.db, brandId);
    return { brands, brandId, entries: entries.map(({reach,...entry}) => ({
      ...entry, activity:offsiteActivity(entry.platform,entry.evidence,now), engagement:JSON.parse(reach),
    })), runs, busy: Boolean(this.task), slickdealsIssue: slickdeals?.result.error ? slickdeals.result : null };
  }
  private availableBrand(id: number) {
    const brand = this.brand(id);
    if (!brand.active) throw new Error('请先恢复这个品牌的监控');
    if (this.task) throw new Error('已有站外推广采集在运行');
    return brand;
  }
  async inspect(id: number) {
    const brand = this.availableBrand(id);
    this.controller = new AbortController();
    this.markChanged();
    const opening = inspectSlickdeals(brand.name, this.controller.signal);
    this.task = opening.catch(() => {}).finally(() => { this.task = null; this.controller = undefined; this.markChanged(); });
    await opening;
  }
  scan(id: number, retrySlickdeals = false) {
    const brand = this.availableBrand(id);
    const sources = retrySlickdeals ? this.sources.filter(s => s.name === slickdealsSource) : this.sources;
    if (retrySlickdeals && !sources.length) throw new Error('Slickdeals 采集来源未启用');
    const run = Number(this.db.prepare("INSERT INTO offsite_runs(brandId, startedAt,status,source) VALUES (?,?,'running',?)")
      .run(id,new Date().toISOString(),retrySlickdeals ? slickdealsSource : null).lastInsertRowid);
    this.controller = new AbortController();
    this.markChanged();
    this.task = this.collect(run, brand, this.controller.signal, sources, retrySlickdeals).catch(error => {
      console.error('站外推广保存失败', error instanceof Error ? error.message : error);
      this.db.prepare("UPDATE offsite_runs SET status='failed',finishedAt=? WHERE id=?").run(new Date().toISOString(),run);
    }).finally(() => { this.task = null; this.controller = undefined; this.markChanged(); });
    return run;
  }
  private async collect(run: number, brand: OffsiteBrand, stop: AbortSignal, sources: OffsiteSource[], retrySlickdeals: boolean) {
    const results: SourceResult[] = [];
    for (const source of sources) {
      if (stop.aborted) break;
      const result: SourceResult = { source: source.name, found: 0, added: 0 };
      try {
        const rows = await source.collect(brand.name, AbortSignal.any([stop, AbortSignal.timeout(source.timeoutMs ?? 18_000)]), retrySlickdeals);
        const byPost = new Map(rows.map(row => [postIdentity(row.url), row]));
        this.db.exec('BEGIN');
        try {
          for (const row of byPost.values()) if (this.record(brand.id, row)) result.added++;
          this.db.exec('COMMIT');
        } catch (error) { this.db.exec('ROLLBACK'); result.added = 0; throw error; }
        result.found = byPost.size;
      } catch (error) {
        if (stop.aborted) break;
        result.error = error instanceof Error ? error.message.slice(0,180) : '采集失败';
        if (error instanceof SlickdealsVerification) result.needsVerification = true;
      }
      results.push(result);
      this.db.prepare('UPDATE offsite_runs SET details=? WHERE id=?').run(JSON.stringify(results),run);
      this.markChanged();
    }
    const errors = results.filter(r => r.error).length;
    const status = stop.aborted ? 'interrupted' : !errors ? 'completed' : errors === results.length ? 'failed' : 'partial';
    this.db.prepare('UPDATE offsite_runs SET finishedAt=?, status=? WHERE id=?').run(new Date().toISOString(),status,run);
    this.markChanged();
  }
  start() {
    if (this.timer) return;
    const tick = () => {
      if (this.task) return;
      const due = this.db.prepare(`SELECT b.id, MAX(r.startedAt) AS last FROM offsite_brands b LEFT JOIN offsite_runs r ON r.brandId=b.id AND r.source IS NULL
        WHERE b.active=1 GROUP BY b.id HAVING last IS NULL OR last<=? ORDER BY last,b.id LIMIT 1`).get(new Date(Date.now()-sixHours).toISOString());
      if (due) this.scan(Number(due.id));
    };
    this.timer = setInterval(tick, 60_000); this.timer.unref(); tick();
  }
  async idle() { await this.task; }
  async stop() { clearInterval(this.timer); this.timer = undefined; this.controller?.abort(); await this.idle(); }
}

export function offsiteApi(app: Express, monitor: OffsiteMonitor) {
  const viewCache = new ResponseCache(24, 8 * 1024 * 1024);
  const briefCache = new ResponseCache(24, 8 * 1024 * 1024);
  app.get('/api/offsite/brief',(req,res) => {
    const days = req.query.days === undefined ? undefined : Number(req.query.days);
    if (days !== undefined && ![1,7,30].includes(days)) throw new Error('晨报时间范围无效');
    const username = res.locals.account.username;
    const key = JSON.stringify([username, days ?? 'last', monitor.dataRevision(), Math.floor(Date.now() / 15_000)]);
    sendCachedJson(req, res, briefCache, key, () => monitor.brief(username, days));
  });
  app.post('/api/offsite/brief/read',(req,res) => {
    monitor.readBrief(res.locals.account.username,req.body?.cursor,req.body?.until);
    res.json({ok:true});
  });
  app.get('/api/offsite',(req,res) => {
    const brandId = req.query.brandId === undefined ? undefined : Number(req.query.brandId);
    const key = JSON.stringify([brandId ?? 'default', monitor.dataRevision(), monitor.isBusy(), Math.floor(Date.now() / 60_000)]);
    sendCachedJson(req, res, viewCache, key, () => monitor.view(brandId));
  });
  app.post('/api/offsite/brands',(req,res) => res.json({id:monitor.addBrand(req.body?.name)}));
  app.patch('/api/offsite/brands/:id',(req,res) => { monitor.setActive(Number(req.params.id),req.body?.active); res.json({ok:true}); });
  app.post('/api/offsite/scan',(req,res) => res.status(202).json({id:monitor.scan(Number(req.body?.brandId),req.body?.slickdealsOnly === true)}));
  app.post('/api/offsite/slickdeals/inspect',async (req,res) => { await monitor.inspect(Number(req.body?.brandId)); res.json({ok:true}); });
  app.post('/api/offsite/entries',(req,res) => {
    const body = req.body || {};
    const brand = monitor.brand(Number(body.brandId));
    const url = str(body.url, 4097);
    postIdentity(url);
    const title = str(body.title, 300);
    const publishedAt = str(body.publishedAt, 32);
    if (!title || (publishedAt && !validDay(publishedAt))) throw new Error('请填写帖子标题并核对发布日期');
    const priceText = str(body.priceText, 80);
    const price = priceText.match(/^(USD|CAD|MXN|EUR|GBP|COP|US\$|€|£)\s*[$€£]?\s*(\d+(?:\.\d{1,2})?)$/i);
    const currency = price && ({'US$':'USD','€':'EUR','£':'GBP'}[price[1]] || price[1].toUpperCase());
    const added = monitor.record(brand.id,{url,title,platform:postPlatform(url),evidence:str(body.evidence,1200),publishedAt,priceText,
      currency:currency || undefined,amount:price ? Number(price[2]) : undefined, code:str(body.code,60),discovery:'手动补录'});
    res.json({added});
  });
}
