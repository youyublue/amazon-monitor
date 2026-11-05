'use strict';
// ───────────────────────── character motion tests (动作小样) ─────────────────────────
const dm = (a, b) => { const o = Array.isArray(a) ? a.slice() : Object.assign({}, a); for (const k in b) o[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) ? dm(a[k], b[k]) : b[k]; return o; };
const Gp = o => dm(standPose(GIRL), o || {}), GPp = o => dm(standPose(GRANDPA), o || {});
const tw = t => Math.floor(t * 12 + 1e-6) / 12;
const GY = 930;
// small life: breathing and blinking on top of any pose
function alive(P, t, seed = 0) {
  const b = Math.sin(t * 2.3 + seed) * 0.5 + 0.5;
  P.hip = [P.hip[0], P.hip[1] - b * 0.35];
  P.lean = (P.lean || 0) + (b - 0.5) * 0.012;
  const blinkT = (t + seed * 0.7) % 2.7;
  if (blinkT < 0.09) P.face = Object.assign({}, P.face, { eyes: 0.05 });
  return P;
}
function stage(ctx, o = {}) {
  const g = ctx.createLinearGradient(0, 0, 0, GY);
  g.addColorStop(0, '#efe7d6'); g.addColorStop(1, '#e6dac2');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, GY);
  ctx.fillStyle = '#d3c6a8'; ctx.fillRect(0, GY, W, H - GY);
  ctx.fillStyle = 'rgba(90,70,40,0.35)'; ctx.fillRect(0, GY, W, 2);
  if (o.scroll != null) { // ground marks that slide past when a character walks in place
    ctx.fillStyle = 'rgba(90,70,40,0.28)';
    const sp = 160;
    for (let x = -sp + ((-o.scroll % sp) + sp) % sp; x < W + sp; x += sp) { ctx.fillRect(x, GY + 26, 60, 4); ctx.fillRect(x + 80, GY + 70, 40, 3); }
  }
}
const ENV_M = () => charEnv({ L: norm2([-0.55, -0.8]) });
function stemIn(ctx, info, t, up = 0) {
  const hand = info.toScreen(info.r.wrN), tip = add2(hand, [36 + Math.sin(t * 5.2) * 10 * (1 - up), 30 - up * 60]);
  grassStemM(ctx, hand, tip, Math.sin(t * 5.2));
}
function grassStemM(ctx, a, b, sway) {
  const m = [lerp(a[0], b[0], .5) + sway * 6, lerp(a[1], b[1], .5) - 6];
  ink(ctx, quadPts(a, m, b, 8), { w: 2.2, color: '#7c9a4c', taper: [0, 0.7], min: 0.3 });
  ink(ctx, quadPts(b, [b[0] + 6, b[1] - 4], [b[0] + 11, b[1] + 1], 4), { w: 3.6, color: '#a7b267', taper: [0.3, 0.7], min: 0.2 });
}
function chairAt(ctx, x, y, s, side = -1) { ctx.save(); ctx.setTransform(s, 0, 0, s, x, y); bambooChair(ctx, 0, 0, 1 / s, side); ctx.restore(); }

const CLIPS = [];
const clip = c => CLIPS.push(c);

// 1 ── girl walking (side view, feet planted, loops)
clip({ name: '女孩·走路', note: '支撑脚贴地不滑，重心起伏，手臂与腿反向摆动；头发和衣角有轻微跟随。', dur: 3.15,
  draw(ctx, t) {
    const s = 4.6, cyc = 1.05, p = tw(t) / cyc, L = gait2Stride(GIRL);
    stage(ctx, { scroll: p * L * s });
    const wk = gait2(GIRL, p);
    const P = alive(Gp(dm(wk, { head: { yaw: 0.6, pitch: 0.02 + wk.headBob * 0.015 }, face: { look: [0.5, 0], smile: 0.25 }, hairWind: 0.12, clothWind: 0.1 })), t);
    drawChar(ctx, GIRL, P, { x: 900, y: GY, s, facing: 1, env: ENV_M() });
  } });
// 2 ── girl running
clip({ name: '女孩·奔跑', note: '有腾空期，上身前倾，屈肘摆臂；发梢和衣服被带起。', dur: 2.4,
  draw(ctx, t) {
    const s = 4.6, cyc = 0.6, p = tw(t) / cyc, L = gait2Stride(GIRL, { run: 1 });
    stage(ctx, { scroll: p * L * s });
    const rn = gait2(GIRL, p, { run: 1 });
    const P = Gp(dm(rn, { head: { yaw: 0.65, pitch: 0.05 }, face: { look: [0.5, 0], smile: 0.6, open: 0.25 }, hairWind: 0.7, clothWind: 0.7 }));
    drawChar(ctx, GIRL, P, { x: 900, y: GY, s, facing: 1, env: ENV_M() });
  } });
// 3 ── grandpa walking slowly
clip({ name: '爷爷·慢走', note: '步子小、略弯腰，脚落地稳；动作慢但不夸张衰老。', dur: 3.9,
  draw(ctx, t) {
    const s = 3.6, cyc = 1.3, o = { stride: 50, lean: 0.08, liftK: 0.75 }, p = tw(t) / cyc, L = gait2Stride(GRANDPA, o);
    stage(ctx, { scroll: p * L * s });
    const wk = gait2(GRANDPA, p, o);
    const P = alive(GPp(dm(wk, { head: { yaw: 0.6, pitch: 0.0 }, face: { look: [0.5, 0], smile: 0.2 } })), t, 1);
    drawChar(ctx, GRANDPA, P, { x: 900, y: GY, s, facing: 1, env: ENV_M() });
  } });
// 4 ── grandpa pushes up from the chair, rubs his knee
clip({ name: '爷爷·撑着椅子起身、揉膝盖', note: '先收脚、身体前倾把重心移到脚上，双手撑膝盖发力起身，再直腰；站稳后顺手揉一下膝盖。', dur: 5.4,
  draw(ctx, t) {
    const s = 3.9, tc = tw(t), x0 = 780;
    stage(ctx);
    chairAt(ctx, x0, GY, s, -1);
    const sit = (o) => GPp(dm({ hip: [0, -48], lean: 0.18, turn: 0.5, footN: [36, 0], footF: [44, 0], handN: [34, -55], handF: [40, -57], hsN: 'relax', hsF: 'relax', elbowN: 0, elbowF: 0,
      head: { yaw: 0.6, pitch: -0.05 }, face: { look: [0.5, 0], smile: 0.2 } }, o));
    const keys = [
      [0, sit({})],
      [0.6, sit({})],
      [1.1, sit({ footN: [24, 0], footF: [30, 0], lean: 0.3, handN: [30, -55], handF: [35, -57], head: { pitch: -0.2 }, face: { look: [0.5, -0.4] } })],
      [1.7, sit({ hip: [5, -49], footN: [24, 0], footF: [30, 0], lean: 0.75, handN: [30, -53], handF: [34, -55], hsN: 'open', hsF: 'open', head: { pitch: -0.15 }, face: { look: [0.5, -0.3], brow: -0.3 } })],
      [2.4, sit({ hip: [14, -68], footN: [24, 0], footF: [30, 0], lean: 0.62, handN: [29, -55], handF: [33, -57], hsN: 'open', hsF: 'open', head: { pitch: -0.05 }, face: { look: [0.5, -0.2], brow: -0.55, mouth: 'press', smile: 0 } }), 'io'],
      [3.0, sit({ hip: [20, -83], footN: [24, 0], footF: [30, 0], lean: 0.3, handN: [24, -66], handF: [29, -68], hsN: 'relax', hsF: 'relax', head: { pitch: 0 }, face: { brow: -0.3, mouth: 'press' } })],
      [3.4, sit({ hip: [22, -89], footN: [24, 0], footF: [30, 0], lean: 0.1, handN: [17, -80], handF: [26, -80], head: { pitch: 0.02 }, face: { brow: -0.1, mouth: 'neutral', smile: 0.05 } })],
      [3.75, sit({ hip: [21, -87.5], footN: [24, 0], footF: [30, 0], lean: 0.38, handN: [27, -52], handF: [27, -76], hsN: 'open', head: { pitch: -0.35 }, face: { look: [0.4, -0.7], brow: -0.15 } })],
      [4.5, sit({ hip: [21, -87.5], footN: [24, 0], footF: [30, 0], lean: 0.38, handN: [27, -52], handF: [27, -76], hsN: 'open', head: { pitch: -0.35 }, face: { look: [0.4, -0.7], brow: -0.15 } })],
      [5.0, sit({ hip: [22, -89], footN: [24, 0], footF: [30, 0], lean: 0.1, handN: [17, -80], handF: [26, -80], head: { pitch: 0.05 }, face: { look: [0.5, 0], smile: 0.3 } })],
      [5.4, sit({ hip: [22, -89], footN: [24, 0], footF: [30, 0], lean: 0.1, handN: [17, -80], handF: [26, -80], head: { pitch: 0.05 }, face: { look: [0.5, 0], smile: 0.3 } })]];
    let P = key(keys, tc);
    if (tc > 3.75 && tc < 4.5) { const a = (tc - 3.75) * 14; P = dm(P, { handN: [27 + Math.cos(a) * 2.5, -52 + Math.sin(a) * 1.6] }); }
    P = alive(P, t, 2);
    drawChar(ctx, GRANDPA, P, { x: x0, y: GY, s, facing: 1, env: ENV_M(), shadowA: 0.15 });
  } });
// 5 ── girl squatting with a grass stem → looks up → stands → tiptoe reach, just short
clip({ name: '女孩·蹲着逗蚂蚁→抬头→踮脚够风筝', note: '蹲姿身体前倾；抬头时先动眼睛再动头；起身后踮脚连够两下，差一点够不到，抿嘴。', dur: 6.2,
  draw(ctx, t) {
    const s = 4.3, tc = tw(t), x0 = 900;
    stage(ctx);
    // the kite hanging on a nail above her: tail tips just above her best reach
    const kc = [x0 + 2 * s, GY - 186 * s];
    fillPoly(ctx, ellipsePts(kc[0], kc[1] - 31 * s, 4, 4, 8), '#3a3430');
    drawKite(ctx, { x: kc[0], y: kc[1], s, patch: 0, kink: 1, billow: 0.75, tremble: 0.3, line: 2.2 });
    const sq = o => Gp(dm({ hip: [-3, -29], lean: 0.62, turn: 0.4, footN: [-3, 0], footF: [5, 0], handN: [24, -16], handF: [18, -24], hsN: 'pinch', hsF: 'relax', head: { yaw: 0.7, pitch: -0.45 }, face: { look: [0.5, -0.6] } }, o));
    const up = (h, b, toe) => Gp({ hip: [0, -62.8 - h], lean: -0.04, turn: 0.5, footN: [-3, 0], footF: [5, 0], toeN: toe, toeF: toe,
      handN: [-1, -150 - h - b], handF: [7, -142 - h - b * 0.6], elbowN: 2, elbowF: 2, hsN: 'open', hsF: 'open', head: { yaw: 0.4, pitch: 0.85 }, face: { look: [0.2, 0.9], mouth: 'press', brow: 0.35 } });
    const keys = [
      [0, sq({})], [1.6, sq({})],
      [1.85, sq({ head: { pitch: -0.4 }, face: { look: [0.3, 0.6] } })],
      [2.2, sq({ lean: 0.32, head: { yaw: 0.45, pitch: 0.65 }, face: { look: [0.2, 0.85], open: 0.2 } })],
      [2.5, sq({ lean: 0.3, hsN: 'relax', handN: [16, -22], head: { yaw: 0.45, pitch: 0.65 }, face: { look: [0.2, 0.85], open: 0.2 } })],
      [3.1, Gp({ hip: [0, -62.8], turn: 0.5, footN: [-3, 0], footF: [5, 0], handN: [-2, -56], handF: [6, -58], head: { yaw: 0.45, pitch: 0.75 }, face: { look: [0.2, 0.9] } }), 'io'],
      [3.45, up(5, 0, 1)], [3.65, up(6, 3, 1)], [3.85, up(3, 0, 0.7)], [4.05, up(7, 4, 1)], [4.35, up(6, 2, 1)],
      [4.8, Gp({ hip: [0, -63.5], turn: 0.5, footN: [-3, 0], footF: [5, 0], toeN: 0.2, toeF: 0.2, handN: [2, -100], handF: [9, -96], elbowN: 2, elbowF: 2, hsN: 'open', hsF: 'relax', head: { yaw: 0.45, pitch: 0.75 }, face: { look: [0.2, 0.9], mouth: 'press', brow: 0.5 } })],
      [5.3, Gp({ hip: [0, -62.8], turn: 0.5, footN: [-3, 0], footF: [5, 0], handN: [-3, -57], handF: [6, -58], head: { yaw: 0.45, pitch: 0.7 }, face: { look: [0.2, 0.9], mouth: 'press', brow: 0.5 } })],
      [6.2, Gp({ hip: [0, -62.8], turn: 0.5, footN: [-3, 0], footF: [5, 0], handN: [-3, -57], handF: [6, -58], head: { yaw: 0.45, pitch: 0.7 }, face: { look: [0.2, 0.9], mouth: 'press', brow: 0.5 } })]];
    let P = key(keys, tc);
    if (tc < 1.7) P = dm(P, { handN: [24 + Math.sin(tc * 5.2) * 3, -16 + Math.abs(Math.sin(tc * 5.2)) * 2] });
    P = alive(P, t, 3);
    const info = drawChar(ctx, GIRL, P, { x: x0, y: GY, s, facing: 1, env: ENV_M() });
    if (tc < 2.45) stemIn(ctx, info, tc, smooth(remap(tc, 1.8, 2.3)));
    else grassStemM(ctx, [x0 + 30 * s, GY - 2], [x0 + 44 * s, GY - 4], 0);
  } });
// 6 ── grandpa reaches up from the chair and lifts the kite down
clip({ name: '爷爷·坐着伸手取下风筝', note: '先抬眼看、笑，再欠身用远侧的手去够（手臂从头后侧上去，不挡脸）；握住风筝下端后风筝才跟手移动，然后双手捧到胸前。', dur: 4.6,
  draw(ctx, t) {
    const s = 3.9, tc = tw(t), x0 = 760;
    stage(ctx);
    chairAt(ctx, x0, GY, s, -1);
    const sit = (o) => GPp(dm({ hip: [0, -48], lean: 0.15, turn: 0.55, footN: [36, 0], footF: [44, 0], handN: [34, -55], handF: [40, -57], hsN: 'relax', hsF: 'relax', elbowN: 0, elbowF: 0,
      head: { yaw: 0.55, pitch: 0.1 }, face: { look: [0.5, 0], smile: 0.15 } }, o));
    const hang = [42, -167];  // kite centre while on the nail (local)
    const keys = [
      [0, sit({})], [0.5, sit({ head: { pitch: 0.55 }, face: { look: [0.4, 0.8], smile: 0.55, brow: 0.3 } })],
      [0.85, sit({ lean: 0.05, hip: [1, -49], handF: [46, -98], elbowF: 1, hsF: 'open', head: { pitch: 0.62 }, face: { look: [0.4, 0.9], smile: 0.55 } })],
      [1.15, sit({ lean: 0.0, hip: [2, -51], handF: [42, -138], elbowF: 2, hsF: 'open', head: { pitch: 0.65 }, face: { look: [0.4, 0.9], smile: 0.55 } })],
      [1.55, sit({ lean: -0.08, hip: [4, -56], handF: [hang[0] - 1, hang[1] + 22], elbowF: 2, hsF: 'grip', head: { pitch: 0.7 }, face: { look: [0.3, 0.9], smile: 0.5 } })],
      [1.9, sit({ lean: -0.08, hip: [4, -57], handF: [hang[0] - 1, hang[1] + 16], elbowF: 2, hsF: 'grip', head: { pitch: 0.7 }, face: { look: [0.3, 0.9], smile: 0.5 } })],
      [2.7, sit({ lean: 0.15, hip: [0, -48], handF: [50, -100], elbowF: 1, hsF: 'grip', head: { pitch: 0.2 }, face: { look: [0.5, 0.1], smile: 0.6 } }), 'io'],
      [3.2, sit({ lean: 0.2, hip: [0, -48], handF: [52, -92], handN: [40, -84], elbowN: 0, elbowF: 1, hsN: 'grip', hsF: 'grip', head: { pitch: 0.05 }, face: { look: [0.5, -0.1], smile: 0.65 } })],
      [4.6, sit({ lean: 0.2, hip: [0, -48], handF: [52, -92], handN: [40, -84], elbowN: 0, elbowF: 1, hsN: 'grip', hsF: 'grip', head: { pitch: 0.05 }, face: { look: [0.5, -0.1], smile: 0.65 } })]];
    let P = alive(key(keys, tc), t, 4);
    P.facing = 1;
    const rig = solveRig(GRANDPA, P);
    const held = tc >= 1.55;
    const kc = held ? add2(rig.wrF, [3, -16 + (tc > 2.7 ? 6 : 0)]) : hang;
    const kst = { x: kc[0], y: kc[1], s: 1, rot: held ? -0.15 * smooth(remap(tc, 1.9, 2.7)) : 0, patch: 0, kink: 1, billow: 0.8, tremble: 0.25, line: 2 / s };
    if (!held) { fillPoly(ctx, ellipsePts(x0 + hang[0] * s, GY + (hang[1] - 31.5) * s, 4, 4, 8), '#3a3430'); drawKite(ctx, Object.assign({}, kst, { x: x0 + kc[0] * s, y: GY + kc[1] * s, s, line: 2 })); }
    else P.propBeforeNearArm = c => drawKite(c, kst);
    drawChar(ctx, GRANDPA, P, { x: x0, y: GY, s, facing: 1, env: ENV_M(), shadowA: 0.15 });
  } });
// 7 ── girl lifts the kite above her head, the paper fills, she lets go
clip({ name: '女孩·把风筝举过头顶→松手', note: '双手从胸前把风筝举高，手臂从头两侧上去（不再穿过脸）；纸面鼓起后松手，手臂顺势张开再放下，回头目送。', dur: 5.0,
  draw(ctx, t) {
    const s = 4.4, tc = tw(t), x0 = 1000;
    stage(ctx);
    const hold = (o) => Gp(dm({ hip: [0, -62.8], turn: 0.6, footN: [-4, 0], footF: [6, 0], hsN: 'grip', hsF: 'grip', head: { yaw: 0.6, pitch: 0.05 }, face: { look: [0.6, 0], smile: 0.35 }, hairWind: 0.6, clothWind: 0.5 }, o));
    const keys = [
      [0, hold({ handN: [13, -78], handF: [18, -80], elbowN: 0, elbowF: 0 })],
      [0.5, hold({ handN: [13, -78], handF: [18, -80], elbowN: 0, elbowF: 0 })],
      [1.4, hold({ handN: [3, -150], handF: [11, -147], elbowN: 2, elbowF: 2, head: { pitch: 0.12 } }), 'io'],
      [1.9, hold({ handN: [3, -151], handF: [11, -148], elbowN: 2, elbowF: 2, head: { pitch: 0.45 }, face: { look: [0.3, 0.8] } })],
      [2.5, hold({ handN: [3, -151], handF: [11, -148], elbowN: 2, elbowF: 2, head: { pitch: 0.08 }, face: { look: [0.6, 0.05], smile: 0.5, open: 0.15 } })],
      [2.75, hold({ handN: [3, -151], handF: [11, -148], elbowN: 2, elbowF: 2, head: { pitch: 0.08 }, face: { look: [0.6, 0.05], smile: 0.5, open: 0.15 } })],
      [3.05, hold({ handN: [-12, -146], handF: [22, -142], elbowN: 2, elbowF: 2, hsN: 'open', hsF: 'open', head: { yaw: 0.2, pitch: 0.5 }, face: { look: [-0.2, 0.7], smile: 0.6, open: 0.3 } })],
      [3.7, hold({ handN: [-6, -60], handF: [8, -62], elbowN: 0, elbowF: 0, hsN: 'relax', hsF: 'relax', head: { yaw: -0.35, pitch: 0.7 }, face: { look: [-0.6, 0.8], smile: 0.65, open: 0.25 } }), 'io'],
      [5.0, hold({ handN: [-6, -60], handF: [8, -62], elbowN: 0, elbowF: 0, hsN: 'relax', hsF: 'relax', head: { yaw: -0.4, pitch: 0.95 }, face: { look: [-0.6, 0.9], smile: 0.7, open: 0.25 } })]];
    const P = alive(key(keys, tc), t, 5);
    P.facing = -1;
    const rig = solveRig(GIRL, P), hm = lerp2(rig.wrN, rig.wrF, 0.5);
    const rel = 2.85;
    let kst;
    const pull = smooth(remap(tc, 1.6, 2.6));
    if (tc < rel) {
      const up = smooth(remap(tc, 0.5, 1.4));
      kst = { x: hm[0] + lerp(6, 0, up), y: hm[1] + lerp(22, -24, up), s: 1, rot: lerp(0.15, -0.03, up), sx: lerp(0.7, 0.8, up), patch: 1, sun: 1, billow: 0.45 + pull * 0.55, flutter: 0.2 + pull * 0.5, wing: pull, line: 2 / s };
      // the prop hook draws in the mirrored body space; un-mirror so the patch stays on the same wing
      P.propBeforeNearArm = c => { c.save(); c.scale(-1, 1); drawKite(c, Object.assign({}, kst, { x: -kst.x, rot: -kst.rot })); c.restore(); };
      drawChar(ctx, GIRL, P, { x: x0, y: GY, s, facing: -1, env: ENV_M() });
    } else {
      drawChar(ctx, GIRL, P, { x: x0, y: GY, s, facing: -1, env: ENV_M() });
      // after release: flies back over her (downwind = screen right) and climbs
      const u = tc - rel, hm0 = [7, -149 - 24];
      const kx = hm0[0] - (u < 0.5 ? u * 50 : 25 + (u - 0.5) * 28), ky = hm0[1] + (u < 0.5 ? u * 6 : 3 - (u - 0.5) * 70);
      drawKite(ctx, { x: x0 - kx * s, y: GY + ky * s, s: s * lerp(1, 0.7, clamp(u / 2)), rot: u < 0.5 ? u * 1.0 : 0.5 * Math.max(0, 1 - (u - 0.5) * 1.2) + Math.sin(u * 14) * 0.05, sx: 0.85, patch: 1, sun: 1, billow: 1, flutter: u < 1 ? 1.2 : 0.4, wing: 1, line: 2 });
    }
  } });
// 8 ── grandpa on the low stool: reels in, then nods
clip({ name: '爷爷·坐小凳收线、点头', note: '一手握轴，一手转线轴；线绷紧后手放松，抬头看风筝，点一下头。', dur: 4.2,
  draw(ctx, t) {
    const s = 4.2, tc = tw(t), x0 = 760;
    stage(ctx);
    drawStoolM(ctx, x0, GY, s);
    const reel = [32, -44], ang = K2([[0, 0], [0.3, 0], [2.0, 8, 'io'], [4.2, 8]], tc);
    const turning = tc > 0.3 && tc < 2.0;
    const P = alive(GPp({ hip: [0, -30], lean: 0.12, turn: 0.55, footN: [38, 0], footF: [46, 0], elbowN: 3, elbowF: 3,
      handF: [reel[0] - 8, reel[1] + 1], hsF: 'grip', handN: [reel[0] + 6 + Math.cos(ang) * (turning ? 3.5 : 0), reel[1] + Math.sin(ang) * (turning ? 3.5 : 0)], hsN: 'grip',
      head: { yaw: 0.6, pitch: K2([[0, 0.35], [2.2, 0.55], [2.6, 0.12], [2.9, 0.55], [4.2, 0.55]], tc) }, face: { look: [0.5, 0.6], smile: K2([[0, 0.15], [2.4, 0.45]], tc), brow: 0.1 } }), t, 6);
    P.propBeforeNearArm = c => drawReel(c, reel, 1.0, ang, ENV_M(), { axle: 5 });
    const info = drawChar(ctx, GRANDPA, P, { x: x0, y: GY, s, facing: 1, env: ENV_M(), shadowA: 0.15 });
    const lineFrom = info.toScreen([reel[0], reel[1] - 6]);
    const ten = K2([[0, 0.2], [2.0, 0.97]], tc);
    kiteLine(ctx, lineFrom, [W + 60, -100], ten, { w: 1.6, color: 'rgba(120,110,95,0.9)' });
  } });
// 9 ── she comes back, turns, sits beside him (on the near side, closer to the camera); he gives her one side of the reel
clip({ name: '女孩·走回来坐到爷爷身边，一起握线轴', note: '从前景走过来、停步、转身、屈膝坐在爷爷身旁（离镜头更近的一侧）；爷爷松开一边，她伸手握住线轴另一端，两人一起抬头看。', dur: 6.6,
  draw(ctx, t) {
    const s = 3.8, tc = tw(t), gx0 = 700, reel = [32, -44], dy = 34;
    stage(ctx);
    drawStoolM(ctx, gx0, GY, s);
    const share = smooth(remap(tc, 4.3, 4.9)), lookUp = smooth(remap(tc, 5.6, 6.2));
    const gp = alive(GPp({ hip: [0, -30], lean: 0.1, turn: 0.55, footN: [38, 0], footF: [46, 0], elbowN: 3, elbowF: 3,
      handF: [reel[0] - 7, reel[1] + 1], hsF: 'grip', handN: [lerp(reel[0] + 6, reel[0] - 2, share), lerp(reel[1], reel[1] + 14, share)], hsN: share > 0.5 ? 'relax' : 'grip',
      head: { yaw: K2([[0, 0.6], [2.4, 0.6], [3.0, 0.15], [4.9, 0.15], [5.6, 0.6]], tc), pitch: K2([[0, 0.5], [2.4, 0.5], [3.0, -0.1], [4.9, -0.1], [5.6, 0.1], [6.2, 0.55]], tc) }, face: { look: [0.5, 0.2], smile: 0.5 } }), t, 7);
    gp.propBeforeNearArm = c => drawReel(c, reel, 1.0, 0, ENV_M(), { axle: 5 });
    drawChar(ctx, GRANDPA, gp, { x: gx0, y: GY, s, facing: 1, env: ENV_M(), shadowA: 0.15 });
    // the reel's right-hand axle end, in screen space
    const reelEnd = [gx0 + (reel[0] + 9) * s, GY + reel[1] * s];
    const sitX = gx0 + 10 * s, walkEnd = 2.0, cyc = 1.05, L = gait2Stride(GIRL, { stride: 40 });
    const startX = sitX + walkEnd / cyc * L * s;
    let P, x, facing;
    if (tc < walkEnd) {
      const p = tc / cyc;
      P = Gp(dm(gait2(GIRL, p, { stride: 40 }), { head: { yaw: 0.55 }, face: { look: [0.5, 0.1], smile: 0.5 } }));
      x = startX - p * L * s; facing = -1;
    } else {
      x = sitX;
      const turn = smooth(remap(tc, walkEnd, 2.7)), sitT = smooth(remap(tc, 2.8, 3.9));
      const stand = Gp({ hip: [0, -62.8], turn: 0.5, footN: [-4, 0], footF: [5, 0], handN: [-3, -57], handF: [6, -58], head: { yaw: 0.5 }, face: { smile: 0.5, look: [0.5, 0.1] } });
      facing = turn < 0.5 ? -1 : 1;
      const tn = turn < 0.5 ? lerp(0.5, 0.97, turn * 2) : lerp(0.97, 0.5, (turn - 0.5) * 2);
      const yaw = turn < 0.5 ? lerp(0.5, 0.05, turn * 2) : lerp(-0.05, 0.45, (turn - 0.5) * 2);
      // where the reel end is in her local space (she faces right once seated)
      const rl = [(reelEnd[0] - x) / s, (reelEnd[1] - (GY + dy)) / s];
      const reach = smooth(remap(tc, 4.8, 5.4));
      const seated = { hip: [-6, -14], lean: 0.12, turn: 0.55, footN: [30, 0], footF: [36, 0], handF: [-14, -6], hsF: 'open', elbowF: 0, nearLegFront: true,
        handN: [lerp(14, rl[0], reach), lerp(-24, rl[1], reach)], hsN: reach > 0.6 ? 'grip' : 'relax', elbowN: 3,
        head: { yaw: lerp(0.45, 0.2, reach) + lookUp * 0.25, pitch: lerp(0.1, -0.15, reach) + lookUp * 0.65 }, face: { smile: 0.6, look: [0.4, lookUp * 0.8] } };
      const mid = { hip: [-4, -34], lean: 0.5, turn: 0.55, footN: [12, 0], footF: [18, 0], handN: [10, -22], handF: [4, -18], elbowF: 0, head: { yaw: 0.45, pitch: -0.2 }, face: { smile: 0.5 } };
      P = dm(stand, { turn: tn, head: { yaw } });
      if (sitT > 0) P = sitT < 0.5 ? interp(dm(stand, { turn: 0.5, head: { yaw: 0.45 } }), dm(stand, mid), sitT * 2) : interp(dm(stand, mid), dm(stand, seated), (sitT - 0.5) * 2);
      if (tc >= 3.9) P = dm(stand, seated);
      P = alive(P, t, 8);
    }
    drawChar(ctx, GIRL, P, { x, y: GY + dy, s, facing, env: ENV_M() });
    kiteLine(ctx, [gx0 + reel[0] * s, GY + (reel[1] - 7) * s], [W + 60, -80], 0.96, { w: 1.6, color: 'rgba(120,110,95,0.9)' });
  } });

function drawStoolM(ctx, x, y, s) {
  const env = ENV_M(), h = 24;
  const wood = rgb(hex('#9a6c40')), dark = rgb(hex('#6b4826'));
  for (const [dx, dz] of [[-13, -4], [12, -4], [-14, 4], [13, 4]]) ink(ctx, [[x + dx * s, y - h * s + dz * s * 0.4], [x + dx * 1.1 * s, y + dz * s * 0.4]], { w: 2.6 * s, color: dz < 0 ? dark : wood, taper: [0, 0], min: 1, press: 0 });
  const top = [[x - 17 * s, y - h * s - 2.6 * s], [x + 17 * s, y - h * s - 2.6 * s], [x + 17 * s, y - h * s], [x - 17 * s, y - h * s]];
  fillPoly(ctx, top, wood); ink(ctx, top.concat([top[0]]), { w: 2, color: '#3a2412', taper: [0.05, 0.05], min: 0.7 });
}
const K2 = (l, t) => key(l, t);
