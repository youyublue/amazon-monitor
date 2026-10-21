// Imports daily sales, traffic and advertising figures of our own (ILIFE / EASINE) watched products from LingXing.
//   node scripts/sales-import.ts                  (the last 30 days up to yesterday, Beijing time)
//   node scripts/sales-import.ts 2026-09-21 2026-10-20
// Needs data/lingxing.json. Safe to run while the service is running; a day already imported is replaced.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SalesStore, importSales } from '../server/sales.ts';
import { LingXing, lingxingConfig } from '../server/lingxing.ts';
import { isOwnBrand } from '../shared/catalog.ts';
import { dayInShanghai } from '../server/domain.ts';
import type { Market } from '../shared/types.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.MONITOR_DATA_DIR ? path.resolve(process.env.MONITOR_DATA_DIR) : path.join(project, 'data');
const config = lingxingConfig(dataDir);
if (!config) { console.error('缺少 data/lingxing.json（领星接口地址和密钥）'); process.exit(1); }
const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite'));
db.exec('PRAGMA busy_timeout=5000;');
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const yesterday = shift(dayInShanghai(new Date()), -1);
const [from = shift(yesterday, -29), to = yesterday] = process.argv.slice(2);
const products = db.prepare("SELECT asin, market, brand FROM products WHERE removed=0 AND productGroup=''").all()
  .filter(p => isOwnBrand(String(p.brand || ''))).map(p => ({ asin: String(p.asin), market: p.market as Market }));
console.log(`从领星导入 ${from} 至 ${to}，我方商品 ${products.length} 个…`);
const result = await importSales(new LingXing(config), new SalesStore(db), products, from, to);
console.log(`已导入 ${result.days} 条日数据：${Object.entries(result.markets).map(([m, n]) => `${m} ${n}`).join('，')}`);
if (result.missing.length) console.log(`领星没有数据（可能尚未出单或不在已授权店铺）：${result.missing.join('、')}`);
db.close();
