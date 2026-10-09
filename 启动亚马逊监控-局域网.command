#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
  nvm use 24 >/dev/null 2>&1 || true
fi
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" != "24" ]]; then
  print '请先安装 Node.js 24，再双击这个文件。'
  read 'reply?按回车关闭…'
  exit 1
fi
if lsof -nP -iTCP:4317 -sTCP:LISTEN >/dev/null 2>&1; then
  print '4317 端口已有监控服务运行。请先关闭原监控终端，再启动局域网模式。'
  read 'reply?按回车关闭…'
  exit 1
fi
wifi_device=$(networksetup -listallhardwareports 2>/dev/null | awk '/Hardware Port: Wi-Fi/{getline; print $2; exit}')
lan_host=$(ipconfig getifaddr "$wifi_device" 2>/dev/null)
if [[ -z "$wifi_device" || -z "$lan_host" ]]; then
  print '没有找到已连接的 Wi-Fi 私有 IPv4 地址。请先连接家庭或办公室 Wi-Fi。'
  read 'reply?按回车关闭…'
  exit 1
fi
if [[ ! -d node_modules ]]; then
  npm ci --no-audit --no-fund || { read 'reply?依赖安装失败。按回车关闭…'; exit 1; }
fi
if [[ ! -f dist/index.html ]]; then
  npm run build || { read 'reply?构建失败。按回车关闭…'; exit 1; }
fi
export MONITOR_LAN_HOST="$lan_host"
export MONITOR_LAN_PASSWORD='ilife123'
print '本机网址：http://127.0.0.1:4317'
print "局域网网址：http://$lan_host:4317"
print '访问用户名：admin'
print "访问密码：$MONITOR_LAN_PASSWORD"
print '请手动在浏览器打开上述网址，并保持此终端窗口运行。'
exec node server/index.ts
