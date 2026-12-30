#!/usr/bin/env python3
"""生成 DMG 安装窗口的背景图（纯代码绘制，无外部素材依赖）。

输出：
  resources/dmg/background.png    1x（660x420）
  resources/dmg/background@2x.png 2x（1320x840）
打包时由 tiffutil 合成多分辨率 tiff，Finder 会自动挑合适的那份。

坐标系与 Finder 窗口内容区一致（点），图标位置见 make-dmg-pretty.sh 里的 ICON_* 常量。
"""
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 660, 420
SCALE = 2

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "resources", "dmg")

LATIN_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
LATIN = "/System/Library/Fonts/SFNS.ttf"
CJK = "/System/Library/Fonts/STHeiti Light.ttc"

INK = (31, 35, 40)
SUB = (108, 116, 128)
FAINT = (154, 161, 172)
ARROW = (186, 193, 203)
ZONE = (232, 236, 242)

# 两个图标的落点（Finder 的点坐标，Y 向下）
APP_CENTER = (168, 208)
DST_CENTER = (492, 208)
ZONE_SIZE = 152


def font(path, size, scale, fallback=LATIN):
    """字号按当前画布倍率换算，否则 1x 图会按 2x 字号绘制、排版全乱。"""
    for p in (path, fallback):
        try:
            return ImageFont.truetype(p, int(round(size * scale)))
        except OSError:
            continue
    return ImageFont.load_default()


def draw(scale):
    w, h = W * scale, H * scale
    img = Image.new("RGB", (w, h), (250, 251, 252))
    d = ImageDraw.Draw(img)

    # 竖向渐变底
    for y in range(h):
        t = y / max(h - 1, 1)
        r = int(250 + (236 - 250) * t)
        g = int(251 + (239 - 251) * t)
        b = int(252 + (243 - 252) * t)
        d.line([(0, y), (w, y)], fill=(r, g, b))

    def S(v):
        return int(round(v * scale))

    # 图标落点：极淡的圆角方块，暗示可拖放位置
    for cx, cy in (APP_CENTER, DST_CENTER):
        half = ZONE_SIZE / 2
        box = [S(cx - half), S(cy - half), S(cx + half), S(cy + half)]
        d.rounded_rectangle(box, radius=S(24), fill=ZONE, outline=(222, 227, 234), width=max(1, scale))

    # 标题（anchor 居中，避免手算宽度出错）
    f_title = font(LATIN_BOLD, 20, scale)
    d.text((w / 2, S(38)), "MenuHive", font=f_title, fill=INK, anchor="mt")

    # 副标题
    f_sub = font(CJK, 12.5, scale)
    d.text((w / 2, S(74)), "将左侧图标拖入右侧 Applications 文件夹即可安装",
           font=f_sub, fill=SUB, anchor="mt")

    # 中间箭头（线 + 实心三角）
    ay = S(208)
    x1, x2 = S(268), S(392)
    d.line([(x1, ay), (x2 - S(10), ay)], fill=ARROW, width=max(2, S(3)))
    d.polygon(
        [(x2, ay), (x2 - S(16), ay - S(9)), (x2 - S(16), ay + S(9))],
        fill=ARROW,
    )

    # 底部提示
    f_tip = font(CJK, 11, scale)
    d.text((w / 2, S(374)), "首次打开若提示「未验证的开发者」，请右键图标 → 打开",
           font=f_tip, fill=FAINT, anchor="mt")

    return img


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for scale, name in ((1, "background.png"), (SCALE, "background@2x.png")):
        path = os.path.join(OUT_DIR, name)
        img = draw(scale)
        # DPI 必须随倍率写进 PNG：@2x 存 144dpi，tiffutil 才会把它认成
        # "660x420 点、2 倍像素"，否则它当成 1320 点，Retina 屏会取错图或缩放模糊。
        img.save(path, "PNG", dpi=(72 * scale, 72 * scale))
        print(f"  {name}  {W * scale}x{H * scale}  @{72 * scale}dpi")


if __name__ == "__main__":
    main()
