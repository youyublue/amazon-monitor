'use strict';
// ───────────────────────── shot helpers ─────────────────────────
function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v) && typeof v !== 'function'; }
function deepMerge(a, b) {
  const o = Array.isArray(a) ? a.slice() : Object.assign({}, a);
  for (const k in b) o[k] = isObj(b[k]) && isObj(a[k]) ? deepMerge(a[k], b[k]) : b[k];
  return o;
}
const G = o => deepMerge(standPose(GIRL), o || {});
const GP = o => deepMerge(standPose(GRANDPA), o || {});
const twos = lt => Math.floor(lt * 12 + 1e-6) / 12;       // characters animate on twos
const ones = lt => Math.floor(lt * 24 + 1e-6) / 24;
function K(list, t) { return key(list, t); }
// seated grandpa (seat height h)
function gpSit(h, o) {
  return GP(deepMerge({ hip: [0, -(h + 6)], lean: 0.18, turn: 0.5, footN: [36, 0], footF: [44, 0], toeN: 0, toeF: 0,
    handN: [36, -(h + 12)], handF: [40, -(h + 14)], hsN: 'relax', hsF: 'relax', elbowN: 0, elbowF: 0,
    head: { yaw: 0.6, pitch: -0.1, roll: 0 }, face: { eyes: 1, look: [0.4, 0], brow: 0, mouth: 'neutral', open: 0, smile: 0.1 } }, o || {}));
}
function girlSquat(o) {
  return G(deepMerge({ hip: [-3, -29], lean: 0.62, footN: [-3, 0], footF: [5, 0], handN: [24, -16], handF: [22, -20], hsN: 'pinch', hsF: 'relax',
    head: { yaw: 0.7, pitch: -0.45 }, face: { look: [0.5, -0.6] }, turn: 0.4 }, o || {}));
}
// walk / run cycle in character-local space (facing +x). p = phase in cycles.
function gait(ch, p, o = {}) {
  const run = o.run ?? 0, str = o.stride ?? (run ? 38 : 26) * (ch.id === 'girl' ? 1 : 1.35), a = p * TAU;
  const leg = ch.ankle + ch.shin + ch.thigh, lift = (run ? 14 : 6) * (ch.id === 'girl' ? 1 : 1.2);
  const fN = Math.cos(a) * str / 2, fF = Math.cos(a + Math.PI) * str / 2;
  const lN = Math.max(0, -Math.sin(a)) * lift, lF = Math.max(0, -Math.sin(a + Math.PI)) * lift;
  const bob = (run ? 4 : 1.6) * Math.abs(Math.sin(a));
  const hipY = -leg + 1.5 + (run ? 6 : 2.2) - bob;
  const sw = (run ? 0.9 : 0.5);
  const shoulderY = hipY - ch.torso * 0.9, armL = ch.upperArm + ch.foreArm;
  const swing = s => [Math.sin(s) * armL * 0.5 * sw, shoulderY + armL * (run ? 0.72 : 0.92) - Math.abs(Math.sin(s)) * armL * 0.12 * sw];
  return {
    hip: [run ? 4 : 1, hipY], lean: (run ? 0.22 : 0.05) + (o.lean || 0),
    footN: [fN, -lN], footF: [fF, -lF], toeN: lN > 1 ? 0.25 : 0, toeF: lF > 1 ? 0.25 : 0,
    handN: swing(-a), handF: swing(-a + Math.PI), elbowN: run ? 3 : 0, elbowF: run ? 3 : 0
  };
}
// cast a long evening shadow of whatever drawFn draws, sheared along the ground
let SHADOW_CAN = null;
// box = [x0, y0, w, h] screen region that contains the character
function longShadow(ctx, drawFn, gy, k, q, col = 'rgb(40,46,90)', a = 0.32, box = null) {
  const [bx, by, bw, bh] = box || [0, 0, W, H];
  if (!SHADOW_CAN || SHADOW_CAN.width < bw || SHADOW_CAN.height < bh) SHADOW_CAN = mkCanvas(Math.max(bw, 64), Math.max(bh, 64));
  const sc = SHADOW_CAN.getContext('2d');
  sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'source-over'; sc.clearRect(0, 0, bw, bh);
  sc.setTransform(1, 0, 0, 1, -bx, -by);
  drawFn(sc);
  sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = col; sc.fillRect(0, 0, bw, bh);
  ctx.save(); ctx.globalAlpha = a;
  ctx.setTransform(1, 0, k, q, -k * gy, gy * (1 - q));
  ctx.drawImage(SHADOW_CAN, 0, 0, bw, bh, bx, by, bw, bh); ctx.restore();
}
// small wooden stool (板凳) the grandpa brings to the river; x,y = ground point under its centre
function drawStool(ctx, x, y, s, env, h = 24) {
  const wood = rgb(mulc(hex('#9a6c40'), env.tint)), dark = rgb(mulc(hex('#6b4826'), env.tint)), lc = '#3a2412', lw = Math.max(1.2, s * 0.35);
  for (const [dx, dz] of [[-13, -4], [12, -4], [-14, 4], [13, 4]]) { const a = [x + dx * s, y - h * s + dz * s * 0.4], b = [x + (dx * 1.1) * s, y + dz * s * 0.4]; ink(ctx, [a, b], { w: 2.6 * s, color: dz < 0 ? dark : wood, taper: [0, 0], min: 1, press: 0 }); }
  ink(ctx, [[x - 13 * s, y - h * 0.45 * s], [x + 13 * s, y - h * 0.45 * s]], { w: 1.6 * s, color: dark, taper: [0, 0], min: 1, press: 0 });
  const top = [[x - 17 * s, y - h * s - 2.6 * s], [x + 17 * s, y - h * s - 2.6 * s], [x + 17 * s, y - h * s], [x - 17 * s, y - h * s]];
  fillPoly(ctx, top, wood); ink(ctx, top.concat([top[0]]), { w: lw, color: lc, taper: [0.05, 0.05], min: 0.7 });
}
function fadeBlack(ctx, a) { if (a <= 0) return; ctx.fillStyle = `rgba(0,0,0,${clamp(a)})`; ctx.fillRect(0, 0, W, H); }
// environment presets
const ENV_SHADE = () => charEnv({ tint: hex('#d9e6e2'), shade: hex('#56729c'), shadeAmt: 0.3, L: norm2([-0.5, -0.85]) });
function envRiver(g, o = {}) {
  return charEnv(Object.assign({ tint: mixc(hex('#fffaf0'), hex('#ffdcae'), g), shade: mixc(hex('#7489b3'), hex('#7b6aa8'), g), shadeAmt: 0.3 + g * 0.1,
    rim: g > 0.35 ? mixc(hex('#fff0c0'), hex('#ffbe6e'), g) : null, rimW: 0.5 + g * 0.6, L: norm2([0.85, -0.45 + g * 0.2]), shadowD: 1 + g * 0.3 }, o));
}
// the door curtain (门帘): two cotton panels with a small print, lifted by the breeze
function drawCurtain(ctx, cam, lift, t) {
  const [x0, x1] = ST.door, top = ST.doorTop + 4, bot = -8;
  const cols = 6, rows = 8, panel = (xa, xb, side) => {
    const g = [];
    for (let j = 0; j <= rows; j++) {
      const v = j / rows, row = [];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, x = lerp(xa, xb, u);
        const wv = lift * v * v * (1 + 0.25 * Math.sin(t * 6 + u * 4 + side));
        row.push(toScr(cam, [x + wv * 26 * (side ? 1 : 0.6) + Math.sin(t * 3 + v * 5 + u * 2) * 2 * lift, lerp(top, bot, v) - wv * 46]));
      }
      g.push(row);
    }
    return g;
  };
  for (const [xa, xb, side] of [[x0 + 2, (x0 + x1) / 2 - 1, 0], [(x0 + x1) / 2 + 1, x1 - 2, 1]]) {
    const g = panel(xa, xb, side), outline = g[0].concat(g.map(r => r[cols]), g[rows].slice().reverse(), g.map(r => r[0]).reverse());
    fillPoly(ctx, outline, '#a9c4cf');
    ctx.save(); ctx.beginPath(); tracePoly(ctx, outline); ctx.clip();
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const c = lerp2(lerp2(g[j][i], g[j][i + 1], .5), lerp2(g[j + 1][i], g[j + 1][i + 1], .5), .5);
      fillPoly(ctx, ellipsePts(c[0], c[1], 3.2 * cam.s / 4, 3.2 * cam.s / 4, 8), (i + j) % 2 ? '#e9eef0' : '#4f7aa0');
      // folds: darker columns
      if (i % 2) { ctx.globalAlpha = 0.18; fillPoly(ctx, [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]], '#34506a'); ctx.globalAlpha = 1; }
    }
    ctx.restore();
    ink(ctx, outline.concat([outline[0]]), { w: 1.1, color: 'rgba(40,60,80,0.8)', taper: [0.02, 0.02], min: 0.7 });
  }
  ink(ctx, [toScr(cam, [x0 - 6, top - 2]), toScr(cam, [x1 + 6, top - 2])], { w: 2.4, color: '#5a3d26', taper: [0, 0], min: 1 });
}
function drawAnts(ctx, cam, t, x0, y0) {
  for (let i = 0; i < 9; i++) {
    const u = ((t * 0.12 + i * 0.11) % 1), p = toScr(cam, [x0 + u * 70 - 20 + Math.sin(i * 3 + u * 9) * 2, y0 + Math.sin(u * 7 + i) * 3]);
    fillPoly(ctx, ellipsePts(p[0], p[1], 2.2, 1.2, 6), '#1b1512'); fillPoly(ctx, ellipsePts(p[0] + 2.5, p[1], 1.4, 1, 6), '#1b1512');
  }
}
// grass stem held by the girl (hand point → tip)
function grassStem(ctx, a, b, sway) {
  const m = [lerp(a[0], b[0], .5) + sway * 6, lerp(a[1], b[1], .5) - 6];
  ink(ctx, quadPts(a, m, b, 8), { w: 1.6, color: '#7c9a4c', taper: [0, 0.7], min: 0.3 });
  ink(ctx, quadPts(b, [b[0] + 4, b[1] - 3], [b[0] + 8, b[1] + 1], 4), { w: 2.6, color: '#a7b267', taper: [0.3, 0.7], min: 0.2 });
}
// world-space kite hanging from its head loop on a nail
function hangingKite(nail, tremble, extra = {}) {
  return Object.assign({ x: nail[0], y: nail[1] + 31.5, s: 1, rot: 0, patch: 0, kink: 1, billow: 0.75, tremble, line: 1.3 }, extra);
}
function kiteOnScreen(cam, st) { const p = toScr(cam, [st.x, st.y]); return Object.assign({}, st, { x: p[0], y: p[1], s: st.s * cam.s, line: (st.line ?? 1.3) * Math.max(1, Math.sqrt(cam.s / 2.5)) }); }

const SHOTS = [];
function shot(o) { SHOTS.push(o); }

// ═════════════ SEGMENT 1 — under the eaves ═════════════
// SH01 · ECU: spokes slowing, sun glinting, grandpa tightens the last nut
shot({ id: 'wheel', dur: 3.2,
  setup() {
    const cam = { x: ST.bike.front[0] + 6, y: ST.bike.front[1] + 3, s: 15 };
    this.cam = cam;
    const L = buildStreetLayers({ x: -140, y: -60, s: 4 }, { props: false });
    this.bg = blurCanvas(L.back, 9);
  },
  draw(ctx, lt) {
    const cam = this.cam, env = ENV_SHADE();
    ctx.drawImage(this.bg, 0, 0);
    // a few warm bokeh spots of sunlight through leaves
    const r = mulberry32(3);
    for (let i = 0; i < 14; i++) softSpot(ctx, r() * W, r() * H, 40 + r() * 70, [255, 236, 190], 0.18 + 0.08 * Math.sin(F.t * 0.8 + i));
    const T = 2.3, w0 = 9;
    const tt = Math.min(lt, T), ang = w0 * (tt - tt * tt / (2 * T)) + 0.3, w = Math.max(0, w0 * (1 - lt / T));
    setWorld(ctx, cam);
    drawBike(ctx, ST.bike.rear, 1 / cam.s, { spin: 0, spinF: ang, blur: w * 0.035, spokeW: 0.16, lw: 0.25 });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const hub = toScr(cam, ST.bike.front);
    // sunlight sliding across the rim and the spokes
    const gl = smooth(remap(lt, 0.7, 1.5)) * (1 - smooth(remap(lt, 1.9, 2.8)));
    if (gl > 0) {
      const ga = -2.35 + lt * 0.25, gp = [hub[0] + Math.cos(ga) * 33 * cam.s, hub[1] + Math.sin(ga) * 33 * cam.s];
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      softSpot(ctx, gp[0], gp[1], 120, [255, 240, 200], 0.55 * gl);
      ctx.strokeStyle = `rgba(255,250,235,${0.8 * gl})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(gp[0] - 46, gp[1]); ctx.lineTo(gp[0] + 46, gp[1]); ctx.moveTo(gp[0], gp[1] - 46); ctx.lineTo(gp[0], gp[1] + 46); ctx.stroke();
      for (let i = 0; i < 4; i++) { const a = ga + 0.3 + i * 0.05; ctx.strokeStyle = `rgba(255,250,230,${0.35 * gl})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hub[0] + Math.cos(a) * 60, hub[1] + Math.sin(a) * 60); ctx.lineTo(hub[0] + Math.cos(a) * 470, hub[1] + Math.sin(a) * 470); ctx.stroke(); }
      ctx.restore();
    }
    // wrench + hand (enters, two pulls)
    const tc = twos(lt);
    const wa = K([[0, -1.15], [1.2, -1.15], [1.7, -0.55], [2.05, -0.55], [2.35, -0.12, 'out'], [2.5, -0.12], [2.62, -0.48], [2.78, -0.48], [3.0, -0.22, 'out'], [3.2, -0.22]], tc);
    const enter = K([[0, 1], [1.2, 1], [1.75, 0, 'out3']], tc);
    const nutRot = K([[0, 0], [2.05, 0], [2.35, 0.42], [2.78, 0.42], [3.0, 0.67]], tc);
    drawAxleNut(ctx, hub, cam.s, nutRot, env);
    if (lt > 1.1) {
      const off = [enter * 520, -enter * 380];
      const head = add2(hub, off);
      drawWrench(ctx, head, wa, cam.s, env);
      const grip = add2(head, rot2([13.2 * cam.s, 0], wa));
      const ang = wa + Math.PI / 2 + 0.15;
      const wr = sub2(grip, rot2([HANDS.grandpa.palmL * 0.92 * cam.s, 0], ang));
      drawHandCU(ctx, { who: 'grandpa', x: wr[0], y: wr[1], ang, s: cam.s, side: 'L', env, curl: [0.98, 1.02, 1.05, 1.08], thumbAng: 0.2, thumbCurl: 0.5, lw: 3.4 });
    }
    fadeBlack(ctx, 1 - smooth(remap(lt, 0, 0.9)));
  }
});

// shared street camera for the wide stall shot
function streetWideCam() { return { x: -40, y: -150, s: 2.45 }; }
// SH02 · the stall under the plane tree; breeze lifts the curtain; she looks up
shot({ id: 'stall', dur: 4.4,
  setup() {
    this.cam = streetWideCam();
    const L = buildStreetLayers(this.cam, {});
    this.bg = L.back; this.canopy = canopyLayer(this.cam);
  },
  draw(ctx, lt) {
    const cam = this.cam, env = ENV_SHADE(), tc = twos(lt), k = 1 / cam.s;
    ctx.drawImage(this.bg, 0, 0);
    const breeze = smooth(remap(lt, 2.3, 2.9)) * (1 - smooth(remap(lt, 3.6, 4.4))) * 0.9;
    drawCurtain(ctx, cam, breeze * 0.9 + 0.04 * Math.sin(F.t * 1.3), F.t);
    // kite under the eave, torn wing trembling in the breeze
    drawKite(ctx, kiteOnScreen(cam, hangingKite(ST.kite, 0.15 + breeze * 1.3, { tint: hex('#c8d8d8'), rot: breeze * 0.05 * Math.sin(F.t * 5) })));
    // grandpa on the bamboo chair, facing the bike (left)
    const hub = ST.bike.rear, ch = ST.chair;
    const lh = [ch[0] - hub[0] - 6, hub[1] - ch[1] + 2];   // hub in grandpa-local coords (facing left)
    const gp = K([
      [0, gpSit(42, { lean: 0.42, handN: lh, handF: [lh[0] + 3, lh[1] - 3], hsN: 'grip', hsF: 'grip', head: { yaw: 0.75, pitch: -0.35 }, face: { look: [0.5, -0.4] } })],
      [0.6, gpSit(42, { lean: 0.42, handN: [lh[0] + 1, lh[1] + 2], handF: [lh[0] + 3, lh[1] - 3], hsN: 'grip', hsF: 'grip', head: { yaw: 0.75, pitch: -0.35 }, face: { look: [0.5, -0.4] } })],
      [0.95, gpSit(42, { lean: 0.46, handN: [lh[0] + 4, lh[1] - 32], handF: [lh[0] + 5, lh[1] - 2], hsN: 'open', hsF: 'grip', head: { yaw: 0.75, pitch: -0.25 }, face: { look: [0.5, -0.2] } })],
      [1.15, gpSit(42, { lean: 0.44, handN: [lh[0] - 4, lh[1] + 6], handF: [lh[0] + 5, lh[1] - 2], hsN: 'open', hsF: 'grip', head: { yaw: 0.75, pitch: -0.3 }, face: { look: [0.5, -0.3] } }), 'out'],
      [1.7, gpSit(42, { lean: 0.22, handN: [38, -52], handF: [42, -54], hsN: 'relax', hsF: 'relax', head: { yaw: 0.72, pitch: -0.2 }, face: { look: [0.5, -0.2], smile: 0.15 } })],
      [2.9, gpSit(42, { lean: 0.2, handN: [38, -52], handF: [42, -54], head: { yaw: 0.72, pitch: -0.12 }, face: { look: [0.5, -0.1], smile: 0.3 } })],
      [3.2, gpSit(42, { lean: 0.2, handN: [38, -52], handF: [42, -54], head: { yaw: 0.72, pitch: -0.26 }, face: { look: [0.5, -0.2], smile: 0.3 } })],
      [4.4, gpSit(42, { lean: 0.2, handN: [38, -52], handF: [42, -54], head: { yaw: 0.72, pitch: -0.15 }, face: { look: [0.5, -0.1], smile: 0.25 } })]], tc);
    const gsp = toScr(cam, ch);
    drawChar(ctx, GRANDPA, gp, { x: gsp[0], y: gsp[1], s: cam.s, facing: -1, env, shadowA: 0.18 });
    // bike in front of him; the rear wheel spins after his flick and slows
    const flick = 1.0, w = lt > flick ? Math.max(0, 6 * (1 - (lt - flick) / 2.6)) : 0;
    const ang = lt > flick ? 6 * ((lt - flick) - Math.pow(Math.min(lt - flick, 2.6), 2) / (2 * 2.6)) : 0;
    setWorld(ctx, cam); drawBike(ctx, ST.bike.rear, k, { spin: ang + 0.3, blur: w * 0.03, spokeW: 0.3, lw: 0.6 }); ctx.setTransform(1, 0, 0, 1, 0, 0);
    // girl squatting by the tree, teasing ants with a grass stem; looks up when the breeze comes
    const up = smooth(remap(tc, 3.05, 3.55));
    const tease = Math.sin(tc * 5.2) * (1 - up);
    const g = girlSquat({ handN: [24 + tease * 3, -15 + Math.abs(tease) * 2], handF: [20, -21], lean: 0.62 - up * 0.32, hip: [-3, -29 - up * 2],
      head: { yaw: lerp(0.75, 0.35, up), pitch: lerp(-0.5, 0.75, up) }, face: { look: [lerp(0.5, 0.3, up), lerp(-0.6, 0.85, up)], eyes: 1, mouth: up > 0.5 ? 'neutral' : 'neutral', open: up * 0.25 } });
    const gpos = toScr(cam, [-228, 58]);
    drawAnts(ctx, cam, F.t, -196, 60);
    const info = drawChar(ctx, GIRL, g, { x: gpos[0], y: gpos[1], s: cam.s, facing: 1, env });
    const hand = info.toScreen(info.r.wrN), tip = add2(hand, [28 + tease * 8, 26 + (1 - up) * 4]);
    grassStem(ctx, hand, lerp2(tip, add2(hand, [10, -24]), up), tease);
    ctx.drawImage(this.canopy, 0, 0);
    // leaf shadows drift over the wall a little when the breeze passes
    if (breeze > 0.05) { ctx.save(); ctx.globalAlpha = breeze * 0.18; ctx.globalCompositeOperation = 'soft-light'; ctx.drawImage(ST.shadeMask || this.bg, Math.sin(F.t * 4) * 6, 0); ctx.restore(); }
  }
});

// SH03 · POV: the old swallow kite hanging under the eave
shot({ id: 'kiteUp', dur: 1.8,
  setup() { this.cam = { x: 75, y: -168, s: 6.4 }; this.bg = buildStreetLayers(this.cam, { props: false }).back; },
  draw(ctx, lt) {
    const cam = this.cam;
    ctx.drawImage(this.bg, 0, 0);
    const br = 0.55 + 0.45 * Math.sin(lt * 2.3);
    drawCurtain(ctx, cam, 0.5 * br, F.t);
    drawKite(ctx, kiteOnScreen(cam, hangingKite(ST.kite, 0.6 + br * 0.9, { tint: hex('#cfdcdc'), rot: 0.035 * Math.sin(F.t * 2.7), line: 1.1, frameVis: 0.22 })));
    // nail & loop
    const n = toScr(cam, ST.kite);
    ink(ctx, [n, toScr(cam, [ST.kite[0] - 1, ST.kite[1] + 2.5])], { w: 1.4, color: '#e9e1cf', taper: [0, 0], min: 1 });
  }
});

// SH04 · she reaches on tiptoe, just short
shot({ id: 'reach', dur: 1.7,
  setup() { this.cam = { x: 66, y: -128, s: 4.4 }; this.bg = buildStreetLayers(this.cam, { chair: false }).back; },
  draw(ctx, lt) {
    const cam = this.cam, env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    drawCurtain(ctx, cam, 0.15 + 0.1 * Math.sin(F.t * 2), F.t);
    drawKite(ctx, kiteOnScreen(cam, hangingKite(ST.kite, 0.4, { tint: hex('#c8d8d8') })));
    const reach = (h, tip, bounce) => G({ hip: [0, -63.5 - h], lean: -0.08, toeN: tip, toeF: tip, footN: [-4, 0], footF: [5, 0],
      handN: [6, -150 - h - bounce], handF: [-2, -132 - h], elbowN: 2, elbowF: 2, hsN: 'open', hsF: 'relax', turn: 0.55,
      head: { yaw: 0.35, pitch: 0.85 }, face: { look: [0.2, 0.9], mouth: 'press', brow: 0.4 } });
    const g = K([[0, reach(2, 0.4, 0)], [0.35, reach(6, 1, 2)], [0.6, reach(6.5, 1, 4)], [0.8, reach(3, 0.6, 0)], [1.0, reach(7, 1, 5)], [1.3, reach(7, 1, 6)], [1.7, reach(4, 0.7, 2)]], tc);
    const gpos = toScr(cam, [44, 30]);
    drawChar(ctx, GIRL, g, { x: gpos[0], y: gpos[1], s: cam.s, facing: 1, env });
  }
});

// SH05 · grandpa sees, smiles, stretches up from the chair and lifts the kite down
shot({ id: 'takeDown', dur: 2.2,
  setup() { this.cam = { x: 64, y: -112, s: 3.7 }; this.bg = buildStreetLayers(this.cam, {}).back; },
  draw(ctx, lt) {
    const cam = this.cam, env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    drawCurtain(ctx, cam, 0.12, F.t);
    // kite: on the nail until he lifts it, then lowered towards her
    const nail = ST.kite, kHang = [nail[0], nail[1] + 31.5];
    // grandpa, turned towards her (facing right)
    const ch = ST.chair, kl = [kHang[0] - ch[0], kHang[1] - ch[1] + 16];
    const gp = K([
      [0, gpSit(42, { lean: 0.15, turn: 0.55, head: { yaw: 0.35, pitch: 0.2 }, face: { look: [0.3, 0.2], smile: 0.05 } })],
      [0.45, gpSit(42, { lean: 0.12, turn: 0.55, head: { yaw: 0.45, pitch: 0.55 }, face: { look: [0.4, 0.7], smile: 0.55, brow: 0.3 } })],
      [0.8, gpSit(42, { lean: -0.05, hip: [-2, -50], turn: 0.6, handN: [26, -128], handF: [30, -60], elbowN: 2, hsN: 'open', head: { yaw: 0.5, pitch: 0.7 }, face: { look: [0.4, 0.8], smile: 0.6 } })],
      [1.15, gpSit(42, { lean: -0.12, hip: [0, -58], turn: 0.6, handN: [kl[0] - 2, kl[1] + 22], handF: [32, -62], elbowN: 2, hsN: 'grip', head: { yaw: 0.5, pitch: 0.75 }, face: { look: [0.4, 0.9], smile: 0.55 } })],
      [1.45, gpSit(42, { lean: -0.1, hip: [0, -56], turn: 0.6, handN: [kl[0] - 2, kl[1] + 16], handF: [32, -62], elbowN: 2, hsN: 'grip', head: { yaw: 0.5, pitch: 0.7 }, face: { look: [0.4, 0.8], smile: 0.6 } })],
      [2.2, gpSit(42, { lean: 0.2, hip: [0, -48], turn: 0.55, handN: [52, -96], handF: [34, -60], elbowN: 0, hsN: 'grip', head: { yaw: 0.55, pitch: 0.1 }, face: { look: [0.6, 0], smile: 0.65 } })]], tc);
    const gsp = toScr(cam, ch);
    // the kite hangs on the nail until his hand closes on it, then travels with his hand
    gp.facing = 1;
    const rig = solveRig(GRANDPA, gp), hw = [ch[0] + rig.wrN[0], ch[1] + rig.wrN[1]];
    const held = tc >= 1.15, kc = held ? [hw[0] + 2, hw[1] - 16] : kHang;
    const kst = Object.assign(hangingKite(ST.kite, held ? 0.6 : 0.3, { tint: hex('#c8d8d8') }), { x: kc[0], y: kc[1], rot: held ? smooth(remap(tc, 1.45, 2.2)) * -0.3 : 0 });
    if (!held) drawKite(ctx, kiteOnScreen(cam, kst));
    drawChar(ctx, GRANDPA, gp, { x: gsp[0], y: gsp[1], s: cam.s, facing: 1, env, shadowA: 0.16 });
    if (held) { drawKite(ctx, kiteOnScreen(cam, kst)); const hp = toScr(cam, hw); fillPoly(ctx, ellipsePts(hp[0] + 3, hp[1] - 4, 9, 6, 10, -0.4), rgb(mulc(hex('#dca57f'), env.tint))); ink(ctx, ellipsePts(hp[0] + 3, hp[1] - 4, 9, 6, 10, -0.4).concat([[hp[0] + 11, hp[1] - 7]]), { w: 1.8, color: '#4d2b22' }); }
    // the girl, right of frame, on tiptoe then settling, looking up at him
    const g = K([[0, G({ hip: [0, -69], toeN: 1, toeF: 1, handN: [-8, -152], handF: [-2, -134], elbowN: 2, elbowF: 2, hsN: 'open', head: { yaw: 0.45, pitch: 0.8 }, face: { look: [0.3, 0.9], mouth: 'press' } })],
      [1.1, G({ hip: [0, -66], toeN: 0.6, toeF: 0.6, handN: [-6, -120], handF: [2, -110], elbowN: 2, hsN: 'open', head: { yaw: 0.55, pitch: 0.65 }, face: { look: [0.5, 0.7], mouth: 'neutral', open: 0.3 } })],
      [2.2, G({ hip: [0, -62.5], handN: [-12, -80], handF: [-6, -82], elbowN: 1, elbowF: 1, hsN: 'open', hsF: 'open', head: { yaw: 0.55, pitch: 0.35 }, face: { look: [0.5, 0.4], smile: 0.6, open: 0.25 } })]], tc);
    const gpos = toScr(cam, [132, 32]);
    drawChar(ctx, GIRL, g, { x: gpos[0], y: gpos[1], s: cam.s, facing: -1, env });
  }
});

// ═════════════ SEGMENT 2 — fixing it together ═════════════
const TABLE = { c: [930, 560], s: 11, rot: -0.06 };
function tableKite(extra) { return Object.assign({ x: TABLE.c[0], y: TABLE.c[1], s: TABLE.s, rot: TABLE.rot, line: 2.6, frameVis: 0.18, tint: hex('#d9e3e0'), billow: 1, boil: false }, extra); }
// SH06 · four hands: grandpa straightens the bent bamboo, she holds the other end
shot({ id: 'align', dur: 2.4,
  setup() { this.bg = buildTableBG({ s: 11, seed: 4 }); this.mask = TABLE_MASK; },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    drawPasteBowl(ctx, [300, 860], 11, env); drawBrush(ctx, [380, 760], -0.5, 11, env, 0.2);
    drawExerciseBook(ctx, [1640, 820], 0.25, 11, env); drawPencil(ctx, [1440, 1000], -0.7, 11, env);
    const kink = K([[0, 1], [0.7, 1], [1.4, 0.35, 'io'], [1.7, 0]], tc);
    const st = tableKite({ patch: 0, kink });
    drawKite(ctx, st);
    // her right hand (bottom right) pressing the far wing tip
    const wt = kitePoint(st, [36.5, -14]);
    const gw = wristFor('girl', wt, -1.75, 0.25);
    const press = Math.sin(clamp(tc / 2.4) * Math.PI) * 4;
    drawHandCU(ctx, { who: 'girl', x: gw[0] + 4, y: gw[1] + press, ang: -1.75, s: TABLE.s, side: 'R', env, curl: [0.15, 0.35, 0.5, 0.6], spread: 0.25, lw: 2.4 });
    // grandpa's right hand (from the upper left) holding the spar steady near the body
    const sp = kitePoint(st, [5, -19.5]);
    const rw = wristFor('grandpa', sp, 1.0, 0.4);
    drawHandCU(ctx, { who: 'grandpa', x: rw[0], y: rw[1], ang: 1.0, s: TABLE.s, side: 'R', env, curl: [0.25, 0.5, 0.65, 0.75], lw: 2.6 });
    // his left hand (from the upper right) pinching the bent spar through the hole and easing it straight
    const hp = kitePoint(st, [23.5, -16.8 + kink * 2.2]);
    const la = 2.15 - kink * 0.1;
    const lw_ = wristFor('grandpa', hp, la, 0.35);
    drawHandCU(ctx, { who: 'grandpa', x: lw_[0], y: lw_[1] - (1 - kink) * 6, ang: la, s: TABLE.s, side: 'L', env, curl: [0.3, 0.75, 0.9, 1.0], pinchTo: [HANDS.grandpa.palmL + 6.2, -0.4], lw: 2.6 });
    tableSunSpots(ctx, this.mask, 0.55);
  }
});
// SH07 · thin paste, then she lays the exercise-book patch over the hole
shot({ id: 'paste', dur: 2.5,
  setup() { this.bg = buildTableBG({ s: 21, seed: 6, ox: 30 }); this.mask = TABLE_MASK; },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = twos(lt), s = 21;
    ctx.drawImage(this.bg, 0, 0);
    const c = [960 - 23.5 * s, 560 + 15.4 * s];
    const placed = smooth(remap(tc, 1.25, 1.7));
    const st = { x: c[0], y: c[1], s, rot: 0, line: 3.2, frameVis: 0.2, tint: hex('#d9e3e0'), patch: placed > 0 ? 1 : 0, patchOff: [8 * (1 - placed), 14 * (1 - placed)], wet: lt > 1.7 ? 0.6 : 0, kink: 0, boil: false };
    drawPasteBowl(ctx, [1560, 170], s * 0.9, env);
    drawKite(ctx, Object.assign({}, st, { patch: 0 }));
    // paste strokes around the hole (glossy)
    const strokes = [[[19.5, -18.5], [21.5, -20.5], [26.5, -20]], [[27.8, -19.5], [28.2, -15.5], [27.2, -11.6]], [[26, -11], [22, -11.2], [19.2, -13.5]]];
    const prog = clamp((tc - 0.15) / 0.95) * 3;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const u = clamp(prog - i); if (u <= 0) continue;
      const pts = catmull(strokes[i], false, 8), cut = pts.slice(0, Math.max(2, Math.round(pts.length * u))).map(p => kitePoint(st, p));
      ctx.globalAlpha = 0.55; ink(ctx, cut, { w: 2.2 * s, color: 'rgba(235,236,230,1)', taper: [0.1, 0.2], min: 0.4, press: 0.2 });
      ctx.globalAlpha = 0.5; ink(ctx, cut.map(p => [p[0] - 6, p[1] - 6]), { w: 0.4 * s, color: '#ffffff', taper: [0.2, 0.4], min: 0.3 });
    }
    ctx.restore();
    if (placed > 0) drawKite(ctx, Object.assign({}, st, { patch: 1, sun: 0, line: 0.01, frameVis: 0, onlyPatch: true }));
    // grandpa's brush hand (from the top)
    if (tc < 1.45) {
      const u = clamp(prog / 3), si = Math.min(2, Math.floor(prog)), su = clamp(prog - si);
      const pp = prog >= 3 ? strokes[2][2] : catmull(strokes[si], false, 8)[Math.min(16, Math.round(su * 16))];
      const tip = kitePoint(st, pp), away = smooth(remap(tc, 1.1, 1.45));
      const tipS = add2(tip, [away * 300, -away * 420]);
      const ang = 1.95;
      drawBrush(ctx, tipS, ang + Math.PI + 0.35, s, env, 0.7);
      const pinch = add2(tipS, rot2([-7 * s, 0], ang + 0.35));
      const wr = wristFor('grandpa', pinch, ang, 0.5);
      drawHandCU(ctx, { who: 'grandpa', x: wr[0], y: wr[1], ang, s, side: 'R', env, curl: [0.35, 0.8, 0.95, 1.05], pinchTo: [HANDS.grandpa.palmL + 6, -0.3], lw: 3.2 });
    }
    // her hand bringing the patch, pressing it with a fingertip
    if (tc > 1.0) {
      const arrive = smooth(remap(tc, 1.0, 1.6)), pressT = smooth(remap(tc, 1.7, 2.05)), up = smooth(remap(tc, 2.2, 2.6));
      const target = kitePoint(st, [23.4 + 2 * pressT, -15 + 1.5 * pressT]);
      const tip = add2(target, [(1 - arrive) * 420 + up * 60, (1 - arrive) * 380 + up * 120]);
      const ang = -2.0;
      const wr = wristFor('girl', tip, ang, 0.15);
      drawHandCU(ctx, { who: 'girl', x: wr[0], y: wr[1], ang, s, side: 'R', env, curl: [0.08, 0.6, 0.8, 0.9], pinchTo: tc < 1.7 ? [HANDS.girl.palmL + 3.6, -0.5] : null, paste: tc > 2.0, lw: 3.0 });
    }
    tableSunSpots(ctx, this.mask, 0.5);
  }
});
// SH08 · paste on her finger: she nearly wipes it on her shirt… and stops
shot({ id: 'finger', dur: 2.0,
  setup() { this.bg = blurCanvas(buildStreetLayers({ x: 210, y: -120, s: 5 }, { props: false }).back, 10); },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = twos(lt), s = 11.5;
    ctx.drawImage(this.bg, 0, 0);
    const base = girlSquat({ lean: 0.25, hip: [-6, -31], turn: 0.75, handF: [16, -50], hsF: 'relax' });
    const g = K([
      [0, deepMerge(base, { handN: [14, -82], hsN: 'point', head: { yaw: 0.35, pitch: -0.15 }, face: { look: [0.4, -0.3], mouth: 'neutral', open: 0.25 } })],
      [0.55, deepMerge(base, { handN: [12, -80], hsN: 'point', head: { yaw: 0.35, pitch: -0.2 }, face: { look: [0.4, -0.35], mouth: 'neutral', open: 0.3, brow: 0.3 } })],
      [0.95, deepMerge(base, { handN: [6, -62], hsN: 'point', wristN: 0.6, head: { yaw: 0.3, pitch: -0.45 }, face: { look: [0.2, -0.7], open: 0 } })],
      [1.15, deepMerge(base, { handN: [7, -63], hsN: 'point', wristN: 0.6, head: { yaw: 0.25, pitch: -0.4 }, face: { look: [0.2, -0.6], mouth: 'press', brow: 0.6 } })],
      [1.45, deepMerge(base, { handN: [16, -76], hsN: 'point', head: { yaw: 0.45, pitch: -0.05 }, face: { look: [0.7, 0], mouth: 'press', brow: 0.4 } })],
      [2.0, deepMerge(base, { handN: [22, -66], hsN: 'point', lean: 0.38, head: { yaw: 0.6, pitch: -0.35 }, face: { look: [0.6, -0.5], mouth: 'neutral', smile: 0.2 } })]], tc);
    const info = drawChar(ctx, GIRL, g, { x: 860, y: 1330, s, facing: 1, env, shadow: false, detail: 2 });
    // the white dab of paste on the fingertip
    const wr = info.toScreen(info.r.wrN), el = info.toScreen(info.r.elN), d = norm2(sub2(wr, el));
    const tip = add2(wr, mul2(d, 9 * s * 0.9));
    fillPoly(ctx, ellipsePts(tip[0], tip[1], 7, 5, 10), 'rgba(250,250,240,0.95)'); fillPoly(ctx, ellipsePts(tip[0] - 2, tip[1] - 1.5, 2.4, 1.4, 6), '#fff');
  }
});
// SH09 · she draws a little sun on the patch; the last ray runs off the edge
shot({ id: 'sun', dur: 2.8,
  setup() { this.bg = buildTableBG({ s: 30, seed: 8 }); this.mask = TABLE_MASK; },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = ones(lt), s = 30;
    ctx.drawImage(this.bg, 0, 0);
    const c = [960 - 23.4 * s + 40, 540 + 15 * s + 30];
    const prog = K([[0, 0], [0.12, 0], [0.85, 1 / 9, 'io'], [1.0, 1 / 9], [1.12, 2 / 9, 'lin'], [1.25, 2 / 9], [1.37, 3 / 9, 'lin'], [1.5, 3 / 9], [1.62, 4 / 9, 'lin'], [1.74, 4 / 9], [1.86, 5 / 9, 'lin'], [1.97, 5 / 9], [2.08, 6 / 9, 'lin'], [2.18, 6 / 9], [2.29, 7 / 9, 'lin'], [2.36, 7 / 9], [2.62, 1, 'out'], [2.8, 1]], tc);
    const st = { x: c[0], y: c[1], s, rot: 0, line: 3.6, frameVis: 0.2, tint: hex('#d9e3e0'), patch: 1, sun: prog, kink: 0, boil: false };
    drawKite(ctx, st);
    // pencil tip follows the stroke
    const P = KITE.patch, q = sunTip(prog), local = add2(rot2(q, P.r), [P.x, P.y]);
    const lift = prog > 0.995 ? 0 : (Math.abs(((prog * 9) % 1) - 0) < 0.02 && prog > 0.11 ? 4 : 0);
    const tip = kitePoint(st, local);
    const pa = 0.42;
    const pinch = add2(tip, rot2([2.4 * s, 0], pa));
    const ang = -2.3;
    const wr = wristFor('girl', add2(pinch, rot2([0.6 * s, 0], ang + Math.PI / 2)), ang, 0.5);
    drawHandCU(ctx, { who: 'girl', x: wr[0], y: wr[1], ang, s, side: 'R', env, curl: [0.4, 0.8, 1.0, 1.08], pinchTo: [HANDS.girl.palmL + 3.1, -0.9], thumbCurl: 0.4, lw: 3.6, arm: 30 });
    drawPencil(ctx, [tip[0], tip[1] - lift], pa + Math.PI, s, env);
    // index fingertip resting on the pencil
    const ft = add2(tip, rot2([2.2 * s, 0], pa));
    fillPoly(ctx, ellipsePts(ft[0], ft[1], 0.75 * s, 0.6 * s, 12, pa), rgb(mulc(hex('#f6cdac'), env.tint))); ink(ctx, ellipsePts(ft[0], ft[1], 0.75 * s, 0.6 * s, 12, pa).concat([[ft[0] + 0.75 * s * Math.cos(pa), ft[1] + 0.75 * s * Math.sin(pa)]]), { w: 3, color: '#5b3328' });
    tableSunSpots(ctx, this.mask, 0.45);
  }
});
// SH10 · she looks up at grandpa, lips pressed
const CLOSE_BG = new Map();
function streetCloseBG(x, y) { const k = x + ',' + y; if (!CLOSE_BG.has(k)) CLOSE_BG.set(k, blurCanvas(buildStreetLayers({ x, y, s: 4.5 }, { props: false }).back, 12)); return CLOSE_BG.get(k); }
shot({ id: 'lookUp', dur: 1.3,
  setup() { this.bg = streetCloseBG(-150, -110); },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    const g = K([[0, girlSquat({ lean: 0.2, hip: [-6, -31], turn: 0.85, handN: [14, -36], handF: [18, -38], hsN: 'relax', head: { yaw: -0.25, pitch: -0.3 }, face: { look: [-0.2, -0.6], mouth: 'press' } })],
      [0.35, girlSquat({ lean: 0.18, hip: [-6, -31], turn: 0.85, handN: [14, -36], handF: [18, -38], hsN: 'relax', head: { yaw: -0.3, pitch: 0.15 }, face: { look: [-0.4, 0.8], mouth: 'press', brow: 0.55 } })],
      [0.85, girlSquat({ lean: 0.18, hip: [-6, -31], turn: 0.85, handN: [14, -36], handF: [18, -38], hsN: 'relax', head: { yaw: -0.3, pitch: 0.18 }, face: { look: [-0.45, 0.85], mouth: 'press', brow: 0.6, eyes: 1 } })],
      [0.95, girlSquat({ lean: 0.18, hip: [-6, -31], turn: 0.85, handN: [14, -36], handF: [18, -38], hsN: 'relax', head: { yaw: -0.3, pitch: 0.18 }, face: { look: [-0.45, 0.85], mouth: 'press', brow: 0.6, eyes: 0.05 } })],
      [1.05, girlSquat({ lean: 0.18, hip: [-6, -31], turn: 0.85, handN: [14, -36], handF: [18, -38], hsN: 'relax', head: { yaw: -0.3, pitch: 0.18 }, face: { look: [-0.45, 0.85], mouth: 'press', brow: 0.6, eyes: 1 } })]], tc);
    drawChar(ctx, GIRL, g, { x: 1060, y: 1520, s: 15, facing: 1, env, shadow: false, detail: 2 });
  }
});
// SH11 · grandpa studies the crooked sun, then holds the kite up to the light like a masterpiece
shot({ id: 'inspect', dur: 2.7,
  setup() { this.bg = streetCloseBG(140, -170); },
  draw(ctx, lt) {
    const tc = twos(lt), raise = smooth(remap(tc, 1.15, 1.85));
    const env = charEnv({ tint: mixc(hex('#cddcdc'), hex('#f3ead8'), raise * 0.6), shade: hex('#56729c'), shadeAmt: 0.3, L: norm2([0.7, -0.7]), rim: raise > 0.2 ? hex('#fff1cc') : null, rimW: 0.6 * raise });
    ctx.drawImage(this.bg, 0, 0);
    // a shaft of sun through the leaves upper right
    softSpot(ctx, 1500, 160, 520, [255, 240, 200], 0.35 + raise * 0.3);
    const s = 6.6, root = [700, 1290];
    const look = gpSit(42, { lean: 0.35, turn: 0.6, handN: [44, -96], handF: [50, -92], hsN: 'grip', hsF: 'grip', head: { yaw: 0.7, pitch: -0.25, roll: 0.05 }, face: { look: [0.6, -0.2], brow: -0.6, smile: 0, eyes: 0.75 } });
    const up = gpSit(42, { lean: 0.02, turn: 0.6, handN: [46, -150], handF: [54, -146], elbowN: 2, elbowF: 2, hsN: 'grip', hsF: 'grip', head: { yaw: 0.7, pitch: 0.7, roll: 0 }, face: { look: [0.6, 0.6], brow: 0.3, smile: 0.35, eyes: 0.85 } });
    const gp = K([[0, look], [0.5, deepMerge(look, { head: { pitch: -0.32, roll: 0.1 }, face: { look: [0.5, -0.3] } })], [0.95, deepMerge(look, { head: { pitch: -0.28, roll: -0.04 }, face: { look: [0.7, -0.25] } })], [1.15, look], [1.85, up], [2.2, deepMerge(up, { head: { pitch: 0.55 } })], [2.45, deepMerge(up, { head: { pitch: 0.72 }, face: { smile: 0.5 } })], [2.7, deepMerge(up, { face: { smile: 0.5 } })]], tc);
    gp.facing = 1;
    const rig = solveRig(GRANDPA, gp), hm = lerp2(rig.wrN, rig.wrF, 0.5);
    const kp = [root[0] + (hm[0] + 8) * s, root[1] + (hm[1] - lerp(10, 18, raise)) * s];
    const kst = { x: kp[0], y: kp[1], s: s * 0.92, rot: lerp(-0.25, -0.12, raise), sx: lerp(0.62, 0.82, raise), sy: 1, patch: 1, sun: 1, kink: 0, line: 2.4, backlit: raise * 0.85, tint: mixc(hex('#d5e1df'), hex('#ffffff'), raise), frameVis: 0.15 };
    gp.propFront = null;
    drawChar(ctx, GRANDPA, gp, { x: root[0], y: root[1], s, facing: 1, env, shadow: false, detail: 2 });
    drawKite(ctx, kst);
    // his fingers over the kite's edge (both hands hold the spine/edges)
    const hN = [root[0] + rig.wrN[0] * s + 10, root[1] + rig.wrN[1] * s - 8], hF = [root[0] + rig.wrF[0] * s + 10, root[1] + rig.wrF[1] * s - 8];
    for (const h of [hN, hF]) { fillPoly(ctx, ellipsePts(h[0], h[1], 4.2 * s * 0.4, 2.2 * s * 0.4, 12, -0.6), rgb(mulc(hex('#dca57f'), env.tint))); ink(ctx, ellipsePts(h[0], h[1], 4.2 * s * 0.4, 2.2 * s * 0.4, 12, -0.6).concat([[h[0] + 4.2 * s * 0.4, h[1]]]), { w: 2.2, color: '#4d2b22' }); }
  }
});
// SH12 · she can't help laughing
shot({ id: 'laugh', dur: 1.1,
  setup() { this.bg = streetCloseBG(-150, -110); },
  draw(ctx, lt) {
    const env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    const base = girlSquat({ lean: 0.15, hip: [-6, -31], turn: 0.85, handN: [12, -40], handF: [16, -42], hsN: 'relax' });
    const g = K([[0, deepMerge(base, { head: { yaw: -0.3, pitch: 0.2 }, face: { look: [-0.45, 0.8], mouth: 'press', brow: 0.4 } })],
      [0.25, deepMerge(base, { head: { yaw: -0.3, pitch: 0.22, roll: 0.05 }, face: { look: [-0.45, 0.8], mouth: 'neutral', smile: 0.7, brow: 0.2 } })],
      [0.5, deepMerge(base, { hip: [-6, -32], head: { yaw: -0.2, pitch: 0.1, roll: 0.12 }, face: { smileEye: 1, mouth: 'open', open: 0.85, smile: 0.9, brow: 0.3 }, handN: [10, -66], hsN: 'fist' })],
      [0.8, deepMerge(base, { hip: [-6, -30], head: { yaw: -0.25, pitch: 0.15, roll: 0.06 }, face: { smileEye: 1, mouth: 'open', open: 0.65, smile: 0.9, brow: 0.3 }, handN: [10, -70], hsN: 'fist' })],
      [1.1, deepMerge(base, { hip: [-6, -31.5], head: { yaw: -0.22, pitch: 0.12, roll: 0.1 }, face: { smileEye: 1, mouth: 'open', open: 0.8, smile: 0.9, brow: 0.3 }, handN: [10, -68], hsN: 'fist' })]], tc);
    drawChar(ctx, GIRL, g, { x: 1000, y: 1520, s: 15, facing: 1, env, shadow: false, detail: 2 });
  }
});
// SH13 · she runs to the street with the kite and waves; grandpa pushes up from the chair, rubs his knee;
//        she notices, says nothing, and slows down to wait for him
shot({ id: 'stand', dur: 4.3,
  setup() { this.cam = { x: -95, y: -122, s: 3.25 }; this.bg = buildStreetLayers(this.cam, {}).back; this.canopy = canopyLayer(this.cam); },
  draw(ctx, lt) {
    const cam = this.cam, env = ENV_SHADE(), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    drawCurtain(ctx, cam, 0.1, F.t);
    const k = 1 / cam.s;
    // grandpa: seated (facing left, reel in his near hand) → weight forward, hand on knee, push up → stand → rub knee → walk
    const seat = gpSit(42, { lean: 0.15, turn: 0.55, handN: [30, -64], hsN: 'grip', handF: [38, -54], head: { yaw: 0.6, pitch: 0.05 }, face: { look: [0.6, 0], smile: 0.4 } });
    const fwd = gpSit(42, { lean: 0.75, turn: 0.55, hip: [4, -50], footN: [30, 0], footF: [26, 0], handN: [34, -66], hsN: 'grip', handF: [36, -46], hsF: 'open', head: { yaw: 0.6, pitch: -0.05 }, face: { look: [0.6, -0.1], brow: -0.2, smile: 0.1 } });
    const push = gpSit(42, { lean: 0.62, turn: 0.55, hip: [14, -70], footN: [30, 0], footF: [26, 0], handN: [34, -76], hsN: 'grip', handF: [36, -48], hsF: 'open', head: { yaw: 0.6, pitch: 0 }, face: { look: [0.6, -0.05], brow: -0.4, mouth: 'press' } });
    const up = GP({ hip: [24, -91], lean: 0.12, turn: 0.55, footN: [30, 0], footF: [22, 0], handN: [30, -84], hsN: 'grip', handF: [36, -58], hsF: 'open', head: { yaw: 0.6, pitch: 0.05 }, face: { look: [0.5, 0], brow: -0.3, mouth: 'press' } });
    const rub = (d) => GP({ hip: [24, -90], lean: 0.32, turn: 0.55, footN: [30, 0], footF: [22, 0], handN: [30, -86], hsN: 'grip', handF: [44 + d, -50 + d * 0.5], hsF: 'open', head: { yaw: 0.6, pitch: -0.15 }, face: { look: [0.5, -0.4], brow: -0.1, smile: 0.15 } });
    let gp = K([[0, seat], [1.0, seat], [1.5, fwd], [2.2, push, 'io'], [2.6, up], [2.8, rub(0)], [2.95, rub(3)], [3.1, rub(-1)], [3.25, rub(3)], [3.45, rub(0)], [3.7, up]], tc);
    let gx = ST.chair[0] - 0;
    if (tc > 3.7) { // slow walk towards her
      const p = (tc - 3.7) * 0.8, wk = gait(GRANDPA, p, { stride: 30 });
      gp = deepMerge(up, deepMerge(wk, { handN: [30, -84], hsN: 'grip', handF: wk.handF, head: { yaw: 0.6, pitch: 0.05 }, face: { smile: 0.35, mouth: 'neutral' } }));
      gx -= (tc - 3.7) * 30 * 0.8 * 2 * 0.95;
    }
    const gsp = toScr(cam, [gx, ST.chair[1]]);
    if (tc <= 2.2) {
      // chair is part of the background; reel drawn at his near hand
    }
    const ginfo = drawChar(ctx, GRANDPA, gp, { x: gsp[0], y: gsp[1], s: cam.s, facing: -1, env, shadowA: 0.16 });
    const rh = ginfo.toScreen(ginfo.r.wrN);
    drawReelSmall(ctx, add2(rh, [-6, 6]), cam.s * 0.9, F.t * 0, env, 0.3);
    // the girl: runs out to the street (left), turns, waves; notices; walks back slowly to wait
    let gxW, g;
    const kiteHeld = (pose) => pose;
    if (tc < 1.05) {
      const p = tc * 2.4, rn = gait(GIRL, p, { run: 1 });
      g = G(deepMerge(rn, { handN: rn.handN, handF: [10, -140], elbowN: 3, elbowF: 2, hsN: 'relax', hsF: 'grip', head: { yaw: 0.75, pitch: 0.05 }, face: { look: [0.5, 0], smile: 0.6, open: 0.2 }, hairWind: 0.5, clothWind: 0.6 }));
      gxW = -20 - tc * 230;
    } else {
      const wave = smooth(remap(tc, 1.35, 1.6)) * (1 - smooth(remap(tc, 2.55, 2.85)));
      const wv = Math.sin((tc - 1.35) * 13) * wave;
      const notice = smooth(remap(tc, 2.5, 2.9));
      const turn = smooth(remap(tc, 1.05, 1.35));
      g = G({ hip: [0, -62.5], turn: lerp(0.4, 0.8, turn), handF: [8, -138], hsF: 'grip', elbowF: 2,
        handN: [lerp(4, -6 + wv * 4, wave), lerp(-55, -142, wave)], elbowN: wave > 0.3 ? 2 : 0, hsN: wave > 0.3 ? 'wave' : 'relax',
        head: { yaw: lerp(0.6, 0.65, turn), pitch: lerp(0.05, -0.05, notice), roll: notice * 0.12 }, face: { look: [0.7, -notice * 0.2], smile: lerp(0.8, 0.1, notice), open: wave * 0.35, brow: notice * 0.35, mouth: 'neutral' } });
      gxW = -20 - 1.05 * 230;
      if (tc > 3.25) { // slow, small steps back towards him
        const p = (tc - 3.25) * 0.75, wk = gait(GIRL, p, { stride: 16 });
        g = deepMerge(g, deepMerge(wk, { handN: wk.handN, hsN: 'relax', handF: [8, -138], hsF: 'grip', head: { yaw: 0.65, pitch: 0, roll: 0.05 }, face: { look: [0.7, 0], smile: 0.3, brow: 0.15 } }));
        gxW += (tc - 3.25) * 16 * 0.75 * 2;
      }
    }
    const facingG = tc < 1.2 ? -1 : 1;
    const gpos = toScr(cam, [gxW, 40]);
    const info = drawChar(ctx, GIRL, g, { x: gpos[0], y: gpos[1], s: cam.s, facing: facingG, env });
    // the kite carried in her far arm
    const hf = info.toScreen(info.r.wrF);
    drawKite(ctx, { x: hf[0] + facingG * 4, y: hf[1] - 24 * cam.s * 0.92, s: cam.s * 0.92, rot: facingG * 0.12, sx: 0.62, patch: 1, sun: 1, line: 1.3, tint: hex('#c8d8d8'), tremble: 0.3, billow: 0.8 });
    if (gp.propFront) { }
    ctx.drawImage(this.canopy, 0, 0);
  }
});
