'use strict';
// ───────────────────────── set 2: the river embankment (afternoon → golden evening) ─────────────────────────
// Backgrounds are composed in screen space per shot from shared, seeded elements (same town skyline,
// same clouds, same colours) so the place stays consistent from shot to shot.

function skyCols(g) {
  return {
    top: mixc(hex('#4f8fd0'), hex('#5a7fbf'), g), mid: mixc(hex('#8dbde6'), hex('#a9b9d6'), g),
    hz: mixc(hex('#d6e7ef'), hex('#f5d9a6'), g), sun: mixc(hex('#fff6dc'), hex('#ffd58a'), g)
  };
}
function paintSky(ctx, o) {
  const g = o.g, c = skyCols(g), y0 = o.skyTop ?? 0, hz = o.hz;
  const grd = ctx.createLinearGradient(0, y0, 0, hz);
  grd.addColorStop(0, rgb(c.top)); grd.addColorStop(0.55, rgb(c.mid)); grd.addColorStop(1, rgb(c.hz));
  ctx.fillStyle = grd; ctx.fillRect(0, y0, W, hz - y0 + 2);
  if (o.sun) { // sun glow (sun itself usually behind cloud edge / just out of frame)
    const [sx, sy] = o.sun;
    softSpot(ctx, sx, sy, 520, c.sun, 0.55 * (0.4 + g * 0.6));
    softSpot(ctx, sx, sy, 160, [255, 250, 235], 0.7);
    if (o.sunDisk) fillPoly(ctx, ellipsePts(sx, sy, 34, 34, 30), rgb([255, 247, 228]));
  }
  const P = new Painter(ctx, 3, 1);
  for (let i = 0; i < 600; i++) { const x = P.rnd(0, W), y = P.rnd(y0, hz); P.stroke(x - 30, y, x + 30, y + P.rnd(-3, 3), P.rnd(8, 16), mixc(c.mid, c.top, clamp((hz - y) / (hz - y0))), 0.08); }
}
// big summer cumulus towers; painted soft on their own layer, lit from `cloudLight`
function paintClouds(ctx, o) {
  const g = o.g, sc = o.cloudS ?? 1;
  const list = o.clouds || [[420, o.hz - 40, 1.0], [1180, o.hz - 20, 1.25], [1700, o.hz - 70, 0.8]];
  const lit = norm2(o.cloudLight || [0.6, -0.5]);
  const shadow = mixc(hex('#a9b8cf'), hex('#b49cb2'), g), body = mixc(hex('#e9eef4'), hex('#f3dcc8'), g), hi = mixc(hex('#ffffff'), hex('#ffe6b8'), g);
  for (const [cx, base, s0] of list) {
    const s = s0 * sc, R = mulberry32(Math.floor(cx * 7 + base));
    const puffs = [];
    for (let lvl = 0; lvl < 5; lvl++) {
      const n = 5 - lvl, wy = base - 40 * s - lvl * 78 * s, ww = (300 - lvl * 46) * s;
      for (let i = 0; i < n; i++) puffs.push([cx + (n === 1 ? 0 : (i / (n - 1) - .5) * ww * 1.3) + (R() - .5) * 50 * s, wy - R() * 26 * s, (78 + R() * 46 - lvl * 6) * s]);
    }
    const bx = cx - 520 * s, by = base - 560 * s, bw = 1040 * s, bh = 600 * s;
    const c = mkCanvas(Math.ceil(bw), Math.ceil(bh)), x = c.getContext('2d');
    x.translate(-bx, -by);
    x.save(); x.beginPath(); x.rect(bx, by, bw, base - by + 4 * s); x.clip();
    for (const [px, py, r] of puffs) { x.fillStyle = rgb(shadow); x.beginPath(); x.arc(px, py + 10 * s, r, 0, TAU); x.fill(); }
    for (const [px, py, r] of puffs) {
      const gx = px + lit[0] * r * 0.45, gy = py + lit[1] * r * 0.45, gr = x.createRadialGradient(gx, gy, r * 0.1, px, py, r * 1.05);
      gr.addColorStop(0, rgb(hi)); gr.addColorStop(0.45, rgb(body)); gr.addColorStop(1, rgb(body, 0));
      x.fillStyle = gr; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
    }
    x.restore();
    const P = new Painter(x, Math.floor(cx), 1);
    for (let i = 0; i < 60; i++) { const [px, py, r] = puffs[i % puffs.length], a = Math.atan2(lit[1], lit[0]) + (P.r() - .5) * 1.6; const ex = px + Math.cos(a) * r * 0.7, ey = py + Math.sin(a) * r * 0.7; P.stroke(ex - 14 * s, ey, ex + 14 * s, ey - 4 * s, 9 * s, hi, 0.18); }
    for (let i = 0; i < 30; i++) { const xx = cx + (P.r() - .5) * 600 * s, yy = base - P.rnd(2, 30) * s; P.stroke(xx - 40 * s, yy, xx + 40 * s, yy, 12 * s, shadow, 0.22); }
    ctx.drawImage(blurCanvas(c, 1.8), bx, by);
  }
  const P = new Painter(ctx, o.cloudSeed ?? 21, 1);
  for (let i = 0; i < 6; i++) { const x = P.rnd(0, W), y = P.rnd(60, o.hz - 300); P.stroke(x - 120, y, x + 120, y - 6, 9, [255, 255, 255], 0.16, 0.05); }
}
// far bank: the county town across the river, low tiled roofs, a few concrete blocks, trees
function paintFarBank(ctx, o) {
  const g = o.g, hz = o.hz, s = o.bankS ?? 1, x0 = o.bankX ?? 0, P = new Painter(ctx, 41, 1);
  const haze = mixc(hex('#b9cad6'), hex('#e6c7a4'), g);
  const fade = c => mixc(c, haze, 0.45);
  const R = mulberry32(77);
  // tree line behind
  for (let i = 0; i < 60; i++) { const x = -100 + i * 40 + R() * 20 + x0 * 0.6; P.blob(x, hz - (30 + R() * 30) * s, (24 + R() * 20) * s, (18 + R() * 12) * s, fade(mixc(hex('#567a5a'), hex('#6b6a48'), g * 0.5)), 1, 0, 0.3); }
  // buildings
  let x = -120 + (x0 % 260);
  const sunSide = o.sunX != null ? Math.sign(o.sunX - W / 2) : 1;
  while (x < W + 120) {
    const type = R(), w = (50 + R() * 90) * s, h = (24 + R() * 40) * s;
    if (type < 0.16) { // concrete apartment block, flat roof, white tile facade
      const hh = h * 2.2, top = hz - hh;
      P.wash([[x, top], [x + w * 1.3, top], [x + w * 1.3, hz], [x, hz]], fade(hex('#e3e0d8')), { size: 6, alpha: 0.2, edge: false });
      for (let fy = top + 8 * s; fy < hz - 6 * s; fy += 11 * s) for (let fx = x + 6 * s; fx < x + w * 1.3 - 8 * s; fx += 14 * s) fillPoly(ctx, [[fx, fy], [fx + 6 * s, fy], [fx + 6 * s, fy + 5 * s], [fx, fy + 5 * s]], rgb(fade(hex('#6c7f8c'))));
      fillPoly(ctx, [[x + w * 0.9, top - 9 * s], [x + w * 1.1, top - 9 * s], [x + w * 1.1, top], [x + w * 0.9, top]], rgb(fade(hex('#a7a49b'))));
      ctx.globalAlpha = 0.35; fillPoly(ctx, [[x + w * 1.3 * (sunSide > 0 ? 0 : 0.7), top], [x + w * 1.3 * (sunSide > 0 ? 0.3 : 1), top], [x + w * 1.3 * (sunSide > 0 ? 0.3 : 1), hz], [x + w * 1.3 * (sunSide > 0 ? 0 : 0.7), hz]], rgb(fade(hex('#8a8ea0')))); ctx.globalAlpha = 1;
      x += w * 1.3 + 4 * s;
    } else { // low house: white wall, grey tile roof
      const top = hz - h, rh = h * 0.45;
      P.wash([[x, top], [x + w, top], [x + w, hz], [x, hz]], fade(mixc(hex('#ece6d8'), hex('#d6d2c8'), R())), { size: 5, alpha: 0.2, edge: false });
      const roof = [[x - 5 * s, top + 2 * s], [x + w * 0.5, top - rh], [x + w + 5 * s, top + 2 * s]];
      fillPoly(ctx, roof, rgb(fade(mixc(hex('#545a63'), hex('#6c6e72'), R()))));
      ctx.strokeStyle = rgb(fade(hex('#3b3f46'))); ctx.lineWidth = 1.2 * s; ctx.beginPath(); ctx.moveTo(roof[0][0], roof[0][1]); ctx.lineTo(roof[1][0], roof[1][1]); ctx.lineTo(roof[2][0], roof[2][1]); ctx.stroke();
      if (R() < 0.7) fillPoly(ctx, [[x + w * 0.3, hz - h * 0.7], [x + w * 0.45, hz - h * 0.7], [x + w * 0.45, hz - h * 0.4], [x + w * 0.3, hz - h * 0.4]], rgb(fade(hex('#4c5b60'))));
      if (g > 0.3 && R() < 0.5) { ctx.globalAlpha = 0.3 * g; fillPoly(ctx, [[x, top], [x + w, top], [x + w, hz], [x, hz]], 'rgb(255,190,120)'); ctx.globalAlpha = 1; }
      x += w + (R() < 0.3 ? 20 * s : 2 * s);
      if (R() < 0.3) { P.blob(x, hz - 26 * s, 22 * s, 24 * s, fade(hex('#4f6e4c')), 1); }
    }
  }
  // distant chimney
  fillPoly(ctx, [[x0 * 0.5 + 1500 * 1, hz - 190 * s], [1508 + x0 * 0.5, hz - 190 * s], [1512 + x0 * 0.5, hz], [1496 + x0 * 0.5, hz]], rgb(fade(hex('#9a6a58'))));
  // embankment wall along the far waterline
  P.wash([[-10, hz - 6 * s], [W + 10, hz - 6 * s], [W + 10, hz + 4 * s], [-10, hz + 4 * s]], fade(hex('#a29d8f')), { size: 6, alpha: 0.2, edge: false });
}
function paintWater(ctx, o) {
  const g = o.g, hz = o.hz, y1 = o.edge, c = skyCols(g), P = new Painter(ctx, 51, 1);
  const top = mixc(mixc(c.hz, hex('#9ab0b8'), 0.35), hex('#c9a985'), g * 0.3), bot = mixc(hex('#557e8e'), hex('#6c7584'), g);
  const grd = ctx.createLinearGradient(0, hz, 0, y1);
  grd.addColorStop(0, rgb(top)); grd.addColorStop(1, rgb(bot));
  ctx.fillStyle = grd; ctx.fillRect(0, hz, W, y1 - hz);
  // reflections of the far bank (soft vertical smears)
  for (let i = 0; i < 120; i++) { const x = P.rnd(0, W), l = P.rnd(8, 40); P.stroke(x, hz + 2, x + P.rnd(-2, 2), hz + l, P.rnd(5, 14), mixc(top, hex('#6f7f76'), 0.5), 0.18); }
  // horizontal streaks
  for (let i = 0; i < 700; i++) {
    const y = P.rnd(hz + 4, y1), d = (y - hz) / (y1 - hz), x = P.rnd(-50, W + 50), l = 20 + d * 80;
    P.stroke(x - l, y, x + l, y, 1.5 + d * 4, P.r() < 0.5 ? mixc(top, [255, 255, 255], 0.35) : mixc(bot, [20, 40, 60], 0.2), 0.18);
  }
  if (o.sunX != null) { // glitter path under the sun
    for (let i = 0; i < 260; i++) {
      const y = P.rnd(hz + 3, y1), d = (y - hz) / (y1 - hz), x = o.sunX + (P.r() - .5) * (60 + d * 300);
      P.stroke(x - 4 - d * 14, y, x + 4 + d * 14, y, 1 + d * 2, mixc(c.sun, [255, 255, 255], 0.3), 0.5 * (1 - Math.abs(x - o.sunX) / (40 + d * 160)));
    }
  }
}
function paintNearGrass(ctx, o) {
  const g = o.g, P = new Painter(ctx, 61, 1), y0 = o.edge;
  const far = mixc(hex('#6f9a5a'), hex('#8a9550'), g), near = mixc(hex('#8fbb5e'), hex('#c3b55c'), g), dark = mixc(hex('#4e7a45'), hex('#5d6a3a'), g);
  const ytop = o.grassTop ?? (x => y0);
  const pts = [[-20, ytop(-20)]]; for (let x = 0; x <= W + 20; x += 40) pts.push([x, ytop(x)]); pts.push([W + 20, H + 20], [-20, H + 20]);
  ctx.save(); ctx.beginPath(); tracePoly(ctx, pts); ctx.clip();
  const grd = ctx.createLinearGradient(0, y0, 0, H); grd.addColorStop(0, rgb(far)); grd.addColorStop(1, rgb(near));
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H + 40);
  // grass clump strokes, finer toward the water
  for (let i = 0; i < 2600; i++) {
    const y = P.rnd(y0 - 30, H + 10), d = clamp((y - y0) / (H - y0)), x = P.rnd(-20, W + 20);
    const len = 3 + d * 16, a = -Math.PI / 2 + (P.r() - .5) * 0.8 + (o.lean ?? 0.15);
    const col = P.r() < 0.35 ? dark : P.r() < 0.5 ? mixc(near, [255, 240, 170], 0.25 + g * 0.2) : mixc(far, near, d);
    P.stroke(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, 1 + d * 3.2, col, 0.45);
  }
  // patches of light & shade
  for (let i = 0; i < 26; i++) P.blob(P.rnd(0, W), P.rnd(y0, H), P.rnd(60, 180), P.rnd(10, 30), P.r() < 0.5 ? dark : mixc(near, [255, 230, 150], 0.3), 0.15);
  ctx.restore();
  // waterline: a darker damp band
  ink(ctx, pts.slice(0, -2), { w: 3, color: rgb(mixc(dark, [30, 40, 40], 0.4)), alpha: 0.5, taper: [0, 0], min: 1 });
}
function paintSteps(ctx, o) {
  // stone steps from the slope down to the water (left side)
  const P = new Painter(ctx, 71, 1), st = o.steps; if (!st) return;
  const [x, y, w, n, dx, dy] = st;
  for (let i = 0; i < n; i++) {
    const sx = x + i * dx, sy = y + i * dy, ww = w * (1 - i * 0.05);
    const top = [[sx, sy], [sx + ww, sy - 2], [sx + ww + 3, sy + 10 * (1 - i * 0.04)], [sx + 2, sy + 12 * (1 - i * 0.04)]];
    P.wash(top, mixc(hex('#a7a59b'), hex('#c4ab8e'), o.g * 0.5), { size: 6, alpha: 0.3, vary: 20 });
    fillPoly(ctx, [[sx + 2, sy + 12 * (1 - i * 0.04)], [sx + ww + 3, sy + 10 * (1 - i * 0.04)], [sx + ww + 3, sy + 16 * (1 - i * 0.04)], [sx + 2, sy + 18 * (1 - i * 0.04)]], rgb(mixc(hex('#6c6f70'), hex('#6b5d5a'), o.g * 0.5)));
    for (let k = 0; k < 3; k++) P.blob(sx + P.rnd(0, ww), sy + P.rnd(0, 8), P.rnd(2, 5), P.rnd(1, 2), hex('#6f8752'), 0.6);
  }
}

function buildRiverBG(o) {
  const c = mkCanvas(W, H), x = c.getContext('2d');
  PAINT_VIEW = [-60, -60, W + 60, H + 60];
  paintSky(x, o);
  if (o.clouds !== false) paintClouds(x, o);
  if (o.farBank !== false) paintFarBank(x, o);
  paintWater(x, o);
  if (o.grass !== false) paintNearGrass(x, o);
  paintSteps(x, o);
  if (o.extra) o.extra(x);
  PAINT_VIEW = null;
  let out = c;
  if (o.blur) {
    // depth of field: blur everything above the grass line, keep the grass sharper
    const b = blurCanvas(c, o.blur), bx = b.getContext('2d');
    if (o.sharpFrom != null) { bx.save(); bx.beginPath(); bx.rect(0, o.sharpFrom, W, H); bx.clip(); bx.drawImage(blurCanvas(c, o.blur * 0.4), 0, 0); bx.restore(); }
    out = b;
  }
  applyPaper(out.getContext('2d'), W, H, 0.12);
  return out;
}

// ── live elements: reeds and foreground grass that react to wind ──
// wind(x, t) returns 0..1 at screen x; gusts travel left → right
function makeReeds(seed, x0, x1, yBase, scale, n) {
  const r = mulberry32(seed), list = [];
  for (let i = 0; i < n; i++) {
    const x = lerp(x0, x1, r()), h = (90 + r() * 90) * scale, y = yBase + (r() - .5) * 18 * scale;
    list.push({ x, y, h, ph: r() * TAU, plume: r() < 0.45, leaves: 2 + (r() * 3 | 0), w: (1.6 + r() * 1.2) * scale, c: r() });
  }
  return list.sort((a, b) => a.y - b.y);
}
function drawReeds(ctx, list, wind, g, t, o = {}) {
  const dark = mixc(hex('#4c6b3e'), hex('#6c6a3a'), g), lite = mixc(hex('#9cbb6a'), hex('#d8bf6c'), g), plume = mixc(hex('#a48a6c'), hex('#e0b47a'), g);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const R of list) {
    const wv = wind(R.x, t), sway = Math.sin(t * 2.2 + R.ph) * 0.05 + Math.sin(t * 7.3 + R.ph * 2) * 0.015 * (1 + wv * 3);
    const bend = wv * 0.75 + sway + (o.still ?? 0.04);
    const P = u => { const a = -Math.PI / 2 + bend * u * u * 1.4; return [R.x + Math.cos(a) * R.h * u * (1 - 0.1 * u) + bend * R.h * 0.25 * u * u, R.y + Math.sin(a) * R.h * u]; };
    const col = rgb(mixc(dark, lite, R.c * 0.7)), p0 = P(0), p1 = P(0.5), p2 = P(1);
    ctx.strokeStyle = col;
    ctx.lineWidth = R.w; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.quadraticCurveTo(P(0.25)[0], P(0.25)[1], p1[0], p1[1]); ctx.stroke();
    ctx.lineWidth = R.w * 0.55; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.quadraticCurveTo(P(0.75)[0], P(0.75)[1], p2[0], p2[1]); ctx.stroke();
    for (let k = 0; k < R.leaves; k++) {
      const u = 0.25 + k * 0.18, p = P(u), dir = (k % 2 ? 1 : -1), la = -Math.PI / 2 + dir * 0.5 + bend * 1.3, l = R.h * 0.42;
      const m = [p[0] + Math.cos(la) * l * 0.5, p[1] + Math.sin(la) * l * 0.5], e = [p[0] + Math.cos(la + bend * 0.9 + dir * 0.4) * l, p[1] + Math.sin(la + bend * 0.9 + dir * 0.4) * l * 0.6 + l * 0.2];
      ctx.strokeStyle = rgb(mixc(mixc(dark, lite, R.c * 0.7), lite, 0.2 * k));
      ctx.lineWidth = R.w * 1.5; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(lerp(p[0], m[0], 0.8), lerp(p[1], m[1], 0.8), m[0], m[1]); ctx.stroke();
      ctx.lineWidth = R.w * 0.6; ctx.beginPath(); ctx.moveTo(m[0], m[1]); ctx.quadraticCurveTo(lerp(m[0], e[0], 0.4), lerp(m[1], e[1], 0.2), e[0], e[1]); ctx.stroke();
    }
    if (R.plume) { const d = norm2(sub2(p2, P(0.85))); ctx.strokeStyle = rgb(plume); ctx.lineWidth = R.w * 2.6; ctx.beginPath(); ctx.moveTo(p2[0], p2[1]); ctx.lineTo(p2[0] + d[0] * R.h * 0.14 + bend * R.h * 0.06, p2[1] + d[1] * R.h * 0.14); ctx.stroke(); }
  }
}
function makeBlades(seed, y0, y1, n, scale) {
  const r = mulberry32(seed), list = [];
  for (let i = 0; i < n; i++) { const y = lerp(y0, y1, Math.sqrt(r())); list.push({ x: r() * (W + 80) - 40, y, h: (14 + r() * 26) * scale * (0.5 + (y - y0) / (y1 - y0)), ph: r() * TAU, c: r(), lean: (r() - .5) * 0.5 }); }
  return list.sort((a, b) => a.y - b.y);
}
function drawBlades(ctx, list, wind, g, t, o = {}) {
  const dark = mixc(hex('#5c8a48'), hex('#77803d'), g), lite = mixc(hex('#a9cf6e'), hex('#efcf74'), g);
  ctx.lineCap = 'round';
  for (const B of list) {
    const wv = wind(B.x, t), bend = B.lean * 0.4 + wv * 1.05 + Math.sin(t * 3 + B.ph) * 0.06 * (0.4 + wv * 2) + (o.still ?? 0);
    const a = -Math.PI / 2 + bend, tip = [B.x + Math.cos(a) * B.h, B.y + Math.sin(a) * B.h * (1 - wv * 0.2)];
    const mid = [B.x + Math.cos(-Math.PI / 2 + bend * 0.4) * B.h * 0.55, B.y - B.h * 0.5];
    const col = mixc(mixc(dark, lite, B.c), [255, 248, 210], wv * 0.3 * B.c), w = 2.2 * (B.h / 30);
    ctx.strokeStyle = rgb(col);
    ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(B.x, B.y); ctx.lineTo(lerp(B.x, mid[0], 0.9), lerp(B.y, mid[1], 0.9)); ctx.stroke();
    ctx.lineWidth = w * 0.5; ctx.beginPath(); ctx.moveTo(lerp(B.x, mid[0], 0.85), lerp(B.y, mid[1], 0.85)); ctx.quadraticCurveTo(mid[0] + (tip[0] - mid[0]) * 0.3, mid[1] + (tip[1] - mid[1]) * 0.3, tip[0], tip[1]); ctx.stroke();
  }
}
// ripples on the water: short bright/dark dashes drifting with a gust front
function drawRipples(ctx, o, wind, t) {
  const r = mulberry32(91), g = o.g, n = o.n ?? 260;
  for (let i = 0; i < n; i++) {
    const y = lerp(o.y0, o.y1, Math.pow(r(), 0.8)), d = (y - o.y0) / (o.y1 - o.y0), sp = 20 + d * 60;
    let x = (r() * (W + 400) + t * sp * (0.4 + wind(r() * W, t) * 1.2)) % (W + 400) - 200;
    const wv = wind(x, t), l = (8 + d * 40) * (0.5 + wv), a = (0.15 + wv * 0.55) * (o.alpha ?? 1);
    ctx.globalAlpha = a; ctx.fillStyle = r() < 0.5 ? 'rgba(255,248,230,1)' : rgb(mixc(hex('#3f5d6a'), hex('#5a5260'), g));
    ctx.fillRect(x - l, y, l * 2, 1 + d * 2.5 * (0.6 + wv));
  }
  ctx.globalAlpha = 1;
}
