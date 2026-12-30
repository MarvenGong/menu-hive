#!/bin/bash
# 安装到 /Applications 并注册 Finder 扩展
set -eo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$ROOT/dist/MenuHive.app"
TARGET="/Applications/MenuHive.app"

[ -d "$APP" ] || { echo "❌ 未找到 $APP，请先 npm run package"; exit 1; }

echo "▶ 清理旧版宿主（早期构建产物与旧名称）"
osascript -e 'tell application "Finder" to delete POSIX file "/Applications/SuperRightClickHost.app"' >/dev/null 2>&1 || true
rm -rf "/Applications/SuperRightClickHost.app" 2>/dev/null || true
# 旧名称版本：同 bundle id，留着会和 MenuHive 抢扩展登记
osascript -e 'tell application "Finder" to delete POSIX file "/Applications/SuperRightClick.app"' >/dev/null 2>&1 || true
rm -rf "/Applications/SuperRightClick.app" 2>/dev/null || true

echo "▶ 安装到 /Applications"
osascript -e "tell application \"Finder\" to delete POSIX file \"$TARGET\"" >/dev/null 2>&1 || true
rm -rf "$TARGET" 2>/dev/null || true
cp -R "$APP" "$TARGET"
xattr -cr "$TARGET"

echo "▶ 注册到系统"
LSR=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
"$LSR" -f "$TARGET"
pluginkit -a "$TARGET/Contents/PlugIns/SuperRightClickExtension.appex" 2>/dev/null || true
pluginkit -e use -i com.gongminghua.superrightclick.host.extension 2>/dev/null || true

echo "▶ 启动一次以完成扩展登记"
open "$TARGET"
sleep 3

echo ""
echo "✅ 安装完成"
echo ""
echo "若右键菜单尚未出现，请手工开启一次（系统安全限制，无法脚本代劳）："
echo "  系统设置 → 通用 → 登录项与扩展 → 访达（Finder） → 勾选 MenuHive"
echo ""
echo "首次在桌面/文稿/下载目录创建文件时，系统会询问文件访问权限，点「允许」即可。"