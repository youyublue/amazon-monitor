// One-off: remove reviews of other colours / merged models that old all-variant review runs saved
// under a product (see ReviewStore.otherVariantEntries). Dry run by default; --apply backs up first.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReviewStore } from '../server/review-store.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.MONITOR_DATA_DIR ? path.resolve(process.env.MONITOR_DATA_DIR) : path.join(project, 'data');
const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite')); db.exec('PRAGMA busy_timeout=5000;');
const reviews = new ReviewStore(db);
const list = reviews.otherVariantEntries();
for (const e of list) console.log(`${e.asin}  ${e.reviewId}  ${e.variant}  ${e.date ?? '日期未知'}`);
console.log(`共 ${list.length} 条不属于本款式的评论`);
if (!process.argv.includes('--apply') || !list.length) { if (list.length) console.log('预演结束，未改动。加 --apply 执行。'); process.exit(0); }
const backup = path.join(dataDir, 'backups', `monitor-before-removing-other-variant-reviews-${new Date().toISOString().slice(0, 10)}.sqlite`);
mkdirSync(path.dirname(backup), { recursive: true });
if (!existsSync(backup)) db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
db.exec('BEGIN');
try { console.log(`已删除 ${reviews.removeEntries(list)} 条；数据库备份：${backup}`); db.exec('COMMIT'); }
catch (error) { db.exec('ROLLBACK'); throw error; }
