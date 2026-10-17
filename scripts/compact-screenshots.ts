// One-off: convert stored PNG price screenshots to JPEG named by content (identical captures of
// the same product on the same day share one file) and point the records at the new files.
// Dry run by default; --apply backs up the database, converts, updates records, then moves the
// original PNGs to the Trash folder given by --trash (they can be restored from there).
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Observation } from '../shared/types.ts';
import { evidenceName, storeJpeg } from '../server/screenshot-store.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const trashArg = args.indexOf('--trash');
const dataDir = path.resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--trash') || path.join(project, 'data'));
const trash = trashArg >= 0 ? path.resolve(args[trashArg + 1]) : path.join(os.homedir(), '.Trash', `amazon-monitor-原始截图-${new Date().toISOString().slice(0, 10)}`);
const shots = path.join(dataDir, 'screenshots');
const oldPattern = /^\d{4}-\d{2}-\d{2}\/[A-Z0-9]{10}-\d+-[a-f0-9]{8}\.png$/;

const db = new DatabaseSync(path.join(dataDir, 'monitor.sqlite'));
if (db.prepare("SELECT 1 FROM runs WHERE status IN ('running','paused')").get()) throw new Error('价格采集正在运行或暂停，请结束后再整理截图');
const rows = db.prepare('SELECT id,payload FROM observations').all();
const updates: { id: number; payload: string }[] = [];
const converted = new Set<string>(); const missing: string[] = [];
let before = 0; let written = 0; let reused = 0;
for (const row of rows) {
  const observation = JSON.parse(String(row.payload)) as Observation;
  const image = observation.evidence?.image;
  if (!image || !oldPattern.test(image)) continue;
  const source = path.join(shots, image);
  if (!existsSync(source)) { missing.push(image); continue; }
  const target = evidenceName(image.slice(0, 10), image.slice(11, 21), readFileSync(source));
  if (!converted.has(image)) { before += (await stat(source)).size; converted.add(image); }
  if (apply) { if (await storeJpeg(source, path.join(shots, target))) written++; else reused++; }
  updates.push({ id: Number(row.id), payload: JSON.stringify({ ...observation, evidence: { ...observation.evidence!, image: target } }) });
}
const targets = new Set(updates.map(u => JSON.parse(u.payload).evidence.image as string));
console.log(`记录 ${updates.length} 条引用 ${converted.size} 张 PNG（${(before / 1e6).toFixed(0)} MB）→ ${targets.size} 张 JPEG；截图文件缺失 ${missing.length} 条`);
if (!apply) { console.log('预演结束，未改动。加 --apply 执行。'); process.exit(0); }

const backup = path.join(dataDir, 'backups', `monitor-before-compact-screenshots-${new Date().toISOString().slice(0, 10)}.sqlite`);
await mkdir(path.dirname(backup), { recursive: true });
if (!existsSync(backup)) db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
db.exec('BEGIN');
try { const update = db.prepare('UPDATE observations SET payload=? WHERE id=?'); for (const u of updates) update.run(u.payload, u.id); db.exec('COMMIT'); }
catch (error) { db.exec('ROLLBACK'); throw error; }
let after = 0; for (const t of targets) after += (await stat(path.join(shots, t))).size;
for (const image of converted) { const to = path.join(trash, image); await mkdir(path.dirname(to), { recursive: true }); await rename(path.join(shots, image), to); }
console.log(`已更新 ${updates.length} 条记录；新写入 ${written} 张、复用 ${reused} 张；JPEG 共 ${(after / 1e6).toFixed(0)} MB`);
console.log(`数据库备份：${backup}\n原始 PNG 已移到：${trash}`);
