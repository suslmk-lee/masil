"""AI 추천 가게 이름을 상가정보와 맞춰 좌표를 찾고 매칭률을 잰다. 실행: python3 match.py [구 slug ...]"""
import csv, json, math, re, sys
from collections import defaultdict
GU = {r['slug'][6:]: r['name_ko'] for r in json.load(open('data/regions.json', encoding='utf8'))['regions'] if r['slug'].startswith('seoul-')}
ROAD = re.compile(r'([가-힣A-Za-z0-9·]+(?:로|길)(?:\s?\d+[가-힣]*길)?)\s?(\d+(?:-\d+)?)(?!\d|[가-힣]*길|번길|분|시|명|층|호선|만|천|원|%|m)')

def norm(s):
    return re.sub(r'[^0-9a-z가-힣]', '', re.sub(r'\(.*?\)', '', s).lower())

def variants(name):
    """원래 이름, 괄호 안 이름, 끝의 지점명을 뗀 이름."""
    out = {norm(name)} | {norm(x) for x in re.findall(r'\((.*?)\)', name)}
    parts = re.sub(r'\(.*?\)', '', name).split()
    if len(parts) > 1 and re.search(r'(점|본점)$', parts[-1]): out.add(norm(' '.join(parts[:-1])))
    return {v for v in out if len(v) >= 2}

def dist(a, b):
    k = math.pi / 180
    x = (a[0] - b[0]) * k * math.cos((a[1] + b[1]) / 2 * k); y = (a[1] - b[1]) * k
    return 6371000 * math.hypot(x, y)

def near_addr(text, name, others=()):
    """답변에서 가게 이름이 나온 줄과 다음 3줄 안의 첫 도로명주소. 다른 가게 이름이 나오면 멈춘다."""
    stops = [norm(o) for o in others if norm(o) and norm(o) not in norm(name) and norm(name) not in norm(o)]
    lines = text.split('\n'); key = norm(name)
    for i, l in enumerate(lines):
        if key and key in norm(l):
            for j, m in enumerate(lines[i:i + 4]):
                if j and any(o in norm(m) for o in stops): break
                part = m[norm_pos(m, name):] if j == 0 else m
                if j == 0 and (cut := [p for o in others if norm(o) in stops and (p := part.find(o)) > 0]): part = part[:min(cut)]
                if h := ROAD.search(part): return h[1].replace(' ', '') + ' ' + h[2]
    return None

def norm_pos(line, name):
    p = line.find(name); return p if p >= 0 else 0

def load(gu):
    names, addrs = defaultdict(list), {}
    for r in csv.DictReader(open('data/seoul-food.csv', encoding='utf8')):
        if r['시군구명'] != gu: continue
        r['xy'] = (float(r['경도']), float(r['위도']))
        full = norm(r['상호명'] + r['지점명'])
        for k in {norm(r['상호명']), full}: names[k].append(r)
        t = r['도로명주소'].split()
        if len(t) >= 4: addrs[''.join(t[2:-1]) + ' ' + t[-1]] = r
    return names, addrs

def branch_ok(name, r):
    """양쪽에 지점명이 있는데 서로 다르면 다른 가게로 본다."""
    last = re.sub(r'\(.*?\)', '', name).split()[-1]
    if not (last.endswith('점') and len(name.split()) > 1 and r['지점명']): return True
    a, b = norm(last).removesuffix('점'), norm(r['지점명']).removesuffix('점')
    return a in b or b in a

def match(name, names):
    for v in sorted(variants(name), key=len, reverse=True):
        if v in names:
            c = [r for r in names[v] if branch_ok(name, r)]
            if not c: return 'branch', names[v]
            return ('exact1' if len({r['도로명주소'] for r in c}) == 1 else 'exactN'), c
    c = []
    for v in variants(name):
        if len(v) >= 3: c += [r for k, rs in names.items() if len(k) >= 3 and (v in k or k in v) for r in rs]
    u = {r['도로명주소'] for r in c}
    return ('part1' if len(u) == 1 else 'partN' if u else 'none'), c

def shops(cat, gu):
    d = json.load(open(f'data/r-{cat}-{gu}.json', encoding='utf8')); out = {}
    for r in d['responses']:
        for e in r['entities']:
            if e['role'] != 'answer': continue
            s = out.setdefault(e['id'], {'id': e['id'], 'name': e['name'], 'slug': e['slug'], 'ais': set(), 'addr': None, 'texts': []})
            s['ais'].add(r['model_id']); s['texts'].append((r['model_id'], r['response_text'] or '')); s['addr'] = s['addr'] or near_addr(r['response_text'] or '', e['name'], [x['name'] for x in r['entities']])
    return list(out.values())

def located(r):
    """좌표를 믿을 수 있으면 돌려준다. 이름과 주소가 150m 넘게 어긋나면 버린다."""
    if r['gap'] is not None and r['gap'] > 150 and r['kind'] == 'exact1': return None
    # 이름이 한 곳에만 있으면 그 자리를 쓴다. 답변의 주소는 표의 옆 가게 것일 수 있다
    return r['xy'] if r['kind'] == 'exact1' else r['axy']

def all_rows(gus=None):
    rows = []
    for gu in gus or GU:
        names, addrs = load(GU[gu])
        for cat in ('cafes', 'dining'):
            for s in shops(cat, gu):
                kind, c = match(s['name'], names); ar = addrs.get(s['addr'] or ''); a = ar and ar['xy']
                xy = c[0]['xy'] if kind in ('exact1', 'part1') else None
                gap = min((dist(a, r['xy']) for r in c), default=None) if a else None
                rows.append(dict(s, gu=gu, cat=cat, kind=kind, axy=a, xy=xy, gap=gap, row=(min(c, key=lambda r: dist(a, r['xy'])) if a else c[0]) if kind in ('exact1', 'exactN') else None, arow=ar))
    return rows

if __name__ == '__main__':
    assert variants('테일러커피 연남점') == {'테일러커피연남점', '테일러커피'}
    assert not branch_ok('경성커피 도화점', {'지점명': '소담점'}) and branch_ok('경성커피 도화점', {'지점명': ''})
    assert near_addr('- **잼잼**: 서울 마포구 성미산로29길 24 지하1', '잼잼') == '성미산로29길 24'
    assert near_addr('- 가나우동: 우동집\n- 다라국밥: 도봉로 1', '가나우동', ['다라국밥']) is None
    rows = all_rows(sys.argv[1:])
    print('구 업종 가게 | 정확1 정확N 지점다름 부분1 부분N 없음 | 주소있음 주소좌표 | 이름·주소 합쳐 좌표')
    for g in GU:
        for c in ('cafes', 'dining'):
            R = [r for r in rows if (r['gu'], r['cat']) == (g, c)]
            if not R: continue
            k = [sum(r['kind'] == x for r in R) for x in ('exact1', 'exactN', 'branch', 'part1', 'partN', 'none')]
            ok = sum(bool(located(r)) for r in R)
            print(g, c, len(R), '|', *k, '|', sum(bool(r['addr']) for r in R), sum(bool(r['axy']) for r in R), '|', ok, f'{ok/len(R):.0%}')
    print('검증: 이름과 주소가 둘 다 있을 때 거리 150m 이내')
    for k in ('exact1', 'exactN', 'part1', 'partN'):
        G = [r['gap'] for r in rows if r['kind'] == k and r['gap'] is not None]
        print(k, f'{sum(x <= 150 for x in G)}/{len(G)}')
