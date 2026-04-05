#!/bin/bash
# PA Live Trading V3 - 停止实盘

echo "停止 PA 实盘交易..."

# 停止 systemd 服务
systemctl stop pa-trading-real 2>/dev/null

# 强制kill残留进程
pkill -f "live-trading-core-dual.js" 2>/dev/null

# 等待进程退出
sleep 1

# 验证
if pgrep -f "live-trading-core-dual.js" > /dev/null; then
    echo "⚠️ 进程仍在运行，强制终止..."
    pkill -9 -f "live-trading-core-dual.js" 2>/dev/null
fi

echo "✅ 实盘已停止"
