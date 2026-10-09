import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Observation, OcrLine } from '../shared/types.ts';
import { recognize } from '../server/ocr.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.argv[2] || path.join(project, 'data'));
const reportPath = path.resolve(process.argv[3] || path.join(dataDir, 'audits', 'offer-history.json'));
const cachePath = path.join(dataDir, 'audits', 'offer-ocr-cache.json');
const cachedFallback = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, OcrLine[]> : {};
const exec = promisify(execFile);
async function tesseractLines(imagePath: string): Promise<OcrLine[]> {
  const image = readFileSync(imagePath);
  const width = image.readUInt32BE(16), height = image.readUInt32BE(20);
  const { stdout } = await exec('/opt/homebrew/bin/tesseract', [imagePath, 'stdout', '--psm', '11', 'tsv'], { timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  const groups = new Map<string, { words: string[]; confidence: number[]; left: number; top: number; right: number; bottom: number }>();
  for (const row of stdout.trim().split('\n').slice(1)) {
    const fields = row.split('\t');
    if (fields.length < 12 || Number(fields[0]) !== 5 || !fields.slice(11).join('\t').trim()) continue;
    const key = fields.slice(1, 5).join(':');
    const group = groups.get(key) || { words: [], confidence: [], left: Number(fields[6]), top: Number(fields[7]),
      right: Number(fields[6]) + Number(fields[8]), bottom: Number(fields[7]) + Number(fields[9]) };
    group.words.push(fields.slice(11).join('\t').trim()); group.confidence.push(Number(fields[10]));
    group.left = Math.min(group.left, Number(fields[6])); group.top = Math.min(group.top, Number(fields[7]));
    group.right = Math.max(group.right, Number(fields[6]) + Number(fields[8]));
    group.bottom = Math.max(group.bottom, Number(fields[7]) + Number(fields[9]));
    groups.set(key, group);
  }
  return [...groups.values()].map(group => ({ text: group.words.join(' '), confidence: Math.min(...group.confidence) / 100,
    x: group.left / width, y: group.top / height, width: (group.right - group.left) / width, height: (group.bottom - group.top) / height }));
}
const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite'), { readOnly: true });
const rows = db.prepare("SELECT id,payload FROM observations WHERE status IN ('complete','partial') ORDER BY id").all();
db.close();

const offerSignal = /\bSave\s+(?:\d+(?:\.\d+)?\s*%|\$\s*\d+(?:\.\d{1,2})?)\s+at checkout\b|\b(?:Lightning Deal|Best Deal|7[- ]Day Deal|Prime Member Price|Prime Exclusive Deal|Limited time deal|Befristetes Angebot|Blitzangebot)\b|\b(?:coupon|Gutschein)\b|\b(?:promo(?:tion)?|discount)\s+code\b|\b(?:Aktionscode|Gutscheincode)\b/i;
const report = {
  checkedAt: new Date().toISOString(), observationCount: rows.length, imagesChecked: 0,
  reusedOcr: 0, newlyOcr: 0, fallbackOcr: 0, cachedFallbackOcr: 0, missingImages: [] as number[], ocrErrors: [] as { id: number; error: string }[],
  weakCandidates: [] as { id: number; asin: string; day: string; activity: string; evidenceImage: string; lines: { text: string; confidence: number; x: number; y: number }[] }[],
  candidates: [] as { id: number; asin: string; day: string; status: string; activity: string; promotionTypes: string[]; priceCents: number | null; checkoutText: string; evidenceImage: string; ocrSource: 'stored' | 'vision' | 'tesseract'; lines: { text: string; confidence: number; x: number; y: number }[] }[],
};
for (const row of rows) {
  const observation = JSON.parse(String(row.payload)) as Observation;
  const id = Number(row.id);
  const image = observation.evidence?.image || '';
  if (!/^\d{4}-\d{2}-\d{2}\/[A-Z0-9]{10}-\d+-[a-f0-9]{8}\.png$/.test(image)) { report.missingImages.push(id); continue; }
  const imagePath = path.join(dataDir, 'screenshots', image);
  if (!existsSync(imagePath)) { report.missingImages.push(id); continue; }
  report.imagesChecked++;
  let lines: OcrLine[] = observation.evidence?.ocr || [];
  let source: 'stored' | 'vision' | 'tesseract' = 'stored';
  if (lines.length) report.reusedOcr++;
  else {
    try { lines = await recognize(imagePath, dataDir); report.newlyOcr++; source = 'vision'; }
    catch {
      if (cachedFallback[image]) { lines = cachedFallback[image]; report.cachedFallbackOcr++; source = 'tesseract'; }
      else {
        try { lines = await tesseractLines(imagePath); cachedFallback[image] = lines; report.fallbackOcr++; source = 'tesseract'; }
        catch (error) { report.ocrErrors.push({ id, error: error instanceof Error ? error.message : String(error) }); continue; }
      }
    }
  }
  const matches = lines.filter(line => line.confidence >= (source === 'tesseract' ? .45 : .9) && line.x > .42 && line.x < .97 && line.y > .16 && line.y < .9 && offerSignal.test(line.text));
  if (!matches.length && observation.activity !== 'active') {
    const weak = lines.filter(line => line.confidence >= .2 && line.x > .42 && line.x < .97 && line.y > .16 && line.y < .9 && offerSignal.test(line.text));
    if (weak.length) report.weakCandidates.push({ id, asin: observation.asin, day: observation.day,
      activity: observation.activity, evidenceImage: image,
      lines: weak.map(({ text, confidence, x, y }) => ({ text, confidence, x, y })) });
  }
  if (matches.length) report.candidates.push({
    id, asin: observation.asin, day: observation.day, status: observation.status,
    activity: observation.activity, promotionTypes: observation.promotionTypes || [], priceCents: observation.priceCents,
    checkoutText: observation.checkoutText || '', evidenceImage: image, ocrSource: source,
    lines: matches.map(({ text, confidence, x, y }) => ({ text, confidence, x, y })),
  });
}
mkdirSync(path.dirname(reportPath), { recursive: true });
writeFileSync(cachePath, JSON.stringify(cachedFallback));
writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ reportPath, observationCount: report.observationCount, imagesChecked: report.imagesChecked,
  reusedOcr: report.reusedOcr, newlyOcr: report.newlyOcr, fallbackOcr: report.fallbackOcr, cachedFallbackOcr: report.cachedFallbackOcr, missingImages: report.missingImages.length,
  ocrErrors: report.ocrErrors.length, candidateObservations: report.candidates.length,
  candidatesWithoutActivity: report.candidates.filter(item => item.activity !== 'active').length,
  weakCandidates: report.weakCandidates.length }, null, 2));
