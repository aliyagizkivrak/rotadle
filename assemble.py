"""Builds index.html from page.tmpl.html + engine.js + net.json.

    python3 assemble.py            -> index.html
    python3 assemble.py out.html   -> out.html
"""
import os, sys

here = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
read = lambda name: open(os.path.join(here, name), encoding='utf-8').read()

page = read('page.tmpl.html')
net = read('net.json').replace('</', '<\\/')          # JSON is inlined in a <script> tag
engine = read('engine.js').replace("if (typeof module !== 'undefined') module.exports = Engine;", '')
html = page.replace('__NET__', net).replace('__ENGINE__', engine)
open(os.path.join(here, out) if not os.path.isabs(out) else out, 'w', encoding='utf-8').write(html)
print(f'{out}: {len(html) // 1024} KB')
