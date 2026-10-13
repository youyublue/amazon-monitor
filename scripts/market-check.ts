// Usage: node scripts/market-check.ts JP B0DZ2D6P65 B0GWDG6XPC
// Captures with a throwaway browser profile and prints every field; never touches data/.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Collector } from '../server/collector.ts';
import { normalizeSettings } from '../server/settings.ts';
import { isMarket } from '../shared/markets.ts';
import { brandFromByline, roboticRank } from '../shared/catalog.ts';

const [market, ...asins] = process.argv.slice(2);
if (!isMarket(market) || !asins.length || asins.some(a => !/^[A-Z0-9]{10}$/.test(a))) {
  console.error('用法：node scripts/market-check.ts <US|DE|JP|MX> <ASIN>…');
  process.exit(1);
}
const directory = mkdtempSync(path.join(tmpdir(), `market-check-${market}-`));
const collector = new Collector(directory);
const settings = normalizeSettings({ silent: true, enabled: false });
try {
  for (const asin of asins) {
    const o = await collector.capture(asin, settings, market);
    console.log(JSON.stringify({
      asin, status: o.status, error: o.error, zip: o.zip, location: o.raw?.locationText,
      price: o.priceCents, currency: o.currency, reference: [o.referencePriceLabel, o.referencePriceCents, o.strikethroughPresent],
      rating: o.rating, ratings: o.ratingsCount, brand: brandFromByline(o.raw?.bylineText || ''), byline: o.raw?.bylineText,
      bsr: roboticRank(o.bsrRanks), bsrText: o.bsrText, points: [o.pointsText, o.pointsRate],
      deals: o.raw?.dealTexts, coupons: o.raw?.couponTexts, types: o.promotionTypes, availability: o.availability,
      screenshot: o.evidence?.image ? path.join(directory, 'screenshots', o.evidence.image) : null,
    }, null, 2));
  }
} finally { await collector.close(); }
console.log(`临时目录：${directory}`);
