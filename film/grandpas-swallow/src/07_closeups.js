'use strict';
// ───────────────────────── close-up kit: detailed hands, tools, the table, the reel ─────────────────────────
const HANDS = {
  grandpa: { palmL: 10.4, wristW: 6.4, knW: 8.6, fing: [7.4, 8.2, 7.8, 6.2], fw: 2.35, thumbL: 6.4, thumbW: 2.4,
    skin: '#d9a07a', skinSh: '#b0786a', line: '#4f2a20', nail: '#e6c3ad', armW: 7.2 },
  girl: { palmL: 6.2, wristW: 4.0, knW: 5.3, fing: [4.6, 5.1, 4.8, 3.8], fw: 1.45, thumbL: 4.0, thumbW: 1.5,
    skin: '#f6cdac', skinSh: '#dba08f', line: '#5b3328', nail: '#f8dccb', armW: 4.6 }
};
// o: { who, x, y (wrist, screen), ang, s, side 'R'|'L', curl [4], spread, thumbAng, thumbCurl, env, arm (cm), paste, pinchTo }
function drawHandCU(ctx, o) {
  const D = HANDS[o.who], s = o.s, env = o.env || charEnv({}), tint = env.tint;
  const col = { base: rgb(mulc(hex(D.skin), tint)), sh: rgb(mixc(mulc(hex(D.skinSh), tint), mulc(env.shade, tint), env.shadeAmt * 0.6)), rim: env.rim ? rgb(mixc(mulc(hex(D.skin), tint), env.rim, 0.6)) : null };
  const line = rgb(mulc(hex(D.line), tint)), sg = o.side === 'L' ? 1 : -1; // thumb side: -y for right hand
  const lw = (o.lw ?? 2.6) / s, curl = o.curl || [0.2, 0.2, 0.2, 0.25], spread = o.spread ?? 0.2;
  const seed = 300 + (o.who === 'girl' ? 50 : 0) + F.draw;
  ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.ang); ctx.scale(s, s);
  const Ll = rot2(env.L, -o.ang);
  const part = (pts, d, sd, lwk = 1, parts = 2) => { cel(ctx, pts, col, Ll, { d, r: env.rim ? (env.rimW || 0.4) : 0 }); inkClosed(ctx, boilPts(pts, 0.025, seed + sd), { w: lw * lwk, color: line, seed: seed + sd, parts }); };
  // forearm back to off-screen
  const armL = o.arm ?? (o.who === 'girl' ? 46 : 54);
  const arm = tube([[-armL, 0], [-armL * 0.5, 0.2 * sg], [0.6, 0]], t => lerp(D.armW * 1.25, D.wristW * 1.02, t));
  part(arm, D.armW * 0.22, 1, 1.1);
  if (o.sleeve !== false) { // shirt sleeve near the elbow (rolled cuff for grandpa)
    const sx = o.who === 'girl' ? -31 : -44, sc = o.who === 'girl' ? hex('#f6e4a2') : hex('#5f7ba3');
    const sl = [[sx, -D.armW * 0.8], [-armL - 4, -D.armW * 1.25], [-armL - 4, D.armW * 1.25], [sx, D.armW * 0.8]];
    cel(ctx, catmull(sl, true, 2), { base: rgb(mulc(sc, tint)), sh: rgb(mulc(mixc(sc, env.shade, 0.35), tint)), rim: null }, Ll, { d: D.armW * 0.25 });
    inkClosed(ctx, catmull(sl, true, 2), { w: lw, color: rgb(mulc(mixc(sc, [30, 30, 40], 0.6), tint)), seed: seed + 5 });
    if (o.who !== 'girl') { const cb = [[sx, -D.armW * 1.0], [sx - 3, -D.armW * 1.05], [sx - 3, D.armW * 1.05], [sx, D.armW * 1.0]]; fillPoly(ctx, cb, rgb(mulc(hex('#89a2c2'), tint))); inkClosed(ctx, cb, { w: lw * 0.8, color: rgb(mulc(hex('#26344e'), tint)), seed: seed + 6 }); }
  }
  if (o.who === 'grandpa') { // tendons & a vein
    ink(ctx, [[-9, -1.2], [-4, -0.8], [0, -0.6]], { w: lw * 0.5, color: line, alpha: 0.35, taper: [0.4, 0.4] });
    ink(ctx, [[-14, 1.5], [-7, 1.0], [-1, 1.6]], { w: lw * 0.6, color: rgb(mixc(mulc(hex(D.skinSh), tint), [90, 110, 160], 0.3)), alpha: 0.35, taper: [0.4, 0.4] });
  }
  // fingers (under the palm edge so the knuckles overlap them)
  const knots = [];
  const order = sg < 0 ? [3, 2, 1, 0] : [3, 2, 1, 0];
  const kx = D.palmL, ky = i => (-1.5 + i) * D.knW / 4.2 * -sg; // index (i=0) on the thumb side
  const fingerPts = [];
  for (const i of order) {
    const c = curl[i], base = [kx - 0.4 - Math.abs(i - 1.2) * 0.35, ky(i)];
    let a = (i - 1.5) * 0.07 * -sg * (1 + spread * 3), p = base, cum = 0;
    const segs = [0.47, 0.3, 0.23].map(f => f * D.fing[i]);
    const flex = [0.95, 1.25, 0.75].map(f => f * c);
    const pts = [p];
    let tipVis = true;
    for (let k = 0; k < 3; k++) {
      cum += flex[k];
      const proj = Math.max(0.08, Math.cos(Math.min(cum, 1.5)));
      if (cum > 1.35) tipVis = false;
      p = add2(p, rot2([segs[k] * proj, 0], a));
      pts.push(p);
    }
    fingerPts[i] = { pts, tipVis, c };
  }
  for (const i of order) {
    const f = fingerPts[i], ctr = catmull(f.pts, false, 4);
    const w0 = D.fw * (i === 3 ? 0.85 : 1), shape = tube(ctr, t => lerp(w0 * 1.08, w0 * 0.86, t));
    part(shape, w0 * 0.2, 10 + i, 0.85);
    // knuckle creases
    for (let k = 1; k < 3; k++) { const q = f.pts[k], dd = norm2(sub2(f.pts[k + 1] || q, f.pts[k - 1])), n = perp(dd); ink(ctx, [add2(q, mul2(n, w0 * 0.3)), add2(add2(q, mul2(dd, 0.15)), mul2(n, -w0 * 0.3))], { w: lw * 0.45, color: line, alpha: 0.55, taper: [0.4, 0.4] }); }
    if (f.tipVis) { // nail
      const tip = f.pts[3], dd = norm2(sub2(f.pts[3], f.pts[2]));
      const nc = add2(tip, mul2(dd, -D.fing[i] * 0.09));
      const nail = ellipsePts(nc[0], nc[1], D.fing[i] * 0.09, w0 * 0.3, 10, Math.atan2(dd[1], dd[0]));
      fillPoly(ctx, nail, rgb(mulc(hex(D.nail), tint))); ink(ctx, nail.concat([nail[0]]), { w: lw * 0.4, color: line, alpha: 0.6 });
    }
    knots.push(f.pts[1]);
  }
  // back of the hand
  const palm = catmull([[0, -D.wristW / 2], [D.palmL * 0.45, -D.knW * 0.47], [D.palmL * 0.98, -D.knW * 0.52], [D.palmL + 0.3, -D.knW * 0.2], [D.palmL + 0.4, D.knW * 0.2], [D.palmL * 0.98, D.knW * 0.5], [D.palmL * 0.45, D.knW * 0.47], [0, D.wristW / 2]], true, 3);
  part(palm, D.knW * 0.14, 30, 1, 3);
  // knuckle bumps & tendons
  for (let i = 0; i < 4; i++) {
    const k = [D.palmL - 0.5, ky(i)];
    ink(ctx, quadPts(add2(k, [-0.4, -0.5]), add2(k, [0.25, 0]), add2(k, [-0.4, 0.5]), 4), { w: lw * 0.5, color: line, alpha: 0.5, taper: [0.4, 0.4] });
    if (o.who === 'grandpa') ink(ctx, [[1.5, ky(i) * 0.5], [D.palmL * 0.55, ky(i) * 0.85], [D.palmL - 1.3, ky(i)]], { w: lw * 0.4, color: line, alpha: 0.28, taper: [0.5, 0.5] });
  }
  if (o.who === 'grandpa') for (let i = 0; i < 5; i++) fillPoly(ctx, ellipsePts(2 + i * 1.6, (i % 2 ? 1.2 : -0.6) * sg, 0.35, 0.25, 6), 'rgba(140,90,60,0.35)'); // age spots
  // thumb
  const tb = [1.6, -D.wristW * 0.5 * -sg * -1];
  const tBase = [1.8, sg * D.wristW * 0.42];
  let ta = o.thumbAng ?? (sg * 0.55);
  const tc = o.thumbCurl ?? 0.2;
  let t1 = add2(tBase, rot2([D.thumbL * 0.55, 0], ta)), t2 = add2(t1, rot2([D.thumbL * 0.45 * Math.cos(tc), 0], ta - sg * tc * 0.8));
  if (o.pinchTo) { // thumb tip meets a point (hand-local) — used for pinching thin things
    const target = o.pinchTo, mid = lerp2(tBase, target, 0.55);
    t1 = add2(mid, mul2(perp(norm2(sub2(target, tBase))), sg * 0.9)); t2 = target;
  }
  const tctr = catmull([tBase, t1, t2], false, 5);
  part(tube(tctr, t => lerp(D.thumbW * 1.15, D.thumbW * 0.85, t)), D.thumbW * 0.22, 40, 0.9);
  const td = norm2(sub2(t2, t1)), tn = add2(t2, mul2(td, -D.thumbL * 0.11));
  const tnail = ellipsePts(tn[0], tn[1], D.thumbL * 0.1, D.thumbW * 0.28, 10, Math.atan2(td[1], td[0]));
  fillPoly(ctx, tnail, rgb(mulc(hex(D.nail), tint))); ink(ctx, tnail.concat([tnail[0]]), { w: lw * 0.4, color: line, alpha: 0.6 });
  // a dab of paste on the girl's fingertip
  if (o.paste) { const f = fingerPts[0].pts[3]; fillPoly(ctx, ellipsePts(f[0] - 0.2, f[1], 0.75, 0.55, 10), 'rgba(250,250,240,0.92)'); fillPoly(ctx, ellipsePts(f[0] - 0.4, f[1] - 0.15, 0.25, 0.15, 6), '#ffffff'); }
  ctx.restore();
  // return useful hand points in screen space
  const toS = p => { const q = rot2(p, o.ang); return [o.x + q[0] * s, o.y + q[1] * s]; };
  return { indexTip: toS(fingerPts[0].pts[3]), thumbTip: toS(t2), knuckle: toS([D.palmL, 0]), palm: toS([D.palmL * 0.6, 0]) };
}
// where the hand should be to put the index fingertip at a target (approx.)
function wristFor(who, tip, ang, curl = 0.2) {
  const D = HANDS[who], l = D.palmL + D.fing[0] * (1 - curl * 0.45);
  return [tip[0] - Math.cos(ang) * l, tip[1] - Math.sin(ang) * l];
}

// tools
function drawWrench(ctx, hub, ang, s, env) {
  const tint = env.tint;
  ctx.save(); ctx.translate(hub[0], hub[1]); ctx.rotate(ang); ctx.scale(s, s);
  const body = [[1.8, -1.0], [17, -0.85], [18.5, -1.2], [18.5, 1.2], [17, 0.85], [1.8, 1.0]];
  const head = catmull([[-2.6, -2.6], [0.6, -2.9], [2.6, -1.4], [2.6, 1.4], [0.6, 2.9], [-2.6, 2.6], [-2.0, 1.1], [-0.6, 0.9], [-0.6, -0.9], [-2.0, -1.1]], true, 2);
  const steel = rgb(mulc(hex('#a7adb3'), tint)), dark = rgb(mulc(hex('#5f656c'), tint));
  fillPoly(ctx, body, steel); fillPoly(ctx, head, steel);
  ctx.globalAlpha = 0.9; fillPoly(ctx, [[2, -0.95], [17, -0.8], [17, -0.15], [2, -0.2]], rgb(mulc(hex('#dfe4e8'), tint))); ctx.globalAlpha = 1;
  ink(ctx, body.concat([body[0]]), { w: 0.14, color: '#2b2f33', taper: [0.05, 0.05], min: 0.7 });
  ink(ctx, head.concat([head[0]]), { w: 0.14, color: '#2b2f33', taper: [0.05, 0.05], min: 0.7 });
  // stamped size text impression
  for (let i = 0; i < 3; i++) ink(ctx, [[8 + i * 1.3, -0.3], [8.8 + i * 1.3, 0.3]], { w: 0.1, color: dark });
  ctx.restore();
}
function drawAxleNut(ctx, hub, s, rot, env) {
  ctx.save(); ctx.translate(hub[0], hub[1]); ctx.rotate(rot); ctx.scale(s, s);
  const hx = []; for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; hx.push([Math.cos(a) * 1.6, Math.sin(a) * 1.6]); }
  fillPoly(ctx, hx, rgb(mulc(hex('#9aa0a6'), env.tint))); ink(ctx, hx.concat([hx[0]]), { w: 0.12, color: '#2b2f33', taper: [0, 0], min: 1 });
  fillPoly(ctx, ellipsePts(0, 0, 0.75, 0.75, 10), rgb(mulc(hex('#5e646a'), env.tint)));
  fillPoly(ctx, ellipsePts(-0.5, -0.6, 0.5, 0.25, 8, -0.6), 'rgba(255,255,255,0.7)');
  ctx.restore();
}
function drawBrush(ctx, tip, ang, s, env, paste = 0.6) {
  ctx.save(); ctx.translate(tip[0], tip[1]); ctx.rotate(ang); ctx.scale(s, s);
  // bristles at the origin, handle going back (-x)
  const br = catmull([[0.2, -0.75], [-2.4, -0.85], [-2.6, 0.85], [0.2, 0.75], [0.5, 0]], true, 2);
  fillPoly(ctx, br, rgb(mixc(mulc(hex('#d8c8a4'), env.tint), [250, 250, 240], paste * 0.5)));
  for (let i = -2; i <= 2; i++) ink(ctx, [[0.3, i * 0.3], [-2.4, i * 0.34]], { w: 0.06, color: 'rgba(120,100,70,0.6)' });
  fillPoly(ctx, [[-2.6, -0.95], [-4, -0.9], [-4, 0.9], [-2.6, 0.95]], rgb(mulc(hex('#b7bcc0'), env.tint)));
  const h = [[-4, -0.6], [-16, -0.5], [-16.4, 0], [-16, 0.5], [-4, 0.6]];
  fillPoly(ctx, h, rgb(mulc(hex('#b0794a'), env.tint)));
  ink(ctx, h.concat([h[0]]), { w: 0.1, color: '#3d2617', taper: [0.05, 0.05], min: 0.7 });
  ink(ctx, br.concat([br[0]]), { w: 0.08, color: '#5a4a30', taper: [0.05, 0.05], min: 0.7 });
  ctx.restore();
}
function drawPencil(ctx, tip, ang, s, env) {
  ctx.save(); ctx.translate(tip[0], tip[1]); ctx.rotate(ang); ctx.scale(s, s);
  const T = env.tint;
  fillPoly(ctx, [[0, 0], [-1.6, -0.36], [-1.6, 0.36]], rgb(mulc(hex('#e8c9a0'), T)));
  fillPoly(ctx, [[0, 0], [-0.55, -0.13], [-0.55, 0.13]], rgb(mulc(hex('#d2402a'), T)));
  const body = [[-1.6, -0.38], [-13, -0.38], [-13, 0.38], [-1.6, 0.38]];
  fillPoly(ctx, body, rgb(mulc(hex('#c9302a'), T)));
  fillPoly(ctx, [[-1.6, -0.38], [-13, -0.38], [-13, -0.12], [-1.6, -0.12]], rgb(mulc(hex('#e35b45'), T)));
  ink(ctx, body.concat([body[0]]), { w: 0.07, color: '#4a1410', taper: [0.05, 0.05], min: 0.7 });
  fillPoly(ctx, [[-13, -0.38], [-13.3, -0.38], [-13.3, 0.38], [-13, 0.38]], rgb(mulc(hex('#e8c9a0'), T)));
  ctx.restore();
}
function drawPasteBowl(ctx, c, s, env) {
  ctx.save(); ctx.translate(c[0], c[1]); ctx.scale(s, s);
  const T = env.tint;
  fillPoly(ctx, ellipsePts(0.6, 0.8, 6.4, 6.4, 30), 'rgba(30,40,60,0.18)');
  fillPoly(ctx, ellipsePts(0, 0, 6, 6, 30), rgb(mulc(hex('#f2f0ea'), T)));
  ink(ctx, ellipsePts(0, 0, 6, 6, 30).concat([[6, 0]]), { w: 0.16, color: '#3b5a8a', taper: [0, 0], min: 1 });
  ink(ctx, ellipsePts(0, 0, 5.3, 5.3, 30).concat([[5.3, 0]]), { w: 0.25, color: 'rgba(60,90,140,0.7)', taper: [0, 0], min: 1 });
  fillPoly(ctx, ellipsePts(0, 0, 4.5, 4.5, 30), rgb(mulc(hex('#e9e6da'), T)));
  fillPoly(ctx, ellipsePts(-1.2, -1.4, 2.0, 0.8, 16, -0.5), 'rgba(255,255,255,0.75)');
  for (let i = 0; i < 3; i++) ink(ctx, ellipsePts(0.5, 0.4, 1.4 + i * 0.9, 1.2 + i * 0.7, 16, 0, 0.3, 2.4), { w: 0.08, color: 'rgba(170,165,150,0.7)' });
  ctx.restore();
}
function drawExerciseBook(ctx, c, ang, s, env) {
  ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(ang); ctx.scale(s, s);
  const T = env.tint, w = 13, h = 18.5;
  fillPoly(ctx, shiftPts([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], 0.4, 0.5), 'rgba(30,40,60,0.2)');
  // open book: left page with 田字格 and a torn corner, cover edge visible
  fillPoly(ctx, [[-w / 2 - 0.4, -h / 2 - 0.3], [w / 2 + 0.4, -h / 2 - 0.3], [w / 2 + 0.4, h / 2 + 0.3], [-w / 2 - 0.4, h / 2 + 0.3]], rgb(mulc(hex('#4f8d6a'), T)));
  const page = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2 - 4], [w / 2 - 3.5, h / 2 - 3.2], [w / 2 - 5.2, h / 2], [-w / 2, h / 2]];
  fillPoly(ctx, page, rgb(mulc(hex('#f4efdf'), T)));
  ctx.save(); ctx.beginPath(); tracePoly(ctx, page); ctx.clip();
  ctx.strokeStyle = rgb(mulc(hex('#7fae8e'), T)); ctx.lineWidth = 0.06;
  for (let y = -h / 2 + 1.5; y < h / 2; y += 2.6) for (let x = -w / 2 + 0.8; x < w / 2 - 1; x += 2.6) {
    ctx.strokeRect(x, y, 2.4, 2.4);
    ctx.setLineDash([0.25, 0.25]); ctx.beginPath(); ctx.moveTo(x + 1.2, y); ctx.lineTo(x + 1.2, y + 2.4); ctx.moveTo(x, y + 1.2); ctx.lineTo(x + 2.4, y + 1.2); ctx.stroke(); ctx.setLineDash([]);
  }
  // a few pencil characters practised by a child
  ctx.strokeStyle = 'rgba(70,70,80,0.7)'; ctx.lineWidth = 0.09;
  for (let i = 0; i < 4; i++) { const x = -w / 2 + 0.8 + i * 2.6 + 1.2, y = -h / 2 + 1.5 + 1.2; ctx.beginPath(); ctx.moveTo(x - 0.7, y - 0.4); ctx.lineTo(x + 0.7, y - 0.5); ctx.moveTo(x, y - 0.9); ctx.lineTo(x, y + 0.9); ctx.moveTo(x - 0.8, y + 0.4); ctx.lineTo(x + 0.8, y + 0.3); ctx.stroke(); }
  ctx.restore();
  ink(ctx, page.concat([page[0]]), { w: 0.08, color: 'rgba(90,80,70,0.8)', taper: [0.05, 0.05], min: 0.7 });
  // torn edge fibres
  for (let i = 0; i < 6; i++) { const t = i / 5; const p = lerp2([w / 2, h / 2 - 4], [w / 2 - 5.2, h / 2], t); fillPoly(ctx, ellipsePts(p[0] + 0.1, p[1] + 0.1, 0.25, 0.12, 6, t * 3), 'rgba(250,248,240,0.9)'); }
  ctx.restore();
}
// table top (worn wooden boards) with dappled light; returns a canvas
function buildTableBG(o = {}) {
  const c = mkCanvas(W, H), x = c.getContext('2d'), P = new Painter(x, 211, 1);
  const s = o.s ?? 1, ox = o.ox ?? 0, oy = o.oy ?? 0;
  x.fillStyle = '#8a6b4c'; x.fillRect(0, 0, W, H);
  const bw = 17 * s;
  for (let b = -1; b * bw < H + bw; b++) {
    const y0 = b * bw + (oy % bw), base = jit(hex('#9a7a5a'), P.r, 12);
    P.wash([[-20, y0 + 1], [W + 20, y0 + 1], [W + 20, y0 + bw - 1], [-20, y0 + bw - 1]], base, { size: 26, alpha: 0.22, vary: 14, angle: 0, angVar: 0.04, edge: false, max: 500 });
    // grain
    for (let i = 0; i < 14; i++) { const yy = y0 + P.rnd(2, bw - 2); x.strokeStyle = `rgba(70,45,25,${0.15 + P.r() * 0.15})`; x.lineWidth = 0.8 + P.r(); x.beginPath(); x.moveTo(-10, yy); for (let xx = 0; xx < W + 20; xx += 60) x.lineTo(xx, yy + Math.sin(xx * 0.004 + i) * 4 * s); x.stroke(); }
    x.fillStyle = 'rgba(40,25,15,0.7)'; x.fillRect(-10, y0 - 1.5, W + 20, 3);
    if (P.r() < 0.6) { const kx = P.rnd(100, W - 100); P.blob(kx, y0 + bw / 2, 18 * s, 7 * s, hex('#6a4a30'), 0.6); }
  }
  // old paint splashes / stains
  for (let i = 0; i < 5; i++) P.blob(P.rnd(0, W), P.rnd(0, H), P.rnd(3, 8) * s, P.rnd(2, 5) * s, P.pick([hex('#5a3e2a'), hex('#b8a080')]), 0.2);
  applyPaper(x, W, H, 0.14);
  // dappled shade
  const m = dappleMask(W, H, o.seed ?? 9, { n: 16, size: 6 * s, squash: 0.6 });
  const sm = blurCanvas(m, 4), t = mkCanvas(W, H), tx = t.getContext('2d');
  tx.drawImage(sm, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = '#8fb0b4'; tx.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'multiply'; x.drawImage(t, 0, 0); x.globalCompositeOperation = 'source-over';
  TABLE_MASK = sm;
  return c;
}
let TABLE_MASK = null;
// warm sunlight spots over everything on the table (used after drawing hands/kite)
function tableSunSpots(ctx, mask, a = 0.5) {
  if (!mask) return;
  const t = mkCanvas(W, H), tx = t.getContext('2d');
  tx.fillStyle = '#ffe9bd'; tx.fillRect(0, 0, W, H); tx.globalCompositeOperation = 'destination-out'; tx.drawImage(mask, 0, 0);
  ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = a * 0.7; ctx.drawImage(t, 0, 0); ctx.restore();
}

// ── kite reel (线拐): wooden drum with two side discs, axle handles both sides, a turning knob ──
// drawn in a 3/4 view: axle horizontal on screen. c = centre, s px/cm, rot = drum rotation, line: amount wound (0..1)
function drawReel(ctx, c, s, rot, env, o = {}) {
  const T = env.tint, wood = rgb(mulc(hex('#b5834f'), T)), woodD = rgb(mulc(hex('#7d5532'), T)), woodL = rgb(mulc(hex('#d7a96e'), T)), lc = '#3a2414';
  ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(o.tilt || 0); ctx.scale(s, s);
  const R = 7.5, half = 5.5, ax = o.axle ?? 6.5; // disc radius, half drum width, axle handle length
  // axle handles
  for (const sg of [-1, 1]) {
    const h = [[sg * half, -0.8], [sg * (half + ax), -0.75], [sg * (half + ax + 0.4), 0], [sg * (half + ax), 0.75], [sg * half, 0.8]];
    fillPoly(ctx, h, woodD); ink(ctx, h, { w: 0.14, color: lc, taper: [0.05, 0.05], min: 0.7 });
    fillPoly(ctx, [[sg * half, -0.7], [sg * (half + ax), -0.65], [sg * (half + ax), -0.25], [sg * half, -0.3]], woodL);
  }
  // far disc
  const disc = (x, front) => {
    const e = ellipsePts(x, 0, R * 0.32, R, 30);
    fillPoly(ctx, e, front ? wood : woodD); ink(ctx, e.concat([e[0]]), { w: 0.15, color: lc, taper: [0, 0], min: 1 });
    if (front) { // spokes of the disc turning
      for (let i = 0; i < 4; i++) { const a = rot + i * Math.PI / 2; ink(ctx, [[x, 0], [x + Math.cos(a) * R * 0.3 * 0.85, Math.sin(a) * R * 0.85]], { w: 0.5, color: woodD, taper: [0, 0], min: 1 }); }
      fillPoly(ctx, ellipsePts(x, 0, 0.6, 1.2, 10), woodD);
      const ka = rot + 0.4, k = [x + Math.cos(ka) * R * 0.3 * 0.7, Math.sin(ka) * R * 0.7];
      fillPoly(ctx, ellipsePts(k[0] + 0.9, k[1], 1.1, 0.75, 10), woodL); ink(ctx, ellipsePts(k[0] + 0.9, k[1], 1.1, 0.75, 10).concat([[k[0] + 2, k[1]]]), { w: 0.12, color: lc, taper: [0, 0], min: 1 });
      REEL_KNOB = [c[0] + (k[0] + 1.6) * s, c[1] + k[1] * s];
    }
  };
  disc(-half, false);
  // drum with wound line
  const wl = o.wound ?? 0.8, rr = R * (0.45 + wl * 0.35);
  fillPoly(ctx, [[-half, -rr], [half, -rr], [half, rr], [-half, rr]], rgb(mulc(hex('#efe9da'), T)));
  ctx.save(); ctx.beginPath(); ctx.rect(-half, -rr, half * 2, rr * 2); ctx.clip();
  for (let i = -8; i < 10; i++) { const y = ((i * 1.1 + rot * 2.2) % 20) - 10; ink(ctx, [[-half, y], [half, y + 0.6]], { w: 0.07, color: 'rgba(150,140,120,0.8)' }); }
  const g = ctx.createLinearGradient(0, -rr, 0, rr); g.addColorStop(0, 'rgba(255,255,255,0.3)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(40,40,60,0.3)');
  ctx.fillStyle = g; ctx.fillRect(-half, -rr, half * 2, rr * 2);
  ctx.restore();
  disc(half, true);
  ctx.restore();
  const lineOut = [c[0] + Math.cos(o.tilt || 0) * 0 * s, c[1] - rr * s * Math.cos(o.tilt || 0)];
  return { lineOut, handleL: [c[0] - (half + ax * 0.55) * s * Math.cos(o.tilt || 0), c[1] - (half + ax * 0.55) * s * Math.sin(o.tilt || 0)], handleR: [c[0] + (half + ax * 0.55) * s * Math.cos(o.tilt || 0), c[1] + (half + ax * 0.55) * s * Math.sin(o.tilt || 0)] };
}
let REEL_KNOB = [0, 0];
// small reel for medium / wide shots, in character-local or screen space
function drawReelSmall(ctx, c, s, rot, env, tilt = 0) { return drawReel(ctx, c, s, rot, env, { tilt, axle: 5.5 }); }
