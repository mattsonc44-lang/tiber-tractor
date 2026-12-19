"""Builds the app icons in public/icons/ (a "TT" monogram on the Ford tractor blue).
Run: python3 scripts/make-icons.py   (needs Pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
BRAND = (28, 78, 154)
FONTS = ["/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf", "/usr/share/fonts/opentype/inter/Inter-Bold.otf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]

def font(size):
    for f in FONTS:
        if Path(f).exists():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()

def icon(size, maskable=False, rounded=True):
    s = size * 4  # draw large, then scale down for smooth edges
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable or not rounded:
        d.rectangle([0, 0, s, s], fill=BRAND)
    else:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=BRAND)
    scale = 0.36 if maskable else 0.46
    f = font(int(s * scale))
    d.text((s / 2, s / 2 - s * 0.02), "TT", font=f, fill="white", anchor="mm")
    # thin underline accent
    w = s * (0.26 if maskable else 0.34)
    y = s / 2 + s * scale * 0.5
    d.rounded_rectangle([s / 2 - w / 2, y, s / 2 + w / 2, y + s * 0.022], radius=int(s * 0.011), fill=(188, 205, 232))
    return img.resize((size, size), Image.LANCZOS)

icon(192).save(OUT / "icon-192.png")
icon(512).save(OUT / "icon-512.png")
icon(512, maskable=True).save(OUT / "maskable-512.png")
icon(180, rounded=False).convert("RGB").save(OUT / "apple-touch-icon.png")
print("icons written to", OUT)
