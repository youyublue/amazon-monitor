'use strict';
// ───────────────────────── motion-test player ─────────────────────────
const canvas = document.getElementById('film'), ctx = canvas.getContext('2d');
const list = document.getElementById('list'), title = document.getElementById('title'), note = document.getElementById('note');
const playBtn = document.getElementById('play'), stepBtn = document.getElementById('step'), timeEl = document.getElementById('time');
let cur = 0, t = 0, playing = true, speed = 1, last = performance.now(), allMode = false;
function renderClip(i, tt) {
  const c = CLIPS[i];
  F.t = tt; F.frame = Math.floor(tt * 24); F.draw = Math.floor(tt * 12);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.save(); c.draw(ctx, Math.floor(tt * 24) / 24); ctx.restore();
}
window.__clipFrame = (i, tt) => renderClip(i, tt);
window.__clips = CLIPS.map(c => ({ name: c.name, dur: c.dur }));
function select(i) {
  cur = i; t = 0;
  [...list.children].forEach((b, k) => b.setAttribute('aria-current', k === i ? 'true' : 'false'));
  title.textContent = `${i + 1}. ${CLIPS[i].name}`; note.textContent = CLIPS[i].note;
}
CLIPS.forEach((c, i) => {
  const b = document.createElement('button'); b.textContent = `${i + 1}. ${c.name}`;
  b.onclick = () => { allMode = false; select(i); }; list.appendChild(b);
});
const allBtn = document.createElement('button'); allBtn.textContent = '全部连播'; allBtn.onclick = () => { allMode = true; select(0); }; list.appendChild(allBtn);
playBtn.onclick = () => { playing = !playing; playBtn.textContent = playing ? '暂停' : '播放'; };
stepBtn.onclick = () => { playing = false; playBtn.textContent = '播放'; t = (Math.floor(t * 24) + 1) / 24; if (t >= CLIPS[cur].dur) t = 0; };
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { speed = +b.dataset.speed; document.querySelectorAll('[data-speed]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false')); });
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing) { t += dt * speed; if (t >= CLIPS[cur].dur) { if (allMode) select((cur + 1) % CLIPS.length); else t = 0; } }
  renderClip(cur, t);
  timeEl.textContent = `${t.toFixed(2)} / ${CLIPS[cur].dur.toFixed(2)} s · 第 ${Math.floor(t * 24) + 1} 帧`;
  requestAnimationFrame(loop);
}
select(0); requestAnimationFrame(loop);
window.__ready = true;
