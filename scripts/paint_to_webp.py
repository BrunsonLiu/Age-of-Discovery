"""把 gen_map_paint.mjs 产出的两张彩绘底图 PNG 转成 WebP（并删掉 PNG）。

【为什么要单独一步】`scripts/gen_map_paint.mjs` 用自己写的 PNG 编码器出图
（项目没有图像库依赖），而运行时引用的是 `public/data/painted-*.webp`。
重跑生成脚本后会重新冒出 777KB 的 PNG、而页面找的是 webp —— 界面直接黑图。
这一步把链路闭合：生成 → 转码 → 删源。

用法（改过彩绘底图之后）：
    node scripts/gen_map_paint.mjs
    python scripts/paint_to_webp.py
"""

from __future__ import annotations

import os
import sys

from PIL import Image

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "data")

# 手绘平涂、无硬边无文字 → q90 足够；实测 PSNR 37.1 / 45.6 dB
JOBS = [("painted-land.png", 90), ("painted-sea.png", 90)]


def main() -> int:
    missing = [n for n, _ in JOBS if not os.path.exists(os.path.join(DATA, n))]
    if missing:
        print("缺源图：" + "、".join(missing) + "（先跑 node scripts/gen_map_paint.mjs）")
        return 1

    total_before = total_after = 0
    for name, q in JOBS:
        src = os.path.join(DATA, name)
        dst = os.path.join(DATA, name.replace(".png", ".webp"))
        im = Image.open(src).convert("RGB")
        before = os.path.getsize(src)
        im.save(dst, "WEBP", quality=q, method=6)
        after = os.path.getsize(dst)
        total_before += before
        total_after += after
        print(f"{name} {im.size[0]}×{im.size[1]}  {before/1024:.0f}KB → {after/1024:.1f}KB")
        os.remove(src)

    saved = (1 - total_after / total_before) * 100
    print(f"合计 {total_before/1024:.0f}KB → {total_after/1024:.1f}KB（-{saved:.0f}%），已删除 PNG 源")
    return 0


if __name__ == "__main__":
    sys.exit(main())
