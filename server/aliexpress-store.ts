import type { DatabaseSync } from 'node:sqlite';
import type { AliObservation, AliPage, AliProduct, AliSite } from '../shared/aliexpress.ts';

// AliExpress products and their price records, in the monitor's own SQLite file.
export class AliStore {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS ali_products (id INTEGER PRIMARY KEY, site TEXT NOT NULL, itemId TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, UNIQUE(site, itemId));
      CREATE TABLE IF NOT EXISTS ali_observations (id INTEGER PRIMARY KEY, productId INTEGER NOT NULL REFERENCES ali_products(id), at TEXT NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', shot TEXT, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS ali_observations_product ON ali_observations(productId, at);
      CREATE TABLE IF NOT EXISTS ali_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  }
  private product(row: Record<string, unknown>): AliProduct {
    return { id: Number(row.id), site: row.site as AliSite, itemId: String(row.itemId), model: String(row.model), title: String(row.title), image: String(row.image), active: Boolean(row.active), createdAt: String(row.createdAt) };
  }
  products(): AliProduct[] { return this.db.prepare('SELECT * FROM ali_products ORDER BY id').all().map(r => this.product(r)); }
  // Returns the products that were new.
  add(items: { site: AliSite; itemId: string }[], model = ''): AliProduct[] {
    const insert = this.db.prepare('INSERT OR IGNORE INTO ali_products (site, itemId, model, createdAt) VALUES (?, ?, ?, ?)');
    const added: number[] = [];
    for (const item of items) { const result = insert.run(item.site, item.itemId, model.trim().slice(0, 40), new Date().toISOString()); if (result.changes) added.push(Number(result.lastInsertRowid)); }
    return this.products().filter(p => added.includes(p.id));
  }
  update(id: number, patch: { active?: boolean; model?: string }) {
    if (!this.products().some(p => p.id === id)) throw new Error('速卖通商品不存在');
    if (patch.active !== undefined) this.db.prepare('UPDATE ali_products SET active=? WHERE id=?').run(patch.active ? 1 : 0, id);
    if (patch.model !== undefined) this.db.prepare('UPDATE ali_products SET model=? WHERE id=?').run(patch.model.trim().slice(0, 40), id);
  }
  remove(id: number) { this.db.prepare('DELETE FROM ali_observations WHERE productId=?').run(id); this.db.prepare('DELETE FROM ali_products WHERE id=?').run(id); }
  save(productId: number, page: AliPage, message: string, shot: string | null, at = new Date().toISOString()) {
    this.db.prepare('INSERT INTO ali_observations (productId, at, status, message, shot, payload) VALUES (?, ?, ?, ?, ?, ?)').run(productId, at, page.status, message, shot, JSON.stringify(page));
    if (page.status === 'ok') this.db.prepare(`UPDATE ali_products SET title=CASE WHEN ?<>'' THEN ? ELSE title END, image=CASE WHEN ?<>'' THEN ? ELSE image END WHERE id=?`).run(page.title, page.title, page.image, page.image, productId);
  }
  private observation(row: Record<string, unknown>): AliObservation {
    return { ...JSON.parse(String(row.payload)), id: Number(row.id), productId: Number(row.productId), at: String(row.at), status: row.status, message: String(row.message), shot: row.shot == null ? null : String(row.shot) };
  }
  // The newest record of each product.
  latest(): AliObservation[] {
    return this.db.prepare('SELECT o.* FROM ali_observations o JOIN (SELECT productId, MAX(id) id FROM ali_observations GROUP BY productId) m ON m.id=o.id ORDER BY o.productId').all().map(r => this.observation(r));
  }
  history(productId: number, limit = 200): AliObservation[] {
    return this.db.prepare('SELECT * FROM ali_observations WHERE productId=? ORDER BY id DESC LIMIT ?').all(productId, limit).map(r => this.observation(r));
  }
  observationById(id: number): AliObservation | null { const row = this.db.prepare('SELECT * FROM ali_observations WHERE id=?').get(id); return row ? this.observation(row) : null; }
  meta(key: string): string | null { const row = this.db.prepare('SELECT value FROM ali_meta WHERE key=?').get(key); return row ? String(row.value) : null; }
  setMeta(key: string, value: string) { this.db.prepare('INSERT INTO ali_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value); }
}
