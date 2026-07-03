#!/bin/zsh
cd "$(dirname "$0")"
echo "正在安装 Chrome 自动采集组件..."
npm install
echo ""
echo "安装完成后，请双击“启动沃选库.command”。"
read -k 1 "?按任意键关闭窗口..."
