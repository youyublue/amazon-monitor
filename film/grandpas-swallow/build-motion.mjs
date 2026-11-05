// Builds 动作小样.html: the character rig + the motion test clips, no story shots, no sound.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const src = new URL('./src/', import.meta.url), mot = new URL('./src_motion/', import.meta.url);
const core = readdirSync(src).filter(f => /^0[0-7]_.*\.js$/.test(f)).sort().map(f => `// ── ${f} ──\n` + readFileSync(new URL(f, src), 'utf8'));
const clips = ['m_clips.js', 'm_main.js'].map(f => `// ── ${f} ──\n` + readFileSync(new URL(f, mot), 'utf8'));
const out = readFileSync(new URL('./template_motion.html', import.meta.url), 'utf8').replace('/*__SCRIPT__*/', () => core.concat(clips).join('\n'));
writeFileSync(process.argv[2] || new URL('./动作小样.html', import.meta.url), out);
console.log('built', (out.length / 1024).toFixed(0) + ' KB');
