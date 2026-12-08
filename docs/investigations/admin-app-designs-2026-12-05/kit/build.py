"""Sanad Admin app design versions: builds page.html from base.css, icons.html
and v*.html (each holds its own <style> and <template data-screen> blocks),
then renders each screen to out/<id>.png (390x844 at 2x) with headless Chrome.

  python build.py --render            render every screen
  python build.py --render v1-home    render only the named ids
  python build.py --sheet             also write out/sheet-<version>.png, the
                                      version's screens side by side (half size)
"""
import glob
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ORDER = ["home", "sos", "jobs", "job", "map", "more"]


def read(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as fh:
        return fh.read()


def build():
    parts = ""
    for path in sorted(glob.glob(os.path.join(HERE, "v*.html"))):
        with open(path, encoding="utf-8") as fh:
            parts += fh.read() + "\n"
    ids = re.findall(r'<template data-screen="([^"]+)"', parts)
    dupes = {i for i in ids if ids.count(i) > 1}
    assert not dupes, f"duplicate screen ids: {dupes}"
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sanad Admin designs</title>
<style>{read("base.css")}</style></head><body>
{read("icons.html")}
{parts}
<div id="stage"></div>
<script>
  const want = new URLSearchParams(location.search).get("screen");
  const t = document.querySelector(`template[data-screen="${{want}}"]`);
  if (t) document.getElementById("stage").appendChild(t.content.cloneNode(true));
</script></body></html>"""
    with open(os.path.join(HERE, "page.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(page)
    return ids


def render(ids):
    out = os.path.join(HERE, "out")
    os.makedirs(out, exist_ok=True)
    profile = os.path.join(HERE, ".chrome")
    url = "file:///" + os.path.join(HERE, "page.html").replace("\\", "/")
    for sid in ids:
        png = os.path.join(out, f"{sid}.png")
        subprocess.run(
            [
                CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                "--allow-file-access-from-files", f"--user-data-dir={profile}",
                "--window-size=390,844", "--virtual-time-budget=3000",
                "--force-device-scale-factor=2",
                f"--screenshot={png}", f"{url}?screen={sid}",
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
        )
        print("rendered", sid)


def sheets(ids):
    import cv2
    import numpy as np

    out = os.path.join(HERE, "out")
    versions = sorted({i.split("-")[0] for i in ids})
    for v in versions:
        tiles = []
        for name in ORDER:
            p = os.path.join(out, f"{v}-{name}.png")
            if os.path.exists(p):
                im = cv2.imread(p)
                tiles.append(cv2.resize(im, (390, 844)))
        if tiles:
            gap = np.full((844, 16, 3), 200, np.uint8)
            row = [tiles[0]]
            for t in tiles[1:]:
                row += [gap, t]
            cv2.imwrite(os.path.join(out, f"sheet-{v}.png"), np.hstack(row))
            print("sheet", v)


if __name__ == "__main__":
    args = sys.argv[1:]
    all_ids = build()
    print(len(all_ids), "screens")
    if "--render" in args:
        named = [a for a in args if not a.startswith("--")]
        render(named or all_ids)
    if "--sheet" in args:
        sheets(all_ids)
