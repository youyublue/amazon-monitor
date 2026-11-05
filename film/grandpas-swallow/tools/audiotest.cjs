const fs=require('fs');
const src=['01_core.js','09_audio.js'].map(f=>fs.readFileSync(process.argv[2]+'/src/'+f,'utf8')).join('\n');
const shots=JSON.parse(process.argv[3]);
const fn=new Function('SHOTS','TOTAL', src+'\n;const a=Date.now(); const tr=buildSoundtrack(SHOTS,TOTAL); return {ms:Date.now()-a, tr};');
const SH=shots.map(([id,start,dur])=>({id,start,dur})); const TOTAL=SH.reduce((a,s)=>a+s.dur,0);
const {ms,tr}=fn(SH,TOTAL);
let nan=0,firstNan=-1; for(let i=0;i<tr.N;i++){ if(!isFinite(tr.L[i])){nan++; if(firstNan<0) firstNan=i;} }
console.log('ms',ms,'peak',tr.peak,'nan',nan,'firstNan s',firstNan/44100);
// write wav for inspection
const N=tr.N, b=Buffer.alloc(44+N*4); b.write('RIFF',0); b.writeUInt32LE(36+N*4,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(2,22); b.writeUInt32LE(44100,24); b.writeUInt32LE(44100*4,28); b.writeUInt16LE(4,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(N*4,40);
for(let i=0;i<N;i++){ b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,tr.L[i]||0))*32000),44+i*4); b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,tr.R[i]||0))*32000),46+i*4); }
fs.writeFileSync(process.argv[4], b);
