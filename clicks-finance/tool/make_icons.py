"""Draws the Sanad Finance app icon: a white "S" (Poppins Bold) on the Sanad
red tile, the same mark as the sign-in screen (SMark in lib/widgets/ui.dart).

    python tool/make_icons.py

Writes the Android icons (a rounded tile for older phones, an adaptive icon
for Android 8 and later) and the iPhone icons (full squares, no transparency,
as the App Store asks).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

APP = Path(__file__).resolve().parent.parent
RED = (0x98, 0x1F, 0x1F, 255)
WHITE = (255, 255, 255, 255)
FONT = APP / 'assets' / 'fonts' / 'Poppins-Bold.ttf'


def letter(canvas: Image.Image, box: tuple[int, int, int, int], cap: float) -> None:
    """Puts the S in the middle of [box], its height [cap] of the box."""
    x0, y0, x1, y1 = box
    side = x1 - x0
    size = int(side * cap / 0.70)  # Poppins capitals are about 0.70 of the size
    font = ImageFont.truetype(str(FONT), size)
    draw = ImageDraw.Draw(canvas)
    left, top, right, bottom = draw.textbbox((0, 0), 'S', font=font)
    w, h = right - left, bottom - top
    draw.text((x0 + (side - w) / 2 - left, y0 + (side - h) / 2 - top), 'S', font=font, fill=WHITE)


def tile(px: int, rounded: bool) -> Image.Image:
    """The red tile with the S, drawn large then made small, for smooth edges."""
    big = px * 4
    im = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    if rounded:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 0.22), fill=RED)
    else:
        draw.rectangle((0, 0, big, big), fill=RED)
    letter(im, (0, 0, big, big), 0.46)
    return im.resize((px, px), Image.LANCZOS)


def foreground(px: int) -> Image.Image:
    """Adaptive icon front: the S alone, inside the circle every phone shows."""
    big = px * 4
    im = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    # 108 dp canvas, 66 dp always visible: the S stays well inside it.
    letter(im, (0, 0, big, big), 0.30)
    return im.resize((px, px), Image.LANCZOS)


def main() -> None:
    res = APP / 'android' / 'app' / 'src' / 'main' / 'res'
    for name, dp48 in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
        folder = res / f'mipmap-{name}'
        folder.mkdir(parents=True, exist_ok=True)
        tile(dp48, rounded=True).save(folder / 'ic_launcher.png')
        foreground(dp48 * 108 // 48).save(folder / 'ic_launcher_foreground.png')

    anydpi = res / 'mipmap-anydpi-v26'
    anydpi.mkdir(parents=True, exist_ok=True)
    (anydpi / 'ic_launcher.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        '    <monochrome android:drawable="@mipmap/ic_launcher_foreground" />\n'
        '</adaptive-icon>\n',
        encoding='utf-8',
    )
    (res / 'values' / 'ic_launcher_background.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        '    <color name="ic_launcher_background">#981F1F</color>\n'
        '</resources>\n',
        encoding='utf-8',
    )

    ios = APP / 'ios' / 'Runner' / 'Assets.xcassets' / 'AppIcon.appiconset'
    for f in ios.glob('Icon-App-*.png'):
        # "Icon-App-83.5x83.5@2x.png" is 167 pixels.
        points, scale = f.stem.removeprefix('Icon-App-').split('@')
        px = round(float(points.split('x')[0]) * int(scale.rstrip('x')))
        tile(px, rounded=False).convert('RGB').save(f)



if __name__ == '__main__':
    main()
