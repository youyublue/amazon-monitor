import type { OffsiteInput } from '../shared/offsite.ts';

// Public posts checked during initial research. Imported only once on each database.
export const ropvacnicExamples: OffsiteInput[] = [
  { platform: 'Slickdeals', url: 'https://slickdeals.net/f/20234280-ropvacnic-robot-vacuum-and-mop-combo-5200pa-suction-robotic-cleaner-59-99',
    title: 'ROPVACNIC 5200Pa 扫拖机器人折扣', publishedAt: '2026-10-30', code: 'JPYEM9FK', asin: 'B0GDXV2KJ4', priceText: '$59.99', amount: 59.99, currency: 'USD',
    evidence: '“for $59.99 when you use code JPYEM9FK at checkout” · 页面已标记过期。', discovery: '公开网页核验' },
  { platform: 'DealCatcher', url: 'https://www.dealcatcher.com/deals/grocery/cleaning-supplies/ropvacnic-robot-vacuum-and-mop-combo-suction-robotic-cleaner-444688',
    title: 'ROPVACNIC 扫拖机器人优惠码', code: 'JPYEM9FK', priceText: '$59.99', amount: 59.99, currency: 'USD',
    evidence: '折后 $59.99，折扣码 JPYEM9FK。页面列出的 2026-11-05 为截止日期。', discovery: '公开搜索收录' },
  { platform: 'Free Stuff Finder', url: 'https://www.freestufffinder.com/?p=3348501',
    title: 'ROPVACNIC 扫拖机器人折后包邮', publishedAt: '2026-08-03T18:19:00Z', code: '3K9WHYJY', priceText: '$69.99', amount: 69.99, currency: 'USD',
    evidence: '“JUST $69.99 (Reg $139.99) + FREE Shipping” · 折扣码 3K9WHYJY。', discovery: '公开搜索收录' },
];
