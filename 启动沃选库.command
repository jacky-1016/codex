#!/bin/zsh
cd "$(dirname "$0")"
echo "正在启动沃选库..."
echo "启动后请保持此窗口开启。"

OLD_PID=$(lsof -ti tcp:8000 2>/dev/null)
if [ -n "$OLD_PID" ]; then
  echo "发现旧版服务，正在自动重启..."
  kill "$OLD_PID" 2>/dev/null
  sleep 1
fi

HOST=127.0.0.1 npm start
