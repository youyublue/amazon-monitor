'use strict';
// ───────────────────────── set 1: the street by the river, grandpa's repair stall ─────────────────────────
// World units: cm. Wall base at y = 0, things nearer the camera sit lower (positive y).
function setWorld(ctx, cam) { ctx.setTransform(cam.s, 0, 0, cam.s, W / 2 - cam.x * cam.s, H / 2 - cam.y * cam.s); }
function worldView(cam, m = 40) { const hw = W / 2 / cam.s, hh = H / 2 / cam.s; return [cam.x - hw - m, cam.y - hh - m, cam.x + hw + m, cam.y + hh + m]; }
function toScr(cam, p) { return [(p[0] - cam.x) * cam.s + W / 2, (p[1] - cam.y) * cam.s + H / 2]; }

const ST = {
  chair: [30, 20], bike: { rear: [-20, -33], front: [-133, -33] }, kite: [58, -187],
  door: [170, 270], doorTop: -200, eave: -216, sign: [292, -190, 84, 34], window: [-215, -218, 135, 120]
};

function paintStreetBack(ctx, cam, o = {}) {
  setWorld(ctx, cam);
  const k = 1 / cam.s;
  // sky
  ctx.fillStyle = '#9cc6e6'; ctx.fillRect(-1500, -1600, 3000, 1100);
  vgrad(ctx, -1500, -1600, 3000, -480, [[0, '#6fa7d8'], [1, '#cfe3ee']]);
  const sp = new Painter(ctx, 7, k);
  for (let i = 0; i < 9; i++) sp.blob(-900 + i * 230 + sp.rnd(0, 80), -720 + sp.rnd(-60, 40), sp.rnd(60, 140), sp.rnd(14, 26), [248, 250, 252], 0.55, 0, 0.3);
  // the lane to the left: hazy, sunlit houses
  const lp = new Painter(ctx, 11, k);
  for (let i = 0; i < 6; i++) {
    const x0 = -1300 + i * 170, h = 260 + lp.rnd(0, 200), w = 150 + lp.rnd(0, 40);
    lp.wash([[x0, -h], [x0 + w, -h], [x0 + w, 0], [x0, 0]], mixc(hex('#e9e2cf'), hex('#cfdbe4'), 0.35), { size: 22, alpha: 0.25, vary: 14, edge: false });
    lp.wash([[x0 - 8, -h], [x0 + w / 2, -h - 60], [x0 + w + 8, -h], [x0 + w + 8, -h + 14], [x0 - 8, -h + 14]], mixc(hex('#5f646d'), hex('#b8c8d6'), 0.45), { size: 14, alpha: 0.3, edge: false });
    for (let j = 0; j < 2; j++) lp.wash([[x0 + 30 + j * 60, -h + 60], [x0 + 60 + j * 60, -h + 60], [x0 + 60 + j * 60, -h + 110], [x0 + 30 + j * 60, -h + 110]], mixc(hex('#3d6656'), hex('#b8c8d6'), 0.4), { size: 8, alpha: 0.2, edge: false });
  }
  // lane ground
  lp.wash([[-1500, -2], [-250, -2], [-250, 400], [-1500, 400]], hex('#d6d0c1'), { size: 30, alpha: 0.25, vary: 12, angle: 0, edge: false });

  // neighbour: red brick house set back on the right
  const nb = new Painter(ctx, 21, k);
  nb.wash([[520, -900], [1500, -900], [1500, 0], [520, 0]], hex('#9e5a46'), { size: 20, alpha: 0.3, vary: 26, edge: false });
  ctx.save(); ctx.beginPath(); ctx.rect(520, -900, 980, 900); ctx.clip();
  bricks(ctx, nb, 520, -900, 980, 900, k, 0.55);
  ctx.restore();
  nb.wash([[600, -560], [730, -560], [730, -420], [600, -420]], hex('#3b4b4e'), { size: 10, alpha: 0.25, edge: false });
  // a pole of drying clothes from the neighbour's window
  ctx.strokeStyle = '#8b7a55'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(610, -470); ctx.lineTo(980, -505); ctx.stroke();
  for (const [x, w, h, c] of [[690, 36, 52, '#d9e3ea'], [760, 28, 40, '#e2b9a4'], [820, 42, 60, '#f3efe6'], [890, 30, 34, '#9fb6cf']]) {
    const y = -474 - (x - 610) * 0.095;
    nb.wash([[x, y], [x + w, y - 2], [x + w + 2, y + h], [x - 1, y + h + 3]], hex(c), { size: 8, alpha: 0.3, edge: false });
  }

  // grandpa's house wall
  const wp = new Painter(ctx, 31, k);
  const wall = [[-262, -700], [522, -700], [522, 0], [-262, 0]];
  wp.wash(wall, hex('#ebe5d6'), { size: 34, alpha: 0.22, vary: 16, angle: Math.PI / 2, angVar: 0.4, edge: false });
  // stains, damp marks and grime runs
  for (let i = 0; i < 26; i++) wp.blob(wp.rnd(-250, 510), wp.rnd(-680, -40), wp.rnd(20, 70), wp.rnd(10, 40), mixc(hex('#cfc6b0'), hex('#b8b7a6'), wp.r()), 0.18, 0, 0.5);
  for (let i = 0; i < 40; i++) { const x = wp.rnd(-250, 510), y = wp.rnd(-690, -320); wp.stroke(x, y, x + wp.rnd(-4, 4), y + wp.rnd(60, 200), wp.rnd(3, 9), hex('#a9a593'), 0.12); }
  // mid-floor beam & cement skirting
  wp.wash([[-262, -318], [522, -318], [522, -300], [-262, -300]], hex('#d4cdbb'), { size: 10, alpha: 0.3, edge: false });
  wp.wash([[-262, -80], [522, -80], [522, 0], [-262, 0]], hex('#b6b2a5'), { size: 14, alpha: 0.35, vary: 22, angle: 0, edge: false });
  for (let i = 0; i < 40; i++) wp.blob(wp.rnd(-260, 520), wp.rnd(-30, -2), wp.rnd(4, 14), wp.rnd(2, 6), hex('#8f8a7e'), 0.25);
  // exposed brick where plaster fell
  exposedBricks(ctx, wp, 330, -160, 120, 90, k, 41);
  exposedBricks(ctx, wp, -200, -520, 110, 70, k, 43);
  exposedBricks(ctx, wp, 410, -640, 90, 60, k, 47);
  // upper windows (green wooden frames)
  greenWindow(ctx, -150, -575, 125, 150, k, 51, false);
  greenWindow(ctx, 240, -575, 125, 150, k, 53, true);
  // ground floor window
  const Wd = ST.window; greenWindow(ctx, Wd[0], Wd[1], Wd[2], Wd[3], k, 55, false);
  // old electric wire with porcelain knobs along the wall
  ctx.strokeStyle = '#2a2826'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-262, -292); ctx.quadraticCurveTo(100, -284, 522, -294); ctx.stroke();
  for (let x = -200; x < 520; x += 140) { fillPoly(ctx, ellipsePts(x, -290 + Math.sin(x) * 2, 2.6, 2.6, 8), '#f1ede4'); }
  ctx.beginPath(); ctx.moveTo(150, -289); ctx.lineTo(150, -232); ctx.stroke();
  // door
  doorway(ctx, k);
  // lean-to tile eave over the stall
  tileEave(ctx, -70, 440, ST.eave, k);
  // sign board: 补胎·修车
  signBoard(ctx, ST.sign, k);
  // a small blue house-number plate
  fillPoly(ctx, [[282, -246], [306, -246], [306, -232], [282, -232]], '#33589a');
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 0.8; ctx.strokeRect(284, -244, 20, 10);
  // nail for the kite
  fillPoly(ctx, ellipsePts(ST.kite[0], ST.kite[1], 1.1, 1.1, 8), '#3a3430');
  // inner tube hanging on a nail
  ink(ctx, ellipsePts(-32, -150, 17, 30, 30).concat([[-15, -150]]), { w: 3.2, color: '#2c2b2d', taper: [0, 0], min: 1, press: 0.05 });
  fillPoly(ctx, ellipsePts(-32, -178, 1.2, 1.2, 8), '#3a3430');

  // pavement
  const gp = new Painter(ctx, 61, k);
  gp.wash([[-1500, 0], [1500, 0], [1500, 420], [-1500, 420]], hex('#bdb8ab'), { size: 26, alpha: 0.22, vary: 18, angle: 0, angVar: 0.2, edge: false, max: 2600 });
  gp.wash([[-262, 0], [522, 0], [522, 14], [-262, 14]], hex('#8c897f'), { size: 8, alpha: 0.3, edge: false });   // gutter
  for (const [x, y, w, h, c] of [[-120, 60, 150, 70, '#a9a598'], [180, 30, 110, 46, '#c8c3b4'], [-420, 120, 180, 90, '#b0ab9e'], [330, 90, 140, 80, '#a5a194']]) {
    gp.wash(gp.rough([[x, y], [x + w, y + 3], [x + w - 4, y + h], [x + 2, y + h - 2]], 2), hex(c), { size: 10, alpha: 0.25, vary: 14, edge: true, edgeDark: 22, edgeAlpha: 0.4 });
  }
  ctx.strokeStyle = 'rgba(70,64,58,0.55)'; ctx.lineWidth = 0.9;
  for (let i = 0; i < 12; i++) { let x = gp.rnd(-700, 700), y = gp.rnd(20, 300); ctx.beginPath(); ctx.moveTo(x, y); for (let j = 0; j < 6; j++) { x += gp.rnd(-14, 18); y += gp.rnd(-6, 8); ctx.lineTo(x, y); } ctx.stroke(); }
  for (let i = 0; i < 30; i++) { const x = gp.rnd(-700, 500), y = gp.rnd(10, 300); gp.blob(x, y, gp.rnd(3, 6), gp.rnd(1.5, 3), gp.pick([hex('#9a8a4a'), hex('#7d7a3e'), hex('#b49a5a')]), 0.8, gp.rnd(0, 3)); }
  // soil square around the tree
  gp.wash(gp.rough([[-400, 10], [-220, 10], [-226, 70], [-396, 72]], 3), hex('#7d6a52'), { size: 8, alpha: 0.3, edge: true });

  // tree trunk (London plane: camouflage bark)
  planeTrunk(ctx, -335, -640, 44, k);
  // bed sheet on a line from the trunk to a bamboo pole (drawn live when it moves; static here)
  if (!o.liveSheet) bedSheet(ctx, k, 0);
  // bundled old newspapers
  paperBundle(ctx, 455, 6, k);
}

function bricks(ctx, P, x0, y0, w, h, k, a) {
  ctx.strokeStyle = 'rgba(225,205,185,0.55)'; ctx.lineWidth = 1.1;
  for (let y = y0; y < y0 + h; y += 6.5) {
    const off = ((y - y0) / 6.5) % 2 ? 12 : 0;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + w, y); ctx.stroke();
    for (let x = x0 - off; x < x0 + w; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 6.5); ctx.stroke();
      if (P.r() < 0.35) { ctx.globalAlpha = a * 0.5; ctx.fillStyle = rgb(jit(hex('#8f4b38'), P.r, 50)); ctx.fillRect(x + 1, y + 1, 22, 4.5); ctx.globalAlpha = 1; }
    }
  }
}
function exposedBricks(ctx, P0, x, y, w, h, k, seed) {
  const P = new Painter(ctx, seed, k);
  const pts = P.rough([[x, y + h * 0.2], [x + w * 0.3, y], [x + w * 0.8, y + h * 0.1], [x + w, y + h * 0.5], [x + w * 0.7, y + h], [x + w * 0.2, y + h * 0.85]], 7);
  ctx.save(); ctx.beginPath(); tracePoly(ctx, pts); ctx.fillStyle = '#a55c45'; ctx.fill(); ctx.clip();
  for (let yy = y; yy < y + h; yy += 6.5) {
    const off = Math.round((yy - y) / 6.5) % 2 ? 12 : 0;
    for (let xx = x - off; xx < x + w; xx += 24) {
      ctx.fillStyle = rgb(jit(hex('#a95f45'), P.r, 40)); ctx.fillRect(xx + 0.6, yy + 0.6, 22.8, 5.3);
    }
  }
  ctx.restore();
  // broken plaster edge: lighter lip with a shadow inside
  ink(ctx, pts.concat([pts[0]]), { w: 2.2, color: 'rgba(120,96,80,0.6)', taper: [0, 0], min: 1 });
  ink(ctx, shiftPts(pts, -1.4, -1.2).concat([shiftPts(pts, -1.4, -1.2)[0]]), { w: 1.4, color: 'rgba(250,246,236,0.8)', taper: [0, 0], min: 1 });
}
function greenWindow(ctx, x, y, w, h, k, seed, open) {
  const P = new Painter(ctx, seed, k);
  // recess shadow and sill
  fillPoly(ctx, [[x - 6, y - 6], [x + w + 6, y - 6], [x + w + 6, y + h + 2], [x - 6, y + h + 2]], 'rgba(150,140,120,0.35)');
  P.wash([[x - 10, y + h], [x + w + 10, y + h], [x + w + 12, y + h + 9], [x - 12, y + h + 9]], hex('#c9c3b3'), { size: 6, alpha: 0.3 });
  // glass
  const glass = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  ctx.save(); ctx.beginPath(); tracePoly(ctx, glass); ctx.clip();
  vgrad(ctx, x, y, w, y + h, [[0, '#53646b'], [0.5, '#34444b'], [1, '#2b383e']]);
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#d7e6ee'; ctx.beginPath(); ctx.moveTo(x + w * 0.1, y); ctx.lineTo(x + w * 0.5, y); ctx.lineTo(x + w * 0.2, y + h); ctx.lineTo(x - w * 0.2, y + h); ctx.fill(); ctx.globalAlpha = 1;
  // curtain inside
  P.wash([[x + w * 0.55, y + 4], [x + w, y + 4], [x + w, y + h], [x + w * 0.7, y + h]], hex('#c9d7c3'), { size: 6, alpha: 0.2, edge: false });
  ctx.restore();
  // frames
  const fc = hex('#3f7a5c'), fl = hex('#6aa184');
  const bar = (x0, y0, x1, y1, t) => { const pts = [[x0, y0], [x1, y1]]; const d = norm2(sub2(pts[1], pts[0])), n = perp(d); const poly = [add2(pts[0], mul2(n, t)), add2(pts[1], mul2(n, t)), add2(pts[1], mul2(n, -t)), add2(pts[0], mul2(n, -t))]; P.wash(poly, fc, { size: 4, alpha: 0.3, vary: 26 }); ink(ctx, [poly[0], poly[1]], { w: 0.6, color: rgb(fl), taper: [0, 0], min: 1 }); };
  bar(x, y, x + w, y, 3.5); bar(x, y + h, x + w, y + h, 3.5); bar(x, y, x, y + h, 3.5); bar(x + w, y, x + w, y + h, 3.5);
  bar(x + w / 2, y, x + w / 2, y + h, 2.4); bar(x, y + h * 0.33, x + w, y + h * 0.33, 1.6);
  for (let i = 1; i < 4; i++) bar(x + w * i / 4, y + h * 0.33, x + w * i / 4, y + h, 0.9);
  // chipped paint showing pale wood
  for (let i = 0; i < 8; i++) P.blob(P.rnd(x, x + w), P.pick([y, y + h, y + h * 0.33]), P.rnd(1, 3), P.rnd(0.6, 1.4), hex('#d1c09a'), 0.8);
  if (open) { // one leaf opened outward
    const lx = x + w + 4;
    P.wash([[lx, y - 2], [lx + w * 0.32, y + 6], [lx + w * 0.32, y + h - 2], [lx, y + h + 2]], hex('#45806a'), { size: 5, alpha: 0.3 });
    fillPoly(ctx, [[lx + 4, y + 10], [lx + w * 0.28, y + 16], [lx + w * 0.28, y + h - 10], [lx + 4, y + h - 6]], 'rgba(60,80,90,0.85)');
  }
}
function doorway(ctx, k) {
  const [x0, x1] = ST.door, yt = ST.doorTop, P = new Painter(ctx, 71, k);
  // dark interior with a hint of the room
  ctx.save(); ctx.beginPath(); ctx.rect(x0, yt, x1 - x0, -yt); ctx.clip();
  vgrad(ctx, x0, yt, x1 - x0, 0, [[0, '#2a2725'], [1, '#3d3833']]);
  P.wash([[x0 + 10, -90], [x1 - 6, -96], [x1 - 6, -40], [x0 + 10, -40]], hex('#4a3f36'), { size: 6, alpha: 0.2, edge: false });   // a table inside
  fillPoly(ctx, ellipsePts(x0 + 60, -100, 6, 3, 10), 'rgba(220,210,190,0.35)');
  ctx.restore();
  // frame
  P.wash([[x0 - 9, yt - 9], [x1 + 9, yt - 9], [x1 + 9, 0], [x1, 0], [x1, yt], [x0, yt], [x0, 0], [x0 - 9, 0]], hex('#6b4c37'), { size: 12, alpha: 0.3, vary: 20, max: 400 });
  // folded door leaf (green, worn) inside the right jamb
  P.wash([[x1 - 22, yt + 4], [x1 - 2, yt + 2], [x1 - 2, -2], [x1 - 22, -4]], hex('#4f7d63'), { size: 5, alpha: 0.3 });
  // threshold stone
  P.wash([[x0 - 14, -6], [x1 + 14, -6], [x1 + 18, 6], [x0 - 18, 6]], hex('#9a968b'), { size: 6, alpha: 0.3 });
}
function tileEave(ctx, x0, x1, y, k) {
  const P = new Painter(ctx, 81, k);
  // soft cast shadow on the wall
  ctx.save(); const g = ctx.createLinearGradient(0, y, 0, y + 60); g.addColorStop(0, 'rgba(40,50,70,0.32)'); g.addColorStop(1, 'rgba(40,50,70,0)');
  ctx.fillStyle = g; ctx.fillRect(x0, y, x1 - x0, 60); ctx.restore();
  // rafters & tiles
  P.wash([[x0 - 8, y - 6], [x1 + 8, y - 6], [x1 + 8, y + 3], [x0 - 8, y + 3]], hex('#4a3a2e'), { size: 4, alpha: 0.3 });
  for (let x = x0; x < x1; x += 13) fillPoly(ctx, [[x, y + 1], [x + 3, y + 1], [x + 3, y + 7], [x, y + 7]], '#3b2e25');
  const tiles = [[x0 - 14, y - 26], [x1 + 14, y - 26], [x1 + 14, y - 4], [x0 - 14, y - 4]];
  P.wash(tiles, hex('#6f747b'), { size: 6, alpha: 0.35, vary: 26, angle: Math.PI / 2 });
  for (let x = x0 - 12; x < x1 + 12; x += 11) {
    ink(ctx, [[x, y - 26], [x + 1, y - 14], [x, y - 5]], { w: 1.1, color: 'rgba(55,58,64,0.7)', taper: [0.2, 0.2] });
    fillPoly(ctx, ellipsePts(x + 5.5, y - 4, 5.2, 3.2, 10, 0, 0, Math.PI), 'rgba(80,84,90,1)');
  }
  ink(ctx, [[x0 - 14, y - 3], [x1 + 14, y - 3]], { w: 1.6, color: '#2d2f33', taper: [0.02, 0.02], min: 0.8 });
  // weeds on the tiles
  for (let i = 0; i < 5; i++) { const x = P.rnd(x0, x1); for (let j = 0; j < 4; j++) ink(ctx, [[x + j * 1.5, y - 26], [x + j * 2 - 2, y - 36 - P.rnd(0, 8)]], { w: 1.2, color: '#6d8a4a', taper: [0, 0.8] }); }
}
function glyphPath(ch, weight = 'regular') { const g = GLYPHS[weight + ch]; return g ? new Path2D(g.d) : null; }
function drawText(ctx, text, x, y, size, color, o = {}) {
  // glyph outlines are 1000 upm, y up; baseline at y
  const sc = size / 1000, spacing = o.spacing ?? 0;
  let cx = x;
  for (const ch of text) {
    const g = GLYPHS[(o.weight || 'regular') + ch];
    if (!g) { cx += size * 0.5; continue; }
    ctx.save(); ctx.translate(cx, y); ctx.scale(sc, -sc);
    if (o.jitter) ctx.rotate((hashi(ch.charCodeAt(0)) - .5) * o.jitter);
    ctx.fillStyle = color; ctx.fill(new Path2D(g.d)); ctx.restore();
    cx += (ch === '·' ? g.adv * 0.6 : g.adv) * sc + spacing;
  }
  return cx - x;
}
function textWidth(text, size, o = {}) { let w = 0; for (const ch of text) { const g = GLYPHS[(o.weight || 'regular') + ch]; w += g ? (ch === '·' ? g.adv * 0.6 : g.adv) * size / 1000 + (o.spacing ?? 0) : size * 0.5; } return w; }
function signBoard(ctx, s, k) {
  const [x, y, w, h] = s, P = new Painter(ctx, 91, k);
  fillPoly(ctx, shiftPts([[x, y], [x + w, y + 1], [x + w, y + h], [x, y + h - 1]], 2.2, 2.6), 'rgba(40,40,50,0.25)');
  P.wash(P.rough([[x, y], [x + w, y + 1], [x + w, y + h], [x, y + h - 1]], 0.8), hex('#b9976a'), { size: 4, alpha: 0.3, vary: 20, angle: 0, angVar: 0.08 });
  for (let i = 0; i < 6; i++) ink(ctx, [[x + 2, y + 4 + i * 5.3 + P.rnd(-1, 1)], [x + w - 2, y + 4 + i * 5.3 + P.rnd(-1, 1)]], { w: 0.35, color: 'rgba(110,80,50,0.5)', taper: [0.1, 0.3] });
  const tw = textWidth('补胎·修车', 21);
  ctx.globalAlpha = 0.82;
  drawText(ctx, '补胎·修车', x + (w - tw) / 2, y + h * 0.78, 21, '#5a1f17', { jitter: 0.08 });
  ctx.globalAlpha = 1;
  // faded: rub some paint off
  for (let i = 0; i < 40; i++) P.blob(P.rnd(x + 4, x + w - 4), P.rnd(y + 4, y + h - 4), P.rnd(0.6, 1.8), P.rnd(0.3, 1), hex('#c7a77a'), 0.55);
  fillPoly(ctx, ellipsePts(x + w / 2, y - 8, 1, 1, 6), '#3a3430');
  ctx.strokeStyle = 'rgba(60,50,40,.8)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(x + 6, y); ctx.lineTo(x + w / 2, y - 8); ctx.lineTo(x + w - 6, y); ctx.stroke();
}
function planeTrunk(ctx, x, top, w, k) {
  const P = new Painter(ctx, 101, k);
  const pts = [[x - w / 2 - 6, 8], [x - w / 2, -150], [x - w / 2 + 3, -400], [x - w / 2 - 10, top + 40], [x - w / 2 - 70, top - 120], [x - w / 2 - 46, top - 130], [x - 6, top + 10], [x + 8, top - 160], [x + 30, top - 150], [x + w / 2 + 2, top + 30], [x + w / 2 + 70, top - 90], [x + w / 2 + 84, top - 70], [x + w / 2 + 4, top + 90], [x + w / 2, -300], [x + w / 2 + 6, 8]];
  const sh = catmull(pts, true, 4);
  P.wash(sh, hex('#a39d84'), { size: 10, alpha: 0.35, vary: 20, angle: Math.PI / 2, angVar: 0.3 });
  ctx.save(); ctx.beginPath(); tracePoly(ctx, sh); ctx.clip();
  for (let i = 0; i < 70; i++) P.blob(P.rnd(x - 60, x + 80), P.rnd(top - 160, 0), P.rnd(6, 16), P.rnd(4, 10), P.pick([hex('#d8d3bd'), hex('#7d8064'), hex('#bdb593'), hex('#8e8f72')]), 0.75, P.rnd(0, 3), 0.5);
  // shading on the right side
  const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0); g.addColorStop(0, 'rgba(255,250,230,0.15)'); g.addColorStop(0.6, 'rgba(40,50,60,0)'); g.addColorStop(1, 'rgba(30,40,55,0.4)');
  ctx.fillStyle = g; ctx.fillRect(x - 200, top - 200, 400, 900);
  ctx.restore();
  inkClosed(ctx, sh, { w: 1.5 * k * 1.4, color: 'rgba(60,58,48,0.7)', parts: 3, seed: 5 });
}
function bedSheet(ctx, k, wind) {
  // rope from trunk (x=-357) to a bamboo pole at x=-640
  const P = new Painter(ctx, 111, k);
  P.wash([[-648, -260], [-640, -262], [-636, 6], [-646, 6]], hex('#b8a46c'), { size: 3, alpha: 0.3 });
  for (let y = -240; y < 0; y += 34) ink(ctx, [[-648, y], [-636, y - 1]], { w: 0.8, color: 'rgba(120,100,60,.8)', taper: [0, 0], min: 1 });
  const rope = quadPts([-640, -235], [-500, -222], [-357, -238], 16);
  ink(ctx, rope, { w: 0.9, color: '#6a6255', taper: [0, 0], min: 1, press: 0 });
  // sheet: top follows the rope; body billows with the wind
  const t = F.t, top = rope.filter((p, i) => i >= 2 && i <= 13);
  const bottom = top.slice().reverse().map((p, i, a) => {
    const u = i / (a.length - 1);
    const bil = wind * (18 + 6 * Math.sin(t * 3.1 + u * 4)) * Math.sin(u * Math.PI);
    return [p[0] + wind * 22 + wind * 6 * Math.sin(t * 4 + u * 5), p[1] + 150 - wind * 22 - bil * 0.3 + 3 * Math.sin(u * 9 + t * 2 * wind)];
  });
  const sheet = top.concat(bottom);
  P.wash(sheet, hex('#f4f2ec'), { size: 10, alpha: 0.18, vary: 8, edge: false });
  ctx.save(); ctx.beginPath(); tracePoly(ctx, sheet); ctx.clip();
  for (let i = 0; i < 8; i++) { const x = -610 + i * 32 + wind * 10; ink(ctx, [[x, -240], [x + 2 + wind * 12, -160], [x + wind * 18, -80]], { w: 2.4, color: 'rgba(150,175,205,0.55)', taper: [0, 0], min: 1 }); }
  // folds and the cool shade side
  for (let i = 0; i < 5; i++) { const x = -600 + i * 55 + wind * 14; ctx.fillStyle = 'rgba(120,140,170,0.16)'; ctx.beginPath(); ctx.ellipse(x, -150, 9 + wind * 6, 80, 0.05 + wind * 0.2, 0, TAU); ctx.fill(); }
  ctx.restore();
  ink(ctx, sheet.concat([sheet[0]]), { w: 1.1, color: 'rgba(110,115,125,0.75)', taper: [0.02, 0.02], min: 0.7 });
}
function paperBundle(ctx, x, y, k) {
  const P = new Painter(ctx, 121, k);
  for (let i = 0; i < 4; i++) {
    const yy = y - i * 9;
    P.wash([[x - 30 + i, yy - 9], [x + 30 - i * 0.5, yy - 10], [x + 32, yy], [x - 32, yy]], mixc(hex('#d8d0bd'), hex('#c6bba3'), i * 0.2), { size: 3, alpha: 0.3, vary: 16 });
    for (let j = 0; j < 4; j++) ink(ctx, [[x - 29, yy - 2 - j * 2], [x + 30, yy - 2 - j * 2.1]], { w: 0.3, color: 'rgba(90,90,90,.4)', taper: [0, 0] });
  }
  ink(ctx, [[x - 6, y + 1], [x - 5, y - 38], [x + 4, y - 38], [x + 5, y + 1]], { w: 0.7, color: '#8a6d42', taper: [0, 0], min: 1 });
  ink(ctx, [[x - 33, y - 18], [x + 33, y - 19]], { w: 0.7, color: '#8a6d42', taper: [0, 0], min: 1 });
}

// stall props (cel-like line art over flat colour so they sit with the characters)
function propLine(k, base = 1.3) { return base * k * 1.6; }
function bambooChair(ctx, x, y, k, sideFacing = -1) {
  const P = new Painter(ctx, 131, k), lw = propLine(k);
  const c = hex('#c9a865'), cd = hex('#9a7a43');
  const seat = [[x - 26, y - 42], [x + 24, y - 42], [x + 26, y - 37], [x - 28, y - 37]];
  const legs = [[x - 24, y - 37, x - 26, y], [x + 22, y - 37, x + 24, y], [x - 16, y - 37, x - 17, y - 6], [x + 14, y - 37, x + 15, y - 6]];
  for (const [a, b, c2, d] of legs) { P.wash([[a - 1.6, b], [a + 1.6, b], [c2 + 1.6, d], [c2 - 1.6, d]], cd, { size: 2, alpha: 0.3 }); ink(ctx, [[a - 1.6, b], [c2 - 1.6, d]], { w: lw * 0.7, color: '#5a4527' }); }
  ink(ctx, [[x - 25, y - 14], [x + 23, y - 14]], { w: 2.2, color: rgb(cd), taper: [0, 0], min: 1 });
  P.wash(seat, c, { size: 3, alpha: 0.3, angle: 0, angVar: 0.05 });
  for (let i = 0; i < 9; i++) ink(ctx, [[x - 26 + i * 6, y - 42], [x - 27 + i * 6, y - 37]], { w: 0.5, color: 'rgba(110,80,40,.7)', taper: [0, 0] });
  ink(ctx, seat.concat([seat[0]]), { w: lw * 0.8, color: '#5a4527', taper: [0.05, 0.05], min: 0.7 });
  // back rest (on the side away from the bike)
  const bx = x + 24 * -sideFacing;
  P.wash([[bx - 2, y - 42], [bx + 2, y - 42], [bx + 4 * -sideFacing + 2, y - 92], [bx + 4 * -sideFacing - 2, y - 92]], cd, { size: 2, alpha: 0.3 });
  for (let i = 0; i < 3; i++) ink(ctx, [[bx, y - 55 - i * 12], [bx - 12 * -sideFacing, y - 56 - i * 12]], { w: 1.6, color: rgb(c), taper: [0, 0], min: 1 });
}
function toolbox(ctx, x, y, k) {
  const P = new Painter(ctx, 141, k), lw = propLine(k);
  const body = [[x - 26, y - 20], [x + 26, y - 20], [x + 25, y], [x - 25, y]];
  P.wash(body, hex('#6d8a80'), { size: 3, alpha: 0.35, vary: 22 });
  for (let i = 0; i < 6; i++) P.blob(P.rnd(x - 24, x + 24), P.rnd(y - 18, y - 2), P.rnd(1, 3), P.rnd(0.6, 1.6), hex('#8b6a4c'), 0.6);
  ink(ctx, body.concat([body[0]]), { w: lw, color: '#2f3a36', taper: [0.05, 0.05], min: 0.7 });
  // open lid leaning back
  const lid = [[x - 26, y - 20], [x + 26, y - 20], [x + 28, y - 34], [x - 24, y - 35]];
  P.wash(lid, hex('#7f9c91'), { size: 3, alpha: 0.3 }); ink(ctx, lid.concat([lid[0]]), { w: lw * 0.8, color: '#2f3a36', taper: [0.05, 0.05], min: 0.7 });
  // tools sticking out: spanner, screwdriver, pliers
  ink(ctx, [[x - 14, y - 19], [x - 20, y - 36]], { w: 2.6, color: '#9aa1a6', taper: [0, 0], min: 1 });
  ink(ctx, [[x + 2, y - 19], [x + 6, y - 31]], { w: 2.2, color: '#c43a2a', taper: [0, 0], min: 1 });
  ink(ctx, [[x + 6, y - 31], [x + 8, y - 38]], { w: 0.9, color: '#b8bec2', taper: [0, 0.5] });
  ink(ctx, [[x + 14, y - 19], [x + 18, y - 30], [x + 15, y - 34]], { w: 1.8, color: '#3d5f8c', taper: [0, 0], min: 1 });
}
function stoolWithThings(ctx, x, y, k, o = {}) {
  const P = new Painter(ctx, 151, k), lw = propLine(k);
  const top = [[x - 20, y - 40], [x + 20, y - 40], [x + 21, y - 35], [x - 21, y - 35]];
  for (const lx of [-17, 15]) { P.wash([[x + lx, y - 35], [x + lx + 3, y - 35], [x + lx + 3.5, y], [x + lx + 0.5, y]], hex('#7a5638'), { size: 2, alpha: 0.3 }); }
  P.wash(top, hex('#9c7148'), { size: 3, alpha: 0.3, angle: 0 }); ink(ctx, top.concat([top[0]]), { w: lw * 0.8, color: '#4a3020', taper: [0.05, 0.05], min: 0.7 });
  // radio
  const rx = x - 4, ry = y - 40;
  const rb = [[rx - 13, ry - 18], [rx + 7, ry - 18], [rx + 7, ry], [rx - 13, ry]];
  P.wash(rb, hex('#5b3d2b'), { size: 2, alpha: 0.3 });
  fillPoly(ctx, [[rx - 11, ry - 15], [rx - 1, ry - 15], [rx - 1, ry - 3], [rx - 11, ry - 3]], '#b8b2a2');
  ctx.strokeStyle = 'rgba(80,70,60,.6)'; ctx.lineWidth = 0.35; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(rx - 11, ry - 13 + i * 2); ctx.lineTo(rx - 1, ry - 13 + i * 2); ctx.stroke(); }
  fillPoly(ctx, ellipsePts(rx + 3.5, ry - 10, 1.8, 1.8, 8), '#d9c9a0');
  ink(ctx, rb.concat([rb[0]]), { w: lw * 0.7, color: '#2b1c13', taper: [0.05, 0.05], min: 0.7 });
  ink(ctx, [[rx + 5, ry - 18], [rx + 16, ry - 48]], { w: 0.5, color: '#c9cdd0', taper: [0, 0.3] });
  // two jars of screws
  for (const [jx, h] of [[x + 9, 12], [x + 16, 9]]) {
    const jar = [[jx - 3, y - 40 - h], [jx + 3, y - 40 - h], [jx + 3.4, y - 40], [jx - 3.4, y - 40]];
    fillPoly(ctx, jar, 'rgba(190,210,205,0.55)');
    for (let i = 0; i < 9; i++) fillPoly(ctx, ellipsePts(jx + P.rnd(-2.5, 2.5), y - 41 - P.rnd(0, h * 0.6), 0.8, 0.5, 6), P.pick(['#8c8f93', '#b0a27a', '#6e6f72']));
    ink(ctx, jar.concat([jar[0]]), { w: lw * 0.5, color: 'rgba(60,80,80,.8)', taper: [0.05, 0.05], min: 0.7 });
    fillPoly(ctx, [[jx - 3.3, y - 40 - h - 2], [jx + 3.3, y - 40 - h - 2], [jx + 3.3, y - 40 - h], [jx - 3.3, y - 40 - h]], '#c94a2c');
  }
  // enamel mug with a chip
  if (o.mug !== false) {
    const mx = x - 17, my = y - 40;
    const mug = [[mx - 4.5, my - 10], [mx + 4.5, my - 10], [mx + 4.2, my], [mx - 4.2, my]];
    fillPoly(ctx, mug, '#f2efe6'); fillPoly(ctx, [[mx - 4.5, my - 10], [mx + 4.5, my - 10], [mx + 4.5, my - 9], [mx - 4.5, my - 9]], '#2f5a9a');
    fillPoly(ctx, ellipsePts(mx + 1, my - 5, 1.8, 2.1, 10), '#d0453a');
    fillPoly(ctx, ellipsePts(mx - 3.4, my - 7.5, 0.9, 0.7, 7), '#1c1c22'); // chipped enamel
    ink(ctx, mug.concat([mug[0]]), { w: lw * 0.55, color: '#4a4a52', taper: [0.05, 0.05], min: 0.7 });
    ink(ctx, ellipsePts(mx - 6, my - 5, 2.2, 3, 10, 0, Math.PI * 0.5, Math.PI * 1.5), { w: 0.9, color: '#e6e1d6', taper: [0, 0], min: 1 });
  }
}
function pump(ctx, x, y, k) {
  const lw = propLine(k);
  const body = [[x - 2.6, y - 62], [x + 2.6, y - 62], [x + 2.8, y], [x - 2.8, y]];
  fillPoly(ctx, body, '#3e6f9a'); ink(ctx, body.concat([body[0]]), { w: lw * 0.6, color: '#1f2d3d', taper: [0.05, 0.05], min: 0.7 });
  ink(ctx, [[x, y - 62], [x, y - 70]], { w: 1.2, color: '#b8bcc0', taper: [0, 0], min: 1 });
  ink(ctx, [[x - 9, y - 71], [x + 9, y - 71]], { w: 2.6, color: '#2b2b2b', taper: [0, 0], min: 1 });
  fillPoly(ctx, [[x - 9, y], [x + 9, y], [x + 9, y - 2], [x - 9, y - 2]], '#2e3236');
  ink(ctx, quadPts([x + 2, y - 4], [x + 20, y - 2], [x + 16, y - 26], 10), { w: 1.4, color: '#2a2a2c', taper: [0, 0], min: 1 });
}
function enamelBasin(ctx, x, y, k) {
  const lw = propLine(k);
  fillPoly(ctx, ellipsePts(x, y, 26, 8, 24), '#e8e6df');
  fillPoly(ctx, ellipsePts(x, y + 1, 22, 6, 24), '#7f9fa8');
  ctx.globalAlpha = 0.6; fillPoly(ctx, ellipsePts(x - 6, y - 0.5, 8, 1.5, 12), '#d9ecef'); ctx.globalAlpha = 1;
  ink(ctx, ellipsePts(x, y, 26, 8, 24).concat([[x + 26, y]]), { w: lw * 0.6, color: '#3b5a8a', taper: [0, 0], min: 0.8 });
  const side = [[x - 26, y], [x - 21, y + 10], [x + 21, y + 10], [x + 26, y]];
  fillPoly(ctx, side, '#dcd9d0'); ink(ctx, side, { w: lw * 0.6, color: '#555', taper: [0.1, 0.1], min: 0.7 });
  fillPoly(ctx, ellipsePts(x + 8, y + 6, 1.4, 1, 8), '#1c1c22');
}

// ── the upside-down 28-inch bicycle ──
// bicycle frame in normal orientation (rear hub at 0,0; y up) then flipped onto saddle & bars.
const BIKE = {
  F: [113, 0], BB: [43, -6], S: [29, 52], H1: [99, 56], H2: [103, 41], saddle: [[16, 66], [40, 67]], stem: [97, 70], bars: [[86, 72], [106, 74]],
  rackY: 38
};
function bikeMap(base, p, dir = -1) { return [base[0] + dir * p[0], base[1] + p[1]]; }
function drawBike(ctx, base, k, o = {}) {
  // base = screen/world position of the rear hub; dir = -1 means the front wheel is to the left
  const M = p => bikeMap(base, p, -1), lw = (o.lw ?? propLine(k)), rot = o.spin ?? 0, rot2_ = o.spinF ?? 0;
  const frameC = o.frameC || '#1d1c20', chrome = o.chrome || '#b9bec3';
  // wheels
  for (const [hub, ang] of [[M([0, 0]), rot], [M(BIKE.F), rot2_]]) wheel(ctx, hub, ang, lw, o);
  // mudguards
  for (const hub of [M([0, 0]), M(BIKE.F)]) ink(ctx, ellipsePts(hub[0], hub[1], 38, 38, 30, 0, Math.PI * 0.05, Math.PI * 0.95), { w: 2.4, color: frameC, taper: [0.05, 0.05], min: 0.8 });
  // rack over the rear wheel (now under it)
  ink(ctx, [M([-14, BIKE.rackY]), M([22, BIKE.rackY])], { w: 1.6, color: frameC, taper: [0, 0], min: 1 });
  ink(ctx, [M([-12, BIKE.rackY]), M([0, 0])], { w: 1.1, color: frameC, taper: [0, 0], min: 1 });
  // frame tubes
  const tubes = [[[0, 0], BIKE.BB], [[0, 0], BIKE.S], [BIKE.BB, BIKE.S], [BIKE.BB, BIKE.H2], [BIKE.S, BIKE.H1], [BIKE.H1, BIKE.H2], [BIKE.H2, BIKE.F]];
  for (const [a, b] of tubes) ink(ctx, [M(a), M(b)], { w: 3.0, color: frameC, taper: [0, 0], min: 1, press: 0.05 });
  for (const [a, b] of tubes.slice(1, 5)) ink(ctx, [M(a), M(b)].map(p => [p[0] - 0.5, p[1] - 0.8]), { w: 0.5, color: 'rgba(230,230,240,0.5)', taper: [0.3, 0.3] });
  // seat post & saddle (touching the ground)
  ink(ctx, [M(BIKE.S), M([24, 62])], { w: 2.0, color: chrome, taper: [0, 0], min: 1 });
  const sd = [M([12, 64]), M([42, 65]), M([40, 70]), M([16, 71])];
  fillPoly(ctx, catmull(sd, true, 3), '#5b3a26'); ink(ctx, catmull(sd, true, 3), { w: lw * 0.7, color: '#2a1a10', taper: [0.1, 0.1], min: 0.7 });
  // stem & handlebar (touching the ground)
  ink(ctx, [M(BIKE.H1), M(BIKE.stem)], { w: 2.0, color: chrome, taper: [0, 0], min: 1 });
  ink(ctx, quadPts(M([80, 70]), M([97, 75]), M([110, 71]), 8), { w: 2.0, color: chrome, taper: [0, 0], min: 1 });
  for (const g of [[80, 70], [110, 71]]) fillPoly(ctx, ellipsePts(M(g)[0], M(g)[1], 3.2, 1.8, 10), '#2a2a2a');
  // bell
  fillPoly(ctx, ellipsePts(M([102, 74])[0], M([102, 74])[1], 2.6, 1.6, 10), chrome);
  // chainring, crank, pedal, chain
  const bb = M(BIKE.BB);
  ink(ctx, ellipsePts(bb[0], bb[1], 9, 9, 24).concat([[bb[0] + 9, bb[1]]]), { w: 1.8, color: '#8d9297', taper: [0, 0], min: 1 });
  const ca = o.crank ?? 0.6, ce = add2(bb, [Math.cos(ca) * 16, Math.sin(ca) * 16]);
  ink(ctx, [bb, ce], { w: 2.2, color: chrome, taper: [0, 0], min: 1 });
  fillPoly(ctx, [[ce[0] - 5, ce[1] - 1.5], [ce[0] + 5, ce[1] - 1.5], [ce[0] + 5, ce[1] + 1.5], [ce[0] - 5, ce[1] + 1.5]], '#2c2c2c');
  ink(ctx, [add2(M([0, 0]), [0, -3.5]), add2(bb, [0, -9])], { w: 0.9, color: '#4a4a4a', taper: [0, 0], min: 1 });
  ink(ctx, [add2(M([0, 0]), [0, 3.5]), add2(bb, [0, 9])], { w: 0.9, color: '#4a4a4a', taper: [0, 0], min: 1 });
  // chain guard (classic 二八)
  const cg = [add2(bb, [-6, -5.5]), add2(M([-2, 0]), [0, -4.5]), add2(M([-2, 0]), [0, 2.5]), add2(bb, [-6, 5])];
  fillPoly(ctx, catmull(cg, true, 2), 'rgba(29,28,32,0.92)');
}
function wheel(ctx, hub, ang, lw, o) {
  const R = 33.5;
  // tyre
  ink(ctx, ellipsePts(hub[0], hub[1], R + 1.6, R + 1.6, 60).concat([[hub[0] + R + 1.6, hub[1]]]), { w: 3.4, color: '#2a2a2c', taper: [0, 0], min: 1, press: 0.04 });
  // rim
  ctx.strokeStyle = o.rimC || '#b4b9be'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(hub[0], hub[1], R - 0.8, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(hub[0], hub[1], R - 1.3, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
  // spokes (36, tangent laced)
  const blur = o.blur ?? 0, copies = blur > 0.02 ? 5 : 1;
  for (let c = 0; c < copies; c++) {
    const a0 = ang - blur * c / copies;
    ctx.strokeStyle = o.spokeC || 'rgba(205,210,214,0.95)'; ctx.globalAlpha = copies > 1 ? 0.35 : 1; ctx.lineWidth = o.spokeW ?? 0.35;
    ctx.beginPath();
    for (let i = 0; i < 36; i++) {
      const a = a0 + i / 36 * TAU, side = i % 2 ? 1 : -1;
      const h0 = [hub[0] + Math.cos(a) * 2.6, hub[1] + Math.sin(a) * 2.6];
      const rimA = a + side * 0.32;
      ctx.moveTo(h0[0], h0[1]); ctx.lineTo(hub[0] + Math.cos(rimA) * (R - 1.5), hub[1] + Math.sin(rimA) * (R - 1.5));
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // hub
  fillPoly(ctx, ellipsePts(hub[0], hub[1], 3.4, 3.4, 12), '#a9aeb3');
  fillPoly(ctx, ellipsePts(hub[0], hub[1], 1.4, 1.4, 8), '#5d6166');
}

const STREET_CACHE = new Map();
function buildStreetLayers(cam, o = {}) {
  const ck = JSON.stringify([cam, o]); if (STREET_CACHE.has(ck)) return STREET_CACHE.get(ck);
  const back = mkCanvas(W, H), bx = back.getContext('2d');
  PAINT_VIEW = worldView(cam);
  paintStreetBack(bx, cam, o);
  const k = 1 / cam.s;
  setWorld(bx, cam);
  if (o.props !== false) {
    pump(bx, 152, 4, k);
    stoolWithThings(bx, 112, 8, k);
    toolbox(bx, 88, 46, k);
    enamelBasin(bx, 78, 104, k);
    if (o.chair !== false) bambooChair(bx, ST.chair[0], ST.chair[1], k, -1);
  }
  bx.setTransform(1, 0, 0, 1, 0, 0);
  PAINT_VIEW = null;
  applyShade(bx, cam, o);
  applyPaper(bx, W, H, 0.14);
  const res = { back }; STREET_CACHE.set(ck, res); return res;
}
// tree shade over the stall: cool blue-green with sun dapples; the lane & right wall stay in sun
function applyShade(ctx, cam, o) {
  const m = mkCanvas(W, H), mx = m.getContext('2d');
  setWorld(mx, cam);
  // shade footprint in world space
  mx.fillStyle = '#000';
  mx.beginPath(); mx.moveTo(-1500, -2000); mx.lineTo(250, -2000); mx.lineTo(260, -330); mx.quadraticCurveTo(380, -150, 420, 0); mx.lineTo(560, 420); mx.lineTo(-1500, 420); mx.closePath(); mx.fill();
  mx.setTransform(1, 0, 0, 1, 0, 0);
  // dapples: small sharp ellipses on the ground, rounder and larger on the wall
  const r = mulberry32(o.dappleSeed ?? 5), s = cam.s;
  const spots = [];
  for (let i = 0; i < 170; i++) {
    const wx = -900 + r() * 1500, wy = -650 + r() * 1050, onGround = wy > 0;
    if (r() < 0.5 && !onGround) continue;
    const p = toScr(cam, [wx, wy]), rad = (onGround ? 4 + r() * 10 : 5 + r() * 12) * s;
    if (p[0] < -rad || p[0] > W + rad || p[1] < -rad || p[1] > H + rad) continue;
    spots.push([p[0], p[1], rad, onGround ? 0.42 : 0.7, r() * 0.6 - 0.3]);
    if (r() < 0.7) spots.push([p[0] + rad * (r() * 2 - 1) * 1.4, p[1] + rad * (r() * 2 - 1) * 0.6, rad * (0.3 + r() * 0.4), onGround ? 0.42 : 0.85, 0]);
  }
  mx.globalCompositeOperation = 'destination-out';
  for (const [x, y, rad, sq, rot] of spots) {
    const g = mx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.9)'); g.addColorStop(0.6, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    mx.fillStyle = g; mx.save(); mx.translate(x, y); mx.rotate(rot); mx.scale(1, sq); mx.translate(-x, -y); mx.fillRect(x - rad, y - rad, rad * 2, rad * 2); mx.restore();
  }
  // soft edge
  const soft = blurCanvas(m, 2.5);
  // multiply the painting with a cool teal shade colour through the mask
  const tint = mkCanvas(W, H), tx = tint.getContext('2d');
  tx.drawImage(soft, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = o.shadeColor || '#9dc0c0'; tx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(tint, 0, 0); ctx.restore();
  // sunlit areas get a little warm bloom
  const sun = mkCanvas(W, H), sx = sun.getContext('2d');
  sx.fillStyle = '#ffd98a'; sx.fillRect(0, 0, W, H); sx.globalCompositeOperation = 'destination-out'; sx.drawImage(soft, 0, 0);
  ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.7; ctx.drawImage(sun, 0, 0); ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.18; ctx.fillStyle = '#fff4dc'; ctx.fillRect(0, 0, W, H); ctx.restore();
  ST.shadeMask = soft;
}

// canopy overhang painted as a separate foreground layer (top-left of frame)
function canopyLayer(cam, o = {}) {
  const c = mkCanvas(W, H), x = c.getContext('2d');
  setWorld(x, cam); PAINT_VIEW = worldView(cam);
  const P = new Painter(x, 171, 1 / cam.s);
  const pal = [hex('#2f4a3a'), hex('#3f6346'), hex('#5b8250'), hex('#86a85c'), hex('#b9cc7a')];
  const clusters = [[-560, -860, 260, 170], [-260, -940, 230, 150], [-40, -980, 210, 120], [-780, -720, 200, 160], [-420, -700, 160, 90], [-150, -760, 140, 80], [160, -1000, 160, 90]];
  for (const [cx, cy, rx, ry] of clusters) P.foliage(cx, cy, rx, ry, pal, [-0.5, -0.8], 260, 17);
  // a few hanging leaves near the bottom edge of the canopy
  for (let i = 0; i < 40; i++) P.blob(P.rnd(-800, 200), P.rnd(-700, -560), P.rnd(6, 10), P.rnd(4, 6), P.pick(pal.slice(1, 4)), 0.9, P.rnd(0, 3));
  x.setTransform(1, 0, 0, 1, 0, 0); PAINT_VIEW = null;
  return c;
}
