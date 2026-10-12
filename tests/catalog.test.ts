import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandFromByline, brandFromTitle, filterProducts, isOwnBrand, normalizeBrand, parseBsr, roboticRank, sortByRoboticRank } from '../shared/catalog.ts';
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
