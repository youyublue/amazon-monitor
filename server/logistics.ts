import { json, type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { today, validate } from '../shared/logistics/ledger.js';
import type { LogisticsBook, LogisticsSnapshot } from '../shared/logistics/types.ts';

export class LogisticsStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS logistics_book (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL,
        updatedAt TEXT,
        book TEXT NOT NULL
      );
      INSERT OR IGNORE INTO logistics_book(id, revision, book)
      VALUES (1, 0, '{"warehouses":[],"batches":[]}');
    `);
  }

  read(): LogisticsSnapshot {
    const row = this.db.prepare('SELECT revision, updatedAt, book FROM logistics_book WHERE id=1').get()!;
    return { revision: Number(row.revision), updatedAt: row.updatedAt as string | null, book: JSON.parse(String(row.book)) };
  }

  save(revision: number, book: unknown): LogisticsSnapshot | null {
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('台账版本无效，请重新加载');
    validate(book, today());
    const updatedAt = new Date().toISOString();
    const result = this.db.prepare(`
      UPDATE logistics_book SET book=?, revision=revision+1, updatedAt=? WHERE id=1 AND revision=?
    `).run(JSON.stringify(book), updatedAt, revision);
    return result.changes ? { book: book as LogisticsBook, revision: revision + 1, updatedAt } : null;
  }
}

export function logisticsApi(app: Express, store: LogisticsStore) {
  app.get('/api/logistics/book', (_req, res) => res.json(store.read()));
  app.put('/api/logistics/book', json({limit: '2mb'}), (req, res) => {
    const saved = store.save(req.body?.revision, req.body?.book);
    if (!saved) {
      res.status(409).json({error: '台账已在其他页面更新。请先导出当前页面的台账，重新加载后再核对。'});
      return;
    }
    res.json(saved);
  });
}
