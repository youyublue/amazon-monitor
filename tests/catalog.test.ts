import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandFromByline, brandFromTitle, filterProducts, isOwnBrand, normalizeBrand, ownBrandFromTitle, parseBsr, roboticRank, sortByRoboticRank, tableProducts } from '../shared/catalog.ts';
import type { Product } from '../shared/types.ts';

test('brand comes from the store byline in English and German', () => {
  assert.equal(brandFromByline('Visit the EASINE Store'), 'EASINE');
  assert.equal(brandFromByline('  Visit the roborock Store '), 'roborock');
  assert.equal(brandFromByline('Brand: ILIFE'), 'ILIFE');
  assert.equal(brandFromByline('Besuche den EASINE-Store'), 'EASINE');
  assert.equal(brandFromByline('Besuchen Sie den Tikom-Store'), 'Tikom');
  assert.equal(brandFromByline('Marke: Lefant'), 'Lefant');
  assert.equal(brandFromByline(''), null);
  assert.equal(brandFromByline('Visit the Store'), null);
});
test('title fallback only accepts a leading brand-like word', () => {
  assert.equal(brandFromTitle('ROPVACNIC Robot Vacuum and Mop Combo'), 'ROPVACNIC');
  assert.equal(brandFromTitle('roborock 2026 New Qrevo S Pro'), 'roborock');
  assert.equal(brandFromTitle('E3 Saugroboter ohne Wischfunktion'), null);
  assert.equal(brandFromTitle(''), null);
});
test('brand names are trimmed and own brands match case-insensitively', () => {
  assert.equal(normalizeBrand('  ILIFE   Store '), 'ILIFE Store');
  assert.throws(() => normalizeBrand('x'.repeat(41)), /40/);
  assert.equal(isOwnBrand('ilife'), true);
  assert.equal(isOwnBrand('EASINE'), true);
  assert.equal(isOwnBrand('roborock'), false);
  assert.equal(isOwnBrand(''), false);
});
test('BSR text keeps every category rank in US and German formats', () => {
  assert.deepEqual(parseBsr('Best Sellers Rank #375 in Home & Kitchen (See Top 100 in Home & Kitchen) #2 in Robotic Vacuums'), [
    { rank: 375, category: 'Home & Kitchen' }, { rank: 2, category: 'Robotic Vacuums' },
  ]);
  assert.deepEqual(parseBsr('Best Sellers Rank #1,280,600 in Home & Kitchen (See Top 100 in Home & Kitchen) #69 in Household Wet-Dry Vacuum Cleaners'), [
    { rank: 1280600, category: 'Home & Kitchen' }, { rank: 69, category: 'Household Wet-Dry Vacuum Cleaners' },
  ]);
  assert.deepEqual(parseBsr('Best Sellers Rank 4,378 in Home & Kitchen (See Top 100 in Home & Kitchen) 28 in Robotic Vacuums'), [
    { rank: 4378, category: 'Home & Kitchen' }, { rank: 28, category: 'Robotic Vacuums' },
  ]);
  assert.deepEqual(parseBsr('Amazon Bestseller-Rang: Nr. 4.378 in Küche, Haushalt & Wohnen (Siehe Top 100 in Küche, Haushalt & Wohnen) Nr. 28 in Saugroboter'), [
    { rank: 4378, category: 'Küche, Haushalt & Wohnen' }, { rank: 28, category: 'Saugroboter' },
  ]);
  assert.deepEqual(parseBsr(''), []);
  assert.deepEqual(parseBsr('Customer Reviews 4.1 out of 5 stars'), []);
});
test('the robot vacuum rank is the only ranking compared across products', () => {
  assert.deepEqual(roboticRank([{ rank: 375, category: 'Home & Kitchen' }, { rank: 2, category: 'Robotic Vacuums' }]), { rank: 2, category: 'Robotic Vacuums' });
  assert.deepEqual(roboticRank([{ rank: 28, category: 'Saugroboter' }]), { rank: 28, category: 'Saugroboter' });
  assert.deepEqual(roboticRank([{ rank: 3243, category: 'Küche, Haushalt & Wohnen' }, { rank: 20, category: 'Staubsaugroboter' }]), { rank: 20, category: 'Staubsaugroboter' });
  assert.equal(roboticRank([{ rank: 1, category: 'Commercial Indoor Robotic Vacuums' }]), null);
  assert.equal(roboticRank([{ rank: 69, category: 'Household Wet-Dry Vacuum Cleaners' }]), null);
  assert.equal(roboticRank(undefined), null);
});

const product = (asin: string, brand: string, market: Product['market'] = 'US'): Product => ({ asin, market, title: '', image: null, active: true, removed: false, createdAt: '', note: '', brand, brandSource: brand ? 'auto' : '' });
const list = [product('A000000001', 'ILIFE'), product('A000000002', 'roborock'), product('A000000003', 'EASINE', 'DE'), product('A000000004', '')];

test('own, competitor and single-brand filters', () => {
  assert.deepEqual(filterProducts(list, { group: 'all', brand: '' }).map(p => p.asin), ['A000000001', 'A000000002', 'A000000003', 'A000000004']);
  assert.deepEqual(filterProducts(list, { group: 'own', brand: '' }).map(p => p.asin), ['A000000001', 'A000000003']);
  assert.deepEqual(filterProducts(list, { group: 'competitor', brand: '' }).map(p => p.asin), ['A000000002']);
  assert.deepEqual(filterProducts(list, { group: 'all', brand: 'ROBOROCK' }).map(p => p.asin), ['A000000002']);
  assert.deepEqual(filterProducts(list, { group: 'own', brand: 'roborock' }), []);
});
test('rank sorting groups by marketplace and leaves unranked products last in original order', () => {
  const ranks = new Map([['A000000001', 12], ['A000000002', 3], ['A000000003', 1]]);
  assert.deepEqual(sortByRoboticRank(list, asin => ranks.get(asin) ?? null).map(p => p.asin), ['A000000002', 'A000000001', 'A000000003', 'A000000004']);
});
test('Japanese and Mexican store bylines resolve to the brand', () => {
  assert.equal(brandFromByline('アイライフ(Ilife)のストアを表示'), 'Ilife');
  assert.equal(isOwnBrand(brandFromByline('アイライフ(Ilife)のストアを表示')!), true);
  assert.equal(brandFromByline('ブランド: Anker'), 'Anker');
  assert.equal(brandFromByline('Visita la tienda de ILIFE'), 'ILIFE');
  assert.equal(brandFromByline('Marca: Tapo'), 'Tapo');
});
test('Japanese and Mexican BSR formats keep every category rank', () => {
  assert.deepEqual(parseBsr('Amazon 売れ筋ランキング ホーム＆キッチン - 7,126位 (ホーム＆キッチンの売れ筋ランキングを見る) ロボット型クリーナー - 13位'), [
    { rank: 7126, category: 'ホーム＆キッチン' }, { rank: 13, category: 'ロボット型クリーナー' },
  ]);
  assert.deepEqual(parseBsr('Clasificación en los más vendidos de Amazon nº164 en Hogar y Cocina (Ver el Top 100 en Hogar y Cocina) nº1 en Robots Aspiradores'), [
    { rank: 164, category: 'Hogar y Cocina' }, { rank: 1, category: 'Robots Aspiradores' },
  ]);
  assert.deepEqual(roboticRank([{ rank: 13, category: 'ロボット型クリーナー' }]), { rank: 13, category: 'ロボット型クリーナー' });
  assert.deepEqual(roboticRank([{ rank: 1, category: 'Robots Aspiradores' }]), { rank: 1, category: 'Robots Aspiradores' });
});
test('each marketplace tab splits own products from competitors, unknown brands go to competitors', () => {
  const items = [product('A000000001', 'ILIFE'), product('A000000002', 'roborock'), product('A000000003', 'EASINE', 'DE'), product('A000000004', ''), product('A000000005', 'ILIFE', 'JP')];
  assert.deepEqual(tableProducts(items, 'US', 'own').map(p => p.asin), ['A000000001']);
  assert.deepEqual(tableProducts(items, 'US', 'competitor').map(p => p.asin), ['A000000002', 'A000000004']);
  assert.deepEqual(tableProducts(items, 'DE', 'own').map(p => p.asin), ['A000000003']);
  assert.deepEqual(tableProducts(items, 'JP', 'own').map(p => p.asin), ['A000000005']);
  assert.deepEqual(tableProducts(items, 'MX', 'competitor'), []);
});
test('the Japanese spelling アイライフ counts as our ILIFE brand', () => {
  assert.equal(isOwnBrand('アイライフ'), true);
  assert.equal(brandFromByline('アイライフのストアを表示'), 'アイライフ');
  assert.equal(isOwnBrand(brandFromByline('アイライフのストアを表示')!), true);
});
test('a title that starts with one of our brands identifies it before the first capture', () => {
  assert.equal(ownBrandFromTitle('ILIFE アイライフ V2 Pro ロボット掃除機 76mm超薄型'), 'ILIFE');
  assert.equal(ownBrandFromTitle('アイライフ(ILIFE) ロボット掃除機 10000Pa'), 'ILIFE');
  assert.equal(ownBrandFromTitle('EASINE E3 Robot Vacuum Cleaner'), 'EASINE');
  assert.equal(ownBrandFromTitle('roborock Q7 M5 Robot Vacuum'), null);
  assert.equal(ownBrandFromTitle('Saugroboter mit Wischfunktion'), null);
  assert.equal(ownBrandFromTitle('ILIFEX Robot'), null);
  assert.equal(ownBrandFromTitle(''), null);
});

test('products in a named group get their own table; own/competitor tables keep the main catalogue', async () => {
  const { productGroups } = await import('../shared/catalog.ts');
  const product = (asin: string, brand: string, productGroup = '', market: Product['market'] = 'US') => ({ asin, market, brand, productGroup, title: '', image: null, active: true, removed: false, createdAt: '', note: '', brandSource: '' }) as Product;
  const items = [product('B0F4DKGRDN', 'ILIFE'), product('B0DSJF7ZDJ', 'Lefant'), product('B0B5STCX1L', 'Lekato', 'Music Stand Lights'), product('B08Z7Q5LCP', 'ILIFE', 'Music Stand Lights'), product('B0H4PYWXWZ', 'Tikom', 'Desk Lamps', 'DE')];
  assert.deepEqual(tableProducts(items, 'US', 'own').map(p => p.asin), ['B0F4DKGRDN']);
  assert.deepEqual(tableProducts(items, 'US', 'competitor').map(p => p.asin), ['B0DSJF7ZDJ']);
  assert.deepEqual(tableProducts(items, 'US', 'group:Music Stand Lights').map(p => p.asin), ['B0B5STCX1L', 'B08Z7Q5LCP']);
  assert.deepEqual(productGroups(items, 'US'), ['Music Stand Lights']);
  assert.deepEqual(productGroups(items, 'DE'), ['Desk Lamps']);
});
