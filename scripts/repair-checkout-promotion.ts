import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Observation } from '../shared/types.ts';
import { parseObservation } from '../server/domain.ts';
import { supplementFromOcr } from '../server/ocr.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const database = path.resolve(process.argv[2] || path.join(project, 'data/monitor.sqlite'));
const originalId = 295;
const image = '2026-09-28/B0GZVZZJDL-1790552330335-7deb51f9.png';
const offer = 'Save 39% at checkout Terms';
const db = new DatabaseSync(database);

try {
  db.exec('BEGIN IMMEDIATE');
  if (db.prepare("SELECT 1 FROM runs WHERE status IN ('running','paused') LIMIT 1").get()) throw new Error('采集任务尚未结束，暂不修正历史');
  const row = db.prepare('SELECT asin,capturedAt,status,payload FROM observations WHERE id=?').get(originalId);
  if (!row) throw new Error('待修正的原始记录不存在');
  const original = JSON.parse(String(row.payload)) as Observation;
  const evidence = original.evidence;
  if (row.asin !== 'B0GZVZZJDL' || row.capturedAt !== '2026-09-27T23:38:50.334Z' || row.status !== 'complete'
    || original.market !== 'US' || original.zip !== '90003' || original.priceCents !== 27999 || original.activity !== 'none'
    || evidence?.image !== image || !original.raw || !existsSync(path.join(path.dirname(database), 'screenshots', image))
    || !evidence.ocr.some(line => line.text === offer && line.confidence >= .9)) throw new Error('原始记录、优惠文字或截图与核对条件不符，未写入');
  const existing = db.prepare('SELECT payload FROM observations WHERE asin=? AND day=?').all(original.asin, original.day)
    .some(item => (JSON.parse(String(item.payload)) as Observation).correctionOf === originalId);
  if (existing) {
    db.exec('COMMIT');
    console.log('该截图复核记录已存在，无需重复写入');
  } else {
    const supplemented = supplementFromOcr(original.raw, evidence.ocr);
    const corrected = parseObservation(original.asin, original.zip, supplemented.raw, original.capturedAt, original.market);
    if (corrected.status !== 'complete' || corrected.priceCents !== 27999 || corrected.estimatedPriceCents !== 17079
      || corrected.checkoutText !== offer || corrected.codeText || corrected.activity !== 'active' || corrected.promotionTypes?.join(',') !== 'CHECKOUT') throw new Error('复核结果不符合预期，未写入');
    corrected.correctionOf = originalId;
    corrected.correctionNote = '根据原采集截图复核：页面显示 Save 39% at checkout，归为结账优惠；未见可输入的优惠码。$279.99 是页面报价，$170.79 是按 39% 计算的估算价，未验证结账或 Terms。原始记录保留。';
    corrected.evidence = { ...evidence, sources: { ...evidence.sources, ...supplemented.sources }, warning: '活动文字来自已保存的商品截图；估算价未验证结账或优惠条款。' };
    const result = db.prepare('INSERT INTO observations(asin,day,capturedAt,status,runId,payload) VALUES(?,?,?,?,NULL,?)')
      .run(corrected.asin, corrected.day, corrected.capturedAt, corrected.status, JSON.stringify(corrected));
    db.exec('COMMIT');
    console.log(`已添加结账优惠截图复核记录 #${result.lastInsertRowid}；原始记录 #${originalId} 保留`);
  }
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
} finally {
  db.close();
}
