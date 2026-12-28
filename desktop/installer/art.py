"""Draws the installer's picture (the sheet with the logo, plain and stamped) at each Windows scale: python3 installer/art.py"""
import io
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HTML = """<style>body{margin:0;background:#F3F5F2;font-family:"Reem Kufi";font-weight:700;color:#16231F}
.s{position:absolute;left:42px;top:16px;width:176px;height:214px;box-sizing:border-box;background:#fff;border:1px solid #E2E8E4;border-radius:6px;box-shadow:0 1px 2px rgba(22,35,31,.05),0 6px 16px -6px rgba(22,35,31,.12)}
</style><div class=s style="transform:rotate(5deg)"></div>
<div class=s style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px"><svg width=76 height=76 viewBox="0 0 120 120"><rect width=120 height=120 rx=28 fill="#0F6B55"/><path d="M36 24H71L88 41V96H36Z" fill="#FFFDF7"/><path d="M71 24V41H88Z" fill="#BFDCD2"/><rect x=44 y=50 width=26 height=5 rx=2.5 fill="#0F6B55" opacity=".35"/><rect x=42 y=61 width=38 height=12 rx=3 fill="#F2C14E"/><rect x=46 y=65 width=30 height=4 rx=2 fill="#0F6B55" opacity=".55"/><rect x=44 y=80 width=32 height=5 rx=2.5 fill="#0F6B55" opacity=".35"/></svg><div style="font-size:34px;line-height:1.2" dir=rtl>ورقلي</div></div>
"""
STAMP = """<div dir=rtl style="position:absolute;left:8px;top:164px;width:84px;height:84px;box-sizing:border-box;border:4px double #0F6B55;border-radius:50%;background:#fff;color:#0F6B55;display:grid;place-content:center;font-size:23px;line-height:1">جاهز</div>"""

with sync_playwright() as p:
    browser = p.chromium.launch()
    for percent in (100, 125, 150, 200):
        page = browser.new_page(viewport={"width": 240, "height": 256}, device_scale_factor=percent / 100)
        for name, html in (("sheet", HTML), ("done", HTML + STAMP)):
            page.set_content(html)
            page.wait_for_timeout(200)
            shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
            shot.quantize(256, dither=Image.Dither.NONE).save(Path(__file__).parent / f"{name}-{percent}.bmp")
    browser.close()
