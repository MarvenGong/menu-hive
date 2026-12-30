#!/bin/bash
# 把 dist/MenuHive.app 打成可分发的 .dmg
# 只做打包，不做公证：未公证的包首次打开需右键 →「打开」，属系统限制。
set -eo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$ROOT/dist/MenuHive.app"
VERSION="$(node -p "require('$ROOT/package.json').version")"
DMG="$ROOT/dist/MenuHive-$VERSION-plain.dmg"
VOLNAME="MenuHive $VERSION"

[ -d "$APP" ] || { echo "❌ 未找到 $APP，请先 npm run package"; exit 1; }

# 打包前确认签名仍然有效，避免把坏包封进 dmg
echo "▶ 1/4 校验应用签名"
codesign --verify --deep --strict "$APP" || { echo "❌ 签名校验失败，先重新 npm run package"; exit 1; }

echo "▶ 2/4 准备镜像内容"
STAGE="$(mktemp -d)/dmg"
trap 'rm -rf "$(dirname "$STAGE")"' EXIT
mkdir -p "$STAGE"
# 用 ditto 而不是 cp -R：保留签名所需的分叉数据、权限与扩展属性
ditto "$APP" "$STAGE/MenuHive.app"
ln -s /Applications "$STAGE/Applications"

echo "▶ 3/4 生成 dmg（HFS+ / 压缩）"
rm -f "$DMG"
hdiutil create \
  -volname "$VOLNAME" \
  -srcfolder "$STAGE" \
  -fs HFS+ \
  -format UDZO \
  -ov \
  "$DMG" >/dev/null

echo "▶ 4/4 校验镜像"
hdiutil verify "$DMG" >/dev/null && echo "  ✅ dmg 完整性校验通过"

SIZE="$(du -h "$DMG" | cut -f1)"
echo ""
echo "✅ 完成: $DMG  ($SIZE)"
echo ""
echo "分发说明："
echo "  · 双击挂载 → 把 MenuHive 拖到 Applications"
echo "  · 首次打开若提示「无法验证开发者」，右键图标 →「打开」→ 再点「打开」"
echo "  · 首次启动会自动向系统登记 Finder 扩展，无需手动勾选"
