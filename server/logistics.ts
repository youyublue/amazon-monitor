import { json, type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { isMarket } from '../shared/markets.ts';
import type { Market } from '../shared/types.ts';
import { today, validate } from '../shared/logistics/ledger.js';
import type { LogisticsSync } from './logistics-sync.ts';
import type { LogisticsBook, LogisticsSnapshot, LogisticsSyncStatus } from '../shared/logistics/types.ts';
import { ResponseCache, sendCachedJson } from './response-cache.ts';

type SyncState = Omit<LogisticsSyncStatus, 'configured' | 'busy'>;
const syncKey = (market: Market) => market === 'US' ? 'logistics-sync' : `logistics-sync:${market}`;
const emptyBook = (market: Market): LogisticsBook => ({ market, warehouses: [], batches: [] });

function selectedMarket(value: unknown): Market {
  if (value === undefined) return 'US';
  if (isMarket(value)) return value;
  throw new Error('请选择有效的物流站点');
}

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
      CREATE TABLE IF NOT EXISTS logistics_market_books (
        market TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        updatedAt TEXT,
        book TEXT NOT NULL
      );
      INSERT OR IGNORE INTO logistics_market_books(market, revision, updatedAt, book)
      SELECT 'US', revision, updatedAt, book FROM logistics_book WHERE id=1;
    `);
  }

  read(market: Market = 'US'): LogisticsSnapshot {
    const row = this.db.prepare('SELECT revision, updatedAt, book FROM logistics_market_books WHERE market=?').get(market);
    return row ? { revision: Number(row.revision), updatedAt: row.updatedAt as string | null, book: JSON.parse(String(row.book)) }
      : { revision: 0, updatedAt: null, book: emptyBook(market) };
  }

  readMeta(market: Market = 'US'): { revision: number; updatedAt: string | null } {
    const row = this.db.prepare('SELECT revision, updatedAt FROM logistics_market_books WHERE market=?').get(market);
    return row ? { revision: Number(row.revision), updatedAt: row.updatedAt as string | null } : { revision: 0, updatedAt: null };
  }

  syncState(market: Market = 'US'): SyncState {
    const row = this.db.prepare('SELECT value FROM meta WHERE key=?').get(syncKey(market));
    return row ? JSON.parse(String(row.value)) as SyncState : { lastAttempt: null, lastSuccess: null, error: null };
  }

  setSyncState(state: SyncState, market: Market = 'US') {
    this.db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(syncKey(market), JSON.stringify(state));
  }

  save(revision: number, book: unknown, market: Market = 'US'): LogisticsSnapshot | null {
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error('台账版本无效，请重新加载');
    validate(book, today(), market);
    const updatedAt = new Date().toISOString();
    const serialized = JSON.stringify(book);
    const result = revision === 0
      ? this.db.prepare(`INSERT INTO logistics_market_books VALUES (?, 1, ?, ?)
          ON CONFLICT (market) DO UPDATE SET revision=1, updatedAt=excluded.updatedAt, book=excluded.book WHERE revision=0`).run(market, updatedAt, serialized)
      : this.db.prepare('UPDATE logistics_market_books SET book=?, revision=revision+1, updatedAt=? WHERE market=? AND revision=?').run(serialized, updatedAt, market, revision);
    return result.changes ? { book, revision: revision + 1, updatedAt } : null;
  }
}

export function logisticsApi(app: Express, store: LogisticsStore, sync: LogisticsSync) {
  const bookCache = new ResponseCache(16, 8 * 1024 * 1024);
  app.get('/api/logistics/book', (req, res) => {
    const market = selectedMarket(req.query.market);
    const meta = store.readMeta(market);
    sendCachedJson(req, res, bookCache, `${market}:${meta.revision}:${meta.updatedAt ?? ''}`, () => store.read(market));
  });
  app.get('/api/logistics/sync', (req, res) => res.json(sync.status(selectedMarket(req.query.market))));
  app.post('/api/logistics/sync', (req, res) => {
    const market = selectedMarket(req.query.market);
    sync.refresh([market]);
    res.status(202).json(sync.status(market));
  });
  app.put('/api/logistics/book', json({limit: '2mb'}), (req, res) => {
    const saved = store.save(req.body?.revision, req.body?.book, selectedMarket(req.query.market));
    if (!saved) {
      res.status(409).json({error: '台账已更新。请核对当前修改，再重新加载台账后保存。'});
      return;
    }
    res.json(saved);
  });
}
