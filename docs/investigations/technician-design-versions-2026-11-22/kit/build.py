"""Builds a page from base.css, skins.css, icons.html and the screens-*.html files,
then (with --render) screenshots one comparison row per screen with headless Chrome.

  python build.py                          build page.html from every screens file
  python build.py --render                 ...and render every screen to out/<id>.png
  python build.py --render home sign-in    ...render only the named screen ids
  python build.py --group auth --render    use only screens-*auth*.html (own page and
                                           browser profile, so groups can run at once)

Each render also writes out/<id>-half.png, a half-size copy for checking by eye.
"""
import glob
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
VERSIONS = [
    ("v1", "1  Customer match"),
    ("v2", "2  Photo-led"),
    ("v3", "3  Red header"),
    ("v4", "4  Night"),
    ("v5", "5  Large and clear"),
]


def read(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as fh:
        return fh.read()


def build(group=None):
    pattern = f"screens-*{group}*.html" if group else "screens-*.html"
    screens = ""
    for path in sorted(glob.glob(os.path.join(HERE, pattern))):
        with open(path, encoding="utf-8") as fh:
            screens += fh.read() + "\n"
    ids = re.findall(r'<template data-screen="([^"]+)"', screens)
    dupes = {i for i in ids if ids.count(i) > 1}
    assert not dupes, f"duplicate screen ids: {dupes}"
    versions_js = ",".join(f'["{v}","{name}"]' for v, name in VERSIONS)
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sanad Technician screens</title>
<link rel="stylesheet" href="base.css"><link rel="stylesheet" href="skins.css">
<style>
  .rowwrap {{ padding: 28px 30px 30px; width: max-content; }}
  .rowtitle {{ font: 700 26px Arial, sans-serif; color: #17181A; margin-bottom: 18px; }}
  .phones {{ display: flex; gap: 34px; }}
  .col {{ display: flex; flex-direction: column; gap: 12px; }}
  .cap {{ font: 700 15px Arial, sans-serif; color: #5D6166; }}
</style></head><body>
{read("icons.html")}
{screens}
<script>
  const versions = [{versions_js}];
  const want = new URLSearchParams(location.search).get("screen");
  for (const t of document.querySelectorAll("template[data-screen]")) {{
    if (want && t.dataset.screen !== want) continue;
    const wrap = document.createElement("div");
    wrap.className = "rowwrap";
    wrap.innerHTML = `<div class="rowtitle">${{t.dataset.title}}</div><div class="phones"></div>`;
    for (const [v, name] of versions) {{
      const col = document.createElement("div");
      col.className = "col";
      col.innerHTML = `<div class="cap">${{name}}</div><div class="phone ${{v}}"></div>`;
      col.querySelector(".phone").appendChild(t.content.cloneNode(true));
      wrap.querySelector(".phones").appendChild(col);
    }}
    document.body.appendChild(wrap);
  }}
</script></body></html>"""
    name = f"page-{group}.html" if group else "page.html"
    with open(os.path.join(HERE, name), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(page)
    return ids, name


def render(ids, page, group=None):
    from PIL import Image

    scale = os.environ.get("SCALE", "1")
    out = os.path.join(HERE, "out" if scale == "1" else f"out{scale}x")
    os.makedirs(out, exist_ok=True)
    profile = os.path.join(HERE, f".chrome-{group or 'all'}")
    url = "file:///" + os.path.join(HERE, page).replace("\\", "/")
    for sid in ids:
        png = os.path.join(out, f"{sid}.png")
        subprocess.run(
            [
                CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                "--allow-file-access-from-files", f"--user-data-dir={profile}",
                "--window-size=2180,1010", "--virtual-time-budget=4000",
                f"--force-device-scale-factor={scale}",
                f"--screenshot={png}", f"{url}?screen={sid}",
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
        )
        im = Image.open(png)
        im.resize((im.width // 2, im.height // 2)).save(os.path.join(out, f"{sid}-half.png"))
        print("rendered", sid)


if __name__ == "__main__":
    args = sys.argv[1:]
    group = None
    if "--group" in args:
        i = args.index("--group")
        group = args[i + 1]
        del args[i:i + 2]
    all_ids, page_name = build(group)
    print(len(all_ids), "screens:", " ".join(all_ids))
    if "--render" in args:
        named = [a for a in args if not a.startswith("--")]
        render(named or all_ids, page_name, group)
