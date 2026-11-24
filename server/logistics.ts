import { json, type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { today, validate } from '../shared/logistics/ledger.js';
import type { LogisticsSync } from './logistics-sync.ts';
import type { LogisticsBook, LogisticsSnapshot, LogisticsSyncStatus } from '../shared/logistics/types.ts';

type SyncState = Pick<LogisticsSyncStatus, 'lastAttempt' | 'lastSuccess' | 'error'>;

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
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO logistics_book(id, revision, book)
      VALUES (1, 0, '{"warehouses":[],"batches":[]}');
    `);
  }

  read(): LogisticsSnapshot {
    const row = this.db.prepare('SELECT revision, updatedAt, book FROM logistics_book WHERE id=1').get()!;
    return { revision: Number(row.revision), updatedAt: row.updatedAt as string | null, book: JSON.parse(String(row.book)) };
  }

  syncState(): SyncState {
    const row = this.db.prepare("SELECT value FROM meta WHERE key='logistics-sync'").get();
    return row ? JSON.parse(String(row.value)) as SyncState : { lastAttempt: null, lastSuccess: null, error: null };
  }

  setSyncState(state: SyncState) {
    this.db.prepare("INSERT INTO meta VALUES ('logistics-sync', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(state));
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

export function logisticsApi(app: Express, store: LogisticsStore, sync: LogisticsSync) {
  app.get('/api/logistics/book', (_req, res) => res.json(store.read()));
  app.get('/api/logistics/sync', (_req, res) => res.json(sync.status()));
  app.post('/api/logistics/sync', (_req, res) => { sync.refresh(); res.status(202).json(sync.status()); });
  app.put('/api/logistics/book', json({limit: '2mb'}), (req, res) => {
    const saved = store.save(req.body?.revision, req.body?.book);
    if (!saved) {
      res.status(409).json({error: '台账已更新。请核对当前修改，再重新加载台账后保存。'});
      return;
    }
    res.json(saved);
  });
}
