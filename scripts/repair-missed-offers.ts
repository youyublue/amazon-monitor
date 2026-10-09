import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Observation, OcrLine } from '../shared/types.ts';
import { parseObservation } from '../server/domain.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.argv[2] && process.argv[2] !== '--apply' ? process.argv[2] : path.join(project, 'data'));
const apply = process.argv.includes('--apply');
const report = JSON.parse(readFileSync(path.join(dataDir, 'audits', 'offer-history.json'), 'utf8')) as {
  candidates: { id: number; asin: string; activity: string; priceCents: number | null; evidenceImage: string;
    ocrSource: string; lines: OcrLine[] }[];
};
const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite'));
const all = db.prepare('SELECT id,asin,day,capturedAt,status,payload FROM observations').all();
const byId = new Map(all.map(row => [Number(row.id), row]));
const correctedIds = new Set(all.map(row => (JSON.parse(String(row.payload)) as Observation).correctionOf).filter((id): id is number => id != null));
const approved = new Map([
  ['B0GHWNW6D1', { percent: 31, price: 12998 }],
  ['B0GX9TZQY5', { percent: 37, price: 29999 }],
  ['B0FKH1RW65', { percent: 15, price: 24999 }],
]);
type Change = { parentId: number; asin: string; day: string; before: string; after: string; corrected: Observation };
const changes: Change[] = [];

function originalFor(id: number, image: string): Observation {
  const row = byId.get(id);
  assert.ok(row, `记录 #${id} 不存在`);
  const observation = { market: 'US', ...JSON.parse(String(row.payload)) } as Observation;
  assert.equal(observation.asin, row.asin);
  assert.equal(observation.status, 'complete');
  assert.equal(observation.market, 'US');
  assert.equal(observation.evidence?.image, image);
  assert.ok(existsSync(path.join(dataDir, 'screenshots', image)), `记录 #${id} 截图缺失`);
  assert.equal(observation.raw?.selectedAsin, observation.asin);
  assert.match(observation.raw.url, /^https:\/\/www\.amazon\.com\/dp\//);
  return observation;
}
function addChange(parentId: number, original: Observation, corrected: Observation, description: string) {
  if (correctedIds.has(parentId)) return;
  delete corrected.id; delete corrected.runId;
  corrected.correctionOf = parentId;
  corrected.correctionNote = description + ' 原记录保留；优惠后价格仅为估算，未验证结算或活动适用条件。';
  changes.push({ parentId, asin: original.asin, day: original.day,
    before: `${original.priceCents ?? '—'} ${original.promotionTypes?.join('+') || original.activity}`,
    after: `${corrected.priceCents ?? '—'} ${corrected.promotionTypes?.join('+') || corrected.activity} ${corrected.estimatedPriceCents ?? '—'}`,
    corrected });
  correctedIds.add(parentId);
}
function checkoutOffer(candidate: typeof report.candidates[number]): { text: string; percent: number; line: OcrLine } | null {
  const offers = candidate.lines.map(line => {
    const match = line.text.trim().match(/^[•@/\s]*(Save\s+(\d+(?:\.\d+)?)\s*%\s+at checkout(?:\s+Terms|\s+Shop items\s*[>›»]?)?)$/i);
    return match ? { text: match[1], percent: Number(match[2]), line } : null;
  }).filter((item): item is { text: string; percent: number; line: OcrLine } => item != null);
  assert.ok(offers.length <= 1, `记录 #${candidate.id} 含多个优惠，需人工核对`);
  return offers[0] || null;
}

for (const candidate of report.candidates) {
  if (candidate.activity === 'active' || correctedIds.has(candidate.id) || [113, 114, 141].includes(candidate.id)) continue;
  const offer = checkoutOffer(candidate);
  if (!offer) continue;
  assert.ok(offer.line.confidence >= .9, `记录 #${candidate.id} OCR 置信度不足`);
  const original = originalFor(candidate.id, candidate.evidenceImage);
  assert.equal(original.activity, 'none');
  assert.equal(original.priceCents, candidate.priceCents);
  assert.deepEqual(original.raw?.checkoutTexts || [], []);
  if (original.asin === 'B0DV53XDDJ') {
    assert.ok((offer.percent === 10 && original.priceCents === 12999) || (offer.percent === 20 && original.priceCents === 10821), `记录 #${candidate.id} 折扣和页面价不符`);
    assert.match(offer.text, /Shop items/i);
  } else {
    const rule = approved.get(original.asin);
    assert.ok(rule && rule.percent === offer.percent && rule.price === original.priceCents, `记录 #${candidate.id} 不在已核对范围内`);
  }
  const raw = { ...original.raw!, checkoutTexts: [offer.text] };
  const parsed = parseObservation(original.asin, original.zip, raw, original.capturedAt, original.market);
  assert.equal(parsed.status, original.status);
  assert.equal(parsed.priceCents, original.priceCents);
  assert.equal(parsed.rating, original.rating);
  assert.equal(parsed.ratingsCount, original.ratingsCount);
  assert.deepEqual(parsed.promotionTypes, ['CHECKOUT']);
  assert.ok(parsed.estimatedPriceCents != null);
  const corrected: Observation = { ...original, raw, activity: parsed.activity, promotionTypes: parsed.promotionTypes,
    checkoutText: parsed.checkoutText, estimatedPriceCents: parsed.estimatedPriceCents, estimatedPriceSource: parsed.estimatedPriceSource,
    evidence: { ...original.evidence!, ocr: candidate.ocrSource === 'tesseract' && !original.evidence!.ocr.length ? [{ ...offer.line, width: 0, height: 0 }] : original.evidence!.ocr,
      sources: { ...original.evidence!.sources, activity: 'ocr' }, warning: '活动文字来自本次留存的商品截图；未验证结账和优惠适用条件。' } };
  addChange(candidate.id, original, corrected, `根据原截图识别到 ${offer.text}，补记结账优惠。`);
}

const manualDeal = [
  { id: 113, asin: 'B0GGRSMXKN', image: '2026-09-25/B0GGRSMXKN-1790285798577-ade47665.png', originalPrice: 49999, price: 42999, reference: 69999, checkout: '' },
  { id: 114, asin: 'B0DV53XDDJ', image: '2026-09-25/B0DV53XDDJ-1790285808540-6badbc17.png', originalPrice: 12999, price: 10821, reference: 12999, checkout: 'Save 10% at checkout Shop items >' },
];
for (const item of manualDeal) {
  if (correctedIds.has(item.id)) continue;
  const original = originalFor(item.id, item.image);
  assert.equal(original.asin, item.asin);
  assert.equal(original.priceCents, item.originalPrice);
  assert.equal(original.activity, 'none');
  const corrected: Observation = { ...original, priceCents: item.price, priceBasis: 'display',
    referencePriceCents: item.reference, referencePriceLabel: 'List Price', strikethroughPresent: true,
    dealText: 'Lightning Deal', checkoutText: item.checkout,
    promotionTypes: item.checkout ? ['LD', 'CHECKOUT'] : ['LD'], activity: 'active',
    estimatedPriceCents: null, estimatedPriceSource: null,
    evidence: { ...original.evidence!, sources: { ...original.evidence!.sources, price: 'manual', activity: 'manual' },
      warning: 'LD 价格与活动文字依据原始截图人工核对；并存优惠不推断叠加后的结账价。' } };
  addChange(item.id, original, corrected, `根据原截图修正 Lightning Deal 页面价为 $${(item.price / 100).toFixed(2)}${item.checkout ? `，另补记 ${item.checkout}` : ''}。`);
}

// #141 already has a manual LD price correction (#189). Append the omitted
// checkout offer to that correction, preserving both earlier records.
if (!correctedIds.has(189)) {
  const original = originalFor(189, '2026-09-25/B0DV53XDDJ-1790294097446-55889720.png');
  assert.equal(original.correctionOf, 141);
  assert.equal(original.priceCents, 10821);
  assert.deepEqual(original.promotionTypes, ['LD']);
  const checkout = 'Save 10% at checkout Shop items >';
  const corrected: Observation = { ...original, checkoutText: checkout, promotionTypes: ['LD', 'CHECKOUT'], activity: 'active',
    strikethroughPresent: true, estimatedPriceCents: null, estimatedPriceSource: null,
    evidence: { ...original.evidence!, sources: { ...original.evidence!.sources, activity: 'manual' },
      warning: '原截图同时显示 LD 与结账优惠；不推断两项活动可叠加后的结账价。' } };
  addChange(189, original, corrected, `根据原截图补记 ${checkout}，延续原 LD 价格修正。`);
}

console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', changes: changes.map(({ corrected: _corrected, ...item }) => item) }, null, 2));
if (apply && changes.length) {
  db.exec('BEGIN IMMEDIATE');
  try {
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM runs WHERE status IN ('running','paused')").get()!.n, 0, '采集仍在运行或暂停');
    for (const change of changes) {
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM observations WHERE json_extract(payload,'$.correctionOf')=?").get(change.parentId)!.n, 0, `记录 #${change.parentId} 已被其他进程修正`);
      const o = change.corrected;
      db.prepare('INSERT INTO observations(asin,day,capturedAt,status,runId,payload) VALUES(?,?,?,?,NULL,?)')
        .run(o.asin, o.day, o.capturedAt, o.status, JSON.stringify(o));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
db.close();
