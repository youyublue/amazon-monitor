// Inline every source file into one self-contained, offline HTML file.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
const dir = new URL('./src/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const js = files.map(f => `// ── ${f} ──\n` + readFileSync(new URL(f, dir), 'utf8')).join('\n');
const tpl = readFileSync(new URL('./template.html', import.meta.url), 'utf8');
const out = tpl.replace('/*__SCRIPT__*/', () => js);
const outPath = process.argv[2] || new URL('./爷爷的燕子.html', import.meta.url);
writeFileSync(outPath, out);
console.log('built', (out.length / 1024).toFixed(0) + ' KB');
