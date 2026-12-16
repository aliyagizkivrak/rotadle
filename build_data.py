"""Build net.json for Rotadle İstanbul.

Usage: python3 build_data.py <ext dir> net.json, then python3 assemble.py

Inputs (untrusted downloads, read as data only):
  ext/hero/transit_data/lines.json, ferry-lines.json  - OSM-derived station order, coordinates and track geometry
  ext/rotam/railwaystation.geojson                     - IBB rail station polygons (used for M12, not yet in OSM data)
  ext/npm/package/land-10m.json                        - Natural Earth land (world-atlas), for the base map
Ride times are calibrated to published end-to-end times (see TOTALS); transfer times are estimates (see transfer_min).
"""
import json, math, sys

EXT = sys.argv[1]
OUT = sys.argv[2]

lines_src = {l['ref']: l for l in json.load(open(f'{EXT}/hero/transit_data/lines.json'))}
ferry_src = {f['ref']: f for f in json.load(open(f'{EXT}/hero/transit_data/ferry-lines.json'))}
lines_src['T6'] = json.load(open(f'{EXT}/hero/transit_data/t6-line.json'))[0]   # Sirkeci–Kazlıçeşme (OSM-derived, same repo)
for _c in json.load(open(f'{EXT}/hero/transit_data/cable-lines.json')):          # TF1, TF2 cable cars
    lines_src[_c['ref']] = _c

LAT0, LON0 = 41.05, 28.95
KX = math.cos(math.radians(41.0)) * 111320 / 10   # decametres per degree lon
KY = 110540 / 10

def proj(lat, lng):
    return (round((lng - LON0) * KX), round((LAT0 - lat) * KY))

def dist(a, b):
    R = 6371000
    la1, lo1 = map(math.radians, a); la2, lo2 = map(math.radians, b)
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))

def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1e-9
    best, idx = -1, 0
    for i in range(1, len(pts) - 1):
        x0, y0 = pts[i]
        d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / n if n > 1e-9 else math.hypot(x0 - x1, y0 - y1)
        if d > best:
            best, idx = d, i
    if best > eps:
        return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]

# ---------------------------------------------------------------- line definitions
# total: published one-way end-to-end minutes. hw: typical daytime headway (mean of peak and off-peak), minutes.
# Sources of totals (as recorded with read dates in the TurkMaps open repo, src/03-data.js, from metro.istanbul HatDetay pages
# read 23 Nov 2026, iett.istanbul, uab.gov.tr); M12 from IBB's opening announcement (Dec 2026, 21 min end to end).
LINES = [
    # id, chip label, kind, color, total, hw, dwell
    ('M1A', 'M1', 'metro', '#E32213', 35, 7.5),
    ('M1B', 'M1', 'metro', '#E32213', 25, 8),
    ('M2', 'M2', 'metro', '#009A4C', 32, 6.5),
    ('M3', 'M3', 'metro', '#00A3E0', 44, 7.5),
    ('M4', 'M4', 'metro', '#E5007D', 52, 6),
    ('M5', 'M5', 'metro', '#6A2C91', 50, 6),
    ('M6', 'M6', 'metro', '#C8A675', 7, 8),
    ('M7', 'M7', 'metro', '#F28FBC', 36, 7),
    ('M8', 'M8', 'metro', '#4F7EC1', 26, 7),
    ('M9', 'M9', 'metro', '#F2C200', 26, 8),
    ('M11', 'M11', 'metro', '#A05EB5', 57, 10),
    ('M12', 'M12', 'metro', '#7DBE3C', 21, 6.5),
    ('T1', 'T1', 'tram', '#0055A4', 65, 7.5),
    ('T4', 'T4', 'tram', '#F58220', 45, 9.5),
    ('T5', 'T5', 'tram', '#7C6FB3', 32, 8),
    ('F1', 'F1', 'funicular', '#8C7B5E', 2.5, 4.5),
    ('F2', 'F2', 'funicular', '#8C7B5E', 1.5, 6),
    ('F4', 'F4', 'funicular', '#8C7B5E', 2.5, 6.5),
    ('Marmaray', 'Marmaray', 'marmaray', '#1A7FB5', 108, 8.5),
    ('Metrobüs', 'Metrobüs', 'metrobus', '#A6093D', 83, 2.5),
]
# Lines added after the game went live. They are built last, so every earlier node and station complex keeps its index
# (stored daily results refer to complex indices), and they count only from `added` on, so earlier daily puzzles do not change.
# T6 Sirkeci–Kazlıçeşme (TCDD, IBB calls it T6): 25 min Kazlıçeşme -> Sirkeci (the stop order here), 17 min Sirkeci -> Kazlıçeşme,
# 83 trips/day 06:00-23:00 every 25 min (Ministry of Transport via Habertürk, Feb 2026).
# T2 Taksim–Tünel nostalgic tram: ~every 15 min; 12 min end to end is an ESTIMATE (1.6 km, single track, trams pass at Galatasaray).
# F3 Seyrantepe–Vadistanbul funicular (750 m): 2.5 min and every 6 min are ESTIMATES.
# TF1 Maçka–Taşkışla cable car: 3.5 min, every 5 min, 08:00-19:00. TF2 Eyüp–Piyer Loti: 165 s, 18 trips an hour.
# T3 Kadıköy–Moda: one-way clockwise loop, 20 min round, every 10 min at peak; closed for track renewal since
#   19 Oct 2026 (IBB: back in early 2027), so it is in the data but switched off (`closed`).
LATE_LINES = [
    # id, chip label, kind, color, total (stop order), total (reverse), hw, added, extra
    ('T6', 'T6', 'tram', '#E77C7C', 25, 17, 25, '2026-12-17', {}),
    ('T2', 'T2', 'tram', '#90ABA0', 12, None, 15, '2026-12-17', {}),
    ('F3', 'F3', 'funicular', '#8C7B5E', 2.5, None, 6, '2026-12-17', {}),
    ('TF1', 'TF1', 'cable', '#68BCB0', 3.5, None, 5, '2026-12-17', {}),
    ('TF2', 'TF2', 'cable', '#68BCB0', 2.75, None, 3.3, '2026-12-17', {}),
    # last: the loop's closing node is folded back onto its first node
    ('T3', 'T3', 'tram', '#99562F', 20, None, 10, '2026-12-17',
     dict(loop=True, oneway=True, closed='Yenileme çalışması nedeniyle 19 Ekim 2026\'dan beri kapalı')),
]

DWELL = {'metro': 0.5, 'tram': 0.35, 'funicular': 0, 'marmaray': 0.6, 'metrobus': 0.5, 'ferry': 0, 'cable': 0}

RENAME = {
    ('M2', 'Şişli'): 'Şişli-Mecidiyeköy',
    ('M2', 'Sanayi'): 'Sanayi Mahallesi',
    ('M4', 'Yakacık—Adnan Kahveci'): 'Yakacık-Adnan Kahveci',
    ('Marmaray', 'Yeni Mahale'): 'Yenimahalle',
    ('Metrobüs', 'Okmeydanı Hastane Metrobüs durağı'): 'Okmeydanı Hastane',
    ('Metrobüs', 'Bayrampaşa - Maltepe / Koç Üniversitesi Hastanesi'): 'Bayrampaşa-Maltepe',
    ('Metrobüs', 'Topkapı - Şehit Mustafa Cambaz'): 'Topkapı',
    ('Metrobüs', 'Büyükşehir Belediyesi Sosyal Tesisleri'): 'İBB Sosyal Tesisler',
    ('Metrobüs', 'Cihangir - Üniv.mah.'): 'Cihangir-Üniversite Mah.',
    ('Metrobüs', 'Avcılar Merkez-Üniversite Kampüsü'): 'Avcılar Merkez',
    ('T1', 'Cevizlibağ-A.Ö.Y.'): 'Cevizlibağ',
    ('T3', 'Kadıköy - İDO- Metro'): 'Kadıköy',
    ('F3', 'Vadi İstanbul'): 'Vadistanbul',
    ('TF2', 'Piyerloti'): 'Piyer Loti',
    ('M3', 'Yeni Mahalle'): 'Yenimahalle',
}

def station_list(ref):
    l = lines_src[ref]
    st = [dict(n=RENAME.get((ref, s['name']), s['name']), la=s['lat'], lo=s['lng']) for s in l['stations']]
    return st

# M12 (opens 19 Dec 2026): IBB station polygons' centroids, names as in IBB's opening announcement.
M12 = [
    ('60. Yıl Parkı', 40.96955, 29.05647, True),
    ('Tütüncü Mehmet Efendi', 40.97818, 29.06623, True),
    ('Sahrayıcedit', 40.97991, 29.07698, True),
    ('Yenisahra', 40.98489, 29.09198, True),
    ('Ataşehir', 40.99073, 29.10409, True),
    ('Finans Merkezi', 40.99924, 29.11072, True),
    ('Site', 41.00846, 29.11268, True),
    ('Atakent', 41.01613, 29.10146, False),        # opens H1 2027
    ('Çarşı', 41.02708, 29.09695, True),
    ('SBÜ Hastanesi', 41.03050, 29.10168, False),  # opens H1 2027
    ('Kazım Karabekir', 41.04274, 29.09878, True),
]
# F2 Tünel: not in the OSM extract; approximate positions of the two stations.
F2 = [('Karaköy', 41.02408, 28.97370, True), ('Tünel', 41.02845, 28.97440, True)]

# Ferries: (id, route ref in ferry-lines.json, ride minutes, headway). Ride times and daily trips: Sehir Hatlari timetable
# as listed on feribotseferleri.com.tr/sirketler/sehir-hatlari (read 15 Dec 2026); headway = service hours / trips. Dentur: estimate.
FERRIES = [
    ('V-KK', 'Kadıköy–Karaköy', 20, 20),     # Sehir Hatlari: 20 min, 56 trips/day
    ('V-KE', 'Kadıköy–Eminönü', 20, 10),     # 20 min, 86 trips 06:45-20:30
    ('V-UE', 'Üsküdar–Eminönü', 15, 10),     # 15 min, 92 trips 06:40-22:30
    ('V-UK', 'Üsküdar–Kabataş', 12, 10),     # Dentur, ESTIMATE
    ('V-KKb', 'Kadıköy–Kabataş', 20, 11),    # 20 min, 92 trips 06:45-23:30
]

def build_lines():
    out = []
    for lid, label, kind, color, total, hw in LINES:
        if lid == 'M12':
            raw = [dict(n=n, la=a, lo=b, open=o) for n, a, b, o in M12]
            paths = [[(a, b) for _, a, b, _ in M12]]
        elif lid == 'F2':
            raw = [dict(n=n, la=a, lo=b, open=o) for n, a, b, o in F2]
            paths = [[(a, b) for _, a, b, _ in F2]]
        else:
            raw = [dict(s, open=True) for s in station_list(lid)]
            paths = [[tuple(p) for p in path] for path in lines_src[lid]['paths']]
        if lid == 'M1B':
            # The OSM extract stops at Bağcılar Meydan; the line's terminus Kirazlı (M3 interchange) is the path's end.
            k = [s for s in station_list('M3') if s['n'] == 'Kirazlı'][0]
            raw.insert(0, dict(n='Kirazlı', la=k['la'], lo=k['lo'], open=True))
        out.append(dict(id=lid, label=label, kind=kind, color=color, total=total, hw=hw, raw=raw, paths=paths,
                        opens='2026-12-19' if lid == 'M12' else None))
    for fid, ref, ride, hw in FERRIES:
        f = ferry_src[ref]
        raw = [dict(n=s['name'], la=s['lat'], lo=s['lng'], open=True) for s in f['stations']]
        out.append(dict(id=fid, label='Vapur', kind='ferry', color='#3FA9DB', total=ride, hw=hw, raw=raw,
                        paths=[[tuple(p) for p in path] for path in f['paths']], opens=None, title=ref.replace('–', ' – ')))
    return out

def segment_geom(paths, a, b, loop=False):
    """Polyline between station coords a and b along the nearest path piece.
    loop: the path is a closed ring drawn in travel direction; a segment may wrap past its start."""
    best = None
    for path in paths:
        ia = min(range(len(path)), key=lambda i: dist(a, path[i]))
        ib = min(range(len(path)), key=lambda i: dist(b, path[i]))
        err = dist(a, path[ia]) + dist(b, path[ib])
        if best is None or err < best[0]:
            best = (err, path, ia, ib)
    err, path, ia, ib = best
    if err > 600 or ia == ib:
        pts = [a, b]
    else:
        if loop and ib < ia:
            sl = list(path[ia:]) + list(path[1:ib + 1])
        else:
            sl = path[ia:ib + 1] if ia < ib else path[ib:ia + 1][::-1]
        pts = [a] + list(sl[1:-1]) + [b]
    xy = [proj(*p) for p in pts]
    xy = rdp(xy, 1.5)  # 15 m
    return xy

lines = build_lines()

nodes = []      # one node per (line, open station)
L_out = []
def add_line(l):
    li = len(L_out)
    raw = l['raw']
    # segment distances (straight line x1.1) between consecutive raw stations
    d = [dist((raw[i]['la'], raw[i]['lo']), (raw[i + 1]['la'], raw[i + 1]['lo'])) for i in range(len(raw) - 1)]
    nopen = sum(1 for s in raw if s['open'])
    dwell = DWELL[l['kind']]
    if l['id'] == 'M11':
        # two published anchors: Halkalı–İstanbul Havalimanı 30 min, Halkalı–Gayrettepe 57 min
        names = [s['n'] for s in raw]
        ih = names.index('İstanbul Havalimanı')
        parts = [(0, ih, 27), (ih, len(raw) - 1, 30)]   # raw order runs Gayrettepe -> Halkalı
        t = [0.0] * len(d)
        for s0, s1, T in parts:
            seg = range(s0, s1)
            dd = sum(d[i] for i in seg)
            k = (T - dwell * len(seg)) / dd
            for i in seg:
                t[i] = dwell + k * d[i]
    elif l['kind'] == 'ferry':
        tot = sum(d)
        t = [l['total'] * x / tot for x in d]
        if len(raw) == 3:   # not used now, kept for multi-stop ferries
            pass
    else:
        stops_between = nopen - 1
        k = (l['total'] - dwell * stops_between) / sum(d)
        t = [k * x for x in d]
        # add dwell at each open intermediate station boundary: attribute to the segment arriving there
        for i in range(len(d)):
            if raw[i + 1]['open']:
                t[i] += dwell
    # collapse closed stations
    stops, seg_t, seg_g = [], [], []
    acc_t, acc_g = 0.0, None
    for i, s in enumerate(raw):
        if i > 0:
            g = segment_geom(l['paths'], (raw[i - 1]['la'], raw[i - 1]['lo']), (s['la'], s['lo']), l.get('loop'))
            acc_g = g if acc_g is None else acc_g + g[1:]
            acc_t += t[i - 1]
        if s['open']:
            nid = len(nodes)
            nodes.append(dict(n=s['n'], la=s['la'], lo=s['lo'], l=li))
            if stops:
                seg_t.append(round(acc_t, 2)); seg_g.append(acc_g)
            stops.append(nid)
            acc_t, acc_g = 0.0, None
    out = dict(id=l['id'], label=l['label'], kind=l['kind'], color=l['color'], hw=l['hw'],
               stops=stops, t=seg_t, g=seg_g, opens=l['opens'], title=l.get('title'), total=l['total'])
    if l.get('total_rev'):   # direction-dependent running time: reverse segment times, scaled
        out['tr'] = [round(x * l['total_rev'] / l['total'], 2) for x in seg_t]
    for k in ('added', 'oneway', 'closed'):
        if l.get(k):
            out[k] = l[k]
    L_out.append(out)
    if l.get('loop'):   # the raw list repeats the first station at the end: point the last stop back at it
        dup = out['stops'].pop()
        assert dup == len(nodes) - 1
        nodes.pop()
        out['stops'].append(out['stops'][0])

for l in lines:
    add_line(l)

# M2 Seyrantepe branch: Sanayi Mahallesi -> Seyrantepe shuttle. Modelled as an extra edge on M2 with the shuttle's wait
# folded in (ride ~2 min + 4.5 min half headway): a cross-platform change, so no walk.
m2 = next(i for i, l in enumerate(L_out) if l['id'] == 'M2')
san = next(n for n in L_out[m2]['stops'] if nodes[n]['n'] == 'Sanayi Mahallesi')
sey = lines_src['M2S']['stations'][0]
sid = len(nodes)
nodes.append(dict(n='Seyrantepe', la=sey['lat'], lo=sey['lng'], l=m2))
L_out[m2]['branch'] = [[san, sid, 6.5, segment_geom([[tuple(p) for p in pa] for pa in lines_src['M2S']['paths']],
                                                       (nodes[san]['la'], nodes[san]['lo']), (sey['lat'], sey['lng']))]]

for lid, label, kind, color, total, total_rev, hw, added, extra in LATE_LINES:
    raw = [dict(s, open=True) for s in station_list(lid)]
    if extra.get('loop'):
        raw.append(dict(raw[0]))
    paths = [[tuple(p) for p in path] for path in lines_src[lid]['paths']]
    add_line(dict(id=lid, label=label, kind=kind, color=color, total=total, total_rev=total_rev, hw=hw, raw=raw,
                  paths=paths, opens=None, added=added, **extra))

LATE_IDX = {i for i, l in enumerate(L_out) if l.get('added')}

# ---------------------------------------------------------------- transfers
DEEP_MARMARAY = {'Kazlıçeşme', 'Yenikapı', 'Sirkeci', 'Üsküdar', 'Ayrılık Çeşmesi'}
def access(nid):
    n = nodes[nid]; l = L_out[n['l']]
    k = l['kind']
    if l['id'] == 'M11': return 3.0
    if k == 'metro': return 1.5
    if k == 'marmaray': return 3.0 if n['n'] in DEEP_MARMARAY else 0.7
    if k == 'metrobus': return 1.5   # stations sit in the motorway median, reached by footbridge
    if k == 'ferry': return 1.0
    if k == 'tram': return 0.3
    if k == 'cable': return 1.0
    return 0.5

# Hub overrides (minutes, platform to platform, ESTIMATES): (station name on A, line A, station name on B, line B) -> min
HUB = {
    ('Yenikapı', 'M1A', 'Yenikapı', 'M2'): 4, ('Yenikapı', 'M1B', 'Yenikapı', 'M2'): 4,
    ('Yenikapı', 'M1A', 'Yenikapı', 'Marmaray'): 6, ('Yenikapı', 'M1B', 'Yenikapı', 'Marmaray'): 6,
    ('Yenikapı', 'M2', 'Yenikapı', 'Marmaray'): 6,
    ('Ayrılık Çeşmesi', 'M4', 'Ayrılık Çeşmesi', 'Marmaray'): 4,
    ('Üsküdar', 'M5', 'Üsküdar', 'Marmaray'): 5,
    ('Sirkeci', 'Marmaray', 'Sirkeci', 'T1'): 5,
    ('Gayrettepe', 'M2', 'Gayrettepe', 'M11'): 6,
    ('Kabataş', 'T1', 'Kabataş', 'F1'): 2,
    ('Taksim', 'M2', 'Taksim', 'F1'): 2,
    ('Levent', 'M2', 'Levent', 'M6'): 3,
    ('Boğaziçi Üniversitesi/Hisarüstü', 'M6', 'Rumeli Hisarüstü', 'F4'): 3,
    ('Şişhane', 'M2', 'Tünel', 'F2'): 4,
    ('Kağıthane', 'M7', 'Kağıthane', 'M11'): 7,
    ('Şişli-Mecidiyeköy', 'M2', 'Mecidiyeköy', 'M7'): 6,
    ('Kozyatağı', 'M4', 'Kozyatağı', 'M8'): 5,
    ('Bostancı', 'M8', 'Bostancı', 'Marmaray'): 6,
    ('Ataköy', 'M9', 'Ataköy', 'Marmaray'): 4,
    ('Tütüncü Mehmet Efendi', 'M12', 'Göztepe', 'Marmaray'): 6,
    ('Kadıköy', 'M4', 'Kadıköy', 'V-KK'): 5, ('Kadıköy', 'M4', 'Kadıköy', 'V-KE'): 5, ('Kadıköy', 'M4', 'Kadıköy', 'V-KKb'): 5,
    ('Üsküdar', 'M5', 'Üsküdar', 'V-UE'): 5, ('Üsküdar', 'M5', 'Üsküdar', 'V-UK'): 5,
    ('Üsküdar', 'Marmaray', 'Üsküdar', 'V-UE'): 6, ('Üsküdar', 'Marmaray', 'Üsküdar', 'V-UK'): 6,
    ('Sirkeci', 'Marmaray', 'Eminönü', 'V-KE'): 10, ('Sirkeci', 'Marmaray', 'Eminönü', 'V-UE'): 10,
    # T6 platforms are at street level next to the deep Marmaray / metro platforms
    ('Sirkeci', 'T6', 'Sirkeci', 'Marmaray'): 7, ('Sirkeci', 'T6', 'Sirkeci', 'T1'): 3,
    ('Yenikapı', 'T6', 'Yenikapı', 'Marmaray'): 6,
    ('Yenikapı', 'T6', 'Yenikapı', 'M1A'): 7, ('Yenikapı', 'T6', 'Yenikapı', 'M1B'): 7, ('Yenikapı', 'T6', 'Yenikapı', 'M2'): 7,
    ('Kazlıçeşme', 'T6', 'Kazlıçeşme', 'Marmaray'): 4,
}
HUBK = {}
for (na, la, nb, lb), v in HUB.items():
    HUBK[(na, la, nb, lb)] = v; HUBK[(nb, lb, na, la)] = v

EXTRA_PAIRS = [  # longer walks that people do make (all ESTIMATES by distance)
    ('Marmaray', 'Sirkeci', 'V-KE', 'Eminönü'), ('Marmaray', 'Sirkeci', 'V-UE', 'Eminönü'),
    ('T5', 'Ayvansaray', 'Metrobüs', 'Ayvansaray Eyüpsultan'),
    ('M9', 'Yenibosna', 'Metrobüs', 'Yenibosna'),
    ('Marmaray', 'Sirkeci', 'T1', 'Eminönü'),
    ('TF1', 'Taşkışla', 'M2', 'Taksim'), ('TF1', 'Taşkışla', 'F1', 'Taksim'),   # ~1 km walk to Taksim Square
]
lid_of = {i: l['id'] for i, l in enumerate(L_out)}

def transfer_min(a, b, d):
    na, nb = nodes[a], nodes[b]
    la, lb = lid_of[na['l']], lid_of[nb['l']]
    key = (na['n'], la, nb['n'], lb)
    if key in HUBK: return HUBK[key]
    if {la, lb} == {'M1A', 'M1B'} and d < 60: return 0.5        # same platform, trunk section
    walk = max(1.0, d * 1.35 / 75)                                # 75 m/min street pace, 1.35 detour
    return round(walk + access(a) + access(b), 1)

TR_M = 450
transfers = []
pairs_near = []
for i in range(len(nodes)):
    for j in range(i + 1, len(nodes)):
        if nodes[i]['l'] == nodes[j]['l']: continue
        ki, kj = L_out[nodes[i]['l']]['kind'], L_out[nodes[j]['l']]['kind']
        if ki == 'ferry' and kj == 'ferry':
            d = dist((nodes[i]['la'], nodes[i]['lo']), (nodes[j]['la'], nodes[j]['lo']))
            if d < 60: transfers.append([i, j, 2.0]); pairs_near.append((d, i, j))  # same pier, other route
            continue
        d = dist((nodes[i]['la'], nodes[i]['lo']), (nodes[j]['la'], nodes[j]['lo']))
        extra = any((lid_of[nodes[i]['l']], nodes[i]['n'], lid_of[nodes[j]['l']], nodes[j]['n']) in (e, (e[2], e[3], e[0], e[1])) for e in EXTRA_PAIRS)
        if d <= TR_M or extra or (nodes[i]['n'], lid_of[nodes[i]['l']], nodes[j]['n'], lid_of[nodes[j]['l']]) in HUBK:
            transfers.append([i, j, transfer_min(i, j, d)])
            pairs_near.append((d, i, j))

# ---------------------------------------------------------------- complexes (places a puzzle can start or end)
parent = list(range(len(nodes)))
members = {i: {i} for i in range(len(nodes))}
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
# Two passes so that late lines never change an existing station complex: first the original stations exactly as before,
# then the late lines' stations, which may join one existing complex but never bridge two of them.
late_node = lambda k: nodes[k]['l'] in LATE_IDX
for late_pass in (False, True):
    for d, i, j in sorted(pairs_near):
        if d > 320: break
        if (late_node(i) or late_node(j)) != late_pass: continue
        ri, rj = find(i), find(j)
        if ri == rj: continue
        old_i = any(not late_node(k) for k in members[ri]); old_j = any(not late_node(k) for k in members[rj])
        if late_pass and old_i and old_j: continue
        li = {nodes[k]['l'] for k in members[ri]}; lj = {nodes[k]['l'] for k in members[rj]}
        if li & lj: continue
        if late_pass and not old_i and old_j: ri, rj = rj, ri          # keep the existing complex's root
        parent[rj] = ri; members[ri] |= members.pop(rj)
PRI = {'marmaray': 0, 'metro': 1, 'tram': 2, 'metrobus': 3, 'funicular': 4, 'cable': 4, 'ferry': 5}
complexes = []
node_cx = [None] * len(nodes)
for r, ms in members.items():
    ms = sorted(ms)
    base = [k for k in ms if nodes[k]['l'] not in LATE_IDX] or ms   # late lines do not rename or move existing stations
    names = {}
    for k in base:
        names.setdefault(nodes[k]['n'], []).append(k)
    def score(nm):
        ks = names[nm]
        return (-len(ks), min(PRI[L_out[nodes[k]['l']]['kind']] for k in ks), len(nm))
    order = sorted(names, key=score)
    order += sorted({nodes[k]['n'] for k in ms} - set(order))
    main = order[0]
    la = sum(nodes[k]['la'] for k in base) / len(base); lo = sum(nodes[k]['lo'] for k in base) / len(base)
    x, y = proj(la, lo)
    cid = len(complexes)
    complexes.append(dict(n=main, alt=order[1:], s=ms, x=x, y=y))
    for k in ms: node_cx[k] = cid

# side of the Bosphorus: Asian if east of the strait. Approximate the strait by lon threshold per latitude.
BOSPHORUS = [(41.00, 28.995), (41.02, 29.005), (41.04, 29.010), (41.06, 29.035), (41.085, 29.060),
             (41.12, 29.070), (41.15, 29.075), (41.18, 29.085), (41.23, 29.125)]
def side(la, lo):
    if la < 41.0: return 'A' if lo > 29.0 else 'E'
    for (a1, o1), (a2, o2) in zip(BOSPHORUS, BOSPHORUS[1:]):
        if a1 <= la <= a2:
            return 'A' if lo > o1 + (la - a1) / (a2 - a1) * (o2 - o1) else 'E'
    return 'A' if lo > 29.125 else 'E'
for c in complexes:
    ms = [k for k in c['s'] if nodes[k]['l'] not in LATE_IDX] or c['s']
    la = sum(nodes[k]['la'] for k in ms) / len(ms); lo = sum(nodes[k]['lo'] for k in ms) / len(ms)
    c['side'] = side(la, lo)

# ---------------------------------------------------------------- land (Natural Earth 10m), clipped and projected
t = json.load(open(f'{EXT}/npm/package/land-10m.json'))
tr = t['transform']; sc = tr['scale']; tl = tr['translate']
arcs = []
for a in t['arcs']:
    x = y = 0; pts = []
    for dx, dy in a:
        x += dx; y += dy; pts.append((y * sc[1] + tl[1], x * sc[0] + tl[0]))
    arcs.append(pts)
def ring(idx):
    pts = []
    for ai in idx:
        a = arcs[ai] if ai >= 0 else arcs[~ai][::-1]
        pts.extend(a if not pts else a[1:])
    return pts
BOX = (40.70, 28.40, 41.40, 29.70)
land = []
for g in t['objects']['land']['geometries']:
    polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]
    for poly in polys:
        outer = ring(poly[0])
        if not any(BOX[0] <= p[0] <= BOX[2] and BOX[1] <= p[1] <= BOX[3] for p in outer): continue
        for r in poly:
            pts = ring(r)
            # clip by keeping points inside an expanded box (cheap clip, fine for a fill under a viewport)
            cl = [(min(max(p[0], BOX[0]), BOX[2]), min(max(p[1], BOX[1]), BOX[3])) for p in pts]
            xy = rdp([proj(*p) for p in cl], 4)
            if len(xy) > 3: land.append(xy)


# ---------------------------------------------------------------- refine land with the OSM water mask (central Istanbul)
import base64, gzip
import numpy as np, cv2
from PIL import Image, ImageDraw
CELL = 3   # decametres per raster cell (30 m)
X0, X1, Y0, Y1 = -3400, 4400, -2900, 3500
GW, GH = (X1 - X0) // CELL, (Y1 - Y0) // CELL
img = Image.new('L', (GW, GH), 0)
dr = ImageDraw.Draw(img)
for r in land:
    dr.polygon([((x - X0) / CELL, (y - Y0) / CELL) for x, y in r], fill=1)
grid = np.array(img, dtype=np.uint8)
wm = json.load(open(f'{EXT}/hero/transit_data/water-mask.json'))['regions']['istanbul']
packed = np.frombuffer(gzip.decompress(base64.b64decode(wm['bits'])), dtype=np.uint8)
bits = np.unpackbits(packed, bitorder='little')[: wm['width'] * wm['height']].reshape(wm['height'], wm['width'])
gx = (np.arange(GW) + 0.5) * CELL + X0
gy = (np.arange(GH) + 0.5) * CELL + Y0
lon = gx / KX + LON0
lat = LAT0 - gy / KY
nz = 2 ** wm['z']
px = ((lon + 180) / 360 * nz - wm['x0']) * wm['px']
latr = np.radians(lat)
py = ((1 - np.log(np.tan(latr) + 1 / np.cos(latr)) / math.pi) / 2 * nz - wm['y0']) * wm['px']
ix = np.floor(px).astype(int); iy = np.floor(py).astype(int)
vx = (ix >= 0) & (ix < wm['width']); vy = (iy >= 0) & (iy < wm['height'])
sub = bits[np.ix_(np.clip(iy, 0, wm['height'] - 1), np.clip(ix, 0, wm['width'] - 1))]
inside = np.outer(vy, vx)
grid = np.where(inside, 1 - sub, grid).astype(np.uint8)
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
grid = cv2.morphologyEx(grid, cv2.MORPH_CLOSE, k)
grid = cv2.morphologyEx(grid, cv2.MORPH_OPEN, k)
cs, hier = cv2.findContours(grid, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
hier = hier[0] if hier is not None else []
def ring_of(c):
    a = cv2.approxPolyDP(c, 1.2, True)[:, 0, :]
    return [[int(x * CELL + X0), int(y * CELL + Y0)] for x, y in a] if len(a) >= 3 else None
land = []   # polygons: [outer ring, hole ring, ...] in decametres (land = 1; holes = lakes)
for i, c in enumerate(cs):
    if hier[i][3] != -1 or abs(cv2.contourArea(c)) < 60: continue
    outer = ring_of(c)
    if not outer: continue
    poly = [outer]
    j = hier[i][2]
    while j != -1:
        if abs(cv2.contourArea(cs[j])) >= 30:
            h = ring_of(cs[j])
            if h: poly.append(h)
        j = hier[j][0]
    land.append(poly)
print('land polygons', len(land), 'rings', sum(len(p) for p in land))

net = dict(
    v=1, built='2026-12-15', proj=dict(lat0=LAT0, lon0=LON0, kx=KX, ky=KY),
    nodes=[[n['n'], *proj(n['la'], n['lo']), n['l'], node_cx[i]] for i, n in enumerate(nodes)],
    lines=L_out, transfers=transfers, complexes=complexes, land=land,
)
json.dump(net, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('nodes', len(nodes), 'lines', len(L_out), 'transfers', len(transfers), 'complexes', len(complexes), 'land rings', len(land))
