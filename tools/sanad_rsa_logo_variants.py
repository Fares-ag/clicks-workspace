"""Make the "Sanad RSA" logo files (no "By Clicks") for every app and site.

The owner asked on 2026-11-22 to drop "By Clicks" from the logo everywhere,
and for the technician app to read "Sanad RSA Technician". Arabic versions
(owner's picks the same day): سند over "للمساعدة على الطريق", and سند over
"للفنيين" for the technician app. سند is the drawn word from the Sanad group
logo, in the same lettering as the English "Sanad" (the owner asked for that);
the second lines are Changa ExtraBold, rendered by Chrome because Pillow here
cannot join Arabic letters: node tools/brand/arabic/render.cjs.

Reads fixed masters in tools/brand (the "Sanad"/"RSA" rows cut from the old
"By Clicks" lockups), never its own output, so every run gives the same files.
Writes everything into --out; copying the files into the apps is a separate
step (see --apply).

    python tools/sanad_rsa_logo_variants.py --out <folder>
    python tools/sanad_rsa_logo_variants.py --out <folder> --apply <repo root> [...]
    python tools/sanad_rsa_logo_variants.py --out <folder> --store <folder>
"""
from __future__ import annotations

import argparse
import base64
import shutil
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC_STACKED = ROOT / "tools" / "brand" / "sanad_rsa_stacked.png"
SRC_HEADER = ROOT / "tools" / "brand" / "sanad_rsa_header.png"
POPPINS = ROOT / "clicks-technician" / "assets" / "fonts" / "Poppins-SemiBold.ttf"
SRC_AR_WORD = ROOT / "tools" / "brand" / "arabic" / "sanad_ar_word.png"
SRC_AR_LINE = ROOT / "tools" / "brand" / "arabic" / "line_customer.png"
SRC_AR_TECH_LINE = ROOT / "tools" / "brand" / "arabic" / "line_technician.png"

MAROON = (0x98, 0x1F, 0x1F)
WHITE = (255, 255, 255)
PAD = 12


def bands(mask: np.ndarray) -> list[tuple[int, int]]:
    rows = mask.any(1)
    out, start = [], None
    for y, on in enumerate(rows):
        if on and start is None:
            start = y
        if not on and start is not None:
            out.append((start, y))
            start = None
    if start is not None:
        out.append((start, len(rows)))
    return out


def alpha_mask(im: Image.Image) -> np.ndarray:
    return np.array(im.convert("RGBA"))[:, :, 3] > 12


def keep_rows(im: Image.Image, count: int) -> Image.Image:
    """Keep the first `count` rows of artwork, trimmed, with PAD all round."""
    arr = np.array(im.convert("RGBA"))
    mask = arr[:, :, 3] > 12
    rows = bands(mask)[:count]
    top, bottom = rows[0][0], rows[-1][1]
    arr[bottom:, :, 3] = 0
    xs = np.where(mask[top:bottom].any(0))[0]
    crop = Image.fromarray(arr).crop((int(xs.min()), top, int(xs.max()) + 1, bottom))
    out = Image.new("RGBA", (crop.width + PAD * 2, crop.height + PAD * 2), (0, 0, 0, 0))
    out.paste(crop, (PAD, PAD), crop)
    return out


def tint(im: Image.Image, rgb: tuple[int, int, int]) -> Image.Image:
    arr = np.array(im.convert("RGBA"))
    arr[:, :, 0], arr[:, :, 1], arr[:, :, 2] = rgb
    return Image.fromarray(arr, "RGBA")


def word(text: str, width: int) -> Image.Image:
    """`text` in Poppins SemiBold, white, scaled so the ink is `width` wide."""
    font = ImageFont.truetype(str(POPPINS), 400)
    box = font.getbbox(text)
    canvas = Image.new("L", (box[2] - box[0] + 40, box[3] - box[1] + 40), 0)
    ImageDraw.Draw(canvas).text((20 - box[0], 20 - box[1]), text, font=font, fill=255)
    ys, xs = np.where(np.array(canvas) > 0)
    ink = canvas.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    height = round(ink.height * width / ink.width)
    ink = ink.resize((width, height), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", ink.size, WHITE + (0,))
    out.putalpha(ink)
    return out


def technician(lockup: Image.Image) -> Image.Image:
    """Technician app: add a "Technician" row as wide as the logo above it."""
    rows = bands(alpha_mask(lockup))
    row_h = rows[0][1] - rows[0][0]
    label = word("Technician", lockup.width - PAD * 2)
    gap = round(row_h * 0.2)
    out = Image.new("RGBA", (lockup.width, lockup.height + gap + label.height), (0, 0, 0, 0))
    out.paste(lockup, (0, 0), lockup)
    out.paste(label, (PAD, lockup.height - PAD + gap), label)
    return out


def trim(im: Image.Image) -> Image.Image:
    """Crop to the artwork and add PAD all round."""
    arr = np.array(im.convert("RGBA"))
    ys, xs = np.where(arr[:, :, 3] > 12)
    crop = Image.fromarray(arr).crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    out = Image.new("RGBA", (crop.width + PAD * 2, crop.height + PAD * 2), (0, 0, 0, 0))
    out.paste(crop, (PAD, PAD), crop)
    return out


def under(word: Image.Image, line: Image.Image, width_share: float | None = None,
          height_share: float | None = None) -> Image.Image:
    """Arabic lockup: `line` centred under `word`, as wide as the word
    (width_share of its width) or height_share of its height."""
    w = word.crop((PAD, PAD, word.width - PAD, word.height - PAD))
    ink = trim(line)
    ink = ink.crop((PAD, PAD, ink.width - PAD, ink.height - PAD))
    if width_share:
        scale = w.width * width_share / ink.width
    else:
        scale = w.height * height_share / ink.height
    ink = ink.resize((round(ink.width * scale), round(ink.height * scale)), Image.Resampling.LANCZOS)
    gap = round(w.height * 0.1)
    width = max(w.width, ink.width)
    out = Image.new("RGBA", (width + PAD * 2, w.height + gap + ink.height + PAD * 2), (0, 0, 0, 0))
    out.paste(w, (PAD + (width - w.width) // 2, PAD), w)
    out.paste(ink, (PAD + (width - ink.width) // 2, PAD + w.height + gap), ink)
    return out


def icon_from(lockup: Image.Image, size: int = 1024, width_share: float = 0.645,
              height_share: float = 0.62) -> Image.Image:
    """Square maroon icon with the white lockup centred in it."""
    ink = lockup.crop((PAD, PAD, lockup.width - PAD, lockup.height - PAD))
    scale = min(size * width_share / ink.width, size * height_share / ink.height)
    ink = ink.resize((round(ink.width * scale), round(ink.height * scale)), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (size, size), MAROON + (255,))
    out.alpha_composite(ink, ((size - ink.width) // 2, (size - ink.height) // 2))
    return out


def on_white(im: Image.Image) -> Image.Image:
    bg = Image.new("RGB", im.size, WHITE)
    bg.paste(im, mask=im.split()[-1])
    return bg


def save(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix == ".jpg":
        im.convert("RGB").save(path, "JPEG", quality=92, optimize=True)
    elif path.suffix == ".ico":
        im.convert("RGB").save(path, sizes=[(32, 32), (16, 16)])
    else:
        im.save(path, "PNG", optimize=True)
    print(f"  {path.name:28} {im.size}")


def build(out: Path) -> None:
    stacked = keep_rows(tint(Image.open(SRC_STACKED), WHITE), 2)
    header = keep_rows(tint(Image.open(SRC_HEADER), WHITE), 1)
    print("made in", out)
    save(stacked, out / "white_stacked.png")
    save(header, out / "white_header.png")
    save(tint(header, MAROON), out / "maroon_header.png")
    save(on_white(tint(stacked, MAROON)), out / "receipt.jpg")
    tech_stacked = technician(stacked)
    save(tech_stacked, out / "tech_white_stacked.png")
    save(technician(header), out / "tech_white_header.png")

    word = trim(tint(Image.open(SRC_AR_WORD), WHITE))
    arabic = under(word, tint(Image.open(SRC_AR_LINE), WHITE), width_share=1.0)
    arabic_tech = under(word, tint(Image.open(SRC_AR_TECH_LINE), WHITE), height_share=0.42)
    save(arabic, out / "ar_white.png")
    save(tint(arabic, MAROON), out / "ar_maroon.png")
    save(arabic_tech, out / "ar_tech_white.png")
    save(tint(arabic_tech, MAROON), out / "ar_tech_maroon.png")
    save(icon_from(tech_stacked), out / "tech_app_icon.png")
    # The Arabic lockups are wider than tall, so they may use more of the width.
    save(icon_from(arabic, width_share=0.74), out / "ar_app_icon.png")
    save(icon_from(arabic_tech, width_share=0.74), out / "ar_tech_app_icon.png")

    icon = icon_from(stacked)
    save(icon, out / "app_icon.png")
    save(icon.convert("RGB").resize((512, 512), Image.Resampling.LANCZOS), out / "icon-512.png")
    save(icon.convert("RGB").resize((180, 180), Image.Resampling.LANCZOS), out / "apple-touch-icon.png")
    save(icon.resize((32, 32), Image.Resampling.LANCZOS), out / "favicon.ico")
    tiny = icon.convert("RGB").resize((64, 64), Image.Resampling.LANCZOS)
    buf = BytesIO()
    tiny.save(buf, "PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    (out / "favicon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">'
        '<rect width="64" height="64" rx="14" fill="#981F1F"/>'
        f'<image x="0" y="0" width="64" height="64" xlink:href="data:image/png;base64,{b64}"/>'
        "</svg>\n",
        encoding="utf-8",
    )


# Where each made file goes, relative to a repo root. Missing targets are skipped,
# so the same list works on the main folder and on any worktree.
TARGETS: dict[str, list[str]] = {
    "white_stacked.png": [
        "clicks-user/assets/images/sanad_rsa_logo.png",
        "clicks-user/assets/images/new_logo.png",
        "clicks-business/assets/images/sanad_rsa_logo.png",
        "clicks-partner/assets/images/sanad_rsa_logo.png",
        "clicks-admin/assets/images/sanad_rsa_logo.png",
    ],
    "white_header.png": [
        "clicks-user/assets/images/sanad_rsa_logo_header.png",
        "clicks-business/assets/images/sanad_rsa_logo_header.png",
        "clicks-partner/assets/images/sanad_rsa_logo_header.png",
        "clicks-admin/assets/images/sanad_rsa_logo_header.png",
        "clicks-landing/src/assets/brand/logo-white.png",
    ],
    "maroon_header.png": [
        "clicks-interface/public/logo/SanadLogo.png",
        "clicks-admin/assets/logo/SanadLogo.png",
        "clicks-business-web/public/logo/SanadLogo.png",
        "clicks-finance-web/public/logo/SanadLogo.png",
        "clicks-landing/src/assets/brand/logo.png",
    ],
    "receipt.jpg": ["clicks-api/clicks-shared/assets/sanad-logo.jpg"],
    "tech_white_stacked.png": ["clicks-technician/assets/images/sanad_rsa_logo.png"],
    "tech_white_header.png": ["clicks-technician/assets/images/sanad_rsa_logo_header.png"],
    "app_icon.png": ["clicks-user/assets/images/App icon.png"],
    "ar_white.png": [
        "clicks-user/assets/images/sanad_rsa_logo_ar.png",
        "clicks-landing/src/assets/brand/logo-ar-white.png",
    ],
    "ar_maroon.png": ["clicks-landing/src/assets/brand/logo-ar.png"],
    "ar_tech_white.png": ["clicks-technician/assets/images/sanad_rsa_logo_ar.png"],
    "icon-512.png": ["clicks-landing/public/icon-512.png"],
    "apple-touch-icon.png": ["clicks-landing/public/apple-touch-icon.png"],
    "favicon.ico": ["clicks-landing/public/favicon.ico"],
    "favicon.svg": ["clicks-landing/public/favicon.svg"],
}

# Files that are new with the Arabic logos: created when their folder exists.
NEW_FILES = {
    "clicks-user/assets/images/sanad_rsa_logo_ar.png",
    "clicks-landing/src/assets/brand/logo-ar-white.png",
    "clicks-landing/src/assets/brand/logo-ar.png",
    "clicks-technician/assets/images/sanad_rsa_logo_ar.png",
}

# Launcher icons (one per app, English mark), resized to each file's own size.
LAUNCHERS = {
    "app_icon.png": [
        "clicks-user/android/app/src/main/res",
        "clicks-user/ios/Runner/Assets.xcassets/AppIcon.appiconset",
    ],
    "tech_app_icon.png": [
        "clicks-technician/android/app/src/main/res",
        "clicks-technician/ios/Runner/Assets.xcassets/AppIcon.appiconset",
    ],
}

# Store listing icons: App Store 1024 (no transparency), Google Play 512.
STORE = {
    "customer-en": "app_icon.png",
    "customer-ar": "ar_app_icon.png",
    "technician-en": "tech_app_icon.png",
    "technician-ar": "ar_tech_app_icon.png",
}


def apply(out: Path, root: Path) -> None:
    print("apply to", root)
    for name, rels in TARGETS.items():
        for rel in rels:
            dest = root / rel
            if dest.exists() or (rel in NEW_FILES and dest.parent.exists()):
                shutil.copyfile(out / name, dest)
                print(f"  {rel}")
    for name, folders in LAUNCHERS.items():
        icon = Image.open(out / name).convert("RGB")
        for rel in folders:
            folder = root / rel
            if not folder.exists():
                continue
            pattern = "mipmap-*/ic_launcher.png" if "android" in rel else "*.png"
            for path in sorted(folder.glob(pattern)):
                size = Image.open(path).size
                icon.resize(size, Image.Resampling.LANCZOS).save(path, "PNG", optimize=True)
                print(f"  {path.relative_to(root)} {size}")


def store(out: Path, dest: Path) -> None:
    print("store icons to", dest)
    dest.mkdir(parents=True, exist_ok=True)
    for label, name in STORE.items():
        icon = Image.open(out / name).convert("RGB")
        save(icon.resize((1024, 1024), Image.Resampling.LANCZOS), dest / f"{label}-app-store-1024.png")
        # Google Play asks for a 32-bit PNG (with an alpha channel).
        save(icon.resize((512, 512), Image.Resampling.LANCZOS).convert("RGBA"), dest / f"{label}-google-play-512.png")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--apply", type=Path, nargs="*", default=[])
    parser.add_argument("--store", type=Path)
    args = parser.parse_args()
    build(args.out)
    if args.store:
        store(args.out, args.store)
    for root in args.apply:
        apply(args.out, root)


if __name__ == "__main__":
    main()
