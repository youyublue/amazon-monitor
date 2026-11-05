'use strict';
// ───────────────────────── characters: rig, cel painting, faces ─────────────────────────
// Character-local units are centimetres, y down, origin on the ground under the character.
// The body is drawn facing +x and mirrored for facing = -1; the head is drawn unmirrored using a world yaw,
// so asymmetric details (the girl's red hair clip, the knee scratch) stay on the correct side.

const GIRL = {
  id: 'girl', headR: 9.4, neck: 4.4, neckW: 5.0, torso: 32, shoulderW: 24, chestD: 13.5, waistW: 19, hipW: 21, hipD: 14.5,
  upperArm: 19.5, foreArm: 17.5, hand: 10, thigh: 30, shin: 29, foot: 16.5, ankle: 5,
  armW: [6.6, 5.0, 4.3], legW: [11.4, 7.6, 5.7],
  col: {
    skin: '#f6cfae', skinSh: '#dba08f', line: '#5b3328', hair: '#2b2224', hairSh: '#18151c', hairHi: '#5c4a4f',
    shirt: '#f6e4a2', shirtSh: '#cfbd93', shirtLine: '#7d6540', shorts: '#2e3e5f', shortsSh: '#1f2944', shortsLine: '#141a2c',
    sandal: '#8a5b3c', sandalSh: '#5f3d2b', strap: '#9c6a46', clip: '#e2322b', lip: '#d9766a', blush: '#f2a294', eye: '#2a1d1f'
  }
};
const GRANDPA = {
  id: 'grandpa', headR: 10.2, neck: 6.2, neckW: 7.2, torso: 48, shoulderW: 36, chestD: 19.5, waistW: 31, hipW: 31, hipD: 20,
  upperArm: 29, foreArm: 26, hand: 17, thigh: 43, shin: 41.5, foot: 25, ankle: 7,
  armW: [9.4, 7.2, 5.8], legW: [18.5, 14, 12.6],
  col: {
    skin: '#dca57f', skinSh: '#b47b67', line: '#4d2b22', hair: '#dedbd3', hairSh: '#a9aab6', hairHi: '#f7f4ec',
    shirt: '#5f7ba3', shirtSh: '#465d85', shirtLine: '#26344e', cuff: '#89a2c2', trousers: '#4f5056', trousersSh: '#37383f', trousersLine: '#1c1c22',
    shoe: '#27262a', shoeSh: '#141318', sole: '#e9e4d8', lip: '#b8746a', blush: '#d9917e', eye: '#231a19'
  }
};

// environment lighting for characters
function charEnv(o = {}) {
  return Object.assign({
    L: norm2([-0.55, -0.8]),            // direction towards the light, screen space
    tint: [255, 255, 255],              // multiplies every base colour
    shade: hex('#7a8fb0'),              // cool shadow bias
    shadeAmt: 0.25,
    rim: null, rimW: 0,                 // warm rim light colour (array) and width in cm
    shadowD: 1.0,                       // scales cel shadow offsets
    lineTint: null
  }, o);
}
function palette(ch, env) {
  const p = {};
  for (const k in ch.col) p[k] = mulc(hex(ch.col[k]), env.tint);
  const sh = (b, s) => rgb(mixc(mulc(hex(ch.col[s] || ch.col[b]), env.tint), mulc(env.shade, env.tint), env.shadeAmt));
  const part = (b, s) => ({ base: rgb(p[b]), sh: sh(b, s), rim: env.rim ? rgb(mixc(p[b], env.rim, 0.65)) : null });
  return {
    raw: p,
    skin: part('skin', 'skinSh'), hair: part('hair', 'hairSh'), shirt: part('shirt', 'shirtSh'),
    shorts: ch.col.shorts ? part('shorts', 'shortsSh') : null, trousers: ch.col.trousers ? part('trousers', 'trousersSh') : null,
    sandal: ch.col.sandal ? part('sandal', 'sandalSh') : null, shoe: ch.col.shoe ? part('shoe', 'shoeSh') : null,
    line: rgb(p.line), shirtLine: rgb(p.shirtLine), legLine: rgb(p.shortsLine || p.trousersLine),
    cuff: p.cuff ? rgb(p.cuff) : null, sole: p.sole ? rgb(p.sole) : null, clip: rgb(mulc(hex('#e2322b'), env.tint.map(v => Math.min(255, v * 1.05)))),
    eye: rgb(p.eye), lip: rgb(p.lip), blush: p.blush, hairHi: rgb(p.hairHi), strap: p.strap ? rgb(p.strap) : null
  };
}

// default poses
function standPose(ch) {
  const hipY = -(ch.ankle + ch.shin + ch.thigh) + 1.2;
  return {
    hip: [0, hipY], lean: 0, turn: 0.45, chest: 0,
    head: { yaw: 0.55, pitch: 0, roll: 0 },
    face: { eyes: 1, look: [0.3, 0], brow: 0, mouth: 'neutral', open: 0, smile: 0.15 },
    handN: [-4.5, hipY + 9], handF: [3, hipY + 8], elbowN: -1, elbowF: -1, hsN: 'relax', hsF: 'relax', wristN: 0, wristF: 0,
    footN: [-5, 0], footF: [5, 0], toeN: 0, toeF: 0,   // toe: 0 flat, 1 on tiptoe
    hairWind: 0, clothWind: 0, sit: 0
  };
}

function solveRig(ch, P) {
  const r = {};
  r.hip = P.hip;
  const lean = P.lean || 0, tn = clamp(P.turn ?? 0.45);
  r.chestC = add2(P.hip, rot2([0, -ch.torso * 0.55], lean));
  r.neck = add2(P.hip, rot2([0, -ch.torso], lean + (P.chest || 0) * 0.5));
  const sw = ch.shoulderW * 0.5 * lerp(0.18, 1, tn);
  const shoulderDrop = ch.torso * 0.17;
  const sDir = rot2([1, 0], lean);
  const sBase = add2(r.neck, rot2([0, shoulderDrop], lean));
  r.shN = add2(sBase, mul2(sDir, -sw * 0.8));   // near shoulder sits back (towards -x)
  r.shF = add2(sBase, mul2(sDir, sw * 0.55));
  const hw = ch.hipW * 0.5 * lerp(0.15, 0.85, tn);
  const hDir = rot2([1, 0], lean * 0.3);
  r.hipN = add2(P.hip, mul2(hDir, -hw * 0.6));
  r.hipF = add2(P.hip, mul2(hDir, hw * 0.45));
  // pole-vector IK: of the two possible joints, take the one nearer a pole point (stable, interpolatable)
  const pick = (a, t, l1, l2, pole) => {
    const s1 = ik(a, t, l1, l2, 1), s2 = ik(a, t, l1, l2, -1);
    return len2(sub2(s1.j, pole)) <= len2(sub2(s2.j, pole)) ? s1 : s2;
  };
  const armPole = (sh, code, custom) => add2(sh, custom || (code === 1 ? [34, 6] : code === 2 ? [22, -30] : code === 3 ? [4, 40] : [-30, 26]));
  // a raised arm lifts its shoulder a little
  const lift = (sh, hand) => { const u = clamp((sh[1] - hand[1]) / (ch.upperArm + ch.foreArm)); return add2(sh, [0, -u * ch.torso * 0.07]); };
  if (!P.armFK) { r.shN = lift(r.shN, P.handN); r.shF = lift(r.shF, P.handF); }
  let a;
  if (P.armFK) {
    // forward kinematics: the arm swings from the shoulder like a pendulum, the forearm follows.
    // angles in radians from hanging straight down, + = forward; elbow bend is added on top.
    const fk = (sh, [as, ae]) => { const a1 = as + lean * 0.5, el = add2(sh, [Math.sin(a1) * ch.upperArm, Math.cos(a1) * ch.upperArm]), a2 = a1 + ae; return [el, add2(el, [Math.sin(a2) * ch.foreArm, Math.cos(a2) * ch.foreArm])]; };
    if (P.armFK.N) [r.elN, r.wrN] = fk(r.shN, P.armFK.N);
    else { r.shN = lift(r.shN, P.handN); a = pick(r.shN, P.handN, ch.upperArm, ch.foreArm, armPole(r.shN, P.elbowN, P.poleN)); r.elN = a.j; r.wrN = a.t; }
    if (P.armFK.F) [r.elF, r.wrF] = fk(r.shF, P.armFK.F);
    else { r.shF = lift(r.shF, P.handF); a = pick(r.shF, P.handF, ch.upperArm, ch.foreArm, armPole(r.shF, P.elbowF, P.poleF)); r.elF = a.j; r.wrF = a.t; }
  } else {
    a = pick(r.shN, P.handN, ch.upperArm, ch.foreArm, armPole(r.shN, P.elbowN, P.poleN)); r.elN = a.j; r.wrN = a.t;
    a = pick(r.shF, P.handF, ch.upperArm, ch.foreArm, armPole(r.shF, P.elbowF, P.poleF)); r.elF = a.j; r.wrF = a.t;
  }
  const anN = [P.footN[0] - ch.foot * 0.12, P.footN[1] - ch.ankle - (P.toeN || 0) * ch.foot * 0.36];
  const anF = [P.footF[0] - ch.foot * 0.12, P.footF[1] - ch.ankle - (P.toeF || 0) * ch.foot * 0.36];
  const kp = h => add2(h, P.kneeBack ? [-60, 10] : [70, -6]);
  a = pick(r.hipN, anN, ch.thigh, ch.shin, kp(r.hipN)); r.knN = a.j; r.anN = a.t;
  a = pick(r.hipF, anF, ch.thigh, ch.shin, kp(r.hipF)); r.knF = a.j; r.anF = a.t;
  r.headBase = add2(r.neck, rot2([0, -ch.neck], lean + (P.head.roll || 0) * 0.5));
  return r;
}
function dotp(a, b) { return a[0] * b[0] + a[1] * b[1]; }

// ── limb helpers ──
function limbCenter(a, j, b, n = 9) {
  // soft bend through the joint (not a stiff hinge)
  const c1 = lerp2(a, j, 0.78), c2 = lerp2(j, b, 0.22);
  const p1 = quadPts(a, lerp2(a, j, 0.6), c1, 4), p2 = quadPts(c1, j, c2, 4), p3 = quadPts(c2, lerp2(j, b, 0.4), b, 4);
  return p1.concat(p2.slice(1), p3.slice(1));
}
function limbWidths(ws) { return t => t < 0.5 ? lerp(ws[0], ws[1], smooth(t / 0.5)) : lerp(ws[1], ws[2], smooth((t - 0.5) / 0.5)); }

function drawPart(ctx, pts, col, env, lw, o = {}) {
  cel(ctx, pts, col, o.L || env.Ll, { d: (o.d ?? 2.4) * env.shadowD, r: env.rim ? (o.r ?? env.rimW) : 0, extra: o.extra });
  if (lw > 0) inkClosed(ctx, boilPts(pts, o.boil ?? 0.06, F.draw * 7 + (o.seed || 1)), { w: lw * (o.lw ?? 1), color: o.line || env.lineC, seed: (o.seed || 1) + F.draw * 3, parts: o.parts ?? 2 });
}

// medium-scale hand: wrist point, direction angle, shape. Drawn as a clean mitten (fingers suggested by
// separation lines) so small hands read as hands, not claws.
const HAND_SHAPES = {
  relax: { m: [[0, -2.0], [3.4, -2.45], [6.3, -2.35], [8.3, -1.7], [9.3, -0.3], [9.0, 1.3], [7.6, 2.3], [4.6, 2.6], [1.2, 2.35], [0, 2.0]], th: [[1.2, -1.9], [3.4, -3.2], [5.3, -3.1], [5.0, -2.2]], lines: [[6.4, -1.1, 8.6, -0.9], [6.6, 0.1, 8.9, 0.4], [6.3, 1.2, 8.3, 1.5]] },
  open: { m: [[0, -2.0], [3.6, -2.3], [6.6, -2.1], [9.6, -1.6], [10.4, -0.3], [10.1, 1.1], [7.0, 2.2], [4.0, 2.5], [1.2, 2.3], [0, 2.0]], th: [[1.4, -1.9], [4.0, -4.2], [5.6, -4.3], [4.8, -2.3]], lines: [[6.6, -1.0, 9.8, -0.9], [6.8, 0.2, 10.1, 0.3], [6.6, 1.3, 9.5, 1.3]] },
  wave: { m: [[0, -2.0], [3.6, -2.4], [6.0, -2.6], [9.4, -3.4], [10.3, -1.4], [10.4, 0.6], [9.6, 2.6], [6.2, 2.5], [4.0, 2.6], [1.2, 2.3], [0, 2.0]], th: [[1.4, -1.9], [4.0, -4.6], [5.6, -4.8], [4.8, -2.3]], lines: [[6.2, -1.2, 9.8, -1.9], [6.4, 0.1, 10.2, -0.2], [6.3, 1.3, 9.9, 1.6]] },
  grip: { m: [[0, -2.2], [3.2, -2.6], [5.8, -2.6], [7.4, -2.0], [7.9, -0.4], [7.6, 1.4], [6.4, 2.5], [3.4, 2.8], [0.8, 2.4], [0, 2.0]], th: [[1.4, -2.0], [3.9, -3.2], [6.6, -2.8], [6.8, -2.0], [4.3, -1.6]], lines: [[5.6, -1.4, 7.3, -1.2], [5.7, 0, 7.6, 0.1], [5.6, 1.3, 7.2, 1.5]] },
  point: { m: [[0, -2.2], [3.2, -2.6], [5.8, -2.6], [7.0, -1.4], [10.6, -1.3], [10.9, -0.5], [7.2, -0.2], [7.6, 1.4], [6.4, 2.5], [3.4, 2.8], [0.8, 2.4], [0, 2.0]], th: [[1.4, -2.0], [3.9, -3.0], [6.0, -2.5], [4.3, -1.6]], lines: [[5.7, 0.8, 7.4, 1.0]] },
  pinch: { m: [[0, -2.2], [3.2, -2.6], [6.0, -2.4], [8.2, -1.6], [8.6, -0.4], [7.8, 1.4], [6.4, 2.5], [3.4, 2.8], [0.8, 2.4], [0, 2.0]], th: [[1.4, -2.0], [4.2, -3.0], [7.8, -2.0], [8.0, -1.2], [4.6, -1.5]], lines: [[5.8, 0.2, 7.6, 0.3], [5.7, 1.4, 7.2, 1.6]] }
};
HAND_SHAPES.fist = HAND_SHAPES.grip;
function drawHandM(ctx, ch, pal, env, lw, wr, dir, shape, o = {}) {
  const H = HAND_SHAPES[shape] || HAND_SHAPES.relax, k = ch.hand / 10;
  ctx.save(); ctx.translate(wr[0], wr[1]); ctx.rotate(dir); ctx.scale(k, k * (o.flip ? -1 : 1));
  const Ll = rot2(env.Ll, -dir); if (o.flip) Ll[1] = -Ll[1];
  const envl = Object.assign({}, env, { Ll });
  const th = catmull(H.th, true, 3), m = catmull(H.m, true, 3);
  // the thumb sits on the far side of the palm for the far hand, in front for the near hand
  if (o.flip) drawPart(ctx, th, pal.skin, envl, lw / k * 0.85, { d: 0.5, seed: 23 });
  drawPart(ctx, m, pal.skin, envl, lw / k, { d: 0.9, seed: 21 });
  for (const [x0, y0, x1, y1] of H.lines) ink(ctx, [[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2 + 0.1], [x1, y1]], { w: lw / k * 0.55, color: env.lineC, alpha: 0.75, taper: [0.5, 0.2] });
  if (!o.flip) drawPart(ctx, th, pal.skin, envl, lw / k * 0.85, { d: 0.5, seed: 23 });
  if (ch.id === 'grandpa' && (shape === 'grip' || shape === 'fist')) for (let i = 0; i < 3; i++) ink(ctx, [[3.4 + i * 0.5, -0.6 + i * 1.1], [4.3 + i * 0.5, -0.3 + i * 1.1]], { w: lw / k * 0.4, color: env.lineC, alpha: 0.4 });
  ctx.restore();
}

// ── arm (upper arm, forearm, sleeve, hand) ──
function farPal(pal) {
  if (pal._far) return pal._far;
  const d = c => typeof c === 'string' ? c : c;
  const dk = col => ({ base: rgb(mixc(hex2rgbStr(col.base), hex2rgbStr(col.sh), 0.45)), sh: rgb(mulc(hex2rgbStr(col.sh), [228, 228, 236])), rim: col.rim });
  const f = Object.assign({}, pal, { skin: dk(pal.skin), shirt: dk(pal.shirt), shorts: pal.shorts && dk(pal.shorts), trousers: pal.trousers && dk(pal.trousers), sandal: pal.sandal && dk(pal.sandal), shoe: pal.shoe && dk(pal.shoe) });
  return (pal._far = f);
}
function hex2rgbStr(s) { const m = /rgba?\((\d+),(\d+),(\d+)/.exec(s.replace(/\s/g, '')); return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128]; }
function drawArm(ctx, ch, E, lw, pal, sh, el, wr, near, hs, wrist) {
  const isG = ch.id === 'girl';
  if (!near) pal = farPal(pal);
  const ctr = limbCenter(sh, el, wr);
  const shape = tube(ctr, limbWidths(ch.armW));
  drawPart(ctx, shape, pal.skin, E, lw, { d: ch.armW[0] * 0.28, seed: near ? 41 : 43 });
  const sl = isG ? 0.42 : 0.5, sp = quadPts(sh, lerp2(sh, el, sl * 0.5), lerp2(sh, el, sl), 5);
  const sleeve = tube([add2(sp[0], mul2(norm2(sub2(sh, el)), 0.8))].concat(sp), t => lerp(ch.armW[0] * (isG ? 1.15 : 1.2), ch.armW[0] * (isG ? 1.35 : 1.4), t));
  drawPart(ctx, sleeve, pal.shirt, E, lw, { d: ch.armW[0] * 0.35, seed: near ? 45 : 47, line: pal.shirtLine });
  if (!isG) {
    const cb = lerp2(sh, el, sl), d = norm2(sub2(el, sh)), n = perp(d), w = ch.armW[0] * 0.8;
    const band = [add2(cb, mul2(n, w)), add2(add2(cb, mul2(n, w)), mul2(d, -3.2)), add2(add2(cb, mul2(n, -w)), mul2(d, -3.2)), add2(cb, mul2(n, -w))];
    drawPart(ctx, catmull(band, true, 2), { base: pal.cuff, sh: pal.shirt.base, rim: pal.shirt.rim }, E, lw * 0.8, { d: 1, seed: near ? 48 : 49, line: pal.shirtLine });
  }
  const dir = Math.atan2(wr[1] - el[1], wr[0] - el[0]) + (wrist || 0);
  drawHandM(ctx, ch, pal, E, lw, wr, dir, hs, { flip: !near });
}
// ── body ──
function drawBody(ctx, ch, P, env, lw, pal, r) {
  const E = env;
  const isG = ch.id === 'girl';
  const leg = isG ? pal.shorts : pal.trousers;
  const arm = (sh, el, wr, near, hs, wrist) => drawArm(ctx, ch, E, lw, pal, sh, el, wr, near, hs, wrist);
  const legDraw = (hp, kn, an, near, toe) => {
    const pal0 = pal; if (!near) pal = farPal(pal0);
    const leg = isG ? pal.shorts : pal.trousers;
    // foot
    const fdir = toe ? 0.62 * toe : 0;
    const ctrF = [an, add2(an, rot2([ch.foot * 0.85, ch.ankle * 0.7], fdir))];
    const footPts = (() => {
      const a = an, f = ch.foot, h = ch.ankle;
      const base = [[-f * 0.18, -h * 0.4], [f * 0.25, -h * 0.55], [f * 0.62, -h * 0.25], [f * 0.86, h * 0.25], [f * 0.8, h * 0.95], [f * 0.2, h * 1.0], [-f * 0.22, h * 0.9], [-f * 0.26, h * 0.2]];
      return catmull(base.map(p => add2(a, rot2(p, fdir))), true, 3);
    })();
    if (isG) {
      drawPart(ctx, footPts, pal.skin, E, lw, { d: 1.2, seed: near ? 51 : 53 });
      // sandal: sole + straps
      const sole = catmull([[-ch.foot * 0.27, ch.ankle * 0.75], [ch.foot * 0.85, ch.ankle * 0.75], [ch.foot * 0.9, ch.ankle * 1.18], [-ch.foot * 0.27, ch.ankle * 1.18]].map(p => add2(an, rot2(p, fdir))), true, 2);
      drawPart(ctx, sole, pal.sandal, E, lw * 0.8, { d: 0.8, seed: near ? 55 : 57 });
      for (const [x0, x1] of [[0.25, 0.42], [0.55, 0.72]]) {
        const s0 = add2(an, rot2([ch.foot * x0, -ch.ankle * 0.35], fdir)), s1 = add2(an, rot2([ch.foot * x1, ch.ankle * 0.8], fdir));
        ink(ctx, [s0, lerp2(s0, s1, .5), s1], { w: 2.1, color: pal.strap, taper: [0, 0], min: 1, press: 0 });
      }
      const ank = add2(an, [-ch.foot * 0.05, -ch.ankle * 0.2]);
      ink(ctx, ellipsePts(ank[0], ank[1], 2.6, 0.9, 10, fdir).concat([[ank[0] + 2.6, ank[1]]]), { w: 1.5, color: pal.strap, taper: [0, 0], min: 1, press: 0 });
    } else {
      drawPart(ctx, footPts, pal.shoe, E, lw, { d: 1.6, seed: near ? 51 : 53 });
      const sole = [[-ch.foot * 0.26, ch.ankle * 0.82], [ch.foot * 0.84, ch.ankle * 0.82], [ch.foot * 0.8, ch.ankle * 1.1], [-ch.foot * 0.24, ch.ankle * 1.1]].map(p => add2(an, rot2(p, fdir)));
      fillPoly(ctx, catmull(sole, true, 2), pal.sole); ink(ctx, [sole[3], sole[2]], { w: lw * 0.8, color: env.lineC });
    }
    const ctr = limbCenter(hp, kn, an);
    if (isG) {
      const shape = tube(ctr, limbWidths(ch.legW));
      drawPart(ctx, shape, pal.skin, E, lw, { d: ch.legW[0] * 0.25, seed: near ? 61 : 63 });
      if (near === (P.facing > 0)) { // small old scratch on her right knee
        const k = add2(kn, [1.2, 0.6]);
        ink(ctx, [[k[0] - 1.0, k[1] - 0.6], [k[0] + 0.2, k[1]], [k[0] + 1.2, k[1] + 0.5]], { w: 0.5, color: 'rgba(196,92,80,0.85)', taper: [0.3, 0.3] });
      }
      // shorts leg
      const sp = quadPts(hp, lerp2(hp, kn, 0.25), lerp2(hp, kn, 0.45), 5);
      const sh = tube([add2(sp[0], mul2(norm2(sub2(hp, kn)), 2))].concat(sp), t => lerp(ch.legW[0] * 1.12, ch.legW[0] * 1.2, t));
      drawPart(ctx, sh, leg, E, lw, { d: ch.legW[0] * 0.3, seed: near ? 65 : 67, line: pal.legLine });
    } else {
      const ctr2 = ctr.slice(); ctr2[0] = add2(ctr2[0], mul2(norm2(sub2(hp, kn)), 3));
      const shape = tube(ctr2, limbWidths(ch.legW));
      drawPart(ctx, shape, leg, E, lw, { d: ch.legW[0] * 0.3, seed: near ? 61 : 63, line: pal.legLine });
      // a crease at the knee
      const kd = norm2(sub2(an, hp));
      ink(ctx, [add2(kn, mul2(perp(kd), -3)), add2(kn, add2(mul2(perp(kd), 2), mul2(kd, 2)))], { w: lw * 0.6, color: pal.legLine, taper: [0.4, 0.4] });
    }
    pal = pal0;
  };

  // far side first
  arm(r.shF, r.elF, r.wrF, false, P.hsF, P.wristF);
  legDraw(r.hipF, r.knF, r.anF, false, P.toeF);
  // torso / shirt
  const lean = P.lean || 0, tn = clamp(P.turn ?? 0.45);
  const fw = lerp(ch.chestD * 0.5, ch.shoulderW * 0.42, tn), bw = lerp(ch.chestD * 0.5, ch.shoulderW * 0.5, tn);
  const hipF = lerp(ch.hipD * 0.5, ch.hipW * 0.45, tn), hipB = lerp(ch.hipD * 0.55, ch.hipW * 0.5, tn);
  const T = ch.torso, cw = P.clothWind || 0, tt = F.t;
  const flap = cw * Math.sin(tt * 9) * 0.8;
  const tl = [ // torso-local (x forward, y up from hip), then rotated by lean
    [-ch.neckW * 0.6, -T], [ch.neckW * 0.55, -T * 1.0], [fw * 0.62, -T * 0.92], [fw * 0.92, -T * 0.82], [fw * 1.0, -T * 0.64], [fw * 0.98, -T * 0.4],
    [fw * (isG ? 0.95 : 1.06), -T * 0.18], [hipF * 1.06 + flap * 0.5, T * (isG ? 0.12 : 0.17)], [-hipB * 0.2, T * (isG ? 0.16 : 0.2) + flap],
    [-hipB * 1.05 - cw * 1.6, T * (isG ? 0.1 : 0.15)], [-hipB * 0.98, -T * 0.25], [-bw * 1.0, -T * 0.6], [-bw * 0.95, -T * 0.8], [-bw * 0.7, -T * 0.9]];
  const torso = catmull(tl.map(p => add2(P.hip, rot2(p, lean + (p[1] < -T * 0.5 ? (P.chest || 0) * 0.5 : 0)))), true, 3);
  // shorts / trousers seat under the shirt
  const seat = catmull([[-hipB * 0.9, -2], [hipF * 0.95, -2], [hipF * 0.9, T * 0.2], [0, T * 0.26], [-hipB * 0.92, T * 0.2]].map(p => add2(P.hip, rot2(p, lean * 0.4))), true, 3);
  drawPart(ctx, seat, leg, E, lw, { d: 3, seed: 71, line: pal.legLine });
  if (!P.nearLegFront) legDraw(r.hipN, r.knN, r.anN, true, P.toeN);
  drawPart(ctx, torso, pal.shirt, E, lw, { d: ch.chestD * 0.28, seed: 73, line: pal.shirtLine, parts: 3 });
  // shirt details: collar / neckline, buttons, folds
  const nk = add2(P.hip, rot2([0, -T], lean + (P.chest || 0) * 0.5));
  if (isG) {
    ink(ctx, quadPts(add2(nk, rot2([-ch.neckW * 0.7, 0.4], lean)), add2(nk, rot2([0, 2.8], lean)), add2(nk, rot2([ch.neckW * 0.8, 0.2], lean)), 6), { w: lw * 0.7, color: pal.shirtLine });
  } else {
    const c0 = add2(nk, rot2([fw * 0.55, 1], lean)), c1 = add2(nk, rot2([fw * 0.1, 7], lean));
    fillPoly(ctx, [add2(nk, rot2([fw * 0.1, -0.5], lean)), c0, c1], pal.shirt.sh);
    ink(ctx, [add2(nk, rot2([fw * 0.1, -0.5], lean)), c0, c1, add2(nk, rot2([-fw * 0.25, 1.2], lean))], { w: lw * 0.75, color: pal.shirtLine });
    if (!P.back) for (let i = 0; i < 4; i++) { const b = add2(P.hip, rot2([fw * 0.5 * (1 - i * 0.05), -T * (0.78 - i * 0.2)], lean)); fillPoly(ctx, ellipsePts(b[0], b[1], 0.7, 0.7, 8), 'rgba(240,236,226,0.9)'); }
    ink(ctx, [add2(P.hip, rot2([fw * 0.45, -T * 0.85], lean)), add2(P.hip, rot2([fw * 0.42, T * 0.12], lean))], { w: lw * 0.5, color: pal.shirtLine, alpha: 0.6 });
  }
  for (let i = 0; i < 2; i++) {
    const a = add2(P.hip, rot2([-bw * (0.2 + i * 0.35), -T * (0.15 + i * 0.12)], lean)), b = add2(P.hip, rot2([bw * (0.1 + i * 0.2), -T * (0.05 + i * 0.1)], lean));
    ink(ctx, [a, lerp2(a, b, .5), b], { w: lw * 0.5, color: pal.shirtLine, alpha: 0.55, taper: [0.5, 0.5] });
  }
  // near arm (near leg drawn before the shirt unless the pose asks for it in front)
  if (P.nearLegFront) legDraw(r.hipN, r.knN, r.anN, true, P.toeN);
}

// ── head (drawn unmirrored; yawW = world yaw in -1..1, + faces screen right) ──
function projF(theta, lam, phi, R, pitch) {
  const ph = phi + pitch;
  return { x: R * Math.sin(theta + lam) * Math.cos(ph), y: -R * Math.sin(ph) * 1.02, v: Math.cos(theta + lam) * Math.cos(ph), fx: Math.abs(Math.cos(theta + lam)) };
}
function drawHead(ctx, ch, P, env, lw, pal, detail = 1) {
  const isG = ch.id === 'girl', R = ch.headR, f = P.face || {};
  const yawW = clamp((P.head.yaw ?? 0.5) * P.facing, -2, 2), th = yawW * Math.PI / 2, pitch = (P.head.pitch || 0) * 0.5, sgn = Math.sign(yawW) || 1;
  const sy = Math.sin(th);
  const E = env;
  const hw = P.hairWind || 0, t = F.t;
  // HAIR BACK MASS
  if (isG) {
    const back = [];
    for (let i = 0; i <= 24; i++) {
      const a = Math.PI + i / 24 * Math.PI; // top half
      back.push([Math.cos(a) * (R + 1.6) - sy * 1.4, Math.sin(a) * (R + 1.8) - 0.6]);
    }
    const wv = hw * (1 + 0.3 * Math.sin(t * 7));
    back.push([R + 1.4 - sy * 1.4 + wv * 1.0, 3.2], [R + 0.8 - sy * 2 + wv * 2.2, 7.2 + wv * 0.3], [R * 0.3 - sy * 3 + wv * 1.4, 8.6], [-R * 0.3 - sy * 3 + wv, 8.8], [-R - 0.8 - sy * 2 + wv * 2.2, 7.4 - wv * 0.3], [-R - 1.4 - sy * 1.4 + wv, 3.0]);
    const bp = catmull(back, true, 3);
    drawPart(ctx, bp, pal.hair, E, lw, { d: 2.2, seed: 81, line: rgb(hex('#140f12')) });
  }
  // EAR (far ear hidden behind; near ear drawn after face)
  // FACE
  const face = [];
  const jaw = isG ? 0.86 : 0.9, chinY = isG ? R * 1.0 : R * 1.08;
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * TAU; // 0 = right, pi/2 = down
    let x = Math.cos(a) * R, y = Math.sin(a) * R;
    if (y > 0) { // lower face narrows to chin, chin pushed toward the facing side
      const k = y / R;
      x *= lerp(1, jaw * 0.82, k * k);
      y = lerp(y, y * chinY / R, k);
      x += sy * R * 0.18 * k * k;
    }
    // the side of the face toward the yaw gets the cheek/brow profile
    if (Math.sign(Math.cos(a)) === sgn && Math.abs(sy) > 0.35) {
      const k = (Math.abs(sy) - 0.35) / 0.65;
      if (y > -R * 0.2 && y < R * 0.35) x += sgn * k * (isG ? 0.5 : 0.8) * Math.cos((y - R * 0.05) / (R * 0.3) * Math.PI / 2);
    }
    face.push([x, y + (P.head.pitch || 0) * 0.6 * (y > 0 ? y / R : 0)]);
  }
  // nose bump on profile
  if (Math.abs(sy) > 0.55) {
    const k = (Math.abs(sy) - 0.55) / 0.45, nz = projF(th, 0, -0.18 + (isG ? 0 : -0.05), R, pitch);
    let best = 0, bd = 1e9;
    face.forEach((p, i) => { const d = Math.abs(p[1] - nz.y) + (Math.sign(p[0]) !== sgn ? 100 : 0); if (d < bd) { bd = d; best = i; } });
    const nl = (isG ? 1.0 : 2.2) * k;
    face[best] = [face[best][0] + sgn * nl, face[best][1] + 0.4];
  }
  const faceRaw = face.slice();
  const fp = catmull(face, true, 2);
  drawPart(ctx, fp, pal.skin, E, lw, { d: R * 0.22, seed: 91, parts: 3 });
  // features
  const feat = (lam, phi) => projF(th, lam, phi, R * 0.98, pitch);
  // blush
  if (isG || detail > 1) for (const s of [-1, 1]) {
    const c = feat(s * 0.62, -0.28); if (c.v > 0.05) { ctx.globalAlpha = 0.35 * c.v; fillPoly(ctx, ellipsePts(c.x, c.y, 2.0 * c.fx + 0.4, 1.1, 12), rgb(pal.blush)); ctx.globalAlpha = 1; }
  }
  // eyes
  const eyeLam = isG ? 0.44 : 0.4, eyePhi = isG ? -0.06 : 0.02;
  const open = clamp(f.eyes ?? 1), look = f.look || [0, 0], smileEye = f.smileEye || 0;
  for (const s of [-1, 1]) {
    const c = feat(s * eyeLam, eyePhi);
    if (c.v < 0.08) continue;
    const ew = (isG ? 1.35 : 1.2) * (0.25 + 0.75 * c.fx), eh = isG ? 1.75 : 1.15;
    const cx = c.x + look[0] * 0.55 * c.fx, cy = c.y - look[1] * 0.5;
    if (open < 0.2 || smileEye > 0.6) {
      // closed / smiling eye arc
      const arc = smileEye > 0.6 ? quadPts([cx - ew, cy + 0.3], [cx, cy - 1.2], [cx + ew, cy + 0.3], 6) : quadPts([cx - ew, cy], [cx, cy + 0.6], [cx + ew, cy], 6);
      ink(ctx, arc, { w: lw * 1.1, color: pal.eye, taper: [0.3, 0.3] });
    } else {
      const e = ellipsePts(cx, cy + (1 - open) * eh * 0.5, ew, eh * open, 14);
      fillPoly(ctx, e, pal.eye);
      if (detail >= 1) { // catch light
        fillPoly(ctx, ellipsePts(cx + ew * 0.3 - E.Ll[0] * 0.2, cy - eh * 0.35 * open, ew * 0.32, eh * 0.22 * open, 8), 'rgba(255,255,255,0.92)');
      }
      // upper lid
      ink(ctx, quadPts([cx - ew * 1.35, cy - eh * open * 0.7 + 0.1], [cx, cy - eh * open * 1.25 - 0.1], [cx + ew * 1.4, cy - eh * open * 0.6], 6), { w: lw * (isG ? 1.0 : 1.2), color: pal.eye, taper: [0.25, 0.4] });
    }
    // brow
    const b = feat(s * (eyeLam + 0.03), eyePhi + (isG ? 0.3 : 0.27) + (f.brow || 0) * 0.07);
    if (b.v > 0.08) {
      const bw2 = (isG ? 1.6 : 2.0) * (0.3 + 0.7 * b.fx), tilt = (f.browTilt || 0) * s * (yawW >= 0 ? 1 : 1);
      ink(ctx, [[b.x - bw2, b.y + 0.25 + tilt * 0.4], [b.x, b.y - 0.3], [b.x + bw2, b.y + 0.2 - tilt * 0.4]], { w: lw * (isG ? 0.8 : 2.3), color: isG ? pal.eye : rgb(hex('#7d7a77')), taper: [0.2, 0.5] });
      if (!isG && detail >= 1) ink(ctx, quadPts([c.x - ew * 1.1, c.y + eh * 0.95], [c.x, c.y + eh * 1.45], [c.x + ew * 1.1, c.y + eh * 0.9], 5), { w: lw * 0.45, color: env.lineC, alpha: 0.5, taper: [0.4, 0.4] });
    }
    if (!isG && detail >= 1) { // crow's feet
      const cf = feat(s * (eyeLam + 0.28), eyePhi - 0.02);
      if (cf.v > 0.1) for (let k = -1; k <= 1; k++) ink(ctx, [[cf.x - s * 0.2, cf.y + k * 0.7], [cf.x + s * 1.2 * cf.fx, cf.y + k * 1.0]], { w: lw * 0.45, color: env.lineC, alpha: 0.6, taper: [0.4, 0.4] });
    }
  }
  // nose
  const n = feat(0, isG ? -0.24 : -0.22);
  if (n.v > 0) {
    if (Math.abs(sy) < 0.55) ink(ctx, [[n.x - sgn * 0.4, n.y - (isG ? 0.6 : 1.8)], [n.x + sgn * 0.3, n.y + 0.2], [n.x - sgn * 0.5, n.y + 0.6]], { w: lw * 0.7, color: env.lineC, taper: [0.5, 0.2] });
    if (!isG) ink(ctx, quadPts([n.x - sgn * 1.6, n.y + 0.2], [n.x - sgn * 1.1, n.y + 1.1], [n.x - sgn * 0.2, n.y + 0.8], 5), { w: lw * 0.6, color: env.lineC, alpha: 0.8, taper: [0.3, 0.3] });
    else ink(ctx, [[n.x - sgn * 0.6, n.y + 0.5], [n.x - sgn * 0.1, n.y + 0.7]], { w: lw * 0.6, color: env.lineC, taper: [0.2, 0.4] });
  }
  if (!isG) { // nasolabial folds & forehead lines
    for (const s of [-1, 1]) {
      const a = feat(s * 0.2, -0.22), b = feat(s * 0.3, -0.48);
      if (a.v > 0.15) ink(ctx, [[a.x, a.y], [b.x + s * 0.4 * a.fx, (a.y + b.y) / 2], [b.x, b.y]], { w: lw * 0.55, color: env.lineC, alpha: 0.65, taper: [0.4, 0.4] });
    }
    for (let k = 0; k < 2; k++) { const a = feat(-0.28, 0.5 + k * 0.09), b = feat(0.28, 0.5 + k * 0.09); if (a.v > 0 || b.v > 0) ink(ctx, quadPts([a.x, a.y], [(a.x + b.x) / 2, (a.y + b.y) / 2 - 0.5], [b.x, b.y], 6), { w: lw * 0.45, color: env.lineC, alpha: 0.45, taper: [0.4, 0.4] }); }
  }
  // mouth
  const m = feat(0, isG ? -0.5 : -0.56);
  if (m.v > 0) {
    const mw = (isG ? 1.7 : 2.4) * (0.35 + 0.65 * m.fx), smile = f.smile || 0, op = f.open || 0, mx = m.x - sgn * (1 - m.fx) * 0.3;
    if (f.mouth === 'press') {
      ink(ctx, [[mx - mw * 0.8, m.y + 0.25], [mx, m.y - 0.05], [mx + mw * 0.8, m.y + 0.25]], { w: lw * 1.0, color: env.lineC, taper: [0.3, 0.3] });
      ink(ctx, [[mx - mw * 0.4, m.y + 0.9], [mx + mw * 0.4, m.y + 0.9]], { w: lw * 0.45, color: env.lineC, alpha: 0.5, taper: [0.4, 0.4] });
    } else if (op > 0.05) {
      const mo = catmull([[mx - mw, m.y - smile * 0.5], [mx, m.y - 0.3], [mx + mw, m.y - smile * 0.5], [mx + mw * 0.6, m.y + op * 1.6], [mx, m.y + op * 2.4], [mx - mw * 0.6, m.y + op * 1.6]], true, 3);
      fillPoly(ctx, mo, rgb(hex('#7a2f2c'))); fillPoly(ctx, ellipsePts(mx, m.y + op * 1.7, mw * 0.5, op * 0.6, 10), rgb(mixc(hex('#d9766a'), [255, 255, 255], 0.1)));
      inkClosed(ctx, mo, { w: lw * 0.8, color: env.lineC, seed: 5 });
    } else {
      ink(ctx, quadPts([mx - mw, m.y - smile * 0.9], [mx, m.y + smile * 0.9 + 0.1], [mx + mw, m.y - smile * 0.9], 6), { w: lw * 0.9, color: env.lineC, taper: [0.35, 0.35] });
    }
  }
  // near ear
  for (const s of [-1, 1]) {
    const e = feat(s * 1.52, -0.08);
    if (e.v > -0.05 && Math.abs(e.x) < R * 0.98) {
      const ew = (isG ? 1.6 : 2.2) * (0.35 + 0.65 * Math.abs(Math.sin(th + s * 1.52 - Math.PI / 2 * s)) ), eh = isG ? 2.6 : 3.6;
      const ear = ellipsePts(e.x, e.y + 0.5, Math.max(1.0, ew), eh, 14);
      drawPart(ctx, ear, pal.skin, E, lw * 0.8, { d: 0.6, seed: 95 + s });
      ink(ctx, quadPts([e.x - s * 0.1, e.y - 1], [e.x + s * 0.5 * Math.sign(e.x || 1), e.y + 0.4], [e.x, e.y + 1.8], 5), { w: lw * 0.5, color: env.lineC, alpha: 0.7 });
    }
  }
  // HAIR FRONT — region bounded by a hairline drawn on the head sphere
  const hl = hairline(ch, th, R, pitch, hw, t);
  const hairShape = catmull(faceRaw.map(p => [p[0] * 1.07, (p[1] < 0 ? p[1] * 1.1 - 0.5 : p[1] * 1.04)]), true, 2);
  // soft shadow the hair casts on the forehead
  ctx.save(); ctx.beginPath(); tracePoly(ctx, fp); ctx.clip();
  ctx.fillStyle = pal.skin.sh; ctx.globalAlpha = 0.85; ctx.beginPath(); tracePoly(ctx, shiftPts(hl.poly, -E.Ll[0] * 0.6, 1.0 + (isG ? 0.5 : 0))); ctx.fill(); ctx.globalAlpha = 1;
  ctx.restore();
  ctx.save(); ctx.beginPath(); tracePoly(ctx, hl.poly); ctx.clip();
  const hairLine = isG ? rgb(hex('#140f12')) : rgb(hex('#7a787c'));
  drawPart(ctx, hairShape, pal.hair, E, lw * (isG ? 1 : 0.8), { d: isG ? 1.8 : 1.4, seed: 97, line: hairLine, parts: 3 });
  ctx.restore();
  ink(ctx, boilPts(hl.line, 0.05, F.draw + 3), { w: lw * (isG ? 0.9 : 0.6), color: hairLine, taper: [0.08, 0.08], min: 0.4, seed: 98 });
  // strands / texture
  ctx.save(); ctx.beginPath(); tracePoly(ctx, hl.poly); ctx.clip(); ctx.beginPath(); tracePoly(ctx, hairShape); ctx.clip();
  const sr = mulberry32(isG ? 11 : 12);
  for (let i = 0; i < (isG ? 7 : (detail >= 2 ? 26 : 12)); i++) {
    const lam = (sr() - .5) * 2.6, q0 = projF(th, lam, isG ? 0.95 : 0.9, R, pitch), q1 = projF(th, lam * 1.05, isG ? 0.35 : 0.55, R, pitch);
    if (q0.v < 0.1 && q1.v < 0.1) continue;
    ink(ctx, quadPts([q0.x, q0.y], [(q0.x + q1.x) / 2 + 0.6, (q0.y + q1.y) / 2], [q1.x, q1.y], 5), { w: lw * 0.45, color: isG ? pal.hairHi : rgb(hex('#9c9ca6')), alpha: 0.55, taper: [0.4, 0.4] });
  }
  if (isG) { ctx.globalAlpha = 0.5; ink(ctx, quadPts([-R * 0.5 - sy * 2.2, -R * 0.66], [-sy * 2.2, -R * 0.84], [R * 0.4 - sy * 2.2, -R * 0.7], 8), { w: 1.0, color: pal.hairHi, taper: [0.4, 0.4] }); ctx.globalAlpha = 1; }
  if (!isG && detail >= 2) { // fine forehead lines, cheek fold, temple shading
    ctx.globalAlpha = 0.35;
    for (let k = 0; k < 3; k++) { const a = projF(th, -0.3, 0.42 + k * 0.07, R, pitch), b = projF(th, 0.3, 0.42 + k * 0.07, R, pitch); if (a.v > 0.05 || b.v > 0.05) ink(ctx, quadPts([a.x, a.y], [(a.x + b.x) / 2, (a.y + b.y) / 2 - 0.4], [b.x, b.y], 6), { w: lw * 0.4, color: env.lineC, taper: [0.4, 0.4] }); }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  if (isG && hw > 0.15) { // a few loose strands lifted by the wind (wind blows towards +x in world space)
    const wd = P.windDir ?? 1;
    for (let i = 0; i < 7; i++) {
      const lam = -0.9 + i * 0.3, q = projF(th, lam, 0.62 + (i % 3) * 0.08, R * 1.05, pitch);
      if (q.v < -0.4) continue;
      const len = R * (0.35 + 0.25 * (i % 2)) * hw, wav = Math.sin(t * 13 + i * 1.7) * 0.6;
      ink(ctx, quadPts([q.x, q.y], [q.x + wd * len * 0.5, q.y - len * 0.25 + wav], [q.x + wd * len, q.y + wav * 1.5], 6), { w: lw * 0.9, color: rgb(hex('#2b2224')), taper: [0.1, 0.9], min: 0.15 });
    }
  }
  if (isG) {
    // red plastic hair clip on her right side
    const c = projF(th, -0.78, 0.4, R * 1.03, pitch);
    if (c.v > -0.05) {
      const cw = 3.0 * (0.3 + 0.7 * c.fx);
      const clip = catmull([[c.x - cw, c.y - 0.2], [c.x, c.y - 0.95], [c.x + cw, c.y - 0.5], [c.x + cw * 0.95, c.y + 0.5], [c.x, c.y + 0.3], [c.x - cw * 0.95, c.y + 0.6]], true, 2).map(p => add2(rot2(sub2(p, [c.x, c.y]), -0.4), [c.x, c.y]));
      fillPoly(ctx, clip, pal.clip);
      ink(ctx, clip.concat([clip[0]]), { w: lw * 0.6, color: rgb(hex('#6b1410')), taper: [0.1, 0.1] });
      fillPoly(ctx, ellipsePts(c.x - cw * 0.3, c.y - 0.45, cw * 0.28, 0.22, 8), 'rgba(255,225,215,0.85)');
    }
  }
}
// hairline on the head sphere → closed polygon covering the hair side, plus the visible hairline polyline
function hairline(ch, th, R, pitch, hw, t) {
  const isG = ch.id === 'girl';
  const phiAt = lam => {
    const a = Math.abs(lam);
    if (isG) {
      const lift = hw * (0.16 + 0.07 * Math.sin(t * 11 + lam * 3));
      if (a < 1.0) { const z = (lam * 4.1 + 20.3) % 1, tip = Math.pow(Math.abs(z - 0.5) * 2, 1.6); return 0.17 + 0.09 * tip + 0.025 * Math.sin(lam * 13.7) + lift; }
      if (a < 1.32) return lerp(0.2 + lift, -0.48, smooth((a - 1.0) / 0.32));
      return -0.56 + 0.03 * Math.sin(lam * 7);
    }
    if (a < 0.3) return 0.6;
    if (a < 0.7) return lerp(0.6, 0.5, (a - 0.3) / 0.4) + 0.04 * Math.sin((a - 0.3) / 0.4 * Math.PI);
    if (a < 1.08) return lerp(0.5, 0.36, (a - 0.7) / 0.38);
    if (a < 1.28) return lerp(0.36, 0.0, (a - 1.08) / 0.2);
    if (a < 1.4) return lerp(0.0, 0.3, (a - 1.28) / 0.12);
    if (a < 1.75) return lerp(0.3, 0.3, (a - 1.4) / 0.35);
    if (a < 2.1) return lerp(0.3, -0.42, (a - 1.75) / 0.35);
    return -0.45;
  };
  const vis = [];
  for (let i = 0; i <= 120; i++) {
    const lam = -Math.PI + i / 120 * TAU, q = projF(th, lam, phiAt(lam), R * (isG ? 1.0 : 0.99), pitch);
    if (Math.cos(th + lam) > -0.02) vis.push([q.x, q.y, Math.sin(th + lam)]);
  }
  vis.sort((a, b) => a[2] - b[2]);
  const line = vis.map(v => [v[0], v[1]]);
  const f = line[0], l = line[line.length - 1];
  const poly = line.concat([[l[0] + R, l[1]], [R * 1.8, -R * 1.9], [-R * 1.8, -R * 1.9], [f[0] - R, f[1]]]);
  return { poly, line };
}
// main entry: draw a character in world/screen space
// o: { x, y (screen position of root), s (px per cm), facing, env, lw (px), detail, alpha }
function drawChar(ctx, ch, P, o) {
  const env = o.env, s = o.s, facing = o.facing ?? 1;
  P.facing = facing;
  const lw = (o.lw ?? clamp(1.1 + s * 0.3, 1.3, 4.2)) / s;
  const Ll = [env.L[0] * facing, env.L[1]];
  const e2 = Object.assign({}, env, { Ll, lineC: null });
  const pal = palette(ch, env);
  e2.lineC = pal.line;
  const r = solveRig(ch, P);
  ctx.save();
  ctx.translate(o.x, o.y); ctx.scale(s * facing, s);
  if (o.shadow !== false) { // contact shadow on the ground
    ctx.globalAlpha = o.shadowA ?? 0.22;
    const sx = (r.anN[0] + r.anF[0]) / 2 + (o.shadowDx ?? 0) * facing;
    fillPoly(ctx, ellipsePts(sx, 0.5, ch.foot * 1.5 + (o.shadowW ?? 0), ch.foot * 0.22, 20), o.shadowCol || 'rgb(30,40,60)');
    ctx.globalAlpha = 1;
  }
  if (P.propBehind) P.propBehind(ctx, r);
  drawBody(ctx, ch, P, e2, lw, pal, r);
  // neck
  const nk = r.neck, hb = r.headBase;
  ctx.restore();
  ctx.save();
  ctx.translate(o.x, o.y); ctx.scale(s * facing, s);
  const neckPts = tube([nk, lerp2(nk, hb, .5), add2(hb, rot2([0, -2.2], P.lean || 0))], t => ch.neckW * lerp(1.1, 1, t));
  ctx.save(); cel(ctx, neckPts, { base: pal.skin.sh, sh: pal.skin.sh }, Ll, { d: 0 }); ctx.restore();
  ink(ctx, [neckPts[0], neckPts[Math.floor(neckPts.length / 4)]], { w: lw * 0.8, color: pal.line });
  ctx.restore();
  // head, unmirrored
  const hcLocal = add2(hb, rot2([P.head.fwd ?? (ch.id === 'girl' ? 1.0 : 1.4), -(ch.headR * 0.72)], (P.lean || 0) * 0.6 + (P.head.roll || 0)));
  const hx = o.x + hcLocal[0] * s * facing, hy = o.y + hcLocal[1] * s;
  const yawW0 = clamp((P.head.yaw ?? 0.5) * facing, -2, 2), headRot = ((P.head.roll || 0) + (P.lean || 0) * 0.35) * facing - (P.head.pitch || 0) * 0.4 * Math.sin(yawW0 * Math.PI / 2);
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(headRot); ctx.scale(s, s);
  const e3 = Object.assign({}, e2, { Ll: rot2(env.L, -headRot) });
  drawHead(ctx, ch, P, e3, lw, pal, o.detail ?? 1);
  ctx.restore();
  // near arm last: it is the nearest thing to the camera, so a raised arm passes in front of the face, never through it
  ctx.save(); ctx.translate(o.x, o.y); ctx.scale(s * facing, s);
  if (P.propBeforeNearArm) P.propBeforeNearArm(ctx);
  drawArm(ctx, ch, e2, lw, pal, r.shN, r.elN, r.wrN, true, P.hsN, P.wristN);
  if (P.propFront) P.propFront(ctx, r);
  ctx.restore();
  return { r, toScreen: p => [o.x + p[0] * s * facing, o.y + p[1] * s] };
}

// ── planted-foot locomotion ──
// p = phase in cycles. The root must advance gait2Stride(ch, o) cm per cycle; then the stance foot stays fixed
// on the ground (no sliding). Returns pose fields in character-local space (facing +x).
function gait2Stride(ch, o = {}) { return o.stride ?? (o.run ? 76 : 42) * (ch.id === 'girl' ? 1 : 1.25); }
function gait2(ch, p, o = {}) {
  const run = !!o.run, L = gait2Stride(ch, o), duty = run ? 0.36 : 0.62, girl = ch.id === 'girl';
  const lift = (run ? 13 : 6.5) * (girl ? 1 : 1.15) * (o.liftK ?? 1);
  const foot = ph => {
    ph = ((ph % 1) + 1) % 1;
    if (ph < duty) { const u = ph / duty; return { x: lerp(L * duty / 2, -L * duty / 2, u), y: 0, toe: u > 0.72 ? (u - 0.72) / 0.28 * 0.55 : 0 }; }
    const u = (ph - duty) / (1 - duty), e = smooth(u);
    return { x: lerp(-L * duty / 2, L * duty / 2, e), y: -Math.sin(u * Math.PI) * lift, toe: u < 0.4 ? 0.45 * (1 - u / 0.4) : 0 };
  };
  const fN = foot(p), fF = foot(p + 0.5);
  const leg = ch.ankle + ch.shin + ch.thigh;
  // walking: highest at mid-stance; running: lowest at mid-stance, up in flight
  const c = Math.cos(4 * Math.PI * (p - duty / 2));
  const hipY = -leg + (run ? 6 : 1.1) + (run ? 1 : -1) * (run ? 3.0 : 1.1) * c;
  // each arm is most forward when the OPPOSITE foot is most forward (near foot leads at p = 0), trailing the legs a touch
  const lag = run ? 0.03 : 0.05;
  const arm = ph => {
    const c = Math.cos(2 * Math.PI * (ph - lag));           // +1 = this arm fully back
    if (run) { const sw = -0.7 * c - 0.1, fwd = Math.max(0, -c); return [sw, 1.75 + 0.2 * fwd]; }
    // walking: the upper arm does the swinging; the elbow only softens a little on the forward swing
    const A = (girl ? 0.38 : 0.44) * (o.armK ?? 1), sw = -A * c, fwd = Math.max(0, -c);
    return [sw, 0.12 + 0.12 * fwd];
  };
  return {
    hip: [run ? 5 : 1.5, hipY], lean: (run ? 0.2 : 0.05) + (o.lean || 0), turn: o.turn ?? 0.12,
    footN: [fN.x, fN.y], footF: [fF.x, fF.y], toeN: fN.toe, toeF: fF.toe,
    armFK: { N: arm(p), F: arm(p + 0.5) }, handN: [0, hipY], handF: [0, hipY],
    hsN: run ? 'grip' : 'relax', hsF: run ? 'grip' : 'relax',
    headBob: c
  };
}
