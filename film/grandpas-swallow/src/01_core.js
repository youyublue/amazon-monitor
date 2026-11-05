'use strict';
// ───────────────────────── core math, color, keyframes, hand-drawn line ─────────────────────────
const W = 1920, H = 1080, FPS = 24;
const TAU = Math.PI * 2;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashi(n) {
  n = (n | 0) ^ 0x9e3779b9; n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 4294967296;
}
function hash2(x, y) { return hashi(Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)); }
function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hashi(i * 7919 + seed * 131), hashi((i + 1) * 7919 + seed * 131), u) * 2 - 1;
}
function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), s = seed * 1013;
  const a = hash2(ix + s, iy), b = hash2(ix + 1 + s, iy), c = hash2(ix + s, iy + 1), d = hash2(ix + 1 + s, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy) * 2 - 1;
}
function fbm2(x, y, oct = 4, seed = 0) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { v += a * noise2(x * f, y * f, seed + i * 17); f *= 2.03; a *= 0.5; }
  return v;
}
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const smoother = t => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
const easeOut = t => { t = clamp(t); return 1 - (1 - t) * (1 - t); };
const easeIn = t => { t = clamp(t); return t * t; };
const easeOut3 = t => { t = clamp(t); return 1 - Math.pow(1 - t, 3); };
const remap = (t, a, b) => clamp((t - a) / (b - a));
const EASE = { lin: t => t, io: smooth, in: easeIn, out: easeOut, out3: easeOut3, io5: smoother, hold: t => 0,
  // anticipation-free "slow in / slow out" with a little more ease than smoothstep
  sio: t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; } };

// ── colors (arrays 0..255) ──
function hex(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function rgb(c, a = 1) { return a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`; }
function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function mulc(a, b) { return [a[0] * b[0] / 255, a[1] * b[1] / 255, a[2] * b[2] / 255]; }
function addc(a, d) { return [clamp(a[0] + d, 0, 255), clamp(a[1] + d, 0, 255), clamp(a[2] + d, 0, 255)]; }
function C(h, a) { return rgb(hex(h), a); }

// ── keyframes: [[time, value, easeName?], ...]  values may be numbers, arrays or plain objects ──
function interp(a, b, u) {
  if (typeof a === 'number') return typeof b === 'number' ? a + (b - a) * u : a;
  if (Array.isArray(a)) return a.map((v, i) => interp(v, b ? b[i] : v, u));
  if (a && typeof a === 'object') {
    const o = {};
    for (const k in a) o[k] = (b && k in b) ? interp(a[k], b[k], u) : a[k];
    if (b) for (const k in b) if (!(k in a)) o[k] = b[k];
    return o;
  }
  return u < 0.5 ? a : b;
}
function key(list, t) {
  if (t <= list[0][0]) return list[0][1];
  for (let i = 0; i < list.length - 1; i++) {
    const [t0, v0, e] = list[i], [t1, v1] = list[i + 1];
    if (t < t1) { const u = (EASE[e || 'sio'] || EASE.sio)((t - t0) / (t1 - t0)); return interp(v0, v1, u); }
  }
  return list[list.length - 1][1];
}

// ── geometry ──
function catmull(pts, closed = false, seg = 6) {
  const out = [], n = pts.length;
  if (n < 3) { for (const p of pts) out.push([p[0], p[1]]); return out; }
  const P = i => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < seg; s++) {
      const t = s / seg, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
    }
  }
  if (!closed) out.push([pts[n - 1][0], pts[n - 1][1]]);
  return out;
}
function quadPts(a, c, b, n = 10) {
  const o = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); }
  return o;
}
function cubicPts(a, c1, c2, b, n = 14) {
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    o.push([u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]);
  }
  return o;
}
function ellipsePts(cx, cy, rx, ry, n = 28, rot = 0, a0 = 0, a1 = TAU) {
  const o = [], cr = Math.cos(rot), sr = Math.sin(rot), full = Math.abs(a1 - a0 - TAU) < 1e-6;
  const cnt = full ? n : n + 1;
  for (let i = 0; i < cnt; i++) {
    const a = a0 + (a1 - a0) * i / n, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    o.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
  }
  return o;
}
function xf(pts, m) { // m = {x,y,r,sx,sy}
  const c = Math.cos(m.r || 0), s = Math.sin(m.r || 0), sx = m.sx ?? 1, sy = m.sy ?? 1;
  return pts.map(p => { const x = p[0] * sx, y = p[1] * sy; return [m.x + x * c - y * s, m.y + x * s + y * c]; });
}
function rot2(p, a) { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; }
function add2(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
function sub2(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
function mul2(a, k) { return [a[0] * k, a[1] * k]; }
function len2(a) { return Math.hypot(a[0], a[1]); }
function lerp2(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]; }
function norm2(a) { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; }
function perp(a) { return [-a[1], a[0]]; }

// two-bone IK: returns joint position. bend = +1 / -1 picks the side of the bend
function ik(a, t, l1, l2, bend) {
  let d = sub2(t, a), dist = len2(d);
  const maxd = (l1 + l2) * 0.999, mind = Math.abs(l1 - l2) + 0.01;
  if (dist > maxd) { d = mul2(d, maxd / dist); dist = maxd; t = add2(a, d); }
  if (dist < mind) dist = mind;
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const ang = Math.atan2(d[1], d[0]) + bend * Math.acos(cosA);
  return { j: [a[0] + Math.cos(ang) * l1, a[1] + Math.sin(ang) * l1], t };
}

// ── drawing state ──
const F = { t: 0, frame: 0, draw: 0, boil: 1 };   // draw = drawing index (on twos)

function boilPts(pts, amp, seed) {
  if (!amp) return pts;
  return pts.map((p, i) => [p[0] + (hashi(seed * 977 + i * 13) - .5) * 2 * amp, p[1] + (hashi(seed * 977 + i * 13 + 7) - .5) * 2 * amp]);
}
function tracePoly(ctx, pts, closed = true) {
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  if (closed) ctx.closePath();
}
function fillPoly(ctx, pts, color) { ctx.beginPath(); tracePoly(ctx, pts); ctx.fillStyle = color; ctx.fill(); }
function shiftPts(pts, dx, dy) { return pts.map(p => [p[0] + dx, p[1] + dy]); }

// Variable-width hand-inked line as a filled ribbon.
// o: { w, color, taper:[a,b] fraction of length that tapers in/out, seed, press (0..1 pressure wobble), min (end width ratio) }
function ink(ctx, pts, o = {}) {
  const n = pts.length; if (n < 2) return;
  const w = o.w ?? 2, seed = o.seed ?? 1, press = o.press ?? 0.35, mn = o.min ?? 0.18;
  const ta = o.taper ? o.taper[0] : 0.18, tb = o.taper ? o.taper[1] : 0.22;
  const L = [0];
  for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const tot = L[n - 1] || 1, left = [], right = [];
  const freq = o.freq ?? 0.045 / Math.max(0.2, w * 0.25);
  for (let i = 0; i < n; i++) {
    const s = L[i] / tot;
    let prof = 1;
    if (ta > 0 && s < ta) prof = lerp(mn, 1, Math.sin(s / ta * Math.PI / 2));
    if (tb > 0 && s > 1 - tb) prof = Math.min(prof, lerp(mn, 1, Math.sin((1 - s) / tb * Math.PI / 2)));
    const ww = w * prof * (1 + press * noise1(L[i] * freq, seed)) * 0.5;
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    left.push([pts[i][0] - dy * ww, pts[i][1] + dx * ww]);
    right.push([pts[i][0] + dy * ww, pts[i][1] - dx * ww]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fillStyle = o.color || '#2a2020';
  ctx.globalAlpha *= (o.alpha ?? 1);
  ctx.fill();
  ctx.globalAlpha /= (o.alpha ?? 1);
}
// Closed outline inked as 2–3 overlapping strokes, like a hand-inked shape
function inkClosed(ctx, pts, o = {}) {
  const n = pts.length; if (n < 4) return;
  const seed = o.seed ?? 3, parts = o.parts ?? 2;
  const start = Math.floor(hashi(seed * 31) * n);
  for (let k = 0; k < parts; k++) {
    const a = start + Math.floor(k * n / parts) - 1, b = start + Math.floor((k + 1) * n / parts) + 1;
    const seg = [];
    for (let i = a; i <= b; i++) seg.push(pts[((i % n) + n) % n]);
    ink(ctx, seg, Object.assign({}, o, { seed: seed + k * 11, taper: o.taper || [0.12, 0.12], min: o.min ?? 0.35 }));
  }
}

// Cel paint a closed shape: base, cool shadow on the side away from light, thin rim on the lit side.
// L = unit vector pointing to the light (screen space of current transform)
function cel(ctx, pts, col, L, opt = {}) {
  const d = opt.d ?? 6, r = opt.r ?? 0;
  ctx.save();
  ctx.beginPath(); tracePoly(ctx, pts); ctx.clip();
  if (r > 0 && col.rim) { ctx.fillStyle = col.rim; ctx.fill(); }
  ctx.save();
  if (r > 0 && col.rim) { ctx.beginPath(); tracePoly(ctx, shiftPts(pts, -L[0] * r, -L[1] * r)); ctx.clip(); }
  if (col.sh && d > 0) {
    ctx.fillStyle = col.sh; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
    ctx.beginPath(); tracePoly(ctx, shiftPts(pts, L[0] * d, L[1] * d));
  } else { ctx.beginPath(); tracePoly(ctx, pts); }
  ctx.fillStyle = col.base; ctx.fill();
  ctx.restore();
  if (opt.extra) opt.extra(ctx);
  ctx.restore();
}

// Build a closed ribbon (tapered tube) around a centerline with widths per point
function tube(center, widths) {
  const n = center.length, L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = center[Math.max(0, i - 1)], b = center[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const w = (typeof widths === 'function' ? widths(i / (n - 1)) : widths[i]) * 0.5;
    L.push([center[i][0] - dy * w, center[i][1] + dx * w]); R.push([center[i][0] + dy * w, center[i][1] - dx * w]);
  }
  // rounded caps
  const cap = (p, q, c, k) => { const o = []; for (let i = 1; i < k; i++) { const t = i / k, a = Math.PI * t; const m = lerp2(p, q, .5), v = sub2(p, m); o.push(add2(m, add2(mul2(v, Math.cos(a)), mul2(perp(v), Math.sin(a) * c)))); } return o; };
  const endCap = cap(L[n - 1], R[n - 1], -1, 5), startCap = cap(R[0], L[0], -1, 5);
  return L.concat(endCap, R.reverse(), startCap);
}

// Offscreen canvas helper
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// cheap blur that works without ctx.filter: downscale then upscale (two passes)
function blurCanvas(src, amount) {
  if (amount <= 0.5) return src;
  const k = clamp(1 / amount, 0.04, 1);
  const w1 = Math.max(2, Math.round(src.width * k)), h1 = Math.max(2, Math.round(src.height * k));
  const a = mkCanvas(w1, h1), ac = a.getContext('2d');
  ac.imageSmoothingQuality = 'high'; ac.drawImage(src, 0, 0, w1, h1);
  const b = mkCanvas(w1, h1), bc = b.getContext('2d');
  // small box blur by offset draws
  bc.globalAlpha = 1 / 4;
  for (const [dx, dy] of [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]]) bc.drawImage(a, dx, dy);
  const o = mkCanvas(src.width, src.height), oc = o.getContext('2d');
  oc.imageSmoothingQuality = 'high'; oc.drawImage(b, 0, 0, src.width, src.height);
  return o;
}
