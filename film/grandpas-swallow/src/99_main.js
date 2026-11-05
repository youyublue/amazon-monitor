'use strict';
// ───────────────────────── player ─────────────────────────
const canvas = document.getElementById('film'), ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
let TOTAL = 0;
for (const s of SHOTS) { s.start = TOTAL; TOTAL += s.dur; }
window.FILM = { SHOTS, TOTAL };

// film grain + soft vignette, prepared once
let GRAIN = [], VIGNETTE = null;
function prepareFinish() {
  for (let k = 0; k < 4; k++) {
    const c = mkCanvas(256, 256), x = c.getContext('2d'), id = x.createImageData(256, 256), r = mulberry32(900 + k);
    for (let i = 0; i < id.data.length; i += 4) { const v = 128 + (r() + r() - 1) * 90; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    x.putImageData(id, 0, 0); GRAIN.push(c);
  }
  VIGNETTE = mkCanvas(W, H);
  const v = VIGNETTE.getContext('2d'), g = v.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05);
  g.addColorStop(0, 'rgba(20,15,10,0)'); g.addColorStop(1, 'rgba(20,15,10,0.28)');
  v.fillStyle = g; v.fillRect(0, 0, W, H);
}
function finish(ctx, frame) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(VIGNETTE, 0, 0);
  const g = GRAIN[frame % 4], pat = ctx.createPattern(g, 'repeat'), r = mulberry32(frame * 31);
  ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.07;
  ctx.translate(-r() * 256, -r() * 256); ctx.fillStyle = pat; ctx.fillRect(0, 0, W + 256, H + 256); ctx.restore();
}

function shotAt(t) { for (const s of SHOTS) if (t < s.start + s.dur) return s; return SHOTS[SHOTS.length - 1]; }
let lastFrame = -1;
function renderAt(t) {
  t = clamp(t, 0, TOTAL - 1e-4);
  const frame = Math.floor(t * FPS);
  if (frame === lastFrame) return;
  lastFrame = frame;
  const tq = frame / FPS, s = shotAt(tq);
  F.t = tq; F.frame = frame; F.draw = Math.floor(tq * 12);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.save(); s.draw(ctx, tq - s.start); ctx.restore();
  finish(ctx, frame);
}
window.__renderAt = t => { lastFrame = -1; renderAt(t); };

async function prepare(onProgress) {
  const steps = SHOTS.length + 2;
  let i = 0;
  const tick = async () => { onProgress(++i / steps); await new Promise(r => setTimeout(r, 0)); };
  prepareFinish(); await tick();
  for (const s of SHOTS) { const a = performance.now(); if (s.setup) s.setup(); if (params.has('prof')) console.log('LOG setup', s.id, Math.round(performance.now() - a)); await tick(); }
}

// ── test sheets ──
if (params.get('test')) {
  document.getElementById('cover').classList.add('hidden');
  TESTS[params.get('test')](ctx); window.__ready = true;
} else boot();

async function boot() {
  const cover = document.getElementById('cover'), hint = document.getElementById('hint'), bar = document.getElementById('bar');
  const pauseBtn = document.getElementById('pauseBtn'), replayBtn = document.getElementById('replayBtn');
  const icoPause = document.getElementById('icoPause'), icoPlay = document.getElementById('icoPlay');
  const progI = document.querySelector('#prog i'), timeEl = document.getElementById('time');
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  // a quiet still while preparing
  ctx.fillStyle = '#0b0b0c'; ctx.fillRect(0, 0, W, H);
  await prepare(p => { hint.textContent = `正在准备画面 ${Math.round(p * 100)}%`; });
  hint.textContent = '正在合成声音…';
  await new Promise(r => setTimeout(r, 20));
  let track = null;
  const ta = performance.now();
  try { track = buildSoundtrack(SHOTS, TOTAL); } catch (e) { console.error(e); }
  window.__audioMs = performance.now() - ta; window.__track = track;
  // poster frame: the kite under the eave
  const posterT = params.has('t') ? parseFloat(params.get('t')) : SHOTS.find(s => s.id === 'stall').start + 2.0;
  window.__renderAt(posterT);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, H);
  const size = 84, tw = textWidth('爷爷的燕子', size, { spacing: 12 });
  drawText(ctx, '爷爷的燕子', W / 2 - tw / 2, H / 2 - 120, size, '#f3e7d2', { spacing: 12 });
  cover.classList.remove('loading');
  hint.textContent = '点击播放';
  window.__ready = true;
  if (params.has('t')) { cover.classList.add('hidden'); window.__renderAt(posterT); return; }

  let ac = null, src = null, startedAt = 0, offset = 0, playing = false, ended = false, clockStart = 0;
  const now = () => {
    if (!playing) return offset;
    return ac ? ac.currentTime - startedAt + offset : (performance.now() - clockStart) / 1000 + offset;
  };
  function startAudio(from) {
    if (!ac || !track) return;
    if (src) { try { src.stop(); } catch (e) {} src.disconnect(); }
    src = ac.createBufferSource(); src.buffer = track.buffer(ac); src.connect(ac.destination);
    src.start(0, from); startedAt = ac.currentTime;
  }
  function play(from = 0) {
    if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { try { ac = new AC(); } catch (e) { ac = null; } } }
    offset = from; ended = false; playing = true;
    if (ac) { ac.resume(); startAudio(from); } else clockStart = performance.now();
    setIcon(); loop();
  }
  function pause() {
    if (!playing) return;
    offset = now(); playing = false;
    if (ac) ac.suspend();
    setIcon(); showBar(true);
  }
  function resume() {
    if (playing || ended) return;
    playing = true;
    if (ac) { startedAt = ac.currentTime; ac.resume(); } else clockStart = performance.now();
    setIcon(); loop();
  }
  function replay() { if (ac) ac.resume(); play(0); }
  function setIcon() {
    icoPause.classList.toggle('hidden', !playing); icoPlay.classList.toggle('hidden', playing);
    pauseBtn.setAttribute('aria-label', playing ? '暂停' : '继续');
  }
  let raf = 0;
  function loop() {
    cancelAnimationFrame(raf);
    const step = () => {
      const t = now();
      if (t >= TOTAL) { renderAt(TOTAL - 0.01); playing = false; ended = true; offset = TOTAL; if (src) { try { src.stop(); } catch (e) {} } setIcon(); showBar(true); updateBar(TOTAL); return; }
      renderAt(t); updateBar(t);
      if (playing) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function updateBar(t) { progI.style.width = `${(t / TOTAL) * 100}%`; timeEl.textContent = `${fmt(t)} / ${fmt(TOTAL)}`; }
  let hideTimer = 0;
  function showBar(stay) {
    bar.classList.add('show'); clearTimeout(hideTimer);
    if (!stay && playing) hideTimer = setTimeout(() => { if (playing) bar.classList.remove('show'); }, 2200);
  }
  cover.addEventListener('click', () => { cover.classList.add('hidden'); bar.classList.remove('hidden'); play(0); showBar(false); });
  pauseBtn.addEventListener('click', e => { e.stopPropagation(); if (ended) replay(); else if (playing) pause(); else resume(); showBar(!playing); });
  replayBtn.addEventListener('click', e => { e.stopPropagation(); replay(); showBar(false); });
  canvas.addEventListener('click', () => { if (cover.classList.contains('hidden')) { if (ended) replay(); else if (playing) pause(); else resume(); showBar(!playing); } });
  window.addEventListener('mousemove', () => { if (!bar.classList.contains('hidden')) showBar(!playing); });
  window.addEventListener('touchstart', () => { if (!bar.classList.contains('hidden')) showBar(!playing); }, { passive: true });
  window.addEventListener('keydown', e => {
    if (cover.classList.contains('hidden') === false) { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); cover.click(); } return; }
    if (e.code === 'Space' || e.code === 'KeyK') { e.preventDefault(); if (ended) replay(); else if (playing) pause(); else resume(); showBar(!playing); }
    if (e.code === 'KeyR') { replay(); showBar(false); }
  });
  document.getElementById('playBtn').focus();
  timeEl.textContent = `0:00 / ${fmt(TOTAL)}`;
  window.__player = { play, pause, resume, replay, now: () => now(), state: () => ({ playing, ended }) };
}
