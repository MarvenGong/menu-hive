#!/bin/bash
# 编译原生 Finder Sync 扩展 + 宿主 App，并组装到 build/SuperRightClickHost.app
set -eo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
BUILD="$ROOT/build"
HOST_APP="$BUILD/SuperRightClickHost.app"

# 优先使用开发者证书（同一 TeamID 才能让扩展被宿主正常加载），否则 ad-hoc
IDENTITY="$(printenv SR_SIGN_IDENTITY || true)"
if [ -z "$IDENTITY" ]; then
  IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | head -1 | sed -E 's/.*"(.*)"/\1/')"
fi
if [ -z "$IDENTITY" ]; then IDENTITY="ad-hoc"; fi
echo "签名身份: $IDENTITY"

rm -rf "$BUILD"
mkdir -p "$HOST_APP/Contents/MacOS" "$HOST_APP/Contents/Resources"
EXT_DIR="$HOST_APP/Contents/PlugIns/SuperRightClickExtension.appex"
mkdir -p "$EXT_DIR/Contents/MacOS" "$EXT_DIR/Contents/Resources"

echo "▶ 编译扩展…"
# 必须产出 MH_EXECUTE（入口 _NSExtensionMain），不能加 -bundle：
#   MH_BUNDLE 类型的 Mach-O 无法携带 entitlements，codesign 会静默丢弃，
#   于是扩展永远不是沙箱态，pkd 直接拒绝登记 → 系统设置里看不到它。
swiftc -O -whole-module-optimization \
  -module-name SuperRightClickExtension \
  -parse-as-library \
  -target arm64-apple-macos12.0 \
  -framework Cocoa -framework FinderSync \
  -Xlinker -e -Xlinker _NSExtensionMain \
  -o "$EXT_DIR/Contents/MacOS/SuperRightClickExtension" \
  "$HERE/src/SRConfig.swift" "$HERE/src/FinderSync.swift"

# 编译产物必须可执行，否则整条链路白做
if ! file "$EXT_DIR/Contents/MacOS/SuperRightClickExtension" | grep -q "executable"; then
  echo "❌ 扩展二进制不是 Mach-O executable："
  file "$EXT_DIR/Contents/MacOS/SuperRightClickExtension"
  exit 1
fi

cp "$HERE/ExtInfo.plist" "$EXT_DIR/Contents/Info.plist"
cp -R "$ROOT/resources/templates/." "$EXT_DIR/Contents/Resources/"

# 正式分发时扩展内嵌进主程序，不需要单独宿主；SR_BUILD_HOST=1 时编译调试宿主
if [ "x$SR_BUILD_HOST" = "x1" ]; then
  echo "▶ 编译调试宿主…"
swiftc -O -target arm64-apple-macos12.0 \
    -framework Cocoa -framework FinderSync \
    -o "$HOST_APP/Contents/MacOS/SuperRightClickHost" \
    "$HERE/src/Host.swift"
  cp "$HERE/HostInfo.plist" "$HOST_APP/Contents/Info.plist"
  printf 'APPL????' > "$HOST_APP/Contents/PkgInfo"
else
  echo "▶ 跳过宿主编译（内嵌模式）"
mkdir -p "$HOST_APP/Contents/MacOS"
fi

echo "▶ 签名…"
# Finder Sync 扩展必须沙箱化，否则 pkd 报 "plug-ins must be sandboxed" 并拒绝登记，
# 用户侧表现为「系统设置里根本看不到这个扩展」。
ENT_EXT="$ROOT/scripts/FinderSync.entitlements"
if [ "$IDENTITY" = "ad-hoc" ]; then
  codesign --force --sign - --entitlements "$ENT_EXT" --timestamp=none "$EXT_DIR"
else
  codesign --force --options runtime --entitlements "$ENT_EXT" --sign "$IDENTITY" --timestamp=none "$EXT_DIR"
fi
codesign --verify --strict "$EXT_DIR" && echo "  ✅ 扩展签名有效"
codesign -d --entitlements :- "$EXT_DIR" 2>/dev/null | grep -q "app-sandbox" && echo "  ✅ 已声明 App Sandbox"

# 仅在编译了调试宿主时签它
if [ -f "$HOST_APP/Contents/MacOS/SuperRightClickHost" ]; then
  if [ "$IDENTITY" = "ad-hoc" ]; then
    codesign --force --sign - --timestamp=none "$HOST_APP"
  else
    codesign --force --options runtime --sign "$IDENTITY" --timestamp=none "$HOST_APP"
  fi
  codesign --verify --deep --strict "$HOST_APP" && echo "  ✅ 宿主签名有效"
fi

echo "▶ 校验签名…"
codesign -dv "$EXT_DIR" 2>&1 | grep -E "Identifier|TeamIdentifier|Signature" | sed 's/^/  /'

echo "✅ 完成: $EXT_DIR"
echo "   打包成可分发的 .app：npm run package"