import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Observation } from '../shared/types.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const database = path.resolve(process.argv[2] || path.join(project, 'data/monitor.sqlite'));
const db = new DatabaseSync(database);
const originalId = 141;
const image = '2026-09-25/B0DV53XDDJ-1790294097446-55889720.png';

try {
  db.exec('BEGIN IMMEDIATE');
  if (db.prepare("SELECT 1 FROM runs WHERE status IN ('running','paused') LIMIT 1").get()) throw new Error('采集任务尚未结束，暂不修改历史');
  const row = db.prepare('SELECT asin,capturedAt,status,payload FROM observations WHERE id=?').get(originalId);
  if (!row) throw new Error('待修正的原始记录不存在');
  const original = JSON.parse(String(row.payload)) as Observation;
  if (row.asin !== 'B0DV53XDDJ' || row.capturedAt !== '2026-09-24T23:54:57.445Z' || row.status !== 'complete'
    || original.priceCents !== 12999 || original.activity !== 'none' || original.zip !== '90003' || original.evidence?.image !== image
    || !existsSync(path.join(path.dirname(database), 'screenshots', image))) throw new Error('原始记录或截图与核对条件不符，未写入');
  const existing = db.prepare('SELECT payload FROM observations WHERE asin=? AND day=?').all(original.asin, original.day)
    .some(item => (JSON.parse(String(item.payload)) as Observation).correctionOf === originalId);
  if (existing) {
    db.exec('COMMIT');
    console.log('截图复核记录已存在，无需重复写入');
  } else {
    const corrected: Observation = {
      ...original,
      priceCents: 10821,
      priceBasis: 'display',
      referencePriceCents: 12999,
      referencePriceLabel: 'List Price',
      dealText: 'Lightning Deal',
      promotionTypes: ['LD'],
      activity: 'active',
      correctionOf: originalId,
      correctionNote: '根据本次保存的商品截图人工复核：Lightning Deal 活动价为 $108.21；原采集器误把 $129.99 普通价写成主报价。原始记录 #141 保留，原始网页字段也保持不变。',
      evidence: {
        ...original.evidence!,
        sources: { ...original.evidence!.sources, price: 'manual', activity: 'manual' },
        warning: '价格和 LD 类型依据保存截图及人工核对修正；原始网页字段反映当时采集器的误读。',
      },
    };
    delete corrected.id;
    delete corrected.runId;
    const result = db.prepare('INSERT INTO observations(asin,day,capturedAt,status,runId,payload) VALUES(?,?,?,?,NULL,?)')
      .run(corrected.asin, corrected.day, corrected.capturedAt, corrected.status, JSON.stringify(corrected));
    db.exec('COMMIT');
    console.log(`已添加截图复核记录 #${result.lastInsertRowid}，原始记录 #${originalId} 保留`);
  }
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
} finally {
  db.close();
}
