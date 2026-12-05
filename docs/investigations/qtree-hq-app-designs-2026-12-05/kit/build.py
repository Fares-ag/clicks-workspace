"""Draws the QTree HQ design versions.

Files: base.css (shared frame, status bar, icons), v1.html .. v4.html (one per
version: a <style> block scoped under .vN, then one <template> per screen),
now/<screen>.png (the app as it is today, rendered from the real Flutter code).

  python build.py                         build page.html
  python build.py --version v2            render each v2 screen alone to out/v2-<screen>.png
  python build.py --version v2 overview   ...only the named screens
  python build.py --boards                render one board per screen to out/board-<screen>.png:
                                          today's screen, then every version, side by side
  SCALE=2 python build.py --boards        the same at twice the pixels (for the canvas)

A template looks like:
  <template data-screen="overview" data-version="v2"> ...the screen's HTML... </template>
"""
import glob
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

SCREENS = [
    ("pin", "Choose a PIN"),
    ("overview", "Overview (tab 1)"),
    ("alerts", "Alerts (tab 2)"),
    ("map", "Live map (tab 3)"),
    ("money", "Money (tab 4)"),
    ("more", "More (tab 5)"),
    ("country", "Qatar today (opened from Overview)"),
]
VERSIONS = [
    ("v1", "1  Clean lists"),
    ("v2", "2  Red header"),
    ("v3", "3  Widgets"),
    ("v4", "4  Android native"),
]
NOW = {
    "pin": "01-set-pin.png",
    "overview": "10-overview.png",
    "alerts": "20-alerts.png",
    "map": "30-live-map.png",
    "money": "40-money.png",
    "more": "50-more.png",
    "country": "11-country-today.png",
}


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def build():
    parts = []
    for path in sorted(glob.glob(os.path.join(HERE, "v*.html"))):
        parts.append(read(path))
    body = "\n".join(parts)
    pairs = re.findall(r'<template data-screen="([^"]+)" data-version="([^"]+)"', body)
    dupes = {p for p in pairs if pairs.count(p) > 1}
    assert not dupes, f"duplicate templates: {dupes}"
    screens_js = ",".join(f'["{s}","{t}"]' for s, t in SCREENS)
    versions_js = ",".join(f'["{v}","{n}"]' for v, n in VERSIONS)
    now_js = ",".join(f'"{s}":"now/{f}"' for s, f in NOW.items())
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>QTree HQ app designs</title>
<link rel="stylesheet" href="base.css">
<style>
  /* zz- names: so these never style anything inside a version's screens. */
  .zz-row {{ padding: 26px 30px 34px; width: max-content; }}
  .zz-title {{ font: 800 26px Inter, Arial, sans-serif; color: #17181A; margin-bottom: 16px; }}
  .zz-phones {{ display: flex; gap: 40px; }}
  .zz-col {{ display: flex; flex-direction: column; gap: 14px; }}
  .zz-cap {{ font: 700 16px Inter, Arial, sans-serif; color: #4A4F57; }}
  .zz-col.zz-now .zz-cap {{ color: #8A9099; }}
  .phone img.zz-nowimg {{ width: 412px; height: 892px; display: block; }}
  .zz-single {{ padding: 24px 29px; }}
</style></head><body>
{body}
<script>
  const screens = [{screens_js}];
  const versions = [{versions_js}];
  const now = {{{now_js}}};
  const q = new URLSearchParams(location.search);
  const want = q.get("screen"), only = q.get("version");
  const tpl = (s, v) => document.querySelector(`template[data-screen="${{s}}"][data-version="${{v}}"]`);
  for (const [s, title] of screens) {{
    if (want && s !== want) continue;
    if (only) {{
      const t = tpl(s, only);
      if (!t) continue;
      const wrap = document.createElement("div");
      wrap.className = "zz-single";
      wrap.innerHTML = `<div class="phone ${{only}}"></div>`;
      wrap.firstChild.appendChild(t.content.cloneNode(true));
      document.body.appendChild(wrap);
      continue;
    }}
    const wrap = document.createElement("div");
    wrap.className = "zz-row";
    wrap.innerHTML = `<div class="zz-title">${{title}}</div><div class="zz-phones"></div>`;
    const row = wrap.querySelector(".zz-phones");
    const nowCol = document.createElement("div");
    nowCol.className = "zz-col zz-now";
    nowCol.innerHTML = `<div class="zz-cap">Today</div><div class="phone"><img class="zz-nowimg" src="${{now[s]}}"></div>`;
    row.appendChild(nowCol);
    for (const [v, name] of versions) {{
      const col = document.createElement("div");
      col.className = "zz-col";
      col.innerHTML = `<div class="zz-cap">${{name}}</div><div class="phone ${{v}}"></div>`;
      const t = tpl(s, v);
      if (t) col.querySelector(".phone").appendChild(t.content.cloneNode(true));
      row.appendChild(col);
    }}
    document.body.appendChild(wrap);
  }}
</script></body></html>"""
    with open(os.path.join(HERE, "page.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(page)
    return [s for s, _ in SCREENS]


def shoot(query, png, size):
    scale = os.environ.get("SCALE", "1")
    url = "file:///" + os.path.join(HERE, "page.html").replace("\\", "/") + "?" + query
    profile = os.path.join(HERE, ".chrome-" + re.sub(r"[^a-z0-9]", "", query)[:40])
    subprocess.run(
        [
            CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--allow-file-access-from-files", f"--user-data-dir={profile}",
            f"--window-size={size}", "--virtual-time-budget=9000",
            f"--force-device-scale-factor={scale}", f"--screenshot={png}", url,
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180,
    )
    print("rendered", os.path.relpath(png, HERE))


if __name__ == "__main__":
    args = sys.argv[1:]
    ids = build()
    out = os.path.join(HERE, "out")
    os.makedirs(out, exist_ok=True)
    if "--version" in args:
        i = args.index("--version")
        v = args[i + 1]
        named = [a for a in args[i + 2:] if not a.startswith("--")]
        for s in named or ids:
            shoot(f"screen={s}&version={v}", os.path.join(out, f"{v}-{s}.png"), "470,940")
    elif "--boards" in args:
        named = [a for a in args if not a.startswith("--")]
        for s in named or ids:
            shoot(f"screen={s}", os.path.join(out, f"board-{s}.png"), "2300,1060")
    else:
        print("built page.html:", " ".join(ids))
