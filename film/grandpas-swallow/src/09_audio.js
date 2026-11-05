'use strict';
// ───────────────────────── soundtrack: everything synthesised sample by sample ─────────────────────────
const SR = 44100;
function makeTrack(dur) { const N = Math.ceil(dur * SR); return { N, L: new Float32Array(N), R: new Float32Array(N), V: new Float32Array(N) }; }
function panLR(p) { const a = (clamp(p, -1, 1) + 1) * Math.PI / 4; return [Math.cos(a), Math.sin(a)]; }
let _ns = 22222;
function rnd() { _ns ^= _ns << 13; _ns ^= _ns >>> 17; _ns ^= _ns << 5; return ((_ns >>> 0) / 4294967296) * 2 - 1; }
class Biquad {
  constructor(type, f, Q = 0.707, gainDb = 0) { this.z1 = 0; this.z2 = 0; this.set(type, f, Q, gainDb); }
  set(type, f, Q = 0.707, gainDb = 0) {
    const w = 2 * Math.PI * clamp(f, 10, SR * 0.45) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Q);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { const A = Math.pow(10, gainDb / 40); b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  p(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
const nfreq = n => { const m = /^([A-G])(#|b)?(-?\d)$/.exec(n), base = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); return 440 * Math.pow(2, (base + (m[3] - 4) * 12) / 12); };
function out(tr, i, v, pl, pr, send) { if (i < 0 || i >= tr.N) return; tr.L[i] += v * pl; tr.R[i] += v * pr; tr.V[i] += v * send; }

// ── instruments ──
function piano(tr, t0, note, dur, vel, pan = 0, send = 0.25) {
  const f = typeof note === 'number' ? note : nfreq(note), n0 = Math.floor(t0 * SR), len = Math.floor((dur + 1.7) * SR), [pl, pr] = panLR(pan);
  const B = 0.00035, parts = [];
  for (let k = 1; k <= 7; k++) {
    const fk = k * f * Math.sqrt(1 + B * k * k); if (fk > 9000) break;
    const amp = vel * Math.pow(k, -1.25) * (k === 1 ? 1 : 0.55 + vel * 0.6) * (k > 4 ? 0.6 : 1);
    const dec = (0.45 + 0.32 * k) * Math.pow(f / 262, 0.35);
    const w = 2 * Math.PI * fk / SR;
    parts.push({ c: 2 * Math.cos(w), y1: Math.sin(-w) * amp, y2: Math.sin(-2 * w) * amp, dec: Math.exp(-dec / SR), rel: Math.exp(-(dec + 7) / SR), amp });
  }
  const offN = Math.floor(dur * SR), lp = new Biquad('lp', 2200 + vel * 5000, 0.6);
  let e = 1;
  for (let i = 0; i < len; i++) {
    let v = 0;
    for (const p of parts) { const y = p.c * p.y1 - p.y2; p.y2 = p.y1; p.y1 = y; p.y1 *= (i < offN ? p.dec : p.rel); p.y2 *= (i < offN ? p.dec : p.rel); v += y; }
    const att = i < 180 ? i / 180 : 1;
    if (i < 400) v += rnd() * vel * 0.05 * (1 - i / 400);   // hammer
    out(tr, n0 + i, lp.p(v) * att * 0.22, pl, pr, send);
  }
}
function flute(tr, t0, note, dur, vel, pan = 0, send = 0.35, o = {}) {
  const f = typeof note === 'number' ? note : nfreq(note), n0 = Math.floor(t0 * SR), len = Math.floor((dur + 0.35) * SR), [pl, pr] = panLR(pan);
  const bp = new Biquad('bp', f * 2, 1.2), hp = new Biquad('hp', 1500, 0.7);
  let ph = 0;
  const att = (o.att ?? 0.06) * SR, rel = 0.28 * SR, vibOn = 0.22 * SR;
  for (let i = 0; i < len; i++) {
    const t = i / SR, on = i < att ? Math.pow(i / att, 1.3) : 1, off = i > dur * SR ? Math.max(0, 1 - (i - dur * SR) / rel) : 1;
    const vib = i > vibOn ? Math.sin(2 * Math.PI * 5.4 * t) * 0.006 * Math.min(1, (i - vibOn) / (0.3 * SR)) : 0;
    const bend = (o.bend ?? -0.02) * Math.exp(-t * 18);
    ph += 2 * Math.PI * f * (1 + vib + bend) / SR;
    let v = Math.sin(ph) + 0.28 * Math.sin(2 * ph + 0.3) + 0.1 * Math.sin(3 * ph) + 0.035 * Math.sin(4 * ph);
    v = Math.tanh(v * 1.25) * 0.85;                           // a touch of the dimo membrane buzz
    const breath = hp.p(rnd()) * 0.06 + bp.p(rnd()) * 0.25;
    out(tr, n0 + i, (v + breath) * on * off * vel * 0.16, pl, pr, send);
  }
}
function pluck(tr, t0, note, vel, pan = 0, send = 0.25, o = {}) {
  const f = typeof note === 'number' ? note : nfreq(note), n0 = Math.floor(t0 * SR), [pl, pr] = panLR(pan);
  const P = SR / f, Ni = Math.floor(P), frac = P - Ni, buf = new Float32Array(Ni + 2);
  const lpI = new Biquad('lp', o.bright ?? 3200, 0.7);
  for (let i = 0; i < buf.length; i++) buf[i] = lpI.p(rnd());
  const len = Math.floor((o.len ?? 2.4) * SR), damp = o.damp ?? 0.996;
  let idx = 0, prev = 0;
  for (let i = 0; i < len; i++) {
    const a = buf[idx], b = buf[(idx + 1) % buf.length];
    const v = (a * (1 - frac) + b * frac);
    const nv = (v + prev) * 0.5 * damp; prev = v;
    buf[idx] = nv; idx = (idx + 1) % buf.length;
    const trem = o.trem ? 0.75 + 0.25 * Math.sin(2 * Math.PI * o.trem * i / SR) : 1;
    out(tr, n0 + i, v * vel * 0.3 * trem * (i < 30 ? i / 30 : 1), pl, pr, send);
  }
}
function pad(tr, t0, notes, dur, vel, pan = 0, send = 0.5, o = {}) {
  const n0 = Math.floor(t0 * SR), len = Math.floor((dur + (o.rel ?? 1.4)) * SR), [pl, pr] = panLR(pan);
  const voices = [];
  for (const n of notes) { const f = nfreq(n); for (const d of [-0.004, 0, 0.005]) voices.push({ inc: f * (1 + d) / SR, ph: Math.random() }); }
  const lp = new Biquad('lp', o.cut ?? 1400, 0.6), lp2 = new Biquad('lp', o.cut ?? 1400, 0.6), att = (o.att ?? 0.9) * SR, rel = (o.rel ?? 1.4) * SR, sus = dur * SR;
  for (let i = 0; i < len; i++) {
    let v = 0;
    for (const s of voices) { s.ph += s.inc; if (s.ph >= 1) s.ph -= 1; v += s.ph * 2 - 1; }
    v /= voices.length;
    const env = i < att ? smooth(i / att) : i > sus ? Math.max(0, 1 - (i - sus) / rel) : 1;
    const sw = o.swell ? o.swell(i / SR) : 1;
    out(tr, n0 + i, lp2.p(lp.p(v)) * env * sw * vel * 0.5, pl, pr, send);
  }
}

// ── noise-based ambience & foley ──
function noiseLayer(tr, t0, t1, filters, gainFn, pan = 0, send = 0.1) {
  // gain (and pan) are evaluated at control rate and interpolated
  const a = Math.floor(t0 * SR), b = Math.min(tr.N, Math.floor(t1 * SR)), CR = 16;
  const panFn = typeof pan === 'function' ? pan : null; let [pl, pr] = panFn ? [1, 1] : panLR(pan);
  let g0 = gainFn(a / SR, 0), g1 = g0;
  for (let i = a; i < b; i++) {
    const j = (i - a) % CR;
    if (j === 0) { g0 = g1; g1 = gainFn((i + CR) / SR, i + CR - a); if (panFn) [pl, pr] = panLR(panFn(i / SR)); }
    let v = rnd(); for (let k = 0; k < filters.length; k++) v = filters[k].p(v);
    const g = g0 + (g1 - g0) * (j / CR); if (g <= 0) continue;
    tr.L[i] += v * g * pl; tr.R[i] += v * g * pr; tr.V[i] += v * g * send;
  }
}
function burst(tr, t0, dur, f, Q, vel, pan = 0, send = 0.15, shape = 'exp') {
  const bp = new Biquad('bp', f, Q), n0 = Math.floor(t0 * SR), len = Math.floor(dur * SR), [pl, pr] = panLR(pan);
  for (let i = 0; i < len; i++) { const u = i / len, env = shape === 'exp' ? Math.exp(-u * 6) * Math.min(1, i / 60) : Math.sin(u * Math.PI); out(tr, n0 + i, bp.p(rnd()) * env * vel, pl, pr, send); }
}
function crinkle(tr, t0, dur, vel, pan = 0, dens = 400, send = 0.15, f = 3800) {
  const bp = new Biquad('bp', f, 0.9), hp = new Biquad('hp', 900), n0 = Math.floor(t0 * SR), len = Math.floor(dur * SR), [pl, pr] = panLR(pan);
  let imp = 0;
  for (let i = 0; i < len; i++) {
    if (Math.random() < dens / SR) imp = (Math.random() * 0.8 + 0.2) * (Math.random() < 0.15 ? 2 : 1);
    const v = bp.p(hp.p(rnd() * imp)); imp *= 0.93;
    const env = Math.sin(Math.min(1, i / len) * Math.PI);
    out(tr, n0 + i, v * env * vel * 2.2, pl, pr, send);
  }
}
function clicks(tr, t0, t1, rateFn, f, Q, vel, pan = 0, send = 0.12) {
  const res = new Biquad('bp', f, Q), a = Math.floor(t0 * SR), b = Math.floor(t1 * SR), [pl, pr] = panLR(pan);
  let acc = 0, imp = 0;
  for (let i = a; i < b; i++) {
    acc += rateFn(i / SR) / SR; if (acc >= 1) { acc -= 1; imp = 1; }
    const v = res.p(imp * (0.6 + Math.random() * 0.4)); imp *= 0.3;
    out(tr, i, v * vel, pl, pr, send);
  }
}
function metal(tr, t0, freqs, decs, vel, pan = 0, send = 0.3, lpf = 9000) {
  const n0 = Math.floor(t0 * SR), len = Math.floor(Math.max(...decs) * 4.5 * SR), [pl, pr] = panLR(pan), lp = new Biquad('lp', lpf, 0.7);
  const ps = freqs.map((f, k) => ({ w: 2 * Math.PI * f / SR, d: decs[k], a: 1 / (k + 1) }));
  for (let i = 0; i < len; i++) { let v = 0; const t = i / SR; for (const p of ps) v += Math.sin(p.w * i) * Math.exp(-t / p.d) * p.a; out(tr, n0 + i, lp.p(v) * vel * Math.min(1, i / 20), pl, pr, send); }
}
function bell(tr, t0, vel, pan = 0, send = 0.6, lpf = 4200) { for (let k = 0; k < 3; k++) metal(tr, t0 + k * 0.095, [2140, 2186, 5270, 6950], [0.7, 0.6, 0.25, 0.12], vel * (k === 2 ? 0.8 : 1), pan, send, lpf); }
function thump(tr, t0, f, dur, vel, pan = 0, send = 0.1) { const n0 = Math.floor(t0 * SR), len = Math.floor(dur * SR), [pl, pr] = panLR(pan); for (let i = 0; i < len; i++) { const t = i / SR; out(tr, n0 + i, Math.sin(2 * Math.PI * f * t * (1 - t * 1.5)) * Math.exp(-t / (dur * 0.3)) * vel, pl, pr, send); } }
function step(tr, t0, surface, vel, pan = 0) {
  if (surface === 'grass') { burst(tr, t0, 0.09, 3200, 0.6, vel * 0.5, pan, 0.08); crinkle(tr, t0, 0.08, vel * 0.25, pan, 900, 0.05, 5000); thump(tr, t0, 90, 0.06, vel * 0.25, pan); }
  else { burst(tr, t0, 0.05, 1500, 0.8, vel * 0.9, pan, 0.12); thump(tr, t0, 130, 0.05, vel * 0.4, pan); }
}
function chirp(tr, t0, vel, pan = 0) {
  for (const [dt, f0, f1] of [[0, 4200, 6300], [0.075, 4600, 6800]]) {
    const n0 = Math.floor((t0 + dt) * SR), len = Math.floor(0.045 * SR), [pl, pr] = panLR(pan); let ph = 0;
    for (let i = 0; i < len; i++) { const u = i / len; ph += 2 * Math.PI * lerp(f0, f1, u) / SR; out(tr, n0 + i, Math.sin(ph) * Math.sin(u * Math.PI) * vel, pl, pr, 0.3); }
  }
}
function vendorCall(tr, t0, vel, pan) {
  // a distant hawker's call: a glottal buzz through vowel formants, muffled by distance
  const n0 = Math.floor(t0 * SR), dur = 1.5, len = Math.floor(dur * SR), [pl, pr] = panLR(pan);
  const F = [new Biquad('bp', 750, 6), new Biquad('bp', 1150, 7), new Biquad('bp', 2500, 8)], lp = new Biquad('lp', 1600, 0.7);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR, syl = t < 0.62 ? 0 : 1, u = syl ? (t - 0.66) / 0.84 : t / 0.62;
    const f0 = syl ? lerp(235, 170, u) : lerp(190, 225, Math.min(1, u * 1.6));
    ph += f0 / SR; if (ph >= 1) ph -= 1;
    const src = (ph * 2 - 1) * 0.6 + rnd() * 0.05;
    if (syl === 0) { F[0].set('bp', 760, 6); F[1].set('bp', 1180, 7); } else if (i % 512 === 0) { F[0].set('bp', lerp(760, 380, Math.min(1, u * 3)), 6); F[1].set('bp', lerp(1180, 2100, Math.min(1, u * 3)), 7); }
    const env = (syl ? Math.sin(Math.min(1, Math.max(0, u)) * Math.PI) : Math.sin(Math.min(1, u) * Math.PI)) * (t > 0.6 && t < 0.66 ? 0 : 1);
    const v = lp.p(F[0].p(src) + F[1].p(src) * 0.6 + F[2].p(src) * 0.2);
    out(tr, n0 + i, v * env * vel, pl, pr, 0.9);
  }
}

// ── reverb (Freeverb style) on the send bus ──
function reverb(tr, wet = 0.32, room = 0.82, damp = 0.35) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], aps = [556, 441, 341, 225];
  for (const [ch, off] of [[tr.L, 0], [tr.R, 23]]) {
    const cb = combs.map(n => ({ b: new Float32Array(n + off), i: 0, s: 0 })), ab = aps.map(n => ({ b: new Float32Array(n + off), i: 0 }));
    const pre = new Biquad('hp', 180);
    for (let i = 0; i < tr.N; i++) {
      const x = pre.p(tr.V[i]) * 0.015;
      let y = 0;
      for (const c of cb) { const o = c.b[c.i]; c.s = o * (1 - damp) + c.s * damp; c.b[c.i] = x + c.s * room; if (++c.i === c.b.length) c.i = 0; y += o; }
      for (const a of ab) { const o = a.b[a.i]; const v = -y + o; a.b[a.i] = y + o * 0.5; if (++a.i === a.b.length) a.i = 0; y = v; }
      ch[i] += y * wet;
    }
  }
}

// ── the score & sound design, scheduled against the shot list ──
function buildSoundtrack(SHOTS, TOTAL) {
  _ns = 22222;
  const S = id => { const s = SHOTS.find(x => x.id === id); return s ? s.start : 0; };
  const D = id => { const s = SHOTS.find(x => x.id === id); return s ? s.dur : 0; };
  const tr = makeTrack(TOTAL + 0.6);
  const LUT = []; for (let k = 0; k <= Math.ceil(TOTAL * 100) + 100; k++) { const t = k / 100; let id = SHOTS[SHOTS.length - 1].id; for (const s of SHOTS) if (t < s.start + s.dur) { id = s.id; break; } LUT.push(id); }
  const shotIdAt = t => LUT[Math.max(0, Math.min(LUT.length - 1, Math.floor(t * 100)))];
  // per-shot levels, eased a few ms across cuts
  const level = (map, def) => { const cache = new Map(); return t => { const id = shotIdAt(t); const v = id in map ? map[id] : def; return v; }; };
  const smoothLevel = (fn, tau = 0.04) => { let cur = null, lastT = -1; const k = 1 - Math.exp(-1 / (SR * tau)); return t => { const v = fn(t); if (cur === null || t < lastT || t - lastT > 0.01) cur = v; else cur += (v - cur) * k; lastT = t; return cur; }; };
  const street0 = 0, streetEnd = S('arrive'), riverStart = S('arrive');
  const beat = 60 / 76;

  // CICADAS — loud in the street under the plane tree, further away by the river, thinning at dusk
  const cicLvl = smoothLevel(level({ wheel: 0.05, stall: 0.085, kiteUp: 0.07, reach: 0.07, takeDown: 0.07, align: 0.05, paste: 0.045, finger: 0.05, sun: 0.04, lookUp: 0.05, inspect: 0.055, laugh: 0.05, stand: 0.075,
    arrive: 0.04, try1: 0.035, try2: 0.035, bridle: 0.03, idea: 0.03, windWater: 0.018, sheet: 0.025, bangs: 0.02, lift: 0.025, reelCU: 0.02, bulge: 0.02, nod: 0.025, launch: 0.022, watch: 0.022, gpClose: 0.026, share: 0.026, sky: 0.018, final: 0.03 }, 0.03), 0.06);
  for (const [fc, rate, pan, ph] of [[4700, 46, -0.5, 0], [5300, 52, 0.45, 2], [3900, 38, 0.1, 4]]) {
    const bp1 = new Biquad('bp', fc, 5), bp2 = new Biquad('bp', fc * 1.02, 5);
    noiseLayer(tr, 0, TOTAL, [bp1, bp2], t => {
      const pulse = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * rate * t), 2.2), swell = 0.55 + 0.45 * Math.sin(2 * Math.PI * t / (7 + ph) + ph);
      const fadeIn = clamp(t / 0.8), endFade = 1 - smooth(remap(t, TOTAL - 1.4, TOTAL));
      return pulse * swell * cicLvl(t) * 9 * fadeIn * endFade;
    }, pan, 0.25);
  }
  // LEAVES in the street, breeze at the curtain
  const leafLvl = smoothLevel(level({ wheel: 0.015, stall: 0.03, kiteUp: 0.04, reach: 0.025, takeDown: 0.02, align: 0.012, paste: 0.01, finger: 0.015, sun: 0.01, lookUp: 0.015, inspect: 0.02, laugh: 0.015, stand: 0.025 }, 0), 0.08);
  const gusty = t => 0.5 + 0.5 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1);
  const breezeT = S('stall') + 2.3;
  noiseLayer(tr, 0, streetEnd + 0.4, [new Biquad('bp', 3000, 0.6), new Biquad('lp', 6000)], t => leafLvl(t) * (gusty(t) + 2.5 * smooth(remap(t, breezeT, breezeT + 0.6)) * (1 - smooth(remap(t, breezeT + 1.2, breezeT + 2.4)))) * 1.4 * (1 - smooth(remap(t, streetEnd, streetEnd + 0.4))), 0, 0.2);

  // RADIO — an original little tune on plucked strings, small and boxy, at the stall
  const radioLvl = smoothLevel(level({ wheel: 0.35, stall: 0.6, kiteUp: 0.4, reach: 0.45, takeDown: 0.55, align: 0.5, paste: 0.45, finger: 0.4, sun: 0.35, lookUp: 0.4, inspect: 0.5, laugh: 0.45, stand: 0.45 }, 0), 0.05);
  {
    const rad = makeTrack(streetEnd + 1);
    const tune = ['G4', 'A4', 'B4', 'D5', 'B4', 'A4', 'G4', 'E4', 'G4', 'A4', 'B4', 'A4', 'G4', '', 'E4', 'D4', 'E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'D5', 'B4', 'A4', 'G4', 'A4', 'B4', 'G4', '', '', ''];
    const rb = 60 / 100 / 2;
    for (let k = 0, t = 0.2; t < streetEnd; k++, t += rb) {
      const n = tune[k % tune.length]; if (n) pluck(rad, t, n, 0.7, 0, 0, { trem: k % 8 === 7 ? 14 : 0, len: 1.2, bright: 4200 });
      if (k % 4 === 0) pluck(rad, t, ['G2', 'D3', 'E3', 'D3'][Math.floor(k / 4) % 4], 0.6, 0, 0, { len: 1.4, bright: 1200 });
    }
    const hp = new Biquad('hp', 420, 0.8), lp = new Biquad('lp', 2600, 0.8), pk = new Biquad('pk', 1200, 1.2, 5);
    for (let i = 0; i < rad.N && i < tr.N; i++) {
      const t = i / SR; let v = pk.p(lp.p(hp.p(rad.L[i] + rad.R[i]))); v = Math.tanh(v * 2.2) * 0.5 + rnd() * 0.004;
      const g = radioLvl(t) * 0.16 * (1 - smooth(remap(t, streetEnd - 0.6, streetEnd)));
      const p = shotIdAt(t) === 'stall' ? 0.35 : 0; const [pl, pr] = panLR(p);
      out(tr, i, v * g, pl, pr, 0.15);
    }
  }
  // distant street life: a bicycle bell and a hawker's call
  bell(tr, S('stall') + 0.7, 0.012, -0.7, 0.7, 3000);
  vendorCall(tr, S('stall') + 1.5, 0.010, 0.6);
  bell(tr, S('stand') + 3.2, 0.01, -0.8, 0.7, 3000);

  // RIVER: water, distant wind, evening
  const waterLvl = smoothLevel(level({ arrive: 0.03, try1: 0.03, try2: 0.028, bridle: 0.024, idea: 0.024, windWater: 0.06, sheet: 0.02, bangs: 0.025, lift: 0.03, reelCU: 0.02, bulge: 0.02, nod: 0.022, launch: 0.03, watch: 0.025, gpClose: 0.022, share: 0.028, sky: 0.015, final: 0.035 }, 0), 0.06);
  noiseLayer(tr, riverStart - 0.3, TOTAL, [new Biquad('lp', 650, 0.7), new Biquad('hp', 120)], (t) => waterLvl(t) * (0.7 + 0.3 * Math.sin(t * 1.3) * Math.sin(t * 0.47)) * 3.2 * smooth(remap(t, riverStart - 0.3, riverStart + 0.3)), 0.1, 0.3);
  // WIND: still air first; it arrives with the ripples and stays to the end
  const windStart = S('windWater');
  const windAmt = t => t < windStart ? 0.12 + 0.05 * Math.sin(t * 0.7) : t < windStart + 2 ? lerp(0.12, 1, smooth((t - windStart) / 2)) : 0.62 + 0.25 * Math.sin(t * 0.55) * Math.sin(t * 0.23 + 2) + 0.15 * Math.sin(t * 1.7);
  const windLvl = smoothLevel(level({ windWater: 1.2, sheet: 1.1, bangs: 1.25, lift: 0.85, reelCU: 0.7, bulge: 1.0, nod: 0.8, launch: 0.9, watch: 1.0, gpClose: 0.8, share: 0.8, sky: 1.1, final: 0.9 }, 0.6), 0.08);
  {
    const lp = new Biquad('lp', 500, 0.8), wh = new Biquad('bp', 1400, 14), hp = new Biquad('hp', 60);
    const a = Math.floor((riverStart - 0.2) * SR), endFade = TOTAL;
    for (let i = a; i < tr.N; i++) {
      const t = i / SR, w = windAmt(t) * windLvl(t) * smooth(remap(t, riverStart - 0.2, riverStart + 0.6)) * (1 - smooth(remap(t, endFade - 0.8, endFade)));
      if (i % 64 === 0) { lp.set('lp', 260 + 900 * w, 0.8); wh.set('bp', 900 + 900 * w, 14); }
      const n = rnd(), v = hp.p(lp.p(n)) * 0.9 + wh.p(n) * 0.05 * w;
      out(tr, i, v * w * w * 0.085, 0.75, 0.66, 0.15);
    }
  }
  // leaves on the levee poplar & the sheet flapping
  noiseLayer(tr, S('sheet'), S('sheet') + D('sheet') + 0.2, [new Biquad('bp', 3200, 0.7)], t => 0.06 * smooth(remap(t, S('sheet'), S('sheet') + 0.4)) * (1 - smooth(remap(t, S('sheet') + D('sheet') - 0.1, S('sheet') + D('sheet') + 0.2))), 0.3, 0.2);
  for (let k = 0; k < 4; k++) { thump(tr, S('sheet') + 0.25 + k * 0.32, 70, 0.12, 0.05, -0.1); burst(tr, S('sheet') + 0.25 + k * 0.32, 0.16, 700, 0.8, 0.03, -0.1, 0.2, 'sin'); }

  // ── SEGMENT 1 foley ──
  { // wheel ticking down, the wrench
    const t0 = S('wheel'), T = 2.3, w0 = 9;
    clicks(tr, t0, t0 + T, t => { const u = clamp((t - t0) / T); return w0 * (1 - u) / TAU * 18 + 0.01; }, 3100, 9, 0.11, 0.05);
    noiseLayer(tr, t0, t0 + T, [new Biquad('bp', 1800, 0.5)], t => 0.012 * (1 - clamp((t - t0) / T)), 0, 0.1);   // spokes through the air
    metal(tr, t0 + 1.72, [2650, 4180, 6900], [0.18, 0.1, 0.05], 0.05, 0.25, 0.15);                         // wrench on the nut
    for (const [a, b] of [[2.05, 2.35], [2.78, 3.0]]) { clicks(tr, t0 + a, t0 + b, t => 70 + 40 * Math.sin(t * 50), 1900, 18, 0.07, 0.2); }
    metal(tr, t0 + 3.0, [3100, 5200], [0.08, 0.04], 0.02, 0.2, 0.1);
  }
  { // stall: tighten, flick the wheel, curtain, chair
    const t0 = S('stall');
    clicks(tr, t0 + 0.0, t0 + 0.55, t => 45, 1900, 18, 0.03, -0.2);
    burst(tr, t0 + 1.0, 0.06, 2600, 1, 0.03, -0.15);
    clicks(tr, t0 + 1.0, t0 + 3.6, t => Math.max(0, 6 * (1 - (t - t0 - 1.0) / 2.6)) / TAU * 18, 3100, 9, 0.05, -0.15, 0.08);
    burst(tr, t0 + 2.35, 0.9, 1500, 0.5, 0.025, 0.4, 0.2, 'sin');   // cotton curtain lifting
    crinkle(tr, t0 + 2.5, 0.9, 0.006, 0.15, 260, 0.2);              // the torn paper trembling
  }
  crinkle(tr, S('kiteUp') + 0.1, 1.5, 0.012, 0, 300, 0.2);
  { const t0 = S('reach'); step(tr, t0 + 0.34, 'concrete', 0.03, 0); step(tr, t0 + 0.78, 'concrete', 0.025, 0); step(tr, t0 + 1.0, 'concrete', 0.03, 0); }
  { const t0 = S('takeDown'); clicks(tr, t0 + 0.75, t0 + 1.1, t => 40, 700, 10, 0.03, -0.2); crinkle(tr, t0 + 1.15, 0.9, 0.03, 0.1, 500); step(tr, t0 + 1.8, 'concrete', 0.025, 0.4); }

  // ── SEGMENT 2: fixing it together ──
  { const t0 = S('align'); for (let k = 0; k < 5; k++) clicks(tr, t0 + 0.75 + k * 0.18, t0 + 0.85 + k * 0.18, t => 120, 820 + k * 40, 12, 0.03, 0.1); crinkle(tr, t0 + 0.2, 0.6, 0.012, 0.3, 300); crinkle(tr, t0 + 1.7, 0.5, 0.012, -0.2, 300); }
  { const t0 = S('paste'); for (const a of [0.15, 0.47, 0.8]) burst(tr, t0 + a, 0.3, 3600, 0.5, 0.03, -0.1, 0.1, 'sin');
    crinkle(tr, t0 + 1.0, 0.7, 0.03, 0.2, 600); thump(tr, t0 + 1.72, 160, 0.05, 0.03, 0.1); burst(tr, t0 + 1.75, 0.3, 2500, 0.8, 0.015, 0.1, 0.1, 'sin'); }
  { const t0 = S('finger'); burst(tr, t0 + 0.7, 0.3, 2000, 0.5, 0.008, 0, 0.1, 'sin'); }
  { // pencil: circle then each ray; the last ray slips off the edge; then stillness
    const t0 = S('sun'), rays = [1.0, 1.25, 1.5, 1.74, 1.97, 2.18];
    noiseLayer(tr, t0 + 0.12, t0 + 0.85, [new Biquad('bp', 4800, 2.2)], t => 0.05 * (0.6 + 0.4 * Math.abs(Math.sin((t - t0) * 70))) * Math.sin(clamp((t - t0 - 0.12) / 0.73) * Math.PI), 0.15, 0.05);
    for (const a of rays) noiseLayer(tr, t0 + a, t0 + a + 0.11, [new Biquad('bp', 5200, 2.2)], t => 0.05 * Math.sin(clamp((t - t0 - a) / 0.11) * Math.PI), 0.15, 0.05);
    noiseLayer(tr, t0 + 2.36, t0 + 2.62, [new Biquad('bp', 5000, 2.2)], t => 0.06 * Math.sin(clamp((t - t0 - 2.36) / 0.26) * Math.PI), 0.15, 0.05);
    thump(tr, t0 + 2.6, 900, 0.02, 0.012, 0.15);
  }
  crinkle(tr, S('inspect') + 1.15, 0.8, 0.02, 0.2, 400);
  { const t0 = S('stand');
    for (let k = 0; k < 4; k++) step(tr, t0 + 0.08 + k * 0.21, 'concrete', 0.035, -0.3 - k * 0.1);
    clicks(tr, t0 + 1.45, t0 + 2.3, t => 25 + 30 * Math.random(), 520, 7, 0.06, 0.2);     // bamboo chair creaks as he pushes up
    clicks(tr, t0 + 1.6, t0 + 2.1, t => 18, 1100, 9, 0.025, 0.2);
    burst(tr, t0 + 2.8, 0.6, 1400, 0.6, 0.012, 0.2, 0.1, 'sin');                              // rubbing the knee through his trousers
    for (let k = 0; k < 3; k++) step(tr, t0 + 3.75 + k * 0.62, 'concrete', 0.02, 0.15);
    for (let k = 0; k < 2; k++) step(tr, t0 + 3.4 + k * 0.67, 'concrete', 0.015, -0.4);
  }

  // ── SEGMENT 3: no wind yet ──
  { const t0 = S('arrive'); for (let k = 0; k < 6; k++) step(tr, t0 + 0.1 + k * 0.22, 'grass', 0.03, -0.2 + k * 0.1); for (let k = 0; k < 3; k++) step(tr, t0 + 0.3 + k * 0.58, 'grass', 0.025, -0.6); }
  { const t0 = S('try1');
    for (let k = 0; k < 7; k++) step(tr, t0 + 0.05 + k * 0.23, 'grass', 0.04, -0.1 + k * 0.08);
    clicks(tr, t0, t0 + 1.6, t => 30, 1300, 10, 0.02, 0.3);
    noiseLayer(tr, t0 + 0.5, t0 + 1.8, [new Biquad('bp', 900, 1)], t => 0.05 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 21 * t), 2) * Math.sin(clamp((t - t0 - 0.5) / 1.3) * Math.PI), -0.2, 0.1);
    crinkle(tr, t0 + 1.95, 0.35, 0.04, -0.1, 700); thump(tr, t0 + 2.0, 85, 0.1, 0.04, -0.1);
    step(tr, t0 + 2.6, 'grass', 0.02, 0.2);
  }
  { const t0 = S('try2');
    for (let k = 0; k < 2; k++) step(tr, t0 + 0.05 + k * 0.3, 'grass', 0.03, 0.3);
    crinkle(tr, t0 + 0.9, 0.25, 0.03, 0); crinkle(tr, t0 + 1.05, 0.55, 0.07, 0, 1400);
    for (let k = 0; k < 4; k++) step(tr, t0 + 1.65 + k * 0.22, 'grass', 0.04, 0.1 + k * 0.1);
    crinkle(tr, t0 + 2.3, 0.3, 0.03, -0.2, 700); thump(tr, t0 + 2.35, 85, 0.1, 0.035, -0.2);
    burst(tr, t0 + 2.8, 0.5, 600, 0.6, 0.01, 0.3, 0.05, 'sin');   // a small sigh of breath
  }
  { const t0 = S('bridle'); clicks(tr, t0 + 0.1, t0 + 0.8, t => 14, 2400, 8, 0.012, -0.2); burst(tr, t0 + 0.9, 0.6, 1400, 0.6, 0.01, -0.2, 0.1, 'sin'); }
  { const t0 = S('idea'); step(tr, t0 + 0.1, 'grass', 0.02, 0.3); thump(tr, t0 + 1.0, 300, 0.05, 0.03, 0); metal(tr, t0 + 1.0, [900, 1500], [0.04, 0.02], 0.01, 0, 0.1); crinkle(tr, t0 + 1.15, 0.4, 0.025, 0.2, 500); }

  // ── SEGMENT 4: wind ──
  noiseLayer(tr, S('windWater'), S('windWater') + D('windWater'), [new Biquad('bp', 2400, 0.5)], t => 0.05 * smooth(remap(t, S('windWater') + 0.3, S('windWater') + 1.5)), (t) => lerp(-0.8, 0.8, clamp((t - S('windWater')) / 2)), 0.2);  // reeds hissing as the gust passes
  { const t0 = S('lift'); for (let k = 0; k < 5; k++) step(tr, t0 + 0.1 + k * 0.4, 'grass', 0.022, lerp(-0.3, 0.5, k / 4)); crinkle(tr, t0 + 2.0, 0.7, 0.025, 0.5, 500); }
  { const t0 = S('reelCU'); clicks(tr, t0 + 0.2, t0 + 1.2, t => 18 + 26 * Math.sin(clamp((t - t0 - 0.2) / 1.0) * Math.PI), 1250, 11, 0.06, 0); noiseLayer(tr, t0 + 0.9, t0 + 1.6, [new Biquad('bp', 2600, 25)], t => 0.02 * smooth(remap(t, t0 + 0.9, t0 + 1.3)), 0.3, 0.2); thump(tr, t0 + 1.15, 110, 0.12, 0.03, 0.2); }
  { const t0 = S('bulge'); thump(tr, t0 + 0.55, 95, 0.16, 0.07, 0); crinkle(tr, t0 + 0.5, 0.35, 0.05, 0, 900); noiseLayer(tr, t0 + 0.6, t0 + 1.7, [new Biquad('bp', 1000, 1)], t => 0.03 * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 17 * t), 2), 0, 0.1); }
  { const t0 = S('launch');
    noiseLayer(tr, t0 + 0.3, t0 + 3.2, [new Biquad('bp', 950, 1)], t => { const u = t - t0; const amp = smooth(remap(u, 0.3, 0.5)) * (1 - smooth(remap(u, 1.6, 3.2))); return 0.07 * amp * Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (24 + 6 * Math.sin(u * 3)) * t), 2); }, t => lerp(0.4, 0.6, clamp((t - t0) / 3)), 0.15);
    thump(tr, t0 + 0.32, 80, 0.12, 0.03, 0.4);
    clicks(tr, t0 + 0.45, t0 + 2.6, t => 22 + 20 * Math.sin(clamp((t - t0 - 0.45) / 2.15) * Math.PI), 1250, 11, 0.035, -0.6);
    thump(tr, t0 + 1.3, 100, 0.2, 0.04, 0.3);   // the paper takes the wind
    for (let k = 0; k < 4; k++) step(tr, t0 + 1.05 + k * 0.24, 'grass', 0.025, 0.4 + k * 0.05);
    noiseLayer(tr, t0 + 2.0, t0 + D('launch') + D('watch'), [new Biquad('bp', 1900, 30)], t => 0.006 * smooth(remap(t, t0 + 2.0, t0 + 3.0)), 0.4, 0.3);   // the taut line hums
  }
  { const t0 = S('share'); for (let k = 0; k < 3; k++) step(tr, t0 + 0.15 + k * 0.42, 'grass', 0.025, 0.5 - k * 0.15); crinkle(tr, t0 + 1.55, 0.55, 0.02, 0.2, 500, 0.05, 2600); thump(tr, t0 + 2.75, 280, 0.04, 0.02, 0.1); }
  { const t0 = S('sky'); chirp(tr, t0 + 1.35, 0.03, -0.3); chirp(tr, t0 + 1.75, 0.025, 0.1); chirp(tr, t0 + 2.6, 0.012, 0.6); noiseLayer(tr, t0 + 1.3, t0 + 1.9, [new Biquad('bp', 1500, 0.8)], t => 0.02 * Math.sin(clamp((t - t0 - 1.3) / 0.6) * Math.PI), t => lerp(-0.6, 0.6, clamp((t - t0 - 1.3) / 0.6)), 0.1); }
  bell(tr, S('final') + 1.9, 0.016, 0.6, 0.8, 3000);

  // ── MUSIC ──
  const phraseA = [['A4', .5], ['B4', .5], ['D5', 1], ['E5', .5], ['D5', .5], ['B4', 1], ['A4', .5], ['B4', .5], ['A4', .5], ['F#4', .5], ['E4', 2]];
  const phraseB = [['D4', .5], ['E4', .5], ['F#4', 1], ['A4', .5], ['B4', .5], ['A4', 1], ['F#4', .5], ['E4', .5], ['D4', .5], ['E4', .5], ['D4', 2]];
  const up = (n, o) => n.replace(/(-?\d)$/, d => String(+d + o));
  const playLine = (t0, phrase, fn, b = beat) => { let t = t0; for (const [n, d] of phrase) { fn(t, n, d * b); t += d * b; } return t; };
  const chords = { D: ['D3', 'A3', 'D4', 'F#4'], A: ['A2', 'E3', 'A3', 'D4'], G: ['G2', 'D3', 'G3', 'B3'], Bm: ['B2', 'F#3', 'B3', 'D4'], Em: ['E3', 'B3', 'D4', 'G4'] };
  const arpBar = (t0, ch, vel, b = beat) => { const n = chords[ch]; [0, 1, 2, 3, 2, 1, 2, 3].forEach((k, i) => piano(tr, t0 + i * b / 2, n[k], b * 0.9, vel * (i === 0 ? 1.15 : 0.85), -0.15 + k * 0.08, 0.3)); };

  // repair: light, scattered piano
  { const t0 = S('align'); piano(tr, t0 + 0.35, 'A5', 1.4, 0.22, 0.2); piano(tr, t0 + 1.25, 'B5', 1.2, 0.2, 0.1); piano(tr, t0 + 2.0, 'D6', 1.6, 0.18, 0.2); piano(tr, t0 + 0.35, 'D4', 2.5, 0.12, -0.2); }
  { const t0 = S('paste'); piano(tr, t0 + 0.2, 'E6', 0.9, 0.16, 0.2); piano(tr, t0 + 0.7, 'D6', 0.9, 0.15, 0.15); piano(tr, t0 + 1.5, 'B5', 1.1, 0.16, 0.1); piano(tr, t0 + 1.75, 'G4', 2, 0.1, -0.2); piano(tr, t0 + 2.2, 'A5', 1.4, 0.15, 0.1); }
  { const t0 = S('finger'); piano(tr, t0 + 0.55, 'F#5', 0.6, 0.12, 0); piano(tr, t0 + 1.45, 'E5', 0.9, 0.12, 0); }
  { const t0 = S('sun'); piano(tr, t0 + 0.12, 'D5', 1.0, 0.14, 0); ['A5', 'B5', 'D6', 'E6', 'F#6', 'A6'].forEach((n, i) => piano(tr, t0 + [1.0, 1.25, 1.5, 1.74, 1.97, 2.18][i], n, 0.5, 0.13, 0.25)); }
  { const t0 = S('inspect'); ['D3', 'A3', 'D4', 'F#4', 'A4', 'E5'].forEach((n, i) => piano(tr, t0 + 1.45 + i * 0.07, n, 2.6, 0.2 - i * 0.015, -0.2 + i * 0.08)); flute(tr, t0 + 1.6, 'A5', 1.4, 0.55, 0.1, 0.4, { att: 0.25 }); }
  { const t0 = S('laugh'); piano(tr, t0 + 0.28, 'A5', 0.2, 0.22, 0.2); piano(tr, t0 + 0.4, 'B5', 0.2, 0.22, 0.2); piano(tr, t0 + 0.52, 'D6', 0.6, 0.24, 0.2); }
  { const t0 = S('stand') + 0.35; playLine(t0, phraseA, (t, n, d) => piano(tr, t, n, d * 0.95, 0.24, 0.1), beat * 1.05); arpBar(t0, 'D', 0.11, beat * 1.05); arpBar(t0 + 4 * beat * 1.05, 'A', 0.1, beat * 1.05); }
  piano(tr, S('arrive') + 0.9, 'D3', 3, 0.12, -0.2);
  // failures: space. then a low string note grows under her idea
  pad(tr, S('bridle') + 1.6, ['D3', 'A3'], D('bridle') - 1.6 + D('idea') + 0.6, 0.12, 0, 0.6, { att: 1.4, cut: 900 });
  { const t0 = S('idea') + 1.55; flute(tr, t0, 'D5', 0.32, 0.5, 0.2); flute(tr, t0 + 0.3, 'E5', 0.32, 0.5, 0.2); flute(tr, t0 + 0.6, 'A5', 1.2, 0.55, 0.2, 0.45); }
  // wind: strings swell, a rippling pluck, an ostinato
  pad(tr, S('windWater') + 0.2, ['D3', 'A3', 'E4'], D('windWater') + D('sheet') + D('bangs') - 0.2, 0.16, 0, 0.6, { att: 1.6, cut: 1300, swell: t => 0.6 + 0.4 * smooth(t / 3) });
  ['D4', 'F#4', 'A4', 'D5', 'E5', 'A5'].forEach((n, i) => pluck(tr, S('bangs') + 0.25 + i * 0.07, n, 0.35, 0.2 - i * 0.05, 0.35, { len: 2.2 }));
  { // ostinato from the lift to the release
    const t0 = S('lift'), t1 = S('launch') + 0.28, b = beat / 2, pat = ['D3', 'A3', 'D4', 'A3', 'E4', 'A3', 'D4', 'A3'];
    for (let k = 0, t = t0; t < t1; k++, t += b) pluck(tr, t, pat[k % pat.length], 0.38 * Math.min(1, (t - t0) / 2 + 0.4), k % 2 ? 0.25 : -0.25, 0.25, { len: 1.2, bright: 2400 });
    pad(tr, t0, ['D3', 'A3', 'D4', 'F#4'], t1 - t0 - 0.2, 0.14, 0, 0.6, { att: 2.4, cut: 1500, rel: 0.4, swell: t => 0.5 + 0.5 * smooth(t / (t1 - t0)) });
  }
  { // THE THEME — once the swallow takes the wind
    const t0 = S('launch') + 1.3;
    let t = playLine(t0, phraseA.concat(phraseB), (tt, n, d) => flute(tr, tt, up(n, 1), d * 0.97, 0.55, 0.05, 0.45), beat);
    ['D', 'A', 'G', 'D'].forEach((c, i) => arpBar(t0 + i * 4 * beat, c, 0.095, beat));
    const strs = [['D3', 'A3', 'F#4'], ['A2', 'E3', 'D4'], ['G2', 'D3', 'B3'], ['D3', 'A3', 'F#4']];
    strs.forEach((c, i) => pad(tr, t0 + i * 4 * beat, c, 4 * beat, 0.1, 0, 0.55, { att: 0.8, rel: 1.0, cut: 1600 }));
    for (let i = 0; i < 16; i++) pluck(tr, t0 + i * beat, ['D2', 'A2', 'A2', 'E2', 'G2', 'D3', 'D2', 'A2'][Math.floor(i / 2) % 8], 0.22, 0, 0.2, { len: 1.5, bright: 900 });
  }
  { // reprise, softer, on the piano when she sits beside him
    const t0 = S('share') + 1.7;
    playLine(t0, phraseB, (t, n, d) => piano(tr, t, up(n, 1), d * 0.95, 0.2, 0.1, 0.35), beat * 1.08);
    arpBar(t0, 'G', 0.09, beat * 1.08); arpBar(t0 + 4 * beat * 1.08, 'D', 0.08, beat * 1.08);
    pad(tr, t0, ['D3', 'A3', 'F#4'], 8 * beat * 1.08 + 1.5, 0.1, 0, 0.6, { att: 1.5, rel: 3, cut: 1200 });
  }
  { const t0 = S('sky'); flute(tr, t0 + 1.4, 'A5', 0.25, 0.4, -0.2, 0.5); flute(tr, t0 + 1.62, 'B5', 0.25, 0.4, 0, 0.5); flute(tr, t0 + 1.84, 'D6', 1.6, 0.42, 0.2, 0.55, { att: 0.12 }); }
  { const t0 = S('final'); pad(tr, t0, ['D3', 'A3', 'D4'], 2.0, 0.08, 0, 0.6, { att: 0.6, rel: 2.5, cut: 1000 }); piano(tr, t0 + 3.05, 'D4', 2.6, 0.14, 0, 0.5); piano(tr, t0 + 3.05, 'A4', 2.6, 0.1, 0.1, 0.5); piano(tr, t0 + 3.07, 'F#5', 2.6, 0.08, 0.2, 0.5); }

  reverb(tr);
  // master: gentle high shelf trim, soft limiter, normalise
  let peak = 0;
  for (let i = 0; i < tr.N; i++) { tr.L[i] = Math.tanh(tr.L[i] * 1.1) ; tr.R[i] = Math.tanh(tr.R[i] * 1.1); peak = Math.max(peak, Math.abs(tr.L[i]), Math.abs(tr.R[i])); }
  const g = peak > 0 ? 0.89 / peak : 1;
  const fadeN = Math.floor(0.4 * SR);
  for (let i = 0; i < tr.N; i++) { const f = i > tr.N - fadeN ? (tr.N - i) / fadeN : 1; tr.L[i] *= g * f; tr.R[i] *= g * f; }
  let cached = null;
  return {
    L: tr.L, R: tr.R, N: tr.N, peak,
    buffer(ac) {
      if (cached) return cached;
      const b = ac.createBuffer(2, tr.N, SR);
      if (b.copyToChannel) { b.copyToChannel(tr.L, 0); b.copyToChannel(tr.R, 1); } else { b.getChannelData(0).set(tr.L); b.getChannelData(1).set(tr.R); }
      return (cached = b);
    }
  };
}
