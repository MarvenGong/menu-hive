#!/bin/bash
# 打包成可分发的 MenuHive.app（Electron 主程序 + 内嵌 Finder 扩展）
set -eo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
DIST="$ROOT/dist"
APP="$DIST/MenuHive.app"
ELECTRON_APP="$ROOT/node_modules/electron/dist/Electron.app"
VERSION="$(node -p "require('$ROOT/package.json').version")"

[ -d "$ELECTRON_APP" ] || { echo "❌ 未找到 Electron，请先 npm install"; exit 1; }

echo "▶ 1/6 编译原生扩展"
bash "$ROOT/native/build.sh" > /tmp/sr_build_ext.log 2>&1 || { tail -20 /tmp/sr_build_ext.log; exit 1; }

echo "▶ 2/6 复制 Electron 运行时"
mkdir -p "$DIST"
rm -rf "$APP"
cp -R "$ELECTRON_APP" "$APP"

echo "▶ 3/6 装入应用代码与扩展"
RES="$APP/Contents/Resources"
mkdir -p "$RES/app"
cp -R "$ROOT/src" "$RES/app/"
cp -R "$ROOT/resources" "$RES/app/"
cp "$ROOT/package.json" "$RES/app/"
mkdir -p "$APP/Contents/PlugIns"
cp -R "$ROOT/build/SuperRightClickHost.app/Contents/PlugIns/SuperRightClickExtension.appex" "$APP/Contents/PlugIns/"
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/MenuHive"

# 图标
if [ -f "$ROOT/resources/icons/AppIcon.icns" ]; then
  cp "$ROOT/resources/icons/AppIcon.icns" "$RES/AppIcon.icns"
fi

echo "▶ 4/6 写入 Info.plist"
PLIST="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName MenuHive" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleName string MenuHive" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName MenuHive" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string MenuHive" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.gongminghua.superrightclick" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string com.gongminghua.superrightclick" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string $VERSION" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable MenuHive" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleIconFile AppIcon" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string AppIcon" "$PLIST"

# 注册自定义 URL scheme（Finder 扩展用它唤起「新建文件」窗口）
/usr/libexec/PlistBuddy -c "Delete :CFBundleURLTypes" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string com.gongminghua.superrightclick" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string superrightclick" "$PLIST"

echo "▶ 5/6 签名"
IDENTITY="$SR_SIGN_IDENTITY"
if [ -z "$IDENTITY" ]; then
  IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | head -1 | sed -E 's/.*"(.*)"/\1/')"
fi
ENT="$ROOT/scripts/entitlements.plist"
ENT_EXT="$ROOT/scripts/FinderSync.entitlements"

sign() {
  if [ "$IDENTITY" = "" ]; then
    codesign --force --sign - --timestamp=none "$@" 2>&1 | grep -v "replacing existing" || true
  else
    codesign --force --options runtime --entitlements "$ENT" --sign "$IDENTITY" --timestamp=none "$@" 2>&1 | grep -v "replacing existing" || true
  fi
}

sign_ext() {
  if [ "$IDENTITY" = "" ]; then
    codesign --force --sign - --entitlements "$ENT_EXT" --timestamp=none "$@" 2>&1 | grep -v "replacing existing" || true
  else
    codesign --force --options runtime --entitlements "$ENT_EXT" --sign "$IDENTITY" --timestamp=none "$@" 2>&1 | grep -v "replacing existing" || true
  fi
}

# 由内向外签名：扩展 → 各 Helper → 主程序
# 扩展必须用 FinderSync.entitlements（含 app-sandbox），用 Electron 那套会被 pkd 拒绝登记
sign_ext "$APP/Contents/PlugIns/SuperRightClickExtension.appex"

for helper in "$APP/Contents/Frameworks/"*.app "$APP/Contents/Frameworks/"*.framework; do
  [ -e "$helper" ] && sign "$helper" 2>/dev/null || true
done
# Chromium 的各 Helper 需要单独授权（JIT）
if [ -d "$APP/Contents/Frameworks/MenuHive Helper.app" ]; then
  for h in "$APP/Contents/Frameworks/MenuHive Helper"*.app; do
    sign "$h" 2>/dev/null || true
  done
fi

sign "$APP"

echo "▶ 6/6 校验"
codesign --verify --deep --strict "$APP" && echo "  ✅ 签名校验通过"
/usr/libexec/PlistBuddy -c "Print :CFBundleURLTypes:0:CFBundleURLSchemes:0" "$PLIST" | sed 's/^/  URL scheme: /'
ls "$APP/Contents/PlugIns/" | sed 's/^/  内嵌扩展: /'

echo ""
echo "✅ 打包完成: $APP"
echo "   安装：npm run install:app"
