'use strict';
// ═════════════ SEGMENT 3 — the wind hasn't come ═════════════
const STILL = () => 0.04;
function riverSetup(self, o) {
  self.o = o;
  self.bg = buildRiverBG(o);
  if (o.reeds) self.reeds = makeReeds(o.reeds.seed ?? 5, o.reeds.x0 ?? -40, o.reeds.x1 ?? W + 40, o.reeds.y ?? o.edge + 8, o.reeds.s ?? 1, o.reeds.n ?? 120);
  if (o.blades) self.blades = makeBlades(o.blades.seed ?? 7, o.blades.y0, o.blades.y1 ?? H + 20, o.blades.n ?? 300, o.blades.s ?? 1);
}
function riverDrawBase(ctx, self, wind, lt) {
  ctx.drawImage(self.bg, 0, 0);
  if (self.reeds) drawReeds(ctx, self.reeds, wind, self.o.g, F.t);
}
const gust = (front, width = 380, amp = 1) => (x, t) => amp * smooth((front(t) - x) / width);
// a kite lying in the grass, seen at an angle
function lyingKite(x, y, s, extra) { return Object.assign({ x, y, s, rot: 0.1, sx: 1, sy: 0.38, patch: 1, sun: 1, billow: 0.25, line: 1.4, bridle: false }, extra); }
function bladesOver(ctx, x, y, s, n, g, seed, wind = 0.05) {
  const r = mulberry32(seed);
  for (let i = 0; i < n; i++) { const bx = x + (r() - .5) * 70 * s, by = y + r() * 10 * s, h = (8 + r() * 10) * s, a = -Math.PI / 2 + (r() - .5) * 0.6 + wind;
    ink(ctx, quadPts([bx, by], [bx + Math.cos(a + 0.1) * h * 0.5, by + Math.sin(a) * h * 0.5], [bx + Math.cos(a) * h, by + Math.sin(a) * h], 5), { w: 1.6 + s * 0.3, color: rgb(mixc(hex('#79a352'), hex('#b8b45c'), g * r())), taper: [0, 0.8], min: 0.2 }); }
}

// SH14 · the embankment: she runs ahead with the kite, grandpa follows with a stool and the reel
shot({ id: 'arrive', dur: 2.3,
  setup() { riverSetup(this, { g: 0.22, hz: 440, edge: 650, bankS: 0.85, steps: [70, 662, 110, 7, 13, 15], reeds: { n: 150 }, blades: { y0: 960, n: 260, s: 1.3 } }); },
  draw(ctx, lt) {
    const g = this.o.g, env = envRiver(g), tc = twos(lt), s = 1.75, wind = (x, t) => 0.06;
    riverDrawBase(ctx, this, wind, lt);
    // grandpa: slow walk, stool in one hand, reel in the other
    const gw = gait(GRANDPA, tc * 0.85, { stride: 34 });
    const gpP = GP(deepMerge(gw, { armFK: null, handN: [10, -86], hsN: 'grip', handF: [-6, -82], hsF: 'grip', elbowF: 0, head: { yaw: 0.7, pitch: 0.05 }, face: { smile: 0.3, look: [0.6, 0] } }));
    const gx = -60 + tc * 0.85 * gaitAdv(GRANDPA, { stride: 34 }) * s;
    const gi = drawChar(ctx, GRANDPA, gpP, { x: gx, y: 960, s, facing: 1, env, shadowA: 0.2 });
    const st = gi.toScreen(gi.r.wrF);
    // small wooden stool
    fillPoly(ctx, [[st[0] - 14, st[1] + 4], [st[0] + 14, st[1] + 4], [st[0] + 14, st[1] + 9], [st[0] - 14, st[1] + 9]], rgb(mulc(hex('#8a6238'), env.tint)));
    for (const dx of [-11, 9]) ink(ctx, [[st[0] + dx, st[1] + 9], [st[0] + dx + 1, st[1] + 30]], { w: 3, color: rgb(mulc(hex('#6b4a2a'), env.tint)), taper: [0, 0], min: 1 });
    drawReelSmall(ctx, add2(gi.toScreen(gi.r.wrN), [4, 4]), s * 0.85, 0, env, 0.2);
    // the girl running ahead, kite held up in both hands
    const rn = gait(GIRL, tc * 2.3, { run: 1 });
    const gP = G(deepMerge(rn, { armFK: null, handN: [16, -118], handF: [12, -122], elbowN: 2, elbowF: 2, hsN: 'grip', hsF: 'grip', head: { yaw: 0.6, pitch: 0.1 }, face: { smile: 0.8, open: 0.3, look: [0.5, 0.1] }, hairWind: 0.5, clothWind: 0.5 }));
    const x = 140 + tc * 2.3 * gaitAdv(GIRL, { run: 1 }) * s;
    const info = drawChar(ctx, GIRL, gP, { x, y: 905, s, facing: 1, env, shadowA: 0.2 });
    const h = lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5);
    drawKite(ctx, { x: h[0] + 6, y: h[1] - 24, s: s * 0.95, rot: -0.15 + Math.sin(F.t * 9) * 0.04, sx: 0.7, patch: 1, sun: 1, billow: 0.7, flutter: 0.4, line: 1.1, tint: env.tint });
    drawBlades(ctx, this.blades, wind, g, F.t);
    fadeBlack(ctx, 1 - smooth(remap(lt, 0, 0.35)) * 1);
  }
});

// SH15 · first try: she runs with the reel, the kite lifts a little, loses the air and sinks into the grass
shot({ id: 'try1', dur: 3.3,
  setup() { riverSetup(this, { g: 0.28, hz: 360, edge: 545, bankS: 1.15, reeds: { n: 120, s: 1.2 }, blades: { y0: 990, n: 240, s: 1.6 } }); },
  draw(ctx, lt) {
    const g = this.o.g, env = envRiver(g), tc = twos(lt), s = 3.3, wind = (x, t) => 0.03;
    riverDrawBase(ctx, this, wind, lt);
    // grandpa watching from his stool at the left edge
    const gp = gpSit(24, { lean: 0.2, footN: [40, 0], footF: [46, 0], handN: [40, -32], handF: [44, -34], head: { yaw: 0.65, pitch: 0.1 }, face: { look: [0.6, 0.1], smile: 0.2 } });
    drawStool(ctx, 150, 1010, s, env);
    drawChar(ctx, GRANDPA, gp, { x: 150, y: 1010, s, facing: 1, env, shadowA: 0.2 });
    // girl
    let gx, P;
    if (tc < 1.75) {
      const sp = tc < 1.3 ? 1 : 1 - (tc - 1.3) / 0.6;
      const dist = (tc < 1.3 ? tc * 520 : 1.3 * 520 + (tc - 1.3) * 520 * (1 - (tc - 1.3) / 0.9));
      const rn = gait(GIRL, dist / (gaitAdv(GIRL, { run: 1 }) * s), { run: 1 });
      P = G(deepMerge(rn, { armFK: { N: null }, handN: [24, -76], elbowN: 3, hsN: 'grip', head: { yaw: 0.6, pitch: 0.05 }, face: { look: [0.6, 0], mouth: 'press', smile: 0.1 }, hairWind: 0.5, clothWind: 0.5 }));
      gx = 520 + (tc < 1.3 ? tc * 520 : 1.3 * 520 + (tc - 1.3) * 520 * (1 - (tc - 1.3) / 0.9));
    } else {
      const turn = smooth(remap(tc, 1.85, 2.35)), drop = smooth(remap(tc, 2.55, 2.95));
      P = G({ hip: [0, -62.5 + drop * 1], lean: drop * 0.12, turn: lerp(0.45, 0.7, turn), handN: [10 + drop * -6, -64 + drop * 6], hsN: 'grip', handF: [2, -56 + drop * 4],
        head: { yaw: lerp(-0.6, 0.55, turn), pitch: -0.15 - drop * 0.2, roll: drop * 0.06 }, face: { look: [0.6, -0.3], mouth: 'press', brow: 0.5 * drop, eyes: 1 - drop * 0.2 } });
      gx = 520 + 1.3 * 520 + 0.45 * 520 * 0.5;
    }
    const facing = tc < 1.9 ? 1 : -1;
    const info = drawChar(ctx, GIRL, P, { x: gx, y: 965, s, facing, env, shadowA: 0.2 });
    const hand = info.toScreen(info.r.wrN);
    drawReelSmall(ctx, add2(hand, [facing * 8, 4]), s * 0.9, tc * 8, env, 0.4);
    // the kite: dragged, lifts, wobbles, loses the air, sinks and settles
    const kx = K([[0, 430], [0.35, 450], [0.8, gx - 360], [1.3, gx - 330], [1.75, gx - 380], [2.2, gx - 450, 'out'], [3.6, gx - 450]], tc);
    const ky = K([[0, 975], [0.35, 965], [0.85, 760, 'out'], [1.25, 690], [1.6, 760, 'in'], [2.05, 972, 'in'], [2.2, 958, 'out'], [2.35, 975, 'in'], [3.6, 975]], tc);
    const rot = K([[0, 0.1], [0.4, -0.5], [0.8, -0.15], [1.0, 0.25], [1.2, -0.1], [1.45, 0.5], [1.8, 1.05], [2.05, 1.25], [2.3, 1.3]], tc) + Math.sin(F.t * 13) * 0.05 * (tc > 0.5 && tc < 1.8 ? 1 : 0);
    const lying = smooth(remap(tc, 1.95, 2.15)) * (1 - 0) , airborne = tc > 0.4 && tc < 2.0;
    const kst = { x: kx, y: ky - (1 - lying) * 0, s: s * 0.95, rot: lerp(rot, 0.15, lying), sx: lerp(0.8, 1, lying), sy: lerp(1, 0.38, lying),
      patch: 1, sun: 1, billow: K([[0, 0.3], [0.6, 0.75], [1.25, 0.8], [1.6, 0.25], [2.0, 0.1]], tc), flutter: airborne ? 0.8 : 0.05, line: 1.6, tint: env.tint, bridle: true, towX: 0 };
    drawKite(ctx, kst);
    if (lying > 0.5) bladesOver(ctx, kx, ky + 6, s, 18, g, 9);
    const tow = kitePoint(kst, [0, -2]);
    kiteLine(ctx, add2(hand, [facing * 8, -10]), tow, K([[0, 0.2], [0.5, 0.75], [1.3, 0.8], [1.7, 0.2], [2.2, 0.05]], tc), { w: 1.2 });
    drawBlades(ctx, this.blades, wind, g, F.t);
  }
});

// SH16 · she picks it up, shakes off the grass, tries again — it hops and flops
shot({ id: 'try2', dur: 3.2,
  setup() { riverSetup(this, { g: 0.32, hz: 320, edge: 505, bankS: 1.3, reeds: { n: 100, s: 1.3 }, blades: { y0: 1000, n: 200, s: 1.9 } }); },
  draw(ctx, lt) {
    const g = this.o.g, env = envRiver(g), tc = twos(lt), s = 4.4, wind = (x, t) => 0.03;
    riverDrawBase(ctx, this, wind, lt);
    const kx0 = 820, ky0 = 985;
    let P, gx, facing = -1, kst, hand;
    if (tc < 1.6) {
      const bend = smooth(remap(tc, 0.35, 0.8)) * (1 - smooth(remap(tc, 1.0, 1.3)));
      const shake = tc > 1.05 && tc < 1.55 ? Math.sin((tc - 1.05) * 40) : 0;
      gx = lerp(1180, 980, smooth(remap(tc, 0, 0.5)));
      const walk = tc < 0.5 ? Object.assign(gait(GIRL, (1180 - gx) / (gaitAdv(GIRL, { stride: 22 }) * s), { stride: 22 }), { armFK: null }) : {};
      P = G(deepMerge({ hip: [-bend * 6, -62.5 + bend * 20], lean: bend * 1.0, turn: 0.55, handN: [lerp(8, 34, bend), lerp(-60, -14, bend)], handF: [lerp(4, 30, bend), lerp(-58, -12, bend)], hsN: 'grip', hsF: 'grip',
        head: { yaw: 0.6, pitch: -0.35 - bend * 0.2 }, face: { look: [0.5, -0.6], mouth: 'press', brow: 0.3 } }, walk));
      if (tc > 1.0) P = deepMerge(P, { handN: [22 + shake * 2, -80 + shake * 3], handF: [18 + shake * 2, -84 + shake * 3], elbowN: 1, elbowF: 1, head: { pitch: -0.1 }, face: { look: [0.4, 0.1] } });
      const info = drawChar(ctx, GIRL, P, { x: gx, y: 975, s, facing, env, shadowA: 0.2 });
      hand = lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5);
      const held = tc > 0.95;
      kst = held ? { x: hand[0] - 70, y: hand[1] + 10 + shake * 8, s: s * 0.95, rot: 0.2 + shake * 0.25, sx: 0.8, sy: 1, patch: 1, sun: 1, billow: 0.4, flutter: Math.abs(shake) * 0.8, line: 1.8, tint: env.tint }
        : lyingKite(kx0, ky0, s * 0.95, { tint: env.tint, line: 1.8 });
      drawKite(ctx, kst);
      if (!held) bladesOver(ctx, kx0, ky0 + 8, s, 16, g, 11);
      if (tc > 1.1 && tc < 1.7) { // grass bits flying off
        const r = mulberry32(5);
        for (let i = 0; i < 10; i++) { const u = (tc - 1.1) / 0.6; const p = [kst.x + (r() - .5) * 200 + (r() - .5) * 140 * u, kst.y + r() * 40 + u * u * 260]; ink(ctx, [p, [p[0] + 6, p[1] - 4]], { w: 2.4, color: '#86a04f', taper: [0.2, 0.2] }); }
      }
    } else {
      // turn and run right; kite pops up and flops behind her
      facing = 1;
      const rt = tc - 1.6, stop = smooth(remap(rt, 0.75, 1.0));
      gx = 980 + Math.min(rt, 0.85) * 520;
      const rn = Object.assign(gait(GIRL, (gx - 980) / (gaitAdv(GIRL, { run: 1 }) * s), { run: 1 }), { armFK: { N: null } });
      const sigh = Math.sin(clamp((rt - 1.1) / 0.6) * Math.PI);
      P = stop < 0.5 ? G(deepMerge(rn, { handN: [26, -78], elbowN: 3, hsN: 'grip', head: { yaw: 0.6 }, face: { mouth: 'press', look: [0.6, 0] }, hairWind: 0.4, clothWind: 0.4 }))
        : G({ hip: [0, -62.5 + sigh], lean: 0.05, turn: 0.6, handN: [10, -62 + sigh * 2], hsN: 'relax', handF: [4, -58 + sigh * 2], head: { yaw: -0.55, pitch: -0.25, roll: -0.06 }, face: { look: [-0.7, -0.4], mouth: 'press', brow: 0.5, eyes: 1 - sigh * 0.4 } });
      const info = drawChar(ctx, GIRL, P, { x: gx, y: 975, s, facing, env, shadowA: 0.2 });
      hand = info.toScreen(info.r.wrN);
      const kx = gx - K([[0, 120], [0.3, 260], [0.7, 330], [1.7, 340]], rt);
      const ky = K([[0, 820], [0.25, 700, 'out'], [0.55, 760, 'in'], [0.75, 985, 'in'], [0.85, 970, 'out'], [0.95, 985], [1.7, 985]], rt);
      const ly = smooth(remap(rt, 0.7, 0.85));
      kst = { x: kx, y: ky, s: s * 0.95, rot: lerp(K([[0, -0.2], [0.3, 0.3], [0.6, 1.0]], rt), 0.12, ly), sx: lerp(0.85, 1, ly), sy: lerp(1, 0.38, ly), patch: 1, sun: 1, billow: lerp(0.5, 0.15, smooth(remap(rt, 0.3, 0.6))), flutter: rt < 0.7 ? 0.7 : 0, line: 1.8, tint: env.tint, bridle: true };
      drawKite(ctx, kst);
      if (ly > 0.5) bladesOver(ctx, kx, ky + 8, s, 16, g, 13);
      kiteLine(ctx, add2(hand, [10, -8]), kitePoint(kst, [0, -2]), K([[0, 0.5], [0.3, 0.6], [0.6, 0.1]], rt), { w: 1.3 });
      drawReelSmall(ctx, add2(hand, [10, 4]), s * 0.9, rt * 6, env, 0.4);
    }
    drawBlades(ctx, this.blades, wind, g, F.t);
  }
});

// SH17 · grandpa re-ties the bridle; she looks at his knee, then at the reel… an idea
function bridleScene(self, ctx, lt, phase) {
  const g = self.o.g, env = envRiver(g), tc = twos(lt), s = 5.4;
  riverDrawBase(ctx, self, () => 0.04, lt);
  const root = [640, 1060];
  // grandpa on the low stool, kite across his knees
  const fid = Math.sin(tc * 11) * (phase === 0 ? 1 : 0);
  // he sets the kite against his chest with one hand and rubs his near knee with the other, wincing a little
  const rubT = phase === 0 ? smooth(remap(tc, 0.7, 1.0)) * (1 - smooth(remap(tc, 1.9, 2.2))) : 0;
  const rub = Math.sin(tc * 15) * rubT;
  let gp = gpSit(24, { lean: 0.32, turn: 0.55, footN: [44, 0], footF: [52, 0], handN: [50 + fid, -50 + Math.abs(fid)], handF: [56 - fid, -52], hsN: 'pinch', hsF: 'pinch', head: { yaw: 0.7, pitch: -0.35 }, face: { look: [0.6, -0.5], brow: -0.3, smile: 0.1, eyes: 0.8 } });
  if (rubT > 0.01) gp = deepMerge(gp, { lean: lerp(0.32, 0.42, rubT), handN: [lerp(50, 40 + rub * 4, rubT), lerp(-50, -33 + rub * 1.5, rubT)], hsN: rubT > 0.5 ? 'open' : 'pinch', handF: [lerp(56, 18, rubT), lerp(-52, -66, rubT)], hsF: 'grip', elbowF: 0,
    head: { pitch: lerp(-0.35, -0.5, rubT), yaw: 0.7 }, face: { look: [0.5, -0.8], brow: lerp(-0.3, -0.8, rubT), eyes: lerp(0.8, 0.55, rubT), mouth: rubT > 0.5 ? 'press' : 'neutral', smile: 0 } });
  let kitePos = null;
  if (phase === 1) { // she gives him the reel, takes the kite, points to the far slope
    const give = smooth(remap(tc, 0.55, 1.05)), lookHer = smooth(remap(tc, 0.3, 0.7));
    gp = deepMerge(gp, { handN: [lerp(50, 46, give), lerp(-50, -44, give)], handF: [lerp(56, 50, give), lerp(-52, -46, give)], hsN: 'grip', hsF: 'grip', head: { yaw: lerp(0.7, 0.45, lookHer), pitch: lerp(-0.35, 0.18, lookHer) }, face: { look: [lerp(0.6, 0.7, lookHer), lerp(-0.5, 0.2, lookHer)], brow: lerp(-0.3, 0.45, lookHer), smile: lerp(0.1, 0.45, lookHer), eyes: 1 } });
  }
  drawStool(ctx, root[0], root[1], s, env);
  const gi = drawChar(ctx, GRANDPA, gp, { x: root[0], y: root[1], s, facing: 1, env, shadowA: 0.2 });
  // kite on his lap (or taken away by her)
  const lap = gi.toScreen([46, -52]);
  const takeT = phase === 1 ? smooth(remap(tc, 1.05, 1.5)) : 0;
  // girl
  const gx = phase === 0 ? 1300 : lerp(1300, 1090, smooth(remap(tc, 0, 0.45))) + smooth(remap(tc, 1.2, 1.6)) * 130;
  let P;
  if (phase === 0) {
    const lk = K([[0, [-0.6, -0.45]], [0.9, [-0.6, -0.45]], [1.15, [-0.8, -0.95]], [1.95, [-0.8, -0.95]], [2.1, [-0.35, -1.0]], [2.35, [-0.35, -1.0]], [2.55, [-0.2, -0.5]]], tc);
    const idea = smooth(remap(tc, 2.3, 2.6));
    const knee = smooth(remap(tc, 1.0, 1.2)) * (1 - smooth(remap(tc, 1.95, 2.1)));
    P = G({ hip: [0, -62.5], turn: 0.6, lean: knee * 0.08, handN: [4, -58], handF: [8, -60], head: { yaw: 0.55, pitch: -0.3 - knee * 0.25 + idea * 0.25, roll: idea * 0.1 }, face: { look: lk, brow: knee * 0.55 + idea * 0.8, eyes: 1 + idea * 0.1, mouth: idea > 0.5 ? 'neutral' : 'press', open: idea * 0.3, smile: idea * 0.3 } });
  } else {
    const bendT = smooth(remap(tc, 0.2, 0.5)) * (1 - smooth(remap(tc, 0.6, 0.9)));
    const point = smooth(remap(tc, 1.55, 1.85));
    P = G({ hip: [-bendT * 5, -62.5 + bendT * 16], lean: bendT * 0.9, turn: 0.6,
      handN: point > 0 ? [lerp(10, -10, point), lerp(-60, -128, point)] : [lerp(10, 40, bendT), lerp(-60, -20, bendT)], hsN: point > 0.5 ? 'point' : 'grip', elbowN: point > 0.3 ? 2 : 0,
      handF: [lerp(14, 22, takeT), lerp(-58, -90, takeT)], hsF: 'grip', elbowF: 1,
      head: { yaw: lerp(0.55, -0.4, point), pitch: lerp(-0.2, 0.15, point) }, face: { look: [lerp(-0.6, -0.7, point), 0.1], smile: 0.55, open: 0.25 } });
  }
  const gi2 = drawChar(ctx, GIRL, P, { x: gx, y: 1045, s, facing: -1, env, shadowA: 0.2 });
  // the reel: on the grass, then carried by her into his hands
  const giveT = phase === 1 ? smooth(remap(tc, 0.45, 1.05)) : 0;
  const reelGround = [960, 1052], reelHands = lerp2(gi.toScreen(gi.r.wrN), gi.toScreen(gi.r.wrF), 0.5);
  const herHand = gi2.toScreen(gi2.r.wrN);
  let rp = reelGround;
  if (phase === 1) rp = tc < 0.45 ? lerp2(reelGround, herHand, smooth(remap(tc, 0.3, 0.45))) : lerp2(herHand, add2(reelHands, [0, 6]), giveT);
  drawReelSmall(ctx, rp, s * 0.85, 0, env, phase === 1 && tc > 0.4 ? 0.1 : 0.9);
  const chest = add2(lap, [150, 95]);
  const kp0 = rubT > 0 ? lerp2(lap, chest, rubT) : lap;
  const kp = takeT > 0 ? lerp2(lap, add2(gi2.toScreen(gi2.r.wrF), [-20, -30]), takeT) : kp0;
  const kst = { x: kp[0], y: kp[1] - 10, s: s * 0.95, rot: lerp(-0.1, 0.35, Math.max(takeT, rubT * 0.6)), sx: lerp(0.9, takeT > 0 ? 0.6 : 0.42, Math.max(takeT, rubT)), sy: lerp(0.5, 1, Math.max(takeT, rubT)), patch: 1, sun: 1, billow: 0.5, line: 2, tint: env.tint, bridle: true, tow: [lerp(6, 0, takeT), -2] };
  drawKite(ctx, kst);
  // his fingers on the bridle knot (drawn over the kite)
  if (phase === 0 || takeT < 0.1) {
    for (const w of [gi.r.wrN, gi.r.wrF]) { const p = gi.toScreen(w); fillPoly(ctx, ellipsePts(p[0] + 6, p[1] - 2, 9, 6, 10), rgb(mulc(hex('#dca57f'), env.tint))); ink(ctx, ellipsePts(p[0] + 6, p[1] - 2, 9, 6, 10).concat([[p[0] + 15, p[1] - 2]]), { w: 2, color: '#4d2b22' }); }
  }
  drawBlades(ctx, self.blades, () => 0.04, g, F.t);
}
shot({ id: 'bridle', dur: 2.8,
  setup() { riverSetup(this, { g: 0.36, hz: 300, edge: 470, bankS: 1.4, blur: 4, sharpFrom: 700, reeds: { n: 90, s: 1.5 }, blades: { y0: 1040, n: 160, s: 2.1 } }); },
  draw(ctx, lt) { bridleScene(this, ctx, lt, 0); }
});
shot({ id: 'idea', dur: 2.3,
  setup() { this.o = SHOTS.find(s => s.id === 'bridle').o; this.bg = SHOTS.find(s => s.id === 'bridle').bg; this.reeds = SHOTS.find(s => s.id === 'bridle').reeds; this.blades = SHOTS.find(s => s.id === 'bridle').blades; },
  draw(ctx, lt) { bridleScene(this, ctx, lt, 1); }
});

// ═════════════ SEGMENT 4 — this time, I'll hold it ═════════════
// SH19 · the wind arrives over the water: ripples push towards the bank, reeds bow one after another
shot({ id: 'windWater', dur: 2.1,
  setup() { riverSetup(this, { g: 0.48, hz: 330, edge: 1100, bankS: 1.05, grass: false, sunX: 1700, reeds: { n: 130, s: 2.4, y: 1110, x0: -80, x1: W + 80 } }); },
  draw(ctx, lt) {
    const front = t => -200 + (t - this.t0) * 1100, wind = gust(front, 420, 1);
    this.t0 = this.t0 ?? (F.t - lt);
    ctx.drawImage(this.bg, 0, 0);
    drawRipples(ctx, { y0: 340, y1: 1080, g: this.o.g, n: 520 }, wind, F.t);
    drawReeds(ctx, this.reeds, wind, this.o.g, F.t);
  }
});
// SH20 · a white sheet on the levee fills with wind; poplar leaves flip their pale undersides
function leveeBG(g) {
  const c = mkCanvas(W, H), x = c.getContext('2d');
  paintSky(x, { g, hz: 900, skyTop: 0 });
  paintClouds(x, { g, hz: 640, clouds: [[400, 600, 0.9], [1350, 640, 1.1]], cloudLight: [0.8, -0.4] });
  const P = new Painter(x, 301, 1);
  // levee house: white wall, grey tiles, a green door
  P.wash([[60, 470], [760, 470], [760, 900], [60, 900]], mixc(hex('#efe8d8'), hex('#f6dcb6'), g * 0.6), { size: 26, alpha: 0.22, vary: 14, angle: Math.PI / 2 });
  for (let i = 0; i < 14; i++) P.blob(P.rnd(70, 750), P.rnd(500, 880), P.rnd(20, 50), P.rnd(8, 30), hex('#cdbfa8'), 0.2);
  fillPoly(x, [[30, 480], [410, 330], [790, 480], [790, 500], [30, 500]], rgb(mixc(hex('#5f646c'), hex('#6e5f62'), g * 0.4)));
  for (let i = 0; i < 40; i++) ink(x, [[40 + i * 19, 495], [410 + (i - 20) * 8, 336]], { w: 1.2, color: 'rgba(40,40,48,0.5)', taper: [0, 0] });
  P.wash([[480, 620], [580, 620], [580, 900], [480, 900]], hex('#3f7b60'), { size: 8, alpha: 0.3 });
  greenWindow(x, 170, 600, 150, 130, 1, 303, false);
  // ground: grass top of the levee
  vgrad(x, 0, 880, W, H, [[0, rgb(mixc(hex('#86ad5a'), hex('#b4ad58'), g))], [1, rgb(mixc(hex('#6d9748'), hex('#8f8a45'), g))]]);
  for (let i = 0; i < 900; i++) { const px = P.rnd(0, W), py = P.rnd(880, H); P.stroke(px, py, px + P.rnd(-3, 3), py - P.rnd(6, 16), 2, mixc(hex('#5f8a45'), hex('#c9c46a'), P.r()), 0.4); }
  // bamboo poles for the sheet
  for (const px of [860, 1300]) { P.wash([[px - 5, 360], [px + 5, 360], [px + 6, 900], [px - 6, 900]], hex('#b49d62'), { size: 4, alpha: 0.3 }); for (let y = 380; y < 900; y += 60) ink(x, [[px - 6, y], [px + 6, y]], { w: 1.2, color: 'rgba(110,90,50,.8)', taper: [0, 0], min: 1 }); }
  // poplar trunk
  P.wash([[1640, 120], [1676, 120], [1690, 900], [1626, 900]], hex('#b8b5a2'), { size: 8, alpha: 0.3, angle: Math.PI / 2 });
  for (let i = 0; i < 20; i++) P.blob(P.rnd(1630, 1690), P.rnd(150, 880), P.rnd(4, 10), P.rnd(2, 4), hex('#5e5a50'), 0.6);
  applyPaper(x, W, H, 0.12);
  return c;
}
function makeLeaves(seed, cx, cy, rx, ry, n) { const r = mulberry32(seed), L = []; for (let i = 0; i < n; i++) { const a = r() * TAU, d = Math.sqrt(r()); L.push({ x: cx + Math.cos(a) * rx * d, y: cy + Math.sin(a) * ry * d, a: r() * TAU, s: 9 + r() * 6, ph: r() * TAU, c: r() }); } return L.sort((a, b) => a.y - b.y); }
function drawLeaves(ctx, L, wind, g, t) {
  const top = mixc(hex('#3f6c3c'), hex('#5c6a34'), g), top2 = mixc(hex('#5f8c4a'), hex('#8f9a48'), g), under = mixc(hex('#c9d8c0'), hex('#efe2b8'), g);
  for (const l of L) {
    const w = wind(l.x, t), flip = clamp(w * 1.4 * (0.6 + 0.4 * Math.sin(t * 9 + l.ph)) + (l.c > 0.85 ? 0.3 : 0));
    const ang = l.a * (1 - w * 0.7) + w * 0.4, sq = Math.abs(Math.cos(t * (3 + w * 9) + l.ph)) * (0.4 + 0.6 * (1 - w)) + 0.25;
    const col = mixc(mixc(top, top2, l.c), under, flip);
    fillPoly(ctx, ellipsePts(l.x + w * 8, l.y + Math.sin(t * 7 + l.ph) * 2 * w, l.s, l.s * 0.6 * sq, 10, ang), rgb(col));
  }
}
shot({ id: 'sheet', dur: 1.5,
  setup() { this.g = 0.5; this.bg = leveeBG(this.g); this.leaves = makeLeaves(31, 1650, 260, 260, 240, 520); },
  draw(ctx, lt) {
    const g = this.g, wind = (x, t) => clamp(0.3 + lt * 0.9) * (0.75 + 0.25 * Math.sin(t * 5 + x * 0.004));
    ctx.drawImage(this.bg, 0, 0);
    // rope + sheet
    const w = wind(1000, F.t), rope = quadPts([860, 390], [1080, 410], [1300, 392], 16);
    ink(ctx, rope, { w: 1.6, color: '#6a6255', taper: [0, 0], min: 1 });
    const top = rope.slice(2, 15), bottom = top.slice().reverse().map((p, i, a) => { const u = i / (a.length - 1), bil = w * (40 + 10 * Math.sin(F.t * 6 + u * 4)) * Math.sin(u * Math.PI); return [p[0] + w * 120 + bil * 0.5 + 12 * Math.sin(F.t * 7 + u * 6) * w, p[1] + 330 - w * 120 - bil * 0.4]; });
    const sheet = top.concat(bottom);
    fillPoly(ctx, sheet, rgb(mixc(hex('#f6f4ee'), hex('#ffeacc'), g * 0.6)));
    ctx.save(); ctx.beginPath(); tracePoly(ctx, sheet); ctx.clip();
    for (let i = 0; i < 6; i++) { const x = 900 + i * 70 + w * 60; ctx.fillStyle = 'rgba(150,140,170,0.18)'; ctx.beginPath(); ctx.ellipse(x + 30 * w, 560, 14 + w * 10, 200, 0.3 * w + 0.05, 0, TAU); ctx.fill(); }
    const lg = ctx.createLinearGradient(860, 0, 1500, 0); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,220,170,0.3)'); ctx.fillStyle = lg; ctx.fillRect(800, 300, 800, 600);
    ctx.restore();
    ink(ctx, sheet.concat([sheet[0]]), { w: 1.8, color: 'rgba(100,96,110,0.8)', taper: [0.02, 0.02], min: 0.7 });
    drawLeaves(ctx, this.leaves, wind, g, F.t);
  }
});
// SH21 · her fringe lifts in the wind
shot({ id: 'bangs', dur: 1.4,
  setup() { this.bg = blurCanvas(buildRiverBG({ g: 0.55, hz: 760, edge: 980, bankS: 1.6, reeds: null }), 8); },
  draw(ctx, lt) {
    const g = 0.55, env = envRiver(g), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    const hw = smooth(remap(lt, 0.15, 0.6)) * (1 + 0.15 * Math.sin(F.t * 9));
    const P = G({ hip: [0, -62.5], turn: 0.7, handN: [6, -58], handF: [10, -60], head: { yaw: K([[0, 0.25], [0.5, 0.25], [1.0, 0.55]], tc), pitch: K([[0, -0.05], [0.6, 0.12]], tc) },
      face: { look: K([[0, [0.2, 0]], [0.6, [0.6, 0.1]]], tc), eyes: K([[0, 1], [0.5, 0.8], [1.4, 0.9]], tc), smile: K([[0, 0.1], [0.8, 0.55]], tc), open: K([[0, 0], [0.7, 0.2]], tc) }, hairWind: hw, clothWind: hw * 0.8 });
    drawChar(ctx, GIRL, P, { x: 1000, y: 2440, s: 20, facing: -1, env, shadow: false, detail: 2 });
  }
});

// wide launch staging shared by SH22 and SH26
const LAUNCH = { gp: [300, 958], girl: [1260, 912], s: 1.95 };
function launchSetup(self) {
  riverSetup(self, { g: 0.64, hz: 520, edge: 700, bankS: 0.95, sunX: 1840, clouds: [[360, 470, 0.9], [1060, 490, 1.15], [1700, 450, 0.75]], cloudLight: [0.85, -0.3], reeds: { n: 170 }, blades: { y0: 960, n: 340, s: 1.4 } });
}
const windLaunch = (x, t) => 0.45 + 0.18 * Math.sin(t * 1.7 + x * 0.003) + 0.08 * Math.sin(t * 4.1 + x * 0.01);
function drawLaunchGrandpa(ctx, tc, env, reelRot, o = {}) {
  const look = o.look ?? [0.7, 0.2], lean = o.lean ?? 0.08;
  const crank = o.crank ? Math.sin(reelRot) * 2 : 0;
  const gp = gpSit(24, { lean, turn: 0.55, footN: [40, 0], footF: [48, 0], handN: [31 + crank, -47 + Math.cos(reelRot) * 2 * (o.crank ? 1 : 0)], handF: [22, -46], hsN: 'grip', hsF: 'grip', elbowN: 3, elbowF: 3,
    head: { yaw: 0.65, pitch: o.pitch ?? 0.15 }, face: { look, smile: o.smile ?? 0.3 } });
  const draw = c => drawChar(c, GRANDPA, gp, { x: LAUNCH.gp[0], y: LAUNCH.gp[1], s: LAUNCH.s, facing: 1, env, shadow: false });
  longShadow(ctx, c => { drawStool(c, LAUNCH.gp[0], LAUNCH.gp[1], LAUNCH.s, env); draw(c); }, LAUNCH.gp[1], 2.6, 0.1, 'rgb(50,46,100)', 0.35, [LAUNCH.gp[0] - 200, LAUNCH.gp[1] - 380, 520, 400]);
  drawStool(ctx, LAUNCH.gp[0], LAUNCH.gp[1], LAUNCH.s, env);
  const info = draw(ctx);
  const rc = add2(lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5), [4, 2]);
  drawReelSmall(ctx, rc, LAUNCH.s * 0.85, reelRot, env, 0.1);
  return add2(rc, [0, -10]);
}
// SH22 · she walks downwind, turns to face him, and lifts the swallow above her head
shot({ id: 'lift', dur: 3.1,
  setup() { launchSetup(this); },
  draw(ctx, lt) {
    const g = this.o.g, env = envRiver(g), tc = twos(lt), s = LAUNCH.s;
    riverDrawBase(ctx, this, windLaunch, lt);
    const reelOut = drawLaunchGrandpa(ctx, tc, env, 0, { look: [0.7, 0], pitch: 0.05 });
    const walkEnd = 1.6, turn = smooth(remap(tc, 1.6, 2.0)), raise = smooth(remap(tc, 2.0, 2.7));
    let P, gx;
    if (tc < walkEnd) {
      const wk = gait(GIRL, (lerp(900, LAUNCH.girl[0], tc / walkEnd) - 900) / (gaitAdv(GIRL, { stride: 30 }) * s), { stride: 30 });
      P = G(deepMerge(wk, { armFK: { F: null }, handF: [14, -86], hsF: 'grip', elbowF: 1, head: { yaw: 0.6 }, face: { smile: 0.5, look: [0.6, 0] }, hairWind: 0.7, clothWind: 0.7 }));
      gx = lerp(900, LAUNCH.girl[0], tc / walkEnd);
    } else {
      gx = LAUNCH.girl[0];
      P = G({ hip: [0, -62.5], turn: lerp(0.5, 0.75, turn), handN: [lerp(6, 6, raise), lerp(-80, -152, raise)], handF: [lerp(12, 12, raise), lerp(-86, -150, raise)], elbowN: raise > 0.2 ? 2 : 1, elbowF: raise > 0.2 ? 2 : 1, hsN: 'grip', hsF: 'grip',
        head: { yaw: 0.55, pitch: raise * 0.12 }, face: { look: [0.6, 0.05], smile: 0.45, mouth: 'neutral' }, hairWind: 0.8, clothWind: 0.8 });
    }
    const facing = tc < 1.8 ? 1 : -1;
    const draw = c => drawChar(c, GIRL, P, { x: gx, y: LAUNCH.girl[1], s, facing, env, shadow: false });
    longShadow(ctx, draw, LAUNCH.girl[1], 2.6, 0.1, 'rgb(50,46,100)', 0.35, [gx - 260, LAUNCH.girl[1] - 420, 520, 440]);
    const info = draw(ctx);
    const hc = lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5);
    let kst;
    if (tc < 2.0) kst = { x: hc[0] + facing * 10, y: hc[1] - 6, s: s * 0.95, rot: facing * 0.3, sx: 0.6, patch: 1, sun: 1, billow: 0.5, flutter: 0.3, line: 1.2, tint: env.tint, bridle: true };
    else kst = { x: hc[0] - 4, y: hc[1] - 30 * s * raise - 8, s: s * 0.95, rot: lerp(-0.3, -0.05, raise), sx: lerp(0.6, 0.72, raise), patch: 1, sun: 1, billow: 0.5 + raise * 0.25, flutter: 0.35, line: 1.2, tint: env.tint, bridle: true, wing: 0.4 };
    drawKite(ctx, kst);
    // line from his reel lying along the grass to the kite
    const tow = kitePoint(kst, [0, -2]);
    const mid = [lerp(reelOut[0], tow[0], 0.5), LAUNCH.girl[1] - 4];
    ink(ctx, quadPts(reelOut, [reelOut[0] + 60, mid[1] + 6], mid, 10).concat(quadPts(mid, [tow[0] - 40, mid[1]], tow, 10).slice(1)), { w: 1.1, color: 'rgba(250,244,228,0.8)', taper: [0, 0], min: 1, press: 0 });
    drawBlades(ctx, this.blades, windLaunch, g, F.t);
  }
});
// SH23 · his hands on the reel: a few turns, the line comes taut
shot({ id: 'reelCU', dur: 1.6,
  setup() { this.bg = blurCanvas(buildRiverBG({ g: 0.66, hz: 160, edge: 300, bankS: 2.2, reeds: null }), 9); },
  draw(ctx, lt) {
    const g = 0.66, env = envRiver(g), tc = ones(lt), s = 19;
    ctx.drawImage(this.bg, 0, 0);
    const rot = K([[0, 0], [0.2, 0], [1.2, 5.2, 'io'], [1.6, 5.4]], tc);
    const c = [900, 600];
    const R = drawReel(ctx, c, s, rot, env, { tilt: -0.05 });
    // left hand: a fist around the left axle handle (from the left)
    const lh = R.handleL;
    { const a = -0.95, w = sub2(lh, rot2([HANDS.grandpa.palmL * 0.95 * s, 0], a)); drawHandCU(ctx, { who: 'grandpa', x: w[0] - 10, y: w[1] + 30, ang: a, s, side: 'R', env, curl: [1.0, 1.05, 1.08, 1.1], thumbAng: -0.6, thumbCurl: 0.7, lw: 3.4 }); }
    // right hand: fingertips on the knob, turning it
    const kn = REEL_KNOB;
    { const a = -2.2, w = wristFor('grandpa', kn, a, 0.6); drawHandCU(ctx, { who: 'grandpa', x: w[0], y: w[1], ang: a, s, side: 'L', env, curl: [0.45, 0.85, 0.95, 1.0], pinchTo: [HANDS.grandpa.palmL + 5.2, -0.6], lw: 3.4 }); }
    // the line from the drum up to the kite, coming taut
    const ten = K([[0, 0.05], [0.25, 0.1], [1.2, 0.98, 'io'], [1.6, 1]], tc);
    const a = [c[0] + 10, c[1] - 7.5 * s * 0.72], b = [W + 80, -160];
    const d = len2(sub2(b, a)), sag = (1 - ten) * 380;
    ctx.strokeStyle = 'rgba(255,248,230,0.95)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo((a[0] + b[0]) / 2 - sag * 0.3, (a[1] + b[1]) / 2 + sag, b[0], b[1]); ctx.stroke();
    if (ten > 0.9) { ctx.strokeStyle = `rgba(255,236,190,${(ten - 0.9) * 6})`; ctx.lineWidth = 1; ctx.stroke(); }
  }
});
// SH24 · the paper wings fill with wind above her head; she looks to grandpa
shot({ id: 'bulge', dur: 1.7,
  setup() { this.bg = blurCanvas(buildRiverBG({ g: 0.68, hz: 980, edge: 1100, bankS: 2.4, clouds: [[500, 900, 1.6], [1500, 940, 1.3]], cloudLight: [0.85, -0.3], reeds: null, grass: false }), 6); },
  draw(ctx, lt) {
    const g = 0.68, env = envRiver(g), tc = twos(lt), s = 6.8;
    ctx.drawImage(this.bg, 0, 0);
    const pull = smooth(remap(lt, 0.2, 1.0));
    const P = G({ hip: [0, -62.5], turn: 0.75, handN: [4 + pull * 2, -150], handF: [12 + pull * 2, -148], elbowN: 2, elbowF: 2, hsN: 'grip', hsF: 'grip', lean: -pull * 0.05,
      head: { yaw: K([[0, 0.3], [0.9, 0.3], [1.2, 0.65]], tc), pitch: K([[0, 0.55], [0.9, 0.5], [1.2, 0.1]], tc) }, face: { look: K([[0, [0.1, 0.9]], [0.9, [0.1, 0.8]], [1.2, [0.7, 0.1]]], tc), smile: 0.35 + pull * 0.2, open: pull * 0.25, eyes: 1.05 }, hairWind: 0.9, clothWind: 0.9 });
    const info = drawChar(ctx, GIRL, P, { x: 1120, y: 1500, s, facing: -1, env, shadow: false, detail: 2 });
    const hc = lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5);
    drawKite(ctx, { x: hc[0] - 10, y: hc[1] - 22 * s, s: s * 0.95, rot: -0.08 + Math.sin(F.t * 6) * 0.02 * pull, sx: 0.78, patch: 1, sun: 1, billow: 0.45 + pull * 0.55, flutter: 0.25 + pull * 0.35, wing: 0.6 + pull, line: 2.6, tint: env.tint, bridle: true });
  }
});
// SH25 · grandpa nods
shot({ id: 'nod', dur: 0.95,
  setup() { this.bg = blurCanvas(buildRiverBG({ g: 0.68, hz: 820, edge: 1000, bankS: 2.2, reeds: null }), 8); },
  draw(ctx, lt) {
    const g = 0.68, env = envRiver(g), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    const P = gpSit(24, { lean: 0.15, turn: 0.6, handN: [30, -48], handF: [22, -47], elbowN: 3, elbowF: 3, hsN: 'grip', hsF: 'grip', head: { yaw: 0.6, pitch: K([[0, 0.12], [0.3, 0.12], [0.5, -0.22], [0.75, 0.12]], tc) }, face: { look: [0.7, 0.1], smile: 0.4, brow: 0.2 } });
    drawChar(ctx, GRANDPA, P, { x: 820, y: 1500, s: 11, facing: 1, env, shadow: false, detail: 2 });
  }
});
// SH26 · she lets go. It swings aside, tail beating; he takes in line; the paper tightens and the swallow climbs
const LAUNCH_PATH = {
  x: [[0, 0], [0.3, 4], [0.65, 62], [1.0, 82], [1.45, 86], [2.2, 104], [3.2, 136], [4.6, 178], [6.4, 214]],
  y: [[0, 0], [0.3, -4], [0.65, 16, 'out'], [1.0, 5], [1.45, -42], [2.2, -92], [3.2, -140], [4.6, -180], [6.4, -204]],
  rot: [[0, -0.05], [0.3, -0.05], [0.65, 0.62], [1.0, 0.42], [1.3, -0.18], [1.7, 0.12], [2.2, -0.04], [3.2, 0.03], [6.4, 0]]
};
shot({ id: 'launch', dur: 6.4,
  setup() { this.o = SHOTS.find(s => s.id === 'lift').o; const L = SHOTS.find(s => s.id === 'lift'); this.bg = L.bg; this.reeds = L.reeds; this.blades = L.blades; },
  draw(ctx, lt) {
    const g = this.o.g, env = envRiver(g), tc = twos(lt), s = LAUNCH.s;
    riverDrawBase(ctx, this, windLaunch, lt);
    const reelRot = K([[0, 0], [0.45, 0], [2.6, 9, 'io'], [6.7, 9.5]], tc);
    const reelOut = drawLaunchGrandpa(ctx, tc, env, reelRot, { crank: tc > 0.45 && tc < 2.6, look: K([[0, [0.7, 0.05]], [1.5, [0.7, 0.4]], [4, [0.7, 0.7]]], tc), pitch: K([[0, 0.05], [2, 0.35], [5, 0.6]], tc), lean: K([[0, 0.08], [0.8, -0.05], [2.6, -0.02]], tc), smile: K([[0, 0.25], [3.5, 0.45]], tc) });
    // girl: hold → release (arms open up) → a few running steps → stop and look up
    const rel = 0.3, armsUp = smooth(remap(tc, rel, rel + 0.25)), armsDown = smooth(remap(tc, 0.7, 1.05));
    let P, gx = LAUNCH.girl[0], facing = -1;
    if (tc < 1.0) {
      P = G({ hip: [0, -62.5], turn: 0.75, handN: [lerp(6, -14, armsUp * (1 - armsDown)), lerp(-152, -138, armsUp) + armsDown * 70], handF: [lerp(12, 24, armsUp * (1 - armsDown)), lerp(-150, -136, armsUp) + armsDown * 70], elbowN: armsDown > 0.5 ? 0 : 2, elbowF: armsDown > 0.5 ? 0 : 2, hsN: armsUp > 0.3 ? 'open' : 'grip', hsF: armsUp > 0.3 ? 'open' : 'grip',
        head: { yaw: lerp(0.55, -0.4, armsUp), pitch: lerp(0.1, 0.55, armsUp) }, face: { look: [lerp(0.6, -0.5, armsUp), 0.6 * armsUp], smile: 0.5, open: 0.3 * armsUp }, hairWind: 0.9, clothWind: 0.9 });
    } else {
      facing = 1;
      const rt = tc - 1.0, stop = smooth(remap(rt, 1.15, 1.45));
      gx = LAUNCH.girl[0] + Math.min(rt, 1.3) * 140 - Math.max(0, Math.min(rt, 1.3) - 1.0) * 60;
      const rn = gait(GIRL, (gx - LAUNCH.girl[0]) / (gaitAdv(GIRL, { run: 1, stride: 18 }) * s), { run: 1, stride: 18, lean: -0.1 });
      const lookUp = smooth(remap(rt, 1.2, 1.8));
      P = stop < 0.5 ? G(deepMerge(rn, { head: { yaw: 0.4, pitch: 0.5 }, face: { look: [0.3, 0.7], smile: 0.7, open: 0.35 }, hairWind: 0.9, clothWind: 0.9 }))
        : G({ hip: [0, -62.5], lean: -0.06 * lookUp, turn: 0.5, handN: [4, -60], handF: [8, -62], head: { yaw: 0.35, pitch: lerp(0.5, 0.95, lookUp) }, face: { look: [0.3, 0.9], smile: 0.6, open: 0.25 }, hairWind: 0.9, clothWind: 0.9 });
    }
    const draw = c => drawChar(c, GIRL, P, { x: gx, y: LAUNCH.girl[1], s, facing, env, shadow: false });
    longShadow(ctx, draw, LAUNCH.girl[1], 2.6, 0.1, 'rgb(50,46,100)', 0.35, [gx - 260, LAUNCH.girl[1] - 420, 520, 440]);
    draw(ctx);
    // kite flight
    const k0 = [LAUNCH.girl[0] - 4, LAUNCH.girl[1] - (152 + 30 * 0.95 + 4) * s];
    const dx = K(LAUNCH_PATH.x, tc), dy = K(LAUNCH_PATH.y, tc), unstable = smooth(remap(tc, 0.35, 0.6)) * (1 - smooth(remap(tc, 1.6, 3.0)));
    const kst = { x: k0[0] + dx * s + Math.sin(F.t * 11) * 6 * unstable, y: k0[1] + dy * s + Math.sin(F.t * 9) * 4 * unstable,
      s: s * 0.95 * lerp(1, 0.8, smooth(remap(tc, 1.5, 6.4))), rot: K(LAUNCH_PATH.rot, tc) + Math.sin(F.t * 13) * 0.12 * unstable + Math.sin(F.t * 1.3) * 0.03,
      sx: K([[0, 0.72], [0.65, 0.5], [1.3, 0.88], [2.5, 0.95]], tc), patch: 1, sun: 1,
      billow: K([[0, 0.72], [0.35, 0.6], [0.8, 0.42], [1.3, 0.8], [2.2, 1]], tc), flutter: 0.25 + unstable * 1.3, wing: 0.6, line: 1.2, tint: env.tint, bridle: true };
    const tow = kitePoint(kst, [0, -2]);
    const ten = K([[0, 0.45], [0.35, 0.5], [0.7, 0.25], [1.2, 0.6], [2.2, 0.95]], tc);
    kiteLine(ctx, reelOut, tow, ten, { w: 1.15, glint: 0.25 * smooth(remap(tc, 1.5, 3)) });
    drawKite(ctx, kst);
    drawBlades(ctx, this.blades, windLaunch, g, F.t);
  }
});
// SH27 · low angle: she stands in the grass looking up, her shadow long behind her
shot({ id: 'watch', dur: 2.1,
  setup() { riverSetup(this, { g: 0.78, hz: 880, edge: 940, bankS: 0.75, sunX: 1900, clouds: [[300, 820, 1.3], [1100, 860, 1.6], [1800, 800, 1.0]], cloudLight: [0.9, -0.25], blades: { y0: 1000, n: 260, s: 1.8 } }); },
  draw(ctx, lt) {
    const g = 0.78, env = envRiver(g), tc = twos(lt), s = 3.4;
    ctx.drawImage(this.bg, 0, 0);
    softSpot(ctx, 1950, 760, 700, [255, 200, 120], 0.35);
    const kp = [1180 + Math.sin(F.t * 0.9) * 14, 230 + Math.sin(F.t * 1.3) * 8];
    const kst = { x: kp[0], y: kp[1], s: 1.5, rot: 0.04 * Math.sin(F.t * 1.1), patch: 1, sun: 1, billow: 1, flutter: 0.2, wing: 0.6, line: 0.8, tint: env.tint, backlit: 0.25 };
    kiteLine(ctx, [-60, 1180], kitePoint(kst, [0, -2]), 0.96, { w: 1.0, glint: 0.4 });
    drawKite(ctx, kst);
    const P = G({ hip: [0, -62.5], turn: 0.45, handN: [2, -58], handF: [8, -60], head: { yaw: 0.25, pitch: 0.95 }, face: { look: [0.3, 0.95], smile: 0.55, open: 0.2 }, hairWind: 0.8 + 0.2 * Math.sin(F.t * 5), clothWind: 0.8 });
    const draw = c => drawChar(c, GIRL, P, { x: 760, y: 1050, s, facing: 1, env, shadow: false });
    longShadow(ctx, draw, 1050, 3.4, 0.16, 'rgb(46,40,96)', 0.4, [760 - 300, 1050 - 560, 600, 580]);
    draw(ctx);
    drawBlades(ctx, this.blades, windLaunch, g, F.t);
  }
});

// ═════════════ SEGMENT 5 — grandpa's swallow ═════════════
// SH28 · grandpa, close: looking up, his grip loosens, a small contented smile
shot({ id: 'gpClose', dur: 3.2,
  setup() { this.bg = blurCanvas(buildRiverBG({ g: 0.85, hz: 900, edge: 1060, bankS: 2.2, clouds: [[400, 800, 1.4], [1400, 840, 1.2]], cloudLight: [0.9, -0.2], reeds: null }), 9); },
  draw(ctx, lt) {
    const g = 0.85, env = envRiver(g), tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    softSpot(ctx, 1900, 300, 600, [255, 196, 120], 0.3);
    const relax = smooth(remap(tc, 1.2, 2.2)), smile = smooth(remap(tc, 1.8, 3.0));
    const P = gpSit(24, { lean: lerp(0.0, 0.08, relax), turn: 0.6, elbowN: 3, elbowF: 3, handN: [30, -lerp(52, 48, relax)], handF: [22, -lerp(51, 47, relax)], hsN: relax > 0.5 ? 'relax' : 'grip', hsF: 'grip',
      head: { yaw: 0.42, pitch: lerp(0.75, 0.7, relax), roll: -0.03 * smile }, face: { look: [0.5, 0.85], smile: lerp(0.15, 0.55, smile), brow: 0.15 * smile, eyes: lerp(0.95, 0.75, smile) } });
    const info = drawChar(ctx, GRANDPA, P, { x: 700, y: 1780, s: 14, facing: 1, env, shadow: false, detail: 2 });
    const rc = lerp2(info.toScreen(info.r.wrN), info.toScreen(info.r.wrF), 0.5);
    drawReelSmall(ctx, add2(rc, [10, 14]), 14 * 0.85, 0, env, 0.1);
    kiteLine(ctx, add2(rc, [10, -64]), [W + 40, -200], 0.97, { w: 1.8, glint: 0.4 });
  }
});
// SH29 · she comes back, sits close beside him; he gives her one side of the reel; both hands hold it
shot({ id: 'share', dur: 3.7,
  setup() { riverSetup(this, { g: 0.88, hz: 440, edge: 600, bankS: 1.25, blur: 3, sharpFrom: 760, sunX: 1800, clouds: [[400, 400, 1.0], [1300, 420, 1.2]], cloudLight: [0.9, -0.2], reeds: { n: 120, s: 1.3 }, blades: { y0: 1030, n: 200, s: 2 } }); },
  draw(ctx, lt) {
    const g = 0.88, env = envRiver(g), tc = twos(lt), s = 5;
    riverDrawBase(ctx, this, windLaunch, lt);
    const share = smooth(remap(tc, 2.3, 2.8)), lookUp = smooth(remap(tc, 2.95, 3.5));
    const root = [700, 1040], reel = [26, -47], dy = 40;
    const gp = gpSit(24, { lean: 0.08, turn: 0.55, elbowN: 3, elbowF: 3, handF: [reel[0] - 7, reel[1] + 1], hsF: 'grip',
      handN: [lerp(reel[0] + 6, reel[0] - 2, share), lerp(reel[1], reel[1] + 14, share)], hsN: share > 0.5 ? 'relax' : 'grip',
      head: { yaw: lerp(0.6, 0.3, smooth(remap(tc, 1.2, 1.7))) + lookUp * 0.3, pitch: lerp(0.5, -0.05, smooth(remap(tc, 1.2, 1.7))) + lookUp * 0.55 }, face: { look: [0.5, 0.2], smile: 0.5 } });
    gp.propBeforeNearArm = c => drawReel(c, reel, 0.85, 0, env, { axle: 5 });
    drawStool(ctx, root[0], root[1], s, env);
    const gi = drawChar(ctx, GRANDPA, gp, { x: root[0], y: root[1], s, facing: 1, env, shadowA: 0.22 });
    const reelEnd = gi.toScreen([reel[0] + 8, reel[1]]);
    // girl: walks in from the right (nearer the camera), turns, sits down at his side and takes the other end
    const sitX = root[0] + 10 * s, walkEnd = 1.2, startX = 1420;
    let P, gx, facing = -1;
    if (tc < walkEnd) {
      gx = lerp(startX, sitX + 30, tc / walkEnd);
      const wk = gait(GIRL, (startX - gx) / (gaitAdv(GIRL, { stride: 24 }) * s), { stride: 24 });
      P = G(deepMerge(wk, { head: { yaw: 0.5, pitch: 0.15 }, face: { smile: 0.6, look: [0.5, 0.2] }, hairWind: 0.6, clothWind: 0.5 }));
    } else {
      gx = lerp(sitX + 30, sitX, smooth(remap(tc, walkEnd, 1.6)));
      const turn = smooth(remap(tc, walkEnd, 1.55)), sitT = smooth(remap(tc, 1.55, 2.3));
      const stand = G({ hip: [0, -62.5], turn: 0.5, footN: [-4, 0], footF: [5, 0], handN: [-3, -57], handF: [6, -58], head: { yaw: 0.5 }, face: { smile: 0.55, look: [0.5, 0.1] }, hairWind: 0.6, clothWind: 0.4 });
      facing = turn < 0.5 ? -1 : 1;
      const tn = turn < 0.5 ? lerp(0.5, 0.97, turn * 2) : lerp(0.97, 0.5, (turn - 0.5) * 2);
      const yaw = turn < 0.5 ? lerp(0.5, 0.05, turn * 2) : lerp(-0.05, 0.45, (turn - 0.5) * 2);
      const rl = [(reelEnd[0] - gx) / s, (reelEnd[1] - (root[1] + dy)) / s];
      const reach = smooth(remap(tc, 2.45, 2.95));
      const seated = { hip: [-6, -14], lean: 0.12, turn: 0.55, footN: [30, 0], footF: [36, 0], handF: [-14, -6], hsF: 'open', elbowF: 0, nearLegFront: true,
        handN: [lerp(14, rl[0], reach), lerp(-24, rl[1], reach)], hsN: reach > 0.6 ? 'grip' : 'relax', elbowN: 3,
        head: { yaw: lerp(0.45, 0.2, reach) + lookUp * 0.25, pitch: lerp(0.1, -0.15, reach) + lookUp * 0.7 }, face: { smile: 0.6, look: [0.4, lookUp * 0.8] } };
      const mid = { hip: [-4, -34], lean: 0.5, turn: 0.55, footN: [12, 0], footF: [18, 0], handN: [10, -22], handF: [4, -18], elbowF: 0, head: { yaw: 0.45, pitch: -0.2 }, face: { smile: 0.5 } };
      P = deepMerge(stand, { turn: tn, head: { yaw } });
      if (sitT > 0) P = sitT < 0.5 ? interp(deepMerge(stand, { turn: 0.5, head: { yaw: 0.45 } }), deepMerge(stand, mid), sitT * 2) : interp(deepMerge(stand, mid), deepMerge(stand, seated), (sitT - 0.5) * 2);
      if (tc >= 2.3) P = deepMerge(stand, seated);
    }
    drawChar(ctx, GIRL, P, { x: gx, y: root[1] + dy, s, facing, env, shadowA: 0.22 });
    kiteLine(ctx, gi.toScreen([reel[0], reel[1] - 7]), [W + 60, -160], 0.97, { w: 1.3, glint: 0.4 });
    drawBlades(ctx, this.blades, windLaunch, g, F.t);
  }
});
// SH30 · the swallow kite against the evening light; a real swallow cuts past and away along the river
shot({ id: 'sky', dur: 3.7,
  setup() {
    const c = mkCanvas(W, H), x = c.getContext('2d');
    paintSky(x, { g: 0.92, hz: H + 200, skyTop: 0, sun: [1120, 380] });
    softSpot(x, 1120, 380, 900, [255, 214, 150], 0.35);
    paintClouds(x, { g: 0.92, hz: 1300, clouds: [[260, 1180, 1.8], [1600, 1240, 2.0]], cloudLight: [0.2, -0.9] });
    applyPaper(x, W, H, 0.1);
    this.bg = c;
  },
  draw(ctx, lt) {
    const tc = twos(lt);
    ctx.drawImage(this.bg, 0, 0);
    const kp = [900 + Math.sin(F.t * 0.8) * 16, 520 + Math.sin(F.t * 1.1) * 12];
    const kst = { x: kp[0], y: kp[1], s: 6.6, rot: -0.06 + Math.sin(F.t * 0.9) * 0.04, sx: 0.96, patch: 1, sun: 1, billow: 1, wing: 1.2, flutter: 0.3, line: 2.4, backlit: 1, tint: [255, 245, 235], glowX: 22, glowY: -14, bridle: true };
    kiteLine(ctx, [-80, H + 120], kitePoint(kst, [0, -2]), 0.97, { w: 1.4, glint: 0.6, color: 'rgba(255,240,215,0.9)' });
    drawKite(ctx, kst);
    // swallow: darting past the kite, banking away along the river
    const st = remap(tc, 1.0, 3.3);
    if (st > 0 && st < 1) {
      const path = catmull([[-80, 760], [420, 700], [760, 610], [1060, 520], [1400, 600], [2050, 660]], false, 12);
      const i = Math.min(path.length - 2, Math.floor(easeIn(st) * 0.4 * (path.length - 1) + st * 0.6 * (path.length - 1)));
      const p = path[i], q = path[i + 1], ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
      drawSwallow(ctx, p[0], p[1], 6.2, ang, F.t * 38, [140, 120, 130]);
    }
  }
});
// SH31 · final wide: side by side on the bank, the town sinking into warm light, a thin line to the sky. Title.
shot({ id: 'final', dur: 5.8,
  setup() { riverSetup(this, { g: 1.0, hz: 560, edge: 715, bankS: 0.9, sun: [1320, 500], sunX: 1320, clouds: [[340, 470, 1.0], [1640, 480, 0.9]], cloudLight: [0.5, -0.1], reeds: { n: 180 }, blades: { y0: 1000, n: 280, s: 1.4 } }); },
  draw(ctx, lt) {
    const g = 1, env = envRiver(g, { L: norm2([0.2, -0.5]), tint: hex('#ffd9a8') }), tc = twos(lt), s = 2.1;
    riverDrawBase(ctx, this, (x, t) => 0.25 + 0.1 * Math.sin(t * 1.2 + x * 0.004), lt);
    const kst = { x: 1460 + Math.sin(F.t * 0.8) * 6, y: 250 + Math.sin(F.t * 1.1) * 5, s: 0.9, rot: 0.03, patch: 1, sun: 1, billow: 1, wing: 0.6, line: 0.6, tint: [255, 214, 170], backlit: 0.5 };
    const gp = gpSit(24, { back: true, lean: 0.05, turn: 0.75, handN: [40, -48], handF: [46, -50], hsN: 'grip', head: { yaw: 1.7, pitch: 0.35 } });
    drawStool(ctx, 820, 975, s, env);
    const gi = drawChar(ctx, GRANDPA, gp, { x: 820, y: 975, s, facing: 1, env, shadowA: 0.3 });
    const P = G({ back: true, hip: [-8, -14], lean: 0.12, turn: 0.7, footN: [30, 0], footF: [36, 0], handN: [28, -36], handF: [22, -30], hsN: 'grip', head: { yaw: 1.65, pitch: 0.4, roll: -0.12 }, hairWind: 0.3 });
    drawChar(ctx, GIRL, P, { x: 905, y: 985, s, facing: 1, env, shadowA: 0.3 });
    const rc = lerp2(gi.toScreen(gi.r.wrN), gi.toScreen(gi.r.wrF), 0.5);
    kiteLine(ctx, add2(rc, [8, -6]), kitePoint(kst, [0, -2]), 0.97, { w: 1.0, glint: 0.5, color: 'rgba(255,236,200,0.8)' });
    drawKite(ctx, kst);
    drawBlades(ctx, this.blades, (x, t) => 0.25 + 0.1 * Math.sin(t * 1.2 + x * 0.004), g, F.t);
    // fade out to the title
    const dim = smooth(remap(lt, 2.6, 4.0));
    fadeBlack(ctx, dim * 0.92);
    const ta = smooth(remap(lt, 3.0, 4.0)) * (1 - smooth(remap(lt, 5.25, 5.75)));
    if (ta > 0) {
      ctx.save(); ctx.globalAlpha = ta;
      const size = 92, tw = textWidth('爷爷的燕子', size, { spacing: 14 });
      drawText(ctx, '爷爷的燕子', W / 2 - tw / 2, H / 2 + size * 0.35, size, '#f3e7d2', { spacing: 14 });
      ctx.restore();
    }
    fadeBlack(ctx, smooth(remap(lt, 5.3, 5.8)));
  }
});
