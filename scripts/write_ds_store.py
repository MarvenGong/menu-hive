#!/usr/bin/env python3
"""往已挂载的 DMG 卷写入 .DS_Store，使 Finder 打开时呈现定制布局。

为什么需要这个：DMG 的窗口尺寸、背景图、图标坐标全部存在卷根的 .DS_Store 里，
而"用 AppleScript 指挥 Finder 摆好"这条路需要自动化权限（沙箱/无授权环境会报 -10004）。
直接写 .DS_Store 不依赖任何 GUI 会话与权限。

用法：write_ds_store.py <挂载点> <卷名>
"""
import sys
import os

from ds_store import DSStore
from mac_alias import Alias

# 与 gen_dmg_bg.py 里的落点保持一致（Finder 点坐标，Y 向下）
APP_POS = (168, 208)
DST_POS = (492, 208)
WINDOW = "{{320, 220}, {660, 420}}"


def main():
    if len(sys.argv) < 3:
        print("用法: write_ds_store.py <挂载点> <卷名>", file=sys.stderr)
        return 2
    mount, volname = sys.argv[1], sys.argv[2]
    bg = os.path.join(mount, ".background", "background.tiff")
    app = os.path.join(mount, "MenuHive.app")
    dst = os.path.join(mount, "Applications")

    for p in (bg, app, dst):
        if not os.path.exists(p):
            print(f"❌ 缺少: {p}", file=sys.stderr)
            return 1

    alias = Alias.for_file(bg)

    store_path = os.path.join(mount, ".DS_Store")
    with DSStore.open(store_path, "w+") as d:
        # 背景图（type 2 = 图片背景）
        d["."]["icvp"] = {
            "viewOptionsVersion": 1,
            "backgroundType": 2,
            "backgroundColorRed": 1.0,
            "backgroundColorGreen": 1.0,
            "backgroundColorBlue": 1.0,
            "backgroundImageAlias": alias.to_bytes(),
            "iconSize": 128.0,
            "textSize": 13.0,
            "labelOnBottom": True,
            "showIconPreview": True,
            "showItemInfo": False,
            "gridOffsetX": 0.0,
            "gridOffsetY": 0.0,
            "gridSpacing": 100.0,
            "arrangeBy": "none",
        }
        # 窗口外观：固定尺寸、隐藏工具栏/侧栏/状态栏
        d["."]["bwsp"] = {
            "windowBounds": WINDOW,
            "containerShowSidebar": False,
            "showToolbar": False,
            "showStatusBar": False,
            "showPathbar": False,
            "showTabView": False,
            "previewPaneVisible": False,
            "sidebarWidth": 0,
            "showSidebar": False,
        }
        # 图标坐标
        d["MenuHive.app"]["Iloc"] = APP_POS
        d["Applications"]["Iloc"] = DST_POS

    # 回读校验：写不进去或字段丢失必须当场发现，而不是等用户挂载才发现布局没生效
    with DSStore.open(store_path, "r") as d:
        got = {e.filename: e.code for e in d}
        need = {".", "MenuHive.app", "Applications"}
        missing = need - set(got)
        if missing:
            print(f"❌ .DS_Store 回读缺记录: {missing}", file=sys.stderr)
            return 1
        icvp = d["."]["icvp"]
        if not icvp or not icvp.get("backgroundImageAlias"):
            print("❌ 回读 icvp 缺 backgroundImageAlias（背景图不会生效）", file=sys.stderr)
            return 1
        if d["MenuHive.app"]["Iloc"] != APP_POS:
            print("❌ 图标坐标回读不一致", file=sys.stderr)
            return 1

    print(f"  ✅ .DS_Store 已写入并回读校验通过（背景图 + 窗口 {WINDOW[1:-1]} + 图标坐标）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
