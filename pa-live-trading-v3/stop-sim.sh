#!/bin/bash
# PA Live Trading V3 - 停止模拟

echo "停止 PA 模拟交易..."

# 停止 systemd 服务
systemctl stop pa-trading-sim 2>/dev/null

# 强制kill残留进程 (simulation模式)
pkill -f "PA_MODE=simulation.*live-trading-core-dual" 2>/dev/null

# 等待进程退出
sleep 1

# 验证
if pgrep -f "live-trading-core-dual" > /dev/null; then
    echo "⚠️ 进程仍在运行，强制终止..."
    pkill -9 -f "live-trading-core-dual" 2>/dev/null
fi

echo "✅ 模拟已停止"
