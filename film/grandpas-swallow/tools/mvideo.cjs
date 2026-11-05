const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const [file, dir] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('file://' + file); await p.waitForFunction(() => window.__ready);
  const clips = await p.evaluate(() => window.__clips);
  let n = 0;
  for (let i = 0; i < clips.length; i++) {
    const loops = clips[i].dur < 4 ? 2 : 1, frames = Math.round(clips[i].dur * 24 * loops);
    for (let f = 0; f < frames; f++) {
      const url = await p.evaluate(([i, t, name]) => {
        window.__clipFrame(i, t);
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d');
        x.drawImage(document.getElementById('film'), 0, 0, 1280, 720);
        x.fillStyle = 'rgba(30,24,18,0.75)'; x.font = '28px "WenQuanYi Zen Hei", sans-serif'; x.fillText(name, 32, 52);
        return c.toDataURL('image/jpeg', 0.9);
      }, [i, (f / 24) % clips[i].dur, `${i + 1}. ${clips[i].name}`]);
      fs.writeFileSync(`${dir}/f${String(n++).padStart(5, '0')}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  console.log('frames', n); await b.close();
})();
