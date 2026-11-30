"""把 8bit 高程图转成 WebP（q98），并把它从 public/ 挪到 assets-src/。

【为什么要挪】`elev-map.png` 有两个身份：
  ① **源**：`scripts/gen_map_paint.mjs` 读它来画地形（森林/高地/雪线）；
  ② **运行时数据**：2D 地形符号与 3D 地形法线都按经纬度采样它。
它原来是 PNG，385KB，页面直接引用 —— 也就是"把源文件当产物发出去"。
转成 WebP 后只剩 126KB，但生成脚本仍需要那张 PNG，所以 PNG 留在
`assets-src/`（和 ships-parked / ui-parked 一样：仓库里有、不进 dist）。

【为什么是 q98 而不是 q90】它不只是图，还是**数据**：3D 用它算法线（中心差分 ×6，
噪声会被放大），2D 用它判断"这一格算不算山"。实测（2026-11-30，PIL）：

    q    体积     法线夹角(平均/P99)   最陡区P99   采样值差(P99)   阈值判定翻转
    92    71KB     1.05° / 8.04°       9.48°        —              —
    95    93KB     0.88° / 6.01°       6.60°        —              —
    98   126KB     0.74° / 4.84°       4.69°        0.78%          < 0.1%

q98 的法线偏差在 1° 量级（明暗差不到 2%），采样判定翻转 <0.1%；
再往下压就开始把"坡"变成"砂纸"。省下的 259KB 是实打实的流量。

用法（换了高程源图之后）：
    python scripts/elev_to_webp.py
"""

from __future__ import annotations

import os
import shutil
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets-src", "elev-map.png")
PUBLIC_PNG = os.path.join(ROOT, "public", "data", "elev-map.png")
OUT = os.path.join(ROOT, "public", "data", "elev-map.webp")

QUALITY = 98


def main() -> int:
    # 老的布局：源在 public 里 —— 顺手挪走，免得它跟着 dist 一起发出去
    if os.path.exists(PUBLIC_PNG):
        shutil.move(PUBLIC_PNG, SRC)
        print("已把 public/data/elev-map.png 挪到 assets-src/elev-map.png")

    if not os.path.exists(SRC):
        print("缺源图 assets-src/elev-map.png")
        return 1

    im = Image.open(SRC)
    if im.mode != "L":
        im = im.convert("L")
    if im.size != (2048, 1024):
        print(f"尺寸异常：{im.size}（期望 2048×1024，与陆地 UV 的 Web Mercator 口径绑定）")
        return 1
    im.save(OUT, "WEBP", quality=QUALITY, method=6)
    print(f"elev-map {im.size[0]}×{im.size[1]}  "
          f"{os.path.getsize(SRC)/1024:.0f}KB → {os.path.getsize(OUT)/1024:.0f}KB（q{QUALITY}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
