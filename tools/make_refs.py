# 生成对照图的压缩版 + base64 兜底脚本
#
# 为什么要兜底：在部分预览环境里（只放行 html/css/js 的静态服务、或带大小限制的代理），
# img/ 下的图片文件会 404，页面只剩破图。把图同时塞进 refs.js，app.js 发现加载失败就换成
# data URI —— 只要 js 能加载，图就一定能显示。
# 注意：原图（img/*.webp、img/*.png）不入库，跑这个脚本前需要本地保留原图；
# 输出 img/*.jpg + js/refs.js 这两个才进仓库。
import base64
import io
import json
import os

from PIL import Image

# 宽度和质量的取舍：手机上这些图最大也就显示到 ~700px 宽，1200px 已经够放大看；
# 质量 72 比 80 小三分之一，肉眼看不出差别。
SRC = [
    ("pillar-door", "img/pillar-door.webp", 1200),
    ("pillar-side", "img/pillar-side.webp", 1200),
    ("floor-axes", "img/floor-axes.webp", 1200),
    ("floor-grid", "img/floor-grid.webp", 1200),
    ("platform", "img/platform.webp", 1200),
    ("platform-top", "img/platform-top.png", 1000),
]

out = {}
for key, path, maxw in SRC:
    im = Image.open(path).convert("RGB")
    if im.width > maxw:
        im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=72, optimize=True, progressive=True)
    data = buf.getvalue()
    with open("img/%s.jpg" % key, "wb") as f:
        f.write(data)
    out[key] = "data:image/jpeg;base64," + base64.b64encode(data).decode()
    print("%-14s %4dx%-4d %6.1f KB" % (key, im.width, im.height, len(data) / 1024))

js = (
    "// 自动生成，别手改：%s\n"
    "// 图片的 base64 兜底，页面加载不到 img/*.jpg 时会用它\n"
    "window.REF_IMG = %s;\n"
) % (os.path.basename(__file__), json.dumps(out))
with open("js/refs.js", "w", encoding="utf-8") as f:
    f.write(js)
print("js/refs.js %.1f KB" % (os.path.getsize("js/refs.js") / 1024))