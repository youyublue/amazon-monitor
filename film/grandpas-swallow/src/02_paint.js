'use strict';
// ───────────────────────── gouache / opaque watercolour painting toolkit for backgrounds ─────────────────────────
function jit(c, r, amt) { return [clamp(c[0] + (r() - .5) * amt, 0, 255), clamp(c[1] + (r() - .5) * amt, 0, 255), clamp(c[2] + (r() - .5) * amt, 0, 255)]; }

// visible region (in the painter's coordinates) used to skip work that would land off-screen
let PAINT_VIEW = null;
function inView(x0, y0, x1, y1) { const v = PAINT_VIEW; return !v || !(x1 < v[0] || x0 > v[2] || y1 < v[1] || y0 > v[3]); }
class Painter {
  constructor(ctx, seed = 1, scale = 1) { this.c = ctx; this.r = mulberry32(seed); this.k = scale; }
  rnd(a = 0, b = 1) { return a + (b - a) * this.r(); }
  pick(arr) { return arr[Math.floor(this.r() * arr.length)]; }
  // irregular blob
  blob(x, y, rx, ry, col, a = 1, rot = 0, irr = 0.25, n = 14) {
    const c = this.c, s = this.r() * 100, pts = [], m = Math.max(rx, ry) * 1.6;
    if (!inView(x - m, y - m, x + m, y + m)) { this.r(); return []; }
    for (let i = 0; i < n; i++) {
      const t = i / n * TAU, rr = 1 + irr * noise1(i * 0.9 + s, 3) + irr * 0.5 * (this.r() - .5);
      pts.push([Math.cos(t) * rx * rr, Math.sin(t) * ry * rr]);
    }
    const sm = catmull(xf(pts, { x, y, r: rot }), true, 3);
    c.globalAlpha = a; fillPoly(c, sm, typeof col === 'string' ? col : rgb(col)); c.globalAlpha = 1;
    return sm;
  }
  // a brush stroke with bristle texture
  stroke(x0, y0, x1, y1, w, col, a = 0.8, bend = 0) {
    if (!inView(Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w)) return;
    const c = this.c, mx = (x0 + x1) / 2 + (y1 - y0) * bend, my = (y0 + y1) / 2 - (x1 - x0) * bend;
    const ctr = quadPts([x0, y0], [mx, my], [x1, y1], 8);
    const sh = tube(ctr, t => w * (0.55 + 0.45 * Math.sin(Math.PI * clamp(t * 1.15, 0, 1))));
    c.globalAlpha = a; fillPoly(c, sh, rgb(col));
    // bristles
    const br = 1 + (this.r() * 2 | 0);
    c.lineCap = 'round';
    for (let i = 0; i < br; i++) {
      const o = (this.r() - .5) * w * 0.8, d = norm2(perp(sub2([x1, y1], [x0, y0])));
      const cc = addc(col, (this.r() - .5) * 40);
      c.strokeStyle = rgb(cc); c.globalAlpha = a * 0.35; c.lineWidth = Math.max(0.6, w * 0.12);
      c.beginPath();
      const q = ctr.map(p => [p[0] + d[0] * o, p[1] + d[1] * o]);
      const st = Math.floor(this.r() * 3), en = q.length - Math.floor(this.r() * 3);
      if (en - st < 2) continue;
      tracePoly(c, q.slice(st, en), false); c.stroke();
    }
    c.globalAlpha = 1;
  }
  // fill polygon then texture it with directional strokes of related colours
  wash(pts, col, o = {}) {
    const c = this.c;
    c.save();
    c.beginPath(); tracePoly(c, pts); c.fillStyle = rgb(col); c.fill(); c.clip();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    if (PAINT_VIEW) { x0 = Math.max(x0, PAINT_VIEW[0]); y0 = Math.max(y0, PAINT_VIEW[1]); x1 = Math.min(x1, PAINT_VIEW[2]); y1 = Math.min(y1, PAINT_VIEW[3]); }
    const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    const sz = Math.max(o.size ?? 26, 7) * this.k, n = Math.min(o.max ?? 1400, Math.floor(area / (sz * sz) * (o.density ?? 1.2) * 0.85));
    const ang = o.angle ?? 0, va = o.vary ?? 22, al = o.alpha ?? 0.35;
    for (let i = 0; i < n; i++) {
      const x = this.rnd(x0 - sz, x1 + sz), y = this.rnd(y0 - sz, y1 + sz);
      let cc = jit(col, this.r, va);
      if (o.grad) cc = mixc(cc, o.grad.col, clamp((y - (o.grad.y0 ?? y0)) / ((o.grad.y1 ?? y1) - (o.grad.y0 ?? y0))) * (o.grad.amt ?? 1));
      if (o.colorAt) cc = jit(o.colorAt(x, y), this.r, va);
      const l = sz * this.rnd(0.6, 1.6), a = ang + (this.r() - .5) * (o.angVar ?? 0.5);
      this.stroke(x - Math.cos(a) * l, y - Math.sin(a) * l, x + Math.cos(a) * l, y + Math.sin(a) * l, sz * this.rnd(0.35, 0.8), cc, al * this.rnd(0.5, 1), (this.r() - .5) * 0.3);
    }
    if (o.edge !== false) { // pigment pooling at edges
      c.strokeStyle = rgb(addc(col, -(o.edgeDark ?? 28))); c.globalAlpha = o.edgeAlpha ?? 0.35; c.lineWidth = (o.edgeW ?? 2.2) * this.k;
      c.beginPath(); tracePoly(c, pts); c.stroke(); c.globalAlpha = 1;
    }
    c.restore();
  }
  // a rough-edged polygon (jittered and smoothed)
  rough(pts, amt, closed = true, seg = 2) {
    const o = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (!closed && i === pts.length - 1) { o.push(a); break; }
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.floor(l / (amt * 6 + 1)));
      for (let j = 0; j < k; j++) { const t = j / k; o.push([lerp(a[0], b[0], t) + (this.r() - .5) * amt, lerp(a[1], b[1], t) + (this.r() - .5) * amt]); }
    }
    return catmull(o, closed, seg);
  }
  // leafy canopy: clusters of dabs from dark core to sunlit rim
  foliage(cx, cy, rx, ry, pal, light = [-0.5, -0.8], n = 220, leaf = 18) {
    for (let layer = 0; layer < pal.length; layer++) {
      const f = layer / (pal.length - 1);
      const cnt = Math.floor(n * (1 - f * 0.55));
      for (let i = 0; i < cnt; i++) {
        const a = this.r() * TAU, rr = Math.sqrt(this.r());
        let x = Math.cos(a) * rx * rr, y = Math.sin(a) * ry * rr;
        // lighter layers drift to the lit side
        x += light[0] * rx * 0.28 * f; y += light[1] * ry * 0.28 * f;
        const s = leaf * this.k * this.rnd(0.6, 1.3) * (1 - f * 0.3);
        this.blob(cx + x, cy + y, s, s * this.rnd(0.55, 0.9), jit(pal[layer], this.r, 18), this.rnd(0.55, 0.95), this.r() * TAU, 0.35, 9);
      }
    }
  }
}

// paper grain tile used over all background paintings
let PAPER = null;
function paperTile() {
  if (PAPER) return PAPER;
  const s = 512, c = mkCanvas(s, s), x = c.getContext('2d'), id = x.createImageData(s, s), d = id.data;
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const n = 0.55 * fbm2(i / 3.1, j / 3.1, 2, 5) + 0.35 * fbm2(i / 19, j / 7, 3, 9) + 0.25 * (hash2(i, j) - .5);
    const v = 128 + n * 70, k = (j * s + i) * 4;
    d[k] = v; d[k + 1] = v; d[k + 2] = v; d[k + 3] = 255;
  }
  x.putImageData(id, 0, 0);
  PAPER = c; return c;
}
function applyPaper(ctx, w, h, amt = 0.16) {
  const pat = ctx.createPattern(paperTile(), 'repeat');
  ctx.save();
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = amt; ctx.fillStyle = pat; ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// soft radial light / shade helpers
function softSpot(ctx, x, y, r, col, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgb(col, a)); g.addColorStop(1, rgb(col, 0));
  ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function vgrad(ctx, x, y0, w, y1, stops) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [t, c] of stops) g.addColorStop(t, typeof c === 'string' ? c : rgb(c));
  ctx.fillStyle = g; ctx.fillRect(x, y0, w, y1 - y0);
}

// leaf-shade mask: a field of cool shade with sunlit dapples punched out. Returns canvas.
function dappleMask(w, h, seed, o = {}) {
  const c = mkCanvas(w, h), x = c.getContext('2d'), r = mulberry32(seed);
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'destination-out';
  const n = o.n ?? 140;
  for (let i = 0; i < n; i++) {
    const px = r() * w, py = (o.y0 ?? 0) + r() * ((o.y1 ?? h) - (o.y0 ?? 0)), s = (o.size ?? 22) * (0.4 + r() * 1.1);
    const g = x.createRadialGradient(px, py, 0, px, py, s);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.6, 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.save(); x.translate(px, py); x.scale(1, o.squash ?? 0.6); x.translate(-px, -py);
    x.fillRect(px - s, py - s, s * 2, s * 2); x.restore();
  }
  return c;
}
