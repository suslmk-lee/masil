"""역 사이 소요 시간과 환승 시간을 공공자료에서 읽어 subway.json(지하철 연결망)을 만든다. 실행: python3 subway.py 자료폴더
서울교통공사 1~8호선은 실제 소요 시간, 나머지 구간은 역간거리를 같은 자료에서 구한 속도로 바꾼 시간이다."""
import csv, glob, heapq, io, json, math, re, sys
from collections import defaultdict
from match import dist

STOP = 30
TWICE = {('경의중앙', '신촌'), ('경의중앙', '양평')}  # 다른 노선에 이름이 같은 다른 역이 있다
SAME = {'이수': '총신대입구', '불암산': '당고개', '뚝섬유원지': '자양'}
BRANCH = {('2호', '용답역'): '성수역', ('2호', '도림천역'): '신도림역', ('5호', '둔촌동역'): '강동역'}  # 지선의 첫 역이 갈라져 나오는 역
# 역간거리 자료에 아직 없는 연장 구간. 시간은 좌표 사이 거리로 어림한다
ADDED = {'7호': '온수 까치울 부천종합운동장 춘의 신중동 부천시청 상동 삼산체육관 굴포천 부평구청 산곡', '8호': '암사역사공원 장자호수공원 구리 동구릉 다산 별내'}

def name(s, line=''):
    s = re.sub(r'\(.*?\)', '', s).strip()
    if (line, s) in TWICE: return None
    s = SAME.get(s, s)
    return s if s.endswith('역') else s + '역'

def line_of(s):
    s = re.sub(r'\(.*?\)', '', s).replace('선', '').strip()
    return {'경원': '1호', '국철': '1호', '수도권': '1호', '분당': '수인분당', '수인': '수인분당', '인천국제공항': '공항', '공항철도': '공항'}.get(s, s)

def sec(s): m, x = s.split(':'); return int(m) * 60 + int(x)

def read(folder):
    for f in sorted(glob.glob(folder + '/*.csv')):
        b = open(f, 'rb').read()
        try: s = b.decode('utf-8-sig')
        except UnicodeDecodeError: s = b.decode('cp949')
        yield list(csv.DictReader(io.StringIO(s)))

def reach(net, start):
    """한 역에서 다른 역까지 걸리는 분. web/app.js 의 subway() 와 같은 셈이다."""
    if 'next' not in net:
        nxt, on = defaultdict(list), defaultdict(set)
        for l, x, y, t in net['edges']:
            nxt[x, l].append(((y, l), t)); nxt[y, l].append(((x, l), t)); on[x].add(l); on[y].add(l)
        ch = {(x, p, q): t for x, p, q, t in net['change']}
        for x, ls in on.items():
            for p in ls:
                for q in ls:
                    if p != q: nxt[x, p].append(((x, q), ch.get((x, min(p, q), max(p, q)), 180) + 180))
        net.update(next=nxt, on=on)
    if start not in net['names']: return {}
    s = net['names'].index(start); best, todo, out = {}, [(0, (s, l)) for l in net['on'][s]], {}
    while todo:
        t, u = heapq.heappop(todo)
        if u in best: continue
        best[u] = t
        for v, d in net['next'][u]:
            if v not in best: heapq.heappush(todo, (t + d, v))
    for (x, _), t in best.items(): n = net['names'][x]; out[n] = min(out.get(n, 1e9), math.ceil(t / 60 + 4))
    return out

def main(folder):
    at = {r['역']: (float(r['경도']), float(r['위도'])) for r in csv.DictReader(open('stations.csv', encoding='utf8'))}
    timed, far, change = {}, {}, defaultdict(list)
    for rows in read(folder):
        k = list(rows[0])
        if '환승소요시간' in k:
            for r in rows: change[name(r['환승역명'])].append((line_of(r['호선'] + '호'), line_of(r['환승노선']), sec(r['환승소요시간'])))
        elif '소요시간' in k:
            old = None
            for r in rows:
                line, n, t = r['호선'] + '호', name(r['역명']), sec(r['소요시간'])
                if t and old and old[0] == line: timed[line, BRANCH.get((line, n), old[1]), n] = (t, float(r['역간거리(km)']))
                old = (line, n)
        else:
            km = next(x for x in k if x.startswith('역간거리')); old = None
            for r in rows:
                key, line = r['선명'], line_of(r['선명']); n = name(r['역명'], line)
                if old and old[0] == key and old[2] and n and old[1]: far[line, old[1], n] = old[2]
                try: old = (key, n, float(r[km]))
                except ValueError: old = (key, n, 0)
    # 실제 시간이 있는 구간으로 "거리 → 시간"을 맞춘다: 초 = a + b x km
    P = [(d, t) for t, d in timed.values() if d]; mx, my = sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)
    b = sum((x - mx) * (y - my) for x, y in P) / sum((x - mx) ** 2 for x, _ in P); a = my - b * mx
    have = {(l, *sorted((x, y))) for l, x, y in timed}; edges = [(l, x, y, t) for (l, x, y), (t, _) in timed.items()]; odd = []
    for (l, x, y), d in far.items():
        if (l, *sorted((x, y))) in have: continue
        if x in at and y in at and not dist(at[x], at[y]) * .8 <= d * 1000 + 300 <= dist(at[x], at[y]) * 2.5 + 900:
            odd.append((l, x, y, d, round(dist(at[x], at[y])))); d = dist(at[x], at[y]) * 1.15 / 1000
        have.add((l, *sorted((x, y)))); edges.append((l, x, y, a + b * d))
    for l, s in ADDED.items():
        s = [name(x) for x in s.split()]; edges += [(l, x, y, a + b * dist(at[x], at[y]) * 1.15 / 1000) for x, y in zip(s, s[1:]) if x in at and y in at]
    names = sorted({n for _, x, y, _ in edges for n in (x, y)}); lines = sorted({e[0] for e in edges}); N, L = names.index, lines.index
    ch = sorted({(N(s), *sorted((L(p), L(q)))): t for s, v in change.items() if s in names for p, q, t in v if p in lines and q in lines and p != q}.items())
    # 자료의 시간은 달리는 시간만이라 역마다 서 있는 30초를 더한다
    json.dump(dict(lines=lines, names=names, edges=[[L(l), N(x), N(y), round(t) + STOP] for l, x, y, t in edges], change=[[*k, t] for k, t in ch]), open('subway.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print(f'노선 {len(lines)} 역 {len(names)} 구간 {len(edges)}(실제 시간 {len(timed)}) 환승 {len(ch)} | 초 = {a:.0f} + {b:.0f} x km'); print('거리 이상', odd)
    print('좌표만 있고 연결 없는 역', sorted(set(at) - set(names))); print('연결만 있고 좌표 없는 역', sorted(set(names) - set(at))); print(lines)

if __name__ == '__main__': main(sys.argv[1])
