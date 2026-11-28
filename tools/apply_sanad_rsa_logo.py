"""Prepare Sanad RSA by Clicks lockup variants from the official PNG."""
from __future__ import annotations

import base64
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(r"c:\Users\TS\Downloads\clicks-workspace")
SRC = ROOT / "clicks-user" / "assets" / "images" / "new_logo.png"
APP_ICON = ROOT / "clicks-user" / "assets" / "images" / "App icon.png"
MAROON = (0x98, 0x1F, 0x1F)
WHITE = (255, 255, 255)


def clean_lockup(im: Image.Image) -> Image.Image:
    arr = np.array(im.convert("RGBA"))
    alpha = arr[:, :, 3]
    ys, xs = np.where(alpha > 12)
    pad = 12
    left, top, right, bottom = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    cropped = Image.fromarray(arr).crop((left, top, right, bottom))
    out = Image.new(
        "RGBA", (cropped.width + pad * 2, cropped.height + pad * 2), (0, 0, 0, 0)
    )
    out.paste(cropped, (pad, pad), cropped)
    return out


def tint(im: Image.Image, rgb: tuple[int, int, int]) -> Image.Image:
    arr = np.array(im.convert("RGBA"))
    out = np.zeros_like(arr)
    out[:, :, 0] = rgb[0]
    out[:, :, 1] = rgb[1]
    out[:, :, 2] = rgb[2]
    out[:, :, 3] = arr[:, :, 3]
    return Image.fromarray(out, "RGBA")


def save_png(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "PNG", optimize=True)
    print(f"png {path} {im.size}")


def flatten_maroon(im: Image.Image, size: int) -> Image.Image:
    resized = im.resize((size, size), Image.Resampling.LANCZOS)
    bg = Image.new("RGB", (size, size), MAROON)
    bg.paste(resized, mask=resized.split()[-1] if resized.mode == "RGBA" else None)
    return bg


def stamp_og(src: Path, dest: Path, align: str) -> None:
    og = Image.open(src).convert("RGB")
    draw = ImageDraw.Draw(og)
    logo_h = 168
    ratio = white.width / white.height
    logo_w = int(logo_h * ratio)
    placed = white.resize((logo_w, logo_h), Image.Resampling.LANCZOS)
    if align == "left":
        draw.rectangle((60, 40, 420, 230), fill=MAROON)
        pos = (80, 48)
    else:
        pos = (1200 - 64 - logo_w, 48)
        draw.rectangle((860, 40, 1200, 230), fill=MAROON)
    og.paste(placed, pos, placed)
    og.save(dest, "PNG", optimize=True)
    print(f"og {dest} {og.size}")


lockup = clean_lockup(Image.open(SRC))
maroon = tint(lockup, MAROON)
white = tint(lockup, WHITE)

save_png(white, SRC)
save_png(maroon, ROOT / "clicks-landing" / "src" / "assets" / "brand" / "logo.png")
save_png(white, ROOT / "clicks-landing" / "src" / "assets" / "brand" / "logo-white.png")

for path in (
    ROOT / "clicks-interface" / "public" / "logo" / "SanadLogo.png",
    ROOT / "clicks-admin" / "assets" / "logo" / "SanadLogo.png",
    ROOT / "clicks-business-web" / "public" / "logo" / "SanadLogo.png",
    ROOT / "clicks-finance-web" / "public" / "logo" / "SanadLogo.png",
):
    save_png(maroon, path)

for path in (
    ROOT / "clicks-user" / "assets" / "images" / "sanad_rsa_logo.png",
    ROOT / "clicks-technician" / "assets" / "images" / "sanad_rsa_logo.png",
    ROOT / "clicks-business" / "assets" / "images" / "sanad_rsa_logo.png",
    ROOT / "clicks-partner" / "assets" / "images" / "sanad_rsa_logo.png",
    ROOT / "clicks-admin" / "assets" / "images" / "sanad_rsa_logo.png",
):
    save_png(white, path)

receipt = Image.new("RGB", maroon.size, WHITE)
receipt.paste(maroon, mask=maroon.split()[-1])
receipt_path = ROOT / "clicks-api" / "clicks-shared" / "assets" / "sanad-logo.jpg"
receipt.save(receipt_path, "JPEG", quality=92, optimize=True)
print(f"jpg {receipt_path} {receipt.size}")

icon = Image.open(APP_ICON).convert("RGBA")
flatten_maroon(icon, 512).save(
    ROOT / "clicks-landing" / "public" / "icon-512.png", "PNG", optimize=True
)
flatten_maroon(icon, 180).save(
    ROOT / "clicks-landing" / "public" / "apple-touch-icon.png", "PNG", optimize=True
)
flatten_maroon(icon, 32).save(ROOT / "clicks-landing" / "public" / "favicon.ico")

tiny = flatten_maroon(icon, 64)
buf = BytesIO()
tiny.save(buf, "PNG")
b64 = base64.b64encode(buf.getvalue()).decode("ascii")
svg = (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">'
    '<rect width="64" height="64" rx="14" fill="#981F1F"/>'
    f'<image x="4" y="4" width="56" height="56" xlink:href="data:image/png;base64,{b64}"/>'
    "</svg>\n"
)
(ROOT / "clicks-landing" / "public" / "favicon.svg").write_text(svg, encoding="utf-8")

stamp_og(ROOT / "clicks-landing" / "public" / "og.png", ROOT / "clicks-landing" / "public" / "og.png", "left")
stamp_og(
    ROOT / "clicks-landing" / "public" / "og-ar.png",
    ROOT / "clicks-landing" / "public" / "og-ar.png",
    "right",
)

print("lockup", lockup.size)
