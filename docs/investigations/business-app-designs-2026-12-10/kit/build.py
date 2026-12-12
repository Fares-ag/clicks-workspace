"""Draws the Sanad RSA Business design versions.

  python build.py                      build page.html
  python build.py --render             render every board and every version sheet
  python build.py --render board:jobs  render only what is named (board:<screen>, sheet:<v>)

SCALE=2 renders at twice the size. Output goes to out/ (or out2x/).
Screens live in v1.html, v2.html, v3.html as <template data-screen="..."> blocks.
Short forms: @sb / @sbl (dark / light status bar), @home / @homel (home bar),
@i(name) or @i(name,sm) for an icon from icons.html.
"""
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
VERSIONS = [
    ("v1", "1  Like the customer app"),
    ("v2", "2  Like the technician app"),
    ("v3", "3  Both together"),
]
SCREENS = [
    ("sign-in", "Sign in", "1-sign-in.png"),
    ("dashboard", "Dashboard", "2-dashboard.png"),
    ("jobs", "Jobs", "3-jobs.png"),
    ("job", "Job details", "4-job-details.png"),
    ("job-lower", "Job details, lower part", "4b-job-details-timeline.png"),
    ("new", "New request", "5-new-job.png"),
    ("new-lower", "New request, lower part", "5b-new-job-bottom.png"),
]
PHONE_W, GAP, PAD = 390, 34, 30

SIG = ('<span class="sig"><i style="width:3px;height:5px"></i><i style="width:3px;height:7px"></i>'
       '<i style="width:3px;height:9px"></i><i style="width:3px;height:11px"></i>'
       '<i style="width:24px;height:11px;border-radius:3px;margin-left:5px"></i></span>')


def read(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as fh:
        return fh.read()


def expand(html):
    html = html.replace("@sbl", f'<div class="sb light"><span>9:41</span>{SIG}</div>')
    html = html.replace("@sb", f'<div class="sb"><span>9:41</span>{SIG}</div>')
    html = html.replace("@homel", '<div class="home-ind light"></div>')
    html = html.replace("@home", '<div class="home-ind"></div>')

    def icon(m):
        parts = [p.strip() for p in m.group(1).split(",")]
        cls = " ".join(["i"] + parts[1:])
        return f'<svg class="{cls}"><use href="#i-{parts[0]}"/></svg>'

    return re.sub(r"@i\(([^)]+)\)", icon, html)


def build():
    templates = ""
    for v, _ in VERSIONS:
        src = expand(read(f"{v}.html"))
        src = src.replace('<template data-screen="', f'<template data-v="{v}" data-screen="')
        templates += src + "\n"
    versions_js = ",".join(f'["{v}","{n}"]' for v, n in VERSIONS)
    screens_js = ",".join(f'["{s}","{t}","{img}"]' for s, t, img in SCREENS)
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sanad RSA Business designs</title>
<link rel="stylesheet" href="base.css">
<style>
  .wrap {{ padding: {PAD}px; width: max-content; }}
  .wtitle {{ font: 700 26px Arial, sans-serif; color: #17181A; margin-bottom: 18px; }}
  .phones {{ display: flex; gap: {GAP}px; }}
  .c {{ display: flex; flex-direction: column; gap: 12px; }}
  .cap {{ font: 700 16px Arial, sans-serif; color: #5D6166; }}
  .cap.today {{ color: #17181A; }}
</style></head><body>
{read("icons.html")}
{templates}
<script>
  const versions = [{versions_js}];
  const screens = [{screens_js}];
  const q = new URLSearchParams(location.search);
  const tpl = (v, s) => document.querySelector(`template[data-v="${{v}}"][data-screen="${{s}}"]`);
  function phone(v, s) {{
    const p = document.createElement("div");
    p.className = "phone " + v;
    const t = tpl(v, s);
    if (t) p.appendChild(t.content.cloneNode(true));
    else p.innerHTML = '<div style="padding:60px 20px;color:#999">not drawn</div>';
    return p;
  }}
  function col(cap, el, cls) {{
    const c = document.createElement("div");
    c.className = "c";
    c.innerHTML = `<div class="cap ${{cls || ""}}">${{cap}}</div>`;
    c.appendChild(el);
    return c;
  }}
  function section(title) {{
    const w = document.createElement("div");
    w.className = "wrap";
    w.innerHTML = `<div class="wtitle">${{title}}</div><div class="phones"></div>`;
    document.body.appendChild(w);
    return w.querySelector(".phones");
  }}
  const board = q.get("board"), sheet = q.get("sheet");
  if (board || !sheet) {{
    for (const [s, title, img] of screens) {{
      if (board && board !== s) continue;
      const row = section(title);
      const today = document.createElement("div");
      today.className = "phone";
      today.innerHTML = `<img class="shot" src="today/${{img}}">`;
      row.appendChild(col("Today", today, "today"));
      for (const [v, name] of versions) row.appendChild(col(name, phone(v, s)));
    }}
  }}
  if (sheet) {{
    const name = versions.find(x => x[0] === sheet)[1];
    const row = section("Version " + name.replace(/^\\d+\\s+/, m => m.trim() + ": "));
    for (const [s, title] of screens) row.appendChild(col(title, phone(sheet, s)));
  }}
</script></body></html>"""
    with open(os.path.join(HERE, "page.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(page)


def render(targets):
    scale = os.environ.get("SCALE", "1")
    out = os.path.join(HERE, "out" if scale == "1" else f"out{scale}x")
    os.makedirs(out, exist_ok=True)
    url = "file:///" + os.path.join(HERE, "page.html").replace("\\", "/")
    height = PAD * 2 + 26 + 18 + 19 + 12 + 846
    for kind, name in targets:
        n = 4 if kind == "board" else len(SCREENS)
        width = PAD * 2 + n * PHONE_W + (n - 1) * GAP
        png = os.path.join(out, f"{kind}-{name}.png")
        subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
             "--allow-file-access-from-files", f"--user-data-dir={os.path.join(HERE, '.chrome')}",
             f"--window-size={width},{height}", "--virtual-time-budget=5000",
             f"--force-device-scale-factor={scale}", f"--screenshot={png}",
             f"{url}?{kind}={name}"],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
        )
        print("rendered", os.path.basename(png))


if __name__ == "__main__":
    args = sys.argv[1:]
    build()
    if "--render" in args:
        named = [a.split(":", 1) for a in args if ":" in a]
        if not named:
            named = [["board", s] for s, _, _ in SCREENS] + [["sheet", v] for v, _ in VERSIONS]
        render(named)
