'use strict';
// ───────────────────────── the swallow kite (沙燕) — one model used in every shot ─────────────────────────
// kite-local coordinates in cm, y down, origin = centre of the spine at the bridle tow point.
const KITE = (() => {
  const R = [[0, -31.2], [4.2, -30.5], [6.9, -27.8], [7.3, -23.8], [5.9, -20.2], [5.4, -18.2], [8.5, -18.4], [15.5, -21.6], [25, -22.6], [33.5, -19.8], [39, -15], [40.6, -11],
    [36.5, -8.6], [29, -5.6], [22, -2], [16, 3], [11.6, 8.2], [8.8, 12.4], [11.4, 18.4], [15, 25.2], [18.6, 32.2], [15.6, 33.8], [10.6, 28], [5.8, 22.4], [0, 18.6]];
  const sil = R.concat(R.slice(1, -1).reverse().map(p => [-p[0], p[1]]));
  const smooth = catmull(sil, true, 3);
  const hole = catmull([[20.2, -17.2], [22.2, -19.4], [24.6, -18.3], [26.6, -18.9], [27.3, -16.2], [25.9, -14.0], [26.4, -12.2], [23.6, -12.6], [21.2, -13.2], [19.9, -15.0]].map(p => [p[0], p[1] + 0.4]), true, 3);
  const bow = [[-39.4, -12.4], [-26, -20.2], [-12, -18.6], [0, -17.6], [12, -18.6], [26, -20.2], [39.4, -12.4]];
  return { sil: smooth, hole, bow,
    spine: [[0, -30.4], [0, 18]], waist: [[-15.5, 3.6], [15.5, 3.6]],
    tailR: [[2.6, 11], [16.6, 32]], tailL: [[-2.6, 11], [-16.6, 32]],
    patch: { x: 23.4, y: -15.0, w: 12.0, h: 9.4, r: -0.1 } };
})();

const KCOL = {
  black: hex('#232126'), worn: hex('#4a4443'), red: hex('#c8352b'), white: hex('#efe6d2'), blue: hex('#7f9aa6'),
  bamboo: hex('#c9a46a'), paper: hex('#f4efdf'), grid: hex('#7fae8e'), sun: hex('#e2512b')
};

// st: { x, y, s (px/cm), rot, sx, sy, billow (0 limp..1 taut), flutter, tremble, kink (0..1), patch (0..1 placed), patchOff [dx,dy],
//       sun (0..1 drawn), backlit (0..1), tint [r,g,b] multiplier, L light dir, line (px), seed, bridle (bool) }
function kiteDeform(st) {
  const t = F.t, sag = 1 - (st.billow ?? 1), fl = st.flutter ?? 0, tr = st.tremble ?? 0;
  return p => {
    let [x, y] = p;
    const ax = Math.abs(x) / 40;
    y += sag * ax * ax * 9 + sag * 2.2 * Math.max(0, y + 2) / 40 * ax;      // limp wing tips droop
    x *= 1 - sag * 0.06 * ax;
    if (y > 10) { const k = (y - 10) / 24; x += fl * Math.sin(t * 31 + y * 0.18 + (x > 0 ? 0 : 1.7)) * k * k * 5.5; y += fl * 0.8 * Math.sin(t * 27 + x) * k; }
    if (tr) { y += tr * Math.sin(t * 19 + x * 0.3) * ax * 1.2; }
    if (st.wing) y += st.wing * Math.sin(t * 2.6 + x * 0.04) * ax * 1.4; // gentle flight undulation
    return [x, y];
  };
}

function drawKite(ctx, st) {
  const s = st.s, D = kiteDeform(st), lw = (st.line ?? 1.6) / s;
  const tint = st.tint || [255, 255, 255], bl = st.backlit ?? 0;
  const T = c => mulc(c, tint);
  const lit = c => mixc(T(c), c === KCOL.black ? hex('#24161a') : c === KCOL.red ? hex('#ff6a36') : c === KCOL.worn ? hex('#7a4a3a') : hex('#fff3cf'), bl * (c === KCOL.black ? 0.5 : 0.8));
  const seed = (st.seed ?? 5) + F.draw * (st.boil === false ? 0 : 1);
  const map = pts => pts.map(D);
  ctx.save();
  ctx.translate(st.x, st.y); ctx.rotate(st.rot || 0); ctx.scale(s * (st.sx ?? 1), s * (st.sy ?? 1));
  const sil = map(KITE.sil), hole = map(KITE.hole);
  const showHole = (st.patch ?? 0) < 1;
  const kink = st.kink ?? 0;
  if (!st.onlyPatch) {
  // paper
  ctx.save();
  ctx.beginPath(); tracePoly(ctx, sil); if (showHole) tracePoly(ctx, hole.slice().reverse());
  ctx.clip('evenodd');
  ctx.fillStyle = rgb(lit(KCOL.black)); ctx.fillRect(-60, -60, 120, 120);
  // worn, faded rim of the old paint
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rgb(lit(KCOL.worn)); ctx.globalAlpha = 0.55; ctx.lineWidth = 3.2; ctx.beginPath(); tracePoly(ctx, sil); ctx.stroke(); ctx.globalAlpha = 1;
  // white edge stripe inside the leading edge
  const bow = map(catmull(KITE.bow.map(p => [p[0] * 0.95, p[1] + 2.6]), false, 5));
  ctx.strokeStyle = rgb(lit(KCOL.white)); ctx.globalAlpha = 0.8; ctx.lineWidth = 0.9; ctx.beginPath(); tracePoly(ctx, bow, false); ctx.stroke();
  ctx.globalAlpha = 0.55; ctx.lineWidth = 0.5; ctx.beginPath(); tracePoly(ctx, map(catmull(KITE.bow.map(p => [p[0] * 0.86, p[1] + 4.4]), false, 5)), false); ctx.stroke(); ctx.globalAlpha = 1;
  // cloud curls on both wings
  for (const sg of [-1, 1]) {
    ctx.strokeStyle = rgb(lit(KCOL.blue)); ctx.lineWidth = 0.8; ctx.globalAlpha = 0.85;
    const sp = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * TAU * 1.3, r = 3.4 * (1 - i / 30); sp.push([sg * (15 + Math.cos(a) * r), -9 + Math.sin(a) * r * 0.8]); }
    ctx.beginPath(); tracePoly(ctx, map(sp), false); ctx.stroke();
    ctx.beginPath(); tracePoly(ctx, map([[sg * 9, -6], [sg * 13, -3], [sg * 18, -3.4], [sg * 23, -1.2]].map((p, i, a) => p)), false); ctx.globalAlpha = 0.5; ctx.stroke();
    ctx.globalAlpha = 1;
    // red trailing stripe on the tail fins
    ctx.strokeStyle = rgb(lit(KCOL.red)); ctx.lineWidth = 1.1; ctx.globalAlpha = 0.9;
    ctx.beginPath(); tracePoly(ctx, map([[sg * 8.2, 15.5], [sg * 11.8, 23], [sg * 15.6, 30.6]]), false); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // red chest
  fillPoly(ctx, map(ellipsePts(0, -3.5, 6.6, 12.2, 22)), rgb(lit(KCOL.red)));
  ctx.strokeStyle = rgb(lit(KCOL.white)); ctx.lineWidth = 0.55; ctx.globalAlpha = 0.75;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); tracePoly(ctx, map(ellipsePts(0, -1 + i * 3.4, 3.6 - i * 0.6, 1.4, 10, 0, 0.15, Math.PI - 0.15)), false); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // face: white eye rings, dark pupils, small white beak
  for (const sg of [-1, 1]) {
    fillPoly(ctx, map(ellipsePts(sg * 3.5, -25.2, 2.1, 1.9, 14)), rgb(lit(KCOL.white)));
    fillPoly(ctx, map(ellipsePts(sg * 3.75, -25, 1.05, 1.1, 10)), rgb(lit(KCOL.black)));
  }
  fillPoly(ctx, map([[-1.3, -22], [1.3, -22], [0, -19.6]]), rgb(lit(KCOL.white)));
  // glow & volume
  if (bl > 0) {
    const g = ctx.createRadialGradient(st.glowX ?? 8, st.glowY ?? -10, 2, 0, -6, 46);
    g.addColorStop(0, `rgba(255,190,120,${0.18 * bl})`); g.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(-60, -60, 120, 120);
    // light bleeding through the thin paper at the edges
    ctx.strokeStyle = `rgba(255,170,90,${0.55 * bl})`; ctx.lineWidth = 2.6; ctx.beginPath(); tracePoly(ctx, sil); ctx.stroke();
    ctx.strokeStyle = `rgba(255,220,160,${0.5 * bl})`; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (st.L) {
    // soft cel shadow on the wing side away from light
    ctx.save(); ctx.translate(-st.L[0] * 4, -st.L[1] * 4); ctx.beginPath(); tracePoly(ctx, sil); ctx.restore();
    ctx.globalAlpha = 0.0;
  }
  ctx.restore();

  // bamboo frame (on the back: subtle ridges from the front, dark silhouettes against the light)
  const bowPts = catmull(KITE.bow, false, 6).map(p => { if (p[0] > 14 && p[0] < 33) { const u = (p[0] - 14) / 19; p = [p[0], p[1] + kink * 2.6 * Math.sin(u * Math.PI)]; } return p; });
  const frame = [bowPts, KITE.spine, KITE.waist, KITE.tailR, KITE.tailL, ellipsePts(0, -25, 6.4, 6.0, 20).concat([[6.4, -25]])];
  const fa = bl > 0 ? 0.55 + 0.35 * bl : (st.frameVis ?? 0.16);
  for (const f of frame) {
    ink(ctx, map(f.length > 2 ? f : quadPts(f[0], lerp2(f[0], f[1], .5), f[1], 8)), {
      w: bl > 0 ? 1.0 : 0.7, color: bl > 0 ? 'rgba(60,30,22,1)' : rgb(lit(KCOL.bamboo)), alpha: fa, taper: [0.03, 0.03], min: 0.6, seed: 77, press: 0.1 });
  }
  // through the hole you can see the (bent) spar and torn paper fibres
  if (showHole) {
    ctx.save(); ctx.beginPath(); tracePoly(ctx, hole); ctx.clip();
    ink(ctx, map(bowPts.filter(p => p[0] > 16 && p[0] < 31)), { w: 1.4, color: rgb(T(KCOL.bamboo)), taper: [0, 0], min: 1, press: 0.05 });
    ctx.restore();
    const r = mulberry32(31);
    for (let i = 0; i < hole.length; i += 2) {
      const p = hole[i], c = [23.5, -15.4], d = norm2(sub2(p, c));
      const fl = 0.7 + r() * 1.3, wob = (st.tremble ?? 0) * Math.sin(F.t * 23 + i) * 0.5;
      fillPoly(ctx, [add2(p, mul2(perp(d), 0.6)), add2(p, add2(mul2(d, -fl), [wob, wob])), add2(p, mul2(perp(d), -0.6))], rgb(lit(i % 4 ? KCOL.worn : KCOL.white)));
    }
    ink(ctx, hole.concat([hole[0]]), { w: lw * 0.8, color: '#151215', taper: [0.1, 0.1], min: 0.4, seed: seed + 3 });
  }
  // outline
  inkClosed(ctx, boilPts(sil, 0.12, seed), { w: lw, color: bl > 0 ? 'rgba(40,20,16,0.9)' : '#141114', seed: seed, parts: 3 });
  }

  // patch of exercise-book paper with the crooked little sun
  const pp = st.patch ?? 0;
  if (pp > 0) {
    const P = KITE.patch, off = st.patchOff || [0, 0];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => rot2([a * P.w / 2, b * P.h / 2], P.r)).map(q => [q[0] + P.x + off[0], q[1] + P.y + off[1]]);
    const rough = catmull([corners[0], lerp2(corners[0], corners[1], .5), corners[1], lerp2(corners[1], corners[2], .45), corners[2], lerp2(corners[2], corners[3], .5), corners[3], lerp2(corners[3], corners[0], .55)].map((q, i) => [q[0] + (hashi(i * 5) - .5) * 0.35, q[1] + (hashi(i * 9) - .5) * 0.35]), true, 2).map(D);
    ctx.globalAlpha = pp;
    if (!bl) { ctx.save(); ctx.translate(0.5, 0.6); fillPoly(ctx, rough, 'rgba(10,10,20,0.25)'); ctx.restore(); }
    fillPoly(ctx, rough, rgb(mixc(T(KCOL.paper), hex('#fff1c4'), bl * 0.8)));
    ctx.save(); ctx.beginPath(); tracePoly(ctx, rough); ctx.clip();
    // 田字格 grid: solid squares with dashed centre cross
    const gc = rgb(mixc(T(KCOL.grid), hex('#b9a873'), bl * 0.4)), cell = 5.2;
    ctx.strokeStyle = gc; ctx.lineWidth = 0.32;
    const g0 = [P.x + off[0], P.y + off[1]];
    for (let i = -3; i <= 3; i++) for (const dir of [0, 1]) {
      const a = dir ? [i * cell, -12] : [-12, i * cell], b = dir ? [i * cell, 12] : [12, i * cell];
      ctx.beginPath(); tracePoly(ctx, [a, b].map(q => rot2(add2(q, [1.2, 0.8]), P.r)).map(q => D(add2(q, g0))), false); ctx.stroke();
      ctx.setLineDash([0.7, 0.7]); ctx.globalAlpha = pp * 0.75;
      const a2 = dir ? [(i + .5) * cell, -12] : [-12, (i + .5) * cell], b2 = dir ? [(i + .5) * cell, 12] : [12, (i + .5) * cell];
      ctx.beginPath(); tracePoly(ctx, [a2, b2].map(q => rot2(add2(q, [1.2, 0.8]), P.r)).map(q => D(add2(q, g0))), false); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = pp;
    }
    // wet paste sheen while fresh
    if (st.wet) { ctx.globalAlpha = st.wet * 0.25; fillPoly(ctx, rough, '#ffffff'); ctx.globalAlpha = pp; }
    ctx.restore();
    ink(ctx, rough.concat([rough[0]]), { w: lw * 0.55, color: 'rgba(90,80,70,0.8)', taper: [0.05, 0.05], min: 0.5, seed: 12 });
    drawSun(ctx, st.sun ?? 0, D, g0, lw, bl);
    ctx.globalAlpha = 1;
  }
  // bridle
  if (st.bridle) {
    const tw = st.tow || [st.towX ?? 0, -2];
    for (const a of [[0, -13], [0, 9]]) ink(ctx, [D(a), tw], { w: 0.22, color: 'rgba(235,230,215,0.9)', taper: [0, 0], min: 1, press: 0 });
  }
  ctx.restore();
}

// the girl's sun: circle, then rays one by one; the last ray runs off the edge of the patch
const SUN_RAYS = [[-1.6, 0], [-1.05, 0], [-0.45, 0], [0.15, 0], [0.75, 0], [1.4, 0], [2.0, 0], [2.65, 1]];
function sunStrokes() {
  const c = [-0.4, 0.2], r = 1.95, strokes = [];
  const circ = []; for (let i = 0; i <= 22; i++) { const a = -2.2 + i / 22 * TAU * 1.04; const rr = r * (1 + 0.09 * Math.sin(a * 3) + (i > 18 ? 0.06 : 0)); circ.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr * 0.95]); }
  strokes.push(circ);
  SUN_RAYS.forEach(([a, long], i) => {
    const r0 = r + 0.55, r1 = long ? r + 7.2 : r + 1.7 + (i % 3) * 0.35;
    const wob = (i % 2 ? 0.08 : -0.06);
    strokes.push([[c[0] + Math.cos(a) * r0, c[1] + Math.sin(a) * r0], [c[0] + Math.cos(a + wob) * (r0 + r1) / 2, c[1] + Math.sin(a + wob) * (r0 + r1) / 2], [c[0] + Math.cos(a + wob * 2.5) * r1, c[1] + Math.sin(a + wob * 2.5) * r1]]);
  });
  return strokes;
}
const SUN = sunStrokes();
function sunTip(prog) { // pencil tip location (patch-local, unrotated) for a given drawing progress
  const n = SUN.length, f = clamp(prog) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i, s = SUN[i];
  const seg = (s.length - 1) * u, k = Math.min(s.length - 2, Math.floor(seg));
  return lerp2(s[k], s[k + 1], seg - k);
}
function drawSun(ctx, prog, D, g0, lw, bl) {
  if (prog <= 0) return;
  const P = KITE.patch, n = SUN.length, f = clamp(prog) * n;
  const col = rgb(mixc(KCOL.sun, hex('#ff8a3d'), bl * 0.7));
  for (let i = 0; i < n && i < f; i++) {
    const s = SUN[i], u = clamp(f - i), m = Math.max(2, Math.ceil((s.length - 1) * u * 6));
    const dense = i === 0 ? s : catmull(s, false, 4);
    const cut = dense.slice(0, Math.max(2, Math.round(dense.length * u)));
    ink(ctx, cut.map(q => D(add2(rot2(q, P.r), g0))), { w: 0.42, color: col, taper: [0.05, 0.25], min: 0.5, press: 0.3, seed: 40 + i });
  }
}
// world position (in kite-local units) of a kite-local point, for attaching hands/lines
function kitePoint(st, p) {
  const D = kiteDeform(st), q = D(p), c = Math.cos(st.rot || 0), s = Math.sin(st.rot || 0);
  const x = q[0] * st.s * (st.sx ?? 1), y = q[1] * st.s * (st.sy ?? 1);
  return [st.x + x * c - y * s, st.y + x * s + y * c];
}

// kite line between two screen points; tension 0 (slack) .. 1 (taut). Gravity sags downward, wind bows it downwind.
function kiteLine(ctx, a, b, tension, o = {}) {
  const d = len2(sub2(b, a)), sag = (1 - tension) * d * 0.22 + d * 0.012;
  const mid = lerp2(a, b, 0.55), c = [mid[0] + (o.bow ?? 0) * d, mid[1] + sag];
  const pts = quadPts(a, c, b, 40);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = o.color || 'rgba(245,240,225,0.85)'; ctx.lineWidth = o.w ?? 1.1;
  ctx.beginPath(); tracePoly(ctx, pts, false); ctx.stroke();
  if (o.glint) { ctx.strokeStyle = `rgba(255,236,180,${o.glint})`; ctx.lineWidth = (o.w ?? 1.1) * 0.6; ctx.stroke(); }
  ctx.restore();
  return pts;
}

// a real barn swallow — small, quick, wings beating; seen from below / side
function drawSwallow(ctx, x, y, s, ang, phase, tint) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
  const flap = Math.sin(phase), up = flap * 0.9;
  const dark = tint ? rgb(mulc(hex('#1c2333'), tint)) : '#1c2333';
  // tail streamers
  ink(ctx, [[-5, 0], [-12, -1.2], [-17, -2.6]], { w: 0.7, color: dark, taper: [0, 0.8], min: 0.2 });
  ink(ctx, [[-5, 0.4], [-12, 1.8], [-16.5, 3.2]], { w: 0.7, color: dark, taper: [0, 0.8], min: 0.2 });
  // wings (scythe shaped)
  for (const sg of [-1, 1]) {
    const tip = [-3 + 1.5 * sg * 0, sg * (11 * Math.cos(up * 0.8)) - 5 * Math.sin(up)];
    const w = [[2, 0], [0.5, tip[1] * 0.45 - 1], [-4, tip[1]], [-6.5, tip[1] * 1.02], [-2.5, tip[1] * 0.5], [-2, 0]];
    fillPoly(ctx, catmull(w, true, 3), dark);
  }
  fillPoly(ctx, ellipsePts(0, 0, 6, 2.1, 16), dark);
  fillPoly(ctx, ellipsePts(0.8, 0.9, 3.5, 1.1, 12), tint ? rgb(mulc(hex('#e8dccb'), tint)) : '#e8dccb');
  fillPoly(ctx, ellipsePts(4.3, 0.3, 1.4, 1.2, 10), tint ? rgb(mulc(hex('#9b3b28'), tint)) : '#9b3b28');
  ctx.restore();
}
