"""Baut videos.json aus der Video-Tabelle (CSV) und der Zuordnung observation.org-Nummer -> wissenschaftlicher Name.
Aufruf: python3 tools/build_videos.py posts_rows.csv obs_map.json
Autorennamen werden bewusst NICHT uebernommen (Datenschutz), nur Titel und Quelle."""
import csv, json, re, sys, collections
rows = list(csv.DictReader(open(sys.argv[1], encoding='utf-8')))
M = json.load(open(sys.argv[2]))
GRP = {'voegel':'B','insekten':'I','insekten--hautfluegler':'I','insekten--nachtfalter':'I','insekten--tagfalter':'I','insekten--kaefer':'I',
       'spinnentiere':'S','gefaesspflanzen':'P','pilze':'F','saeugetiere':'M','reptilien':'A','amphibien':'A','schnecken':'W'}
def vid(u):
    m = re.search(r'(?:v=|youtu\.be/|shorts/|embed/)([\w-]{11})', u or '')
    return m.group(1) if m else None
def start(u):
    m = re.search(r'[?&]t=(\d+)', u or '')
    return int(m.group(1)) if m else 0
def flags(r):
    t = r['tags'] or ''
    f = ''
    if 'kindgerecht' in t: f += 'k'
    if 'doku' in t: f += 'd'
    if 'sound' in t or re.search(r'gesang|ruf|stimme', r['content'] or '', re.I): f += 's'
    if 'lebendaufnahme' in t: f += 'l'
    if 'anspruchsvoll' in t: f += 'a'
    return f
def kind(u):
    return '3d' if 'sketchfab' in u else 'cam' if 'webcam' in u.lower() or 'storch' in u.lower() else 'web'
prio = lambda e: (0 if 'k' in e[4] else 1, 0 if 'l' in e[4] else 1, 1 if 'a' in e[4] else 0)
sp, grp, links = collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(list)
miss = collections.Counter()
for r in rows:
    if r.get('approved', 'TRUE') != 'TRUE': continue
    u = r['url'] or r['yt']
    sci = None
    if r['scope'] == 'species':
        m = M.get(r['scope_id'])
        if isinstance(m, list): sci = m[0]
        else: miss[r['scope_id']] += 1; continue
    if r['type'] == 'link':
        if sci: links[sci].append([u, r['content'] or 'Mehr dazu', kind(u)])
        continue
    v = vid(u)
    if not v: continue
    e = [v, start(u), (r['content'] or '').strip()[:90], (r['source'] or '').strip()[:50], flags(r)]
    if sci:
        if v not in [x[0] for x in sp[sci]]: sp[sci].append(e)
    elif r['scope'] == 'group' and r['scope_id'] in GRP:
        grp[GRP[r['scope_id']]].append(e)
for k in sp: sp[k].sort(key=prio)
for k in grp: grp[k].sort(key=prio)
out = {'v': 1, 'sp': sp, 'grp': grp, 'links': links}
json.dump(out, open('videos.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('Arten mit Videos:', len(sp), '| Videos:', sum(len(v) for v in sp.values()), '| Gruppen:', {k: len(v) for k, v in grp.items()}, '| Links:', sum(len(v) for v in links.values()), '| ohne Zuordnung:', len(miss))
