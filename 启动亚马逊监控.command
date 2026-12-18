#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
  nvm use 24 >/dev/null 2>&1 || true
fi
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" != "24" ]]; then
  print '请先安装 Node.js 24，再双击这个文件。'
  read 'reply?按回车关闭…'
  exit 1
fi
if curl --noproxy '*' --silent --max-time 2 http://127.0.0.1:4317/api/health | node -e 'let s="";for await(const c of process.stdin)s+=c;try{process.exit(JSON.parse(s).app==="amazon-local-monitor"?0:1)}catch{process.exit(1)}' 2>/dev/null; then
  print '监控服务已在运行。请手动打开：http://127.0.0.1:4317'
  exit 0
fi
if lsof -nP -iTCP:4317 -sTCP:LISTEN >/dev/null 2>&1; then
  print '4317 端口已有服务运行。请先关闭原监控终端，再启动本机模式。'
  read 'reply?按回车关闭…'
  exit 1
fi
if [[ ! -d node_modules ]]; then
  npm ci --no-audit --no-fund || { read 'reply?依赖安装失败。按回车关闭…'; exit 1; }
fi
if [[ ! -f dist/index.html ]]; then
  npm run build || { read 'reply?构建失败。按回车关闭…'; exit 1; }
fi
print '星图即将启动。请保留此窗口；按 Control+C 可停止程序。'
print '浏览器请手动打开：http://127.0.0.1:4317'
exec node server/index.ts
