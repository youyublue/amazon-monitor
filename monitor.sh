#!/bin/zsh
# ASIN 日记后台服务控制
#   ./monitor.sh start [--local]   在后台启动（默认局域网模式；--local 只允许本机访问）；已在运行时不会重复启动
#   ./monitor.sh stop              正常关闭（等同 Ctrl+C，会保存采集进度）
#   ./monitor.sh restart [--local] 关闭后重新启动（代码更新后用）
#   ./monitor.sh status            查看是否在运行、进程号、启动时间和访问地址
#   ./monitor.sh logs [-f]         查看最近日志（-f 持续跟随，Ctrl+C 退出）
# 日志：data/logs/service.log    进程号：data/service.pid
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; nvm use 24 >/dev/null 2>&1 || true; fi
PROJECT="$PWD"; PIDFILE="data/service.pid"; LOG="data/logs/service.log"; PORT=4317

# The monitor's own node process: started here, or from a launch script in this folder.
service_pid() {
  local pid
  for pid in $(lsof -nP -iTCP:$PORT -sTCP:LISTEN -t 2>/dev/null | sort -u); do
    if ps -p $pid -o args= | grep -q 'server/index.ts' && [[ "$(lsof -a -p $pid -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" == "$PROJECT" ]]; then print $pid; return 0; fi
  done
  return 1
}
port_owner() { lsof -nP -iTCP:$PORT -sTCP:LISTEN -t 2>/dev/null | head -1 }
lan_ip() {
  local device; device=$(networksetup -listallhardwareports 2>/dev/null | awk '/Hardware Port: Wi-Fi/{getline; print $2; exit}')
  [[ -n "$device" ]] && ipconfig getifaddr "$device" 2>/dev/null
}
urls() {
  print "本机：http://127.0.0.1:$PORT"
  local ip; ip=$(lan_ip)
  if [[ "$1" != local && -n "$ip" ]]; then print "局域网：http://$ip:$PORT 或 http://$(scutil --get LocalHostName 2>/dev/null | tr 'A-Z' 'a-z').local:$PORT（账号 admin，密码见“启动亚马逊监控-局域网.command”）"; fi
  [[ -f data/cloudflare-access.json ]] && print "公网：https://$(sed -n 's/.*"publicHost" *: *"\([^"]*\)".*/\1/p' data/cloudflare-access.json)（账号密码登录）"
}

start() {
  local pid other mode=lan
  [[ "$1" == --local ]] && mode=local
  if pid=$(service_pid); then print "ASIN 日记已在运行（进程 $pid），不会重复启动。"; urls; return 0; fi
  if other=$(port_owner) && [[ -n "$other" ]]; then print "端口 $PORT 被其他程序占用（进程 $other：$(ps -p $other -o comm=)），未启动。"; return 1; fi
  if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then print '需要 Node.js 24。'; return 1; fi
  [[ -d node_modules ]] || npm ci --no-audit --no-fund || { print '依赖安装失败'; return 1; }
  [[ -f dist/index.html ]] || npm run build || { print '构建失败'; return 1; }
  unset MONITOR_LAN_HOST MONITOR_LAN_PASSWORD
  if [[ $mode == lan ]]; then
    local ip; ip=$(lan_ip)
    if [[ -z "$ip" ]]; then print '没有找到已连接 Wi-Fi 的局域网地址，改为只允许本机访问。'; mode=local
    else
      export MONITOR_LAN_HOST="$ip"
      export MONITOR_LAN_PASSWORD="$(sed -n "s/^export MONITOR_LAN_PASSWORD=['\"]\{0,1\}\([^'\"]*\)['\"]\{0,1\}\$/\1/p" 启动亚马逊监控-局域网.command)"
      [[ -n "$MONITOR_LAN_PASSWORD" ]] || { print '没能从“启动亚马逊监控-局域网.command”读到局域网密码'; return 1; }
    fi
  fi
  mkdir -p data/logs
  [[ -f "$LOG" && $(stat -f %z "$LOG") -gt 10485760 ]] && mv -f "$LOG" "$LOG.1"
  print "\n=== $(date '+%Y-%m-%d %H:%M:%S') 启动（${mode}）===" >> "$LOG"
  # New session + nohup: keeps running after this terminal (or the tool that ran it) closes.
  nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' node server/index.ts >> "$LOG" 2>&1 < /dev/null &!
  local i
  for i in {1..40}; do
    if pid=$(service_pid); then print $pid > "$PIDFILE"; print "ASIN 日记已在后台启动（进程 $pid，$([[ $mode == lan ]] && print 局域网模式 || print 仅本机访问)）。"; urls $mode; return 0; fi
    sleep 0.5
  done
  print "启动失败，最近日志："; tail -n 20 "$LOG"; return 1
}

# Collection browsers started by this project: their profile folder is inside this project's data/.
# The user's own Chrome uses its own profile folder and is never matched.
project_chromes() { ps -axo pid=,args= | grep -F -- "--user-data-dir=$PROJECT/data/" | grep -v -- '--type=' | grep -v grep | awk '{print $1}'; }
close_chromes() {
  local pids i; pids=($(project_chromes)); (( ${#pids} )) || return 0
  kill -TERM $pids 2>/dev/null
  for i in {1..20}; do [[ -z "$(project_chromes)" ]] && { print "已关闭 ${#pids} 个采集用 Chrome。"; return 0; }; sleep 0.5; done
  kill -KILL $(project_chromes) 2>/dev/null; print "已强制关闭 ${#pids} 个采集用 Chrome。"
}
stop() {
  local pid i
  if ! pid=$(service_pid); then print 'ASIN 日记没有在运行。'; rm -f "$PIDFILE"; close_chromes; return 0; fi
  kill -INT $pid
  for i in {1..60}; do kill -0 $pid 2>/dev/null || { rm -f "$PIDFILE"; print "已关闭（进程 $pid）。"; close_chromes; return 0; }; sleep 0.5; done
  print '30 秒内没有退出，强制结束…'; kill -TERM $pid; sleep 3
  kill -0 $pid 2>/dev/null && kill -KILL $pid
  rm -f "$PIDFILE"; print "已关闭（进程 $pid）。"; close_chromes
}

status() {
  local pid
  if pid=$(service_pid); then
    print "运行中：进程 $pid，启动于 $(ps -p $pid -o lstart=)"
    urls lan
    [[ -f "$LOG" ]] && { print '— 最近日志 —'; tail -n 5 "$LOG"; }
  else print '未运行。启动：./monitor.sh start'; fi
}

case "$1" in
  start) start "$2" ;;
  stop) stop ;;
  restart) stop && start "$2" ;;
  status) status ;;
  logs) [[ -f "$LOG" ]] || { print '还没有日志'; exit 0; }; if [[ "$2" == -f ]]; then tail -n 50 -f "$LOG"; else tail -n 80 "$LOG"; fi ;;
  *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
