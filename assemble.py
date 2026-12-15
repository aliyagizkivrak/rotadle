"""Builds index.html from page.tmpl.html + engine.js + net.json (+ scores.json).

    python3 assemble.py            -> index.html
    python3 assemble.py out.html   -> out.html

scores.json (isteğe bağlı) oyuncu karşılaştırması için Supabase ayarlarını tutar:
    {"url": "https://xxxx.supabase.co", "key": "sb_publishable_..."}
Bu dosya güncelleme zip'lerinde yer almaz, yani zip'i açınca ayarların silinmez.
"""
import json, os, sys

here = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
read = lambda name: open(os.path.join(here, name), encoding='utf-8').read()

page = read('page.tmpl.html')
net = read('net.json').replace('</', '<\\/')          # JSON is inlined in a <script> tag
engine = read('engine.js').replace("if (typeof module !== 'undefined') module.exports = Engine;", '')
scores = {'url': '', 'key': ''}
if os.path.exists(os.path.join(here, 'scores.json')):
    cfg = json.loads(read('scores.json'))
    scores = {'url': str(cfg.get('url', '')).strip().rstrip('/'), 'key': str(cfg.get('key', '')).strip()}
    if scores['key'].startswith('sb_secret_'):
        sys.exit('scores.json: bu gizli (secret) anahtar! Supabase > API Keys sayfasındaki sb_publishable_ anahtarını kullan.')
    if not (scores['url'].startswith('https://') and scores['key']):
        sys.exit('scores.json: "url" ve "key" alanlarının ikisi de dolu olmalı.')
html = page.replace('__SCORES__', json.dumps(scores)).replace('__NET__', net).replace('__ENGINE__', engine)
open(os.path.join(here, out) if not os.path.isabs(out) else out, 'w', encoding='utf-8').write(html)
print(f'{out}: {len(html) // 1024} KB')
print('Oyuncu karşılaştırması: ' + (f"açık ({scores['url']})" if scores['url'] else 'kapalı (scores.json yok)'))
