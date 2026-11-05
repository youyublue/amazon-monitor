'use strict';
// visual test sheets, reachable with ?test=<name> (used during production checks)
const TESTS = {};
TESTS.kite = ctx => {
  ctx.fillStyle = '#8fb6d6'; ctx.fillRect(0, 0, W, H);
  const v = [
    { x: 260, y: 300, s: 4.2, patch: 0, kink: 1, billow: 1 },
    { x: 700, y: 300, s: 4.2, patch: 1, sun: 1, billow: 1, bridle: true },
    { x: 1160, y: 300, s: 4.2, patch: 1, sun: 0.6, billow: 0.1 },
    { x: 1620, y: 300, s: 4.2, patch: 1, sun: 1, backlit: 1, bridle: true },
    { x: 400, y: 800, s: 6, patch: 1, sun: 1, rot: 0.3, sx: 0.6, flutter: 1 },
    { x: 1000, y: 800, s: 2, patch: 1, sun: 1 },
  ];
  for (const st of v) drawKite(ctx, Object.assign({ line: 2 }, st));
  drawSwallow(ctx, 1400, 800, 6, -0.2, 1, null);
};
TESTS.chars = ctx => {
  ctx.fillStyle = '#c9d6c8'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#9aa792'; ctx.fillRect(0, 860, W, 220);
  const env = charEnv({});
  const g = standPose(GIRL);
  drawChar(ctx, GIRL, g, { x: 220, y: 860, s: 5.5, facing: 1, env });
  const g2 = standPose(GIRL); g2.head.yaw = 0.05; g2.face.look = [0, 0]; g2.turn = 0.9; g2.face.smile = 0.5; g2.handN = [-6, -60]; g2.handF = [8, -60];
  drawChar(ctx, GIRL, g2, { x: 520, y: 860, s: 5.5, facing: 1, env });
  // squat
  const sq = standPose(GIRL); sq.hip = [-2, -30]; sq.lean = 0.65; sq.footN = [-2, 0]; sq.footF = [6, 0]; sq.handN = [28, -18]; sq.handF = [26, -24]; sq.hsN = 'pinch'; sq.head.pitch = -0.4; sq.face.look = [0.4, -0.6];
  drawChar(ctx, GIRL, sq, { x: 780, y: 860, s: 5.5, facing: 1, env });
  const gp = standPose(GRANDPA); gp.face.smile = 0.3;
  drawChar(ctx, GRANDPA, gp, { x: 1080, y: 860, s: 3.9, facing: -1, env });
  const sit = standPose(GRANDPA); sit.hip = [0, -46]; sit.footN = [40, 0]; sit.footF = [46, 0]; sit.lean = 0.25; sit.handN = [38, -60]; sit.handF = [42, -64]; sit.hsN = 'grip'; sit.hsF = 'grip';
  drawChar(ctx, GRANDPA, sit, { x: 1400, y: 860, s: 3.9, facing: 1, env });
  const g3 = standPose(GIRL); g3.head.yaw = -0.5; g3.face.mouth = 'press'; g3.toeN = 1; g3.toeF = 1; g3.hip = [0, -66]; g3.handN = [4, -150]; g3.handF = [8, -146]; g3.hsN = 'open'; g3.hsF = 'open'; g3.elbowN = 2; g3.elbowF = 2; g3.head.pitch = 0.6;
  drawChar(ctx, GIRL, g3, { x: 1750, y: 860, s: 5.5, facing: -1, env });
};
TESTS.heads = ctx => {
  ctx.fillStyle = '#c9d6c8'; ctx.fillRect(0, 0, W, H);
  const env = charEnv({});
  for (let i = 0; i < 5; i++) {
    const g = standPose(GIRL); g.head.yaw = -1 + i * 0.5; g.face.smile = 0.3;
    drawChar(ctx, GIRL, g, { x: 200 + i * 380, y: 1500, s: 11, facing: 1, env, detail: 2 });
    const p = standPose(GRANDPA); p.head.yaw = -1 + i * 0.5; p.face.smile = 0.3;
    drawChar(ctx, GRANDPA, p, { x: 200 + i * 380, y: 1950, s: 9, facing: 1, env, detail: 2 });
  }
};
TESTS.street = ctx => {
  const cam = { x: 40, y: -150, s: 2.55 };
  const L = buildStreetLayers(cam);
  ctx.drawImage(L.back, 0, 0);
  const k = 1 / cam.s;
  const env = charEnv({ tint: hex('#c6d6d6'), shade: hex('#5d7aa0'), shadeAmt: 0.3 });
  const sit = standPose(GRANDPA); sit.hip = [0, -50]; sit.footN = [-36, 0]; sit.footF = [-30, 0]; sit.lean = 0.35; sit.handN = [-40, -58]; sit.handF = [-44, -62]; sit.hsN = 'grip'; sit.hsF = 'grip'; sit.head.pitch = -0.3; sit.facing = -1;
  const sp = toScr(cam, [ST.chair[0] + 2, ST.chair[1]]);
  drawChar(ctx, GRANDPA, sit, { x: sp[0], y: sp[1], s: cam.s, facing: -1, env, shadow: false });
  const sq = standPose(GIRL); sq.hip = [-2, -30]; sq.lean = 0.65; sq.footN = [-2, 0]; sq.footF = [6, 0]; sq.handN = [28, -18]; sq.handF = [26, -24]; sq.hsN = 'pinch'; sq.head.pitch = -0.4; sq.face.look = [0.4, -0.6];
  const gp = toScr(cam, [-235, 64]);
  drawChar(ctx, GIRL, sq, { x: gp[0], y: gp[1], s: cam.s, facing: 1, env });
  setWorld(ctx, cam); drawBike(ctx, ST.bike.rear, k); ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawKite(ctx, { x: toScr(cam, [ST.kite[0], ST.kite[1] + 33])[0], y: toScr(cam, [ST.kite[0], ST.kite[1] + 33])[1], s: cam.s, tint: hex('#c6d6d6'), line: 1.4 });
  ctx.drawImage(canopyLayer(cam), 0, 0);
};
TESTS.river = ctx => {
  const o = { g: 0.55, hz: 470, edge: 690, bankS: 0.9, sun: [1750, 260], sunX: 1750, steps: [80, 700, 120, 6, 14, 16] };
  ctx.drawImage(buildRiverBG(o), 0, 0);
  const reeds = makeReeds(5, 0, W, 700, 1, 160);
  F.t = 2; drawReeds(ctx, reeds, (x, t) => 0.3, o.g, 2);
  drawBlades(ctx, makeBlades(7, 900, 1080, 500, 1), (x, t) => 0.4, o.g, 2);
};
TESTS.hands = ctx => {
  ctx.drawImage(buildTableBG({ s: 1.2 }), 0, 0);
  const env = charEnv({});
  drawKite(ctx, { x: 960, y: 560, s: 11, patch: 0, kink: 1, line: 2.4, frameVis: 0.25 });
  drawHandCU(ctx, { who: 'grandpa', x: 1250, y: 120, ang: 1.9, s: 11, side: 'R', env, curl: [0.3, 0.5, 0.6, 0.7] });
  drawHandCU(ctx, { who: 'girl', x: 1650, y: 900, ang: -2.3, s: 11, side: 'L', env, curl: [0.1, 0.2, 0.3, 0.4], paste: true });
  drawHandCU(ctx, { who: 'grandpa', x: 300, y: 300, ang: 0.3, s: 9, side: 'R', env, curl: [0.95, 1, 1, 1] });
  drawPasteBowl(ctx, [300, 800], 11, env); drawBrush(ctx, [450, 750], -0.4, 11, env);
  drawPencil(ctx, [700, 950], -0.8, 11, env); drawExerciseBook(ctx, [1500, 700], 0.2, 11, env);
  drawReel(ctx, [700, 250], 12, 0.5, env);
};
