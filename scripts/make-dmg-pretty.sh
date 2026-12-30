#!/bin/bash
# 美化版 DMG：定制窗口尺寸、背景图、图标坐标
# 与 make-dmg.sh 的区别：这里的背景图与图标位置写进卷内 .DS_Store，
# 用户挂载后看到的是"拖拽引导"式安装界面，而不是一个光秃秃的文件夹。
#
# 不依赖 AppleScript 控制 Finder（那需要自动化权限，无授权环境会 -10004 失败）。
set -eo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$ROOT/dist/MenuHive.app"
VERSION="$(node -p "require('$ROOT/package.json').version")"
VOLNAME="MenuHive"
DMG="$ROOT/dist/MenuHive-$VERSION.dmg"
BGDIR="$ROOT/resources/dmg"
TIFF="$BGDIR/background.tiff"

[ -d "$APP" ] || { echo "❌ 未找到 $APP，请先 npm run package"; exit 1; }

echo "▶ 1/6 校验应用签名"
codesign --verify --deep --strict "$APP" || { echo "❌ 签名校验失败，先重新 npm run package"; exit 1; }

echo "▶ 2/6 生成背景图"
python3 "$HERE/gen_dmg_bg.py"
# 合成多分辨率 tiff，Finder 会按 Retina 自动挑合适的一份
tiffutil -cat "$BGDIR/background.png" "$BGDIR/background@2x.png" -out "$TIFF" >/dev/null
[ -f "$TIFF" ] || { echo "❌ 背景 tiff 生成失败"; exit 1; }

WORK="$(mktemp -d)"
RW="$WORK/rw.dmg"
STAGE="$WORK/stage"
MNT="/Volumes/$VOLNAME"
cleanup() {
  hdiutil detach "$MNT" >/dev/null 2>&1 || true
  rm -rf "$WORK" 2>/dev/null || true
}
trap cleanup EXIT

echo "▶ 3/6 组装卷内容"
mkdir -p "$STAGE/.background"
# ditto 保留签名所需的分叉数据与权限；cp -R 会破坏 app 签名
ditto "$APP" "$STAGE/MenuHive.app"
ln -s /Applications "$STAGE/Applications"
cp "$TIFF" "$STAGE/.background/background.tiff"

echo "▶ 4/6 创建可写镜像并挂载"
hdiutil detach "$MNT" >/dev/null 2>&1 || true
hdiutil create -volname "$VOLNAME" -srcfolder "$STAGE" -fs HFS+ -format UDRW -ov "$RW" >/dev/null
hdiutil attach "$RW" -readwrite -noverify -noautoopen >/dev/null
[ -d "$MNT" ] || { echo "❌ 挂载失败: $MNT"; exit 1; }

echo "▶ 5/6 写入卷布局（背景图 / 窗口尺寸 / 图标坐标）"
python3 "$HERE/write_ds_store.py" "$MNT" "$VOLNAME"

# 卷图标：装好之后在 Finder 侧栏里也是应用自己的图标
if [ -f "$ROOT/resources/icons/AppIcon.icns" ]; then
  cp "$ROOT/resources/icons/AppIcon.icns" "$MNT/.VolumeIcon.icns"
  SetFile -a C "$MNT" 2>/dev/null || true
  echo "  ✅ 卷图标已设置"
fi

hdiutil detach "$MNT" >/dev/null

echo "▶ 6/6 压缩并校验"
rm -f "$DMG"
hdiutil convert "$RW" -format UDZO -o "$DMG" >/dev/null
hdiutil verify "$DMG" >/dev/null && echo "  ✅ dmg 完整性校验通过"

# 挂载复验：确认镜像内 app 签名未坏、.DS_Store 仍在
MP="$WORK/verify"
mkdir -p "$MP"
hdiutil attach "$DMG" -readonly -nobrowse -mountpoint "$MP" >/dev/null
codesign --verify --deep --strict "$MP/MenuHive.app" && echo "  ✅ 镜像内 app 签名有效"
[ -f "$MP/.DS_Store" ] && echo "  ✅ 镜像内 .DS_Store 存在"
[ -f "$MP/.background/background.tiff" ] && echo "  ✅ 背景图已内嵌"
hdiutil detach "$MP" >/dev/null

SIZE="$(du -h "$DMG" | cut -f1)"
echo ""
echo "✅ 完成: $DMG  ($SIZE)"
echo ""
echo "说明：npm run dmg 产出的是 -plain.dmg（朴素版），两者不再互相覆盖。"
