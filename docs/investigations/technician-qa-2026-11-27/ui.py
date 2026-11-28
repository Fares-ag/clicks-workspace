import sys,re
x=sys.stdin.read()
for m in re.finditer(r'<node [^>]*>',x):
    n=m.group(0)
    g=lambda k:(re.search(k+r'="([^"]*)"',n) or [0,''])[1]
    t=g(' text'); d=g('content-desc'); b=g('bounds')
    c='C' if 'clickable="true"' in n else ' '
    if t or d: print(c,b,(t or d).replace('&#10;',' | ')[:90])
