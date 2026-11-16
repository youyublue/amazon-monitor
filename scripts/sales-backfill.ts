// Fills sales history from LingXing further back than the 30 days the service keeps itself.
//   node scripts/sales-backfill.ts          (back to one year ago)
//   node scripts/sales-backfill.ts 730      (back to two years ago)
// Each channel is filled below its earliest stored day, 90 days per query, with a pause between LingXing calls.
// It stops at the first error; run it again to continue from where it stopped. Safe while the service runs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../server/store.ts';
import { SalesStore, importSales, importStoreSales, importWalmartSales } from '../server/sales.ts';
import { LingXing, lingxingConfig } from '../server/lingxing.ts';
import { salesProducts } from '../server/sales-api.ts';
import { backfillChannel } from '../server/sales-backfill.ts';
import { localDay, shiftDay, type SalesChannel } from '../shared/sales.ts';
import type { Market } from '../shared/types.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.MONITOR_DATA_DIR ? path.resolve(process.env.MONITOR_DATA_DIR) : path.join(project, 'data');
const config = lingxingConfig(dataDir);
if (!config) { console.error('缺少 data/lingxing.json（领星接口地址和密钥）'); process.exit(1); }
const days = Number(process.argv[2] || 365);
if (!Number.isInteger(days) || days < 31 || days > 1100) { console.error('天数须为 31–1100 之间的整数'); process.exit(1); }
const store = new Store(path.join(dataDir, 'monitor.sqlite')); const sales = new SalesStore(store.db);
const lingxing = new LingXing(config);
const pause = () => new Promise(resolve => setTimeout(resolve, 400));
const client = { call: async (toolId: string, params: Record<string, unknown>) => { await pause(); return lingxing.call(toolId, params); } };
const products = salesProducts(store);
const amazon = [...new Set(products.map(p => p.market))] as Market[];
const channels: SalesChannel[] = [...amazon, 'WM-US', ...sales.stores().map(s => s.channel)];
const label = (c: SalesChannel) => sales.channel(c)?.label ?? c;
try {
  for (const channel of channels) {
    const target = shiftDay(localDay(channel, new Date()), -(days - 1));
    await backfillChannel(sales, channel, target, (from, to) =>
      channel === 'WM-US' ? importWalmartSales(client, sales, from, to)
        : channel.startsWith('S-') ? importStoreSales(client, sales, channel as `S-${string}`, channel.slice(2), from, to)
          : importSales(client, sales, products.filter(p => p.market === channel), from, to),
    (from, to) => console.log(`${label(channel)}：${from} 至 ${to}`));
  }
  console.log(`完成：已补到 ${days} 天前`);
} catch (error) {
  console.error(`停止：${error instanceof Error ? error.message : error}\n再次运行同一命令会从停下的地方继续。`); process.exitCode = 1;
} finally { store.close(); }
