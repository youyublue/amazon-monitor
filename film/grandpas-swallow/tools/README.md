# 检查用脚本（Playwright + Node）

本地需要 `npm i -D playwright` 并装好浏览器（`npx playwright install chromium`）；`mvideo.cjs` 另需 ffmpeg。路径参数都用绝对路径。

- `contact.cjs 成片.html out.png 秒1 秒2 …`：正片按时间抽帧拼成联系表
- `mcontact.cjs 动作小样.html out.png 片段序号 秒…`：动作小样抽帧（可设环境变量 `CROP='[x,y,w,h]' COLS=6 CH=400` 裁切放大）
- `mvideo.cjs 动作小样.html 帧目录`：导出动作小样逐帧 JPG，再用 `ffmpeg -framerate 24 -i 帧目录/f%05d.jpg -c:v libx264 -pix_fmt yuv420p out.mp4` 合成
- `player.cjs 成片.html 输出目录`：断网打开成片，测试播放/暂停/重播并报告错误
- `frames.cjs`、`shot.cjs`：单帧/测试页截图；`audiotest.cjs`：在 Node 里合成音轨并导出 WAV（需传入镜头列表 JSON）
