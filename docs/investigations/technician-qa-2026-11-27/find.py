"""find.py TEXT [nth] < ui.xml : prints "X Y" of the centre of the nth node whose
text or description contains TEXT (exact match preferred), or nothing."""
import io, re, sys, html

want = sys.argv[1]
nth = int(sys.argv[2]) if len(sys.argv) > 2 else 0
x = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace").read()
exact, part = [], []
for m in re.finditer(r"<node [^>]*>", x):
    n = m.group(0)
    g = lambda k: html.unescape((re.search(k + r'="([^"]*)"', n) or [0, ""])[1])
    label = (g(" text") or g("content-desc")).replace("\n", " ")
    b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
    if not b or not label:
        continue
    x1, y1, x2, y2 = map(int, b.groups())
    c = ((x1 + x2) // 2, (y1 + y2) // 2)
    if label == want:
        exact.append(c)
    elif want in label:
        part.append(c)
hits = exact + part
if len(hits) > nth:
    print(hits[nth][0], hits[nth][1])
