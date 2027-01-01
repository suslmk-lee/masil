"""data/ 의 GenRank 답변과 상가정보로 동네마다 걷기 코스를 하나씩 만들고 site/ 에 정적 페이지를 쓴다."""
import csv, hashlib, json, os, re, shutil
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from html import escape as h
from urllib.parse import quote
import og
from match import GU, all_rows, dist, located, norm

SITE_URL = os.environ.get('SITE_URL', '').rstrip('/')
ROUND = 1.3          # 직선거리를 실제 보행거리로 바꾸는 어림 배수
PACE = 67            # 분당 걷는 거리(m), 시속 4km
MEAL, CAFE = 50, 40  # 머무는 시간(분)
CAFE_KIND = re.compile('카페|빵|아이스크림|떡')
BAR_KIND = re.compile('주점|구내식당')
AI = {'anthropic/claude-haiku-5.5': 'Claude', 'google/gemini-3.5-flash-lite': 'Gemini', 'openai/gpt-6-luna': 'ChatGPT',
      'serpapi/google-ai-overview': '구글 AI 개요', 'serpapi/naver-ai-mode': '네이버 AI탭', 'serpapi/naver-ai-overview': '네이버 AI 브리핑'}

# 가게를 설명하지 않는 문장: 주소, 평점, 영업 정보, 답변 도구의 안내문
SKIP = re.compile(r'주소|주차|별점|평점|★|다이닝코드|순위|영업|운영|휴무|변동|\d{1,2}:\d{2}|AI 답변|정확하지 않은|확인이 필요|서울(특별시)? \S+구 |^다만|라는 소개가|\d곳|(로|길) ?\d+[^.]{0,12}있(습니다|어요)')

def walk(m): return max(1, round(m * ROUND / PACE))

def clean(s):
    s = re.sub(r'\(\s*\[[^\]]*\]\([^)]*\)\s*\)', '', s)
    s = re.sub(r'\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)', r'\1', s)
    s = re.sub(r'\[[\d,\s]+\]|https?://\S+|[*`#>_\\]', '', s)
    return re.sub(r'\s+', ' ', s).strip(' -·:|')

def marker(l): return re.match(r'\s*(?:[-*•]\s|\d+[.)]|#+)?', l)[0].rstrip('0123456789.) ') + ('1' if re.match(r'\s*\d+[.)]', l) else '')

def excerpt(text, name):
    """답변에서 그 가게를 설명한 문장만 옮긴다. 없으면 None."""
    lines = [l for l in text.split('\n') if l.strip()]; key = norm(name)
    for i, l in enumerate(lines):
        if key not in norm(l) or '|' in l: continue
        # 네이버 AI탭은 지도 링크만 있는 줄 바로 아래에 그 가게 설명을 쓴다
        link = 'map.naver.com' in l and norm(clean(l)) == key
        if '.naver.com' in l and not link: continue
        c = re.sub(r'^\d+[.)]\s*', '', clean(l)); found = None
        if c.startswith(name): found = re.sub(r'^\s*(\([^)]*\))?\s*[:：—–-]\s*', '', c[len(name):]) if re.match(r'\s*(\([^)]*\))?\s*[:：—–-]', c[len(name):]) else None
        if c.startswith(name) and not found and len(c) > len(name) + 25: found = c
        if not found or len(found) < 15:
            nxt = lines[i + 1] if i + 1 < len(lines) else ''
            # 이름만 있는 줄일 때만 다음 줄을 읽는다. 같은 모양의 줄이면 목록의 다른 가게다
            if found or not (c.startswith(name) or norm(c).startswith(key) or norm(c).endswith(key)) or len(c) > len(name) + 25 or re.match(r'\s*#', nxt) or '.naver.com' in nxt or '|' in nxt: continue
            if marker(l).strip() and marker(l) == marker(nxt): continue
            found = clean(nxt)
        found = re.sub(r'\s*\([^()]*((로|길) ?\d|평점|주차|휴무)[^()]*\)', '', found)
        found = re.sub(r'^(특징|추천 이유|추천 포인트|설명)\s*:\s*', '', found)
        found = re.sub(r'^' + re.escape(name) + r'[^:—.]{0,15}(:|—)\s*', '', found)
        out = ''
        for s in re.split(r'(?<=[.!?])\s+', found):
            if SKIP.search(s): continue
            if len(out) + len(s) > 110: break
            out = (out + ' ' + s).strip()
        if len(out) >= 18 and re.search(r'[가-힣][.!?]?$', out): return out
    return None

def disputed(r, xy, stations, dongs):
    """답변이 말한 역이나 동이 모두 좌표에서 멀면 이름만 같은 다른 가게로 본다."""
    said = ' '.join(l for _, t in r['texts'] for l in t.split('\n') if norm(r['name']) in norm(l) and len(l) < 400)
    st = [dist(xy, stations[n]) for n in set(re.findall(r'[가-힣0-9]+?역(?![가-힣]*점)', said)) if n in stations]
    dg = [min(dist(xy, p) for p in dongs[n]) for n in set(re.findall(r'[가-힣]+동', said)) if n in dongs]
    return bool(st) and min(st) > 1300 or bool(dg) and min(dg) > 500

def shop(r, stations, dongs):
    xy = located(r)
    if not xy or disputed(r, xy, stations, dongs): return None
    row = r['row'] or r['arow']; kind = r['row'] and r['row']['상권업종소분류명']; mid = (r['row'] or {}).get('상권업종중분류명', '')
    # 상호가 같은 다른 업종의 가게를 걸러 낸다
    if kind and (r['cat'] == 'cafes') != bool(CAFE_KIND.search(kind)): return None
    if BAR_KIND.search(f'{mid} {kind}'): return None
    q = sorted(((len(e), AI.get(m, m), e) for m, t in r['texts'] if (e := excerpt(t, r['name']))), reverse=True)
    dong = re.search(r'구 (\S+?(?:동|가|로))\d* ', row['지번주소'] + ' ')
    return dict(name=r['name'], slug=r['slug'], gu=r['gu'], xy=xy, ais=sorted(AI.get(a, a) for a in r['ais']), addr=' '.join(row['도로명주소'].split()[2:]),
                dong=re.sub(r'\d+가$', '', dong[1]) if dong else None, kind=kind, quote=q[0][1:] if q else None)

def courses(rows, stations):
    """동네(법정동)마다 역 → 식당 → 카페 → 역 코스를 5개까지. 함께 고른 AI 가 많은 쪽, 같으면 덜 걷는 쪽부터."""
    dongs, dots = defaultdict(list), []
    for r in csv.DictReader(open('data/seoul-food.csv', encoding='utf8')):
        p = (float(r['경도']), float(r['위도'])); dots.append(p)
        if m := re.search(r'구 (\S+동)\d* ', r['지번주소']): dongs[m[1]].append(p)
    S = [(dict(r, **s)) for r in rows if (s := shop(r, dict(stations), dongs))]
    food = [s for s in S if s['cat'] == 'dining']; cafe = [s for s in S if s['cat'] == 'cafes']
    near = lambda p: min(stations, key=lambda s: dist(s[1], p))
    cands, linked = [], 0
    for c in cafe:
        if any(20 < dist(c['xy'], f['xy']) <= 400 for f in food): linked += 1
        if not c['dong']: continue
        for f in food:
            d = dist(c['xy'], f['xy'])
            if not 20 < d <= 800 or norm(c['name']) == norm(f['name']) or not (c['quote'] and f['quote']) or re.search('주점|술모임|생맥주|술자리', f['quote'][1]): continue
            a, b = near(f['xy']), near(c['xy']); legs = [dist(a[1], f['xy']), d, dist(c['xy'], b[1])]
            if max(legs) > 1200: continue
            cand = dict(gu=c['gu'], dong=c['dong'], food=f, cafe=c, a=a, b=b, legs=legs, ais=len(f['ais']) + len(c['ais']))
            cands.append(((-cand['ais'], sum(legs)), len(cands), cand))
    # 같은 식당이 여러 동네에 되풀이되지 않게 먼저 나누고, 남은 동네만 겹침을 허용한다
    best, used = {}, set()
    for again in (False, True):
        for _, _, x in sorted(cands):
            k = (x['gu'], x['dong'])
            if k in best or (x['food']['slug'] in used and not again): continue
            best[k] = x; used.add(x['food']['slug'])
    mine = defaultdict(list)
    for _, _, x in sorted(cands): mine[x['gu'], x['dong']].append(x)
    return [variants(v, mine[k]) for k, v in sorted(best.items())], dots, dict(cafes=len(cafe), linked=linked, all=len(rows), placed=len(S))

def variants(first, pool):
    """같은 동네의 다른 코스. 식당이나 카페 중 하나는 앞에 나오지 않은 곳이어야 한다."""
    out, seen = [first], defaultdict(int)
    while len(out) < 5:
        for s in ('food', 'cafe'): seen[out[-1][s]['slug']] += 1
        new = [x for x in pool if not (seen[x['food']['slug']] and seen[x['cafe']['slug']])]
        if not new: break
        out.append(min(new, key=lambda x: seen[x['food']['slug']] + seen[x['cafe']['slug']]))
    return out

def drawing(c, dots):
    """좌표 그대로 줄인 코스 그림. 둘레의 음식점을 모두 점으로 찍으면 골목 모양이 드러난다. (그림, 점 개수)"""
    W, H = 400, 330
    pts = [(c['a'][0], c['a'][1], 's'), (c['food']['name'], c['food']['xy'], '1'), (c['cafe']['name'], c['cafe']['xy'], '2')]
    if c['b'][0] != c['a'][0]: pts.append((c['b'][0], c['b'][1], 's'))
    x0, x1 = min(p[1][0] for p in pts), max(p[1][0] for p in pts); y0, y1 = min(p[1][1] for p in pts), max(p[1][1] for p in pts)
    mx, my = dist((x0, y0), (x1, y0)), dist((x0, y0), (x0, y1)); k = min(260 / max(mx, 1), 190 / max(my, 1), 1.2)
    P = lambda p: (W / 2 + (dist((x0, p[1]), p) - mx / 2) * k, H / 2 - 12 - (dist((p[0], y0), p) - my / 2) * k)
    xy = [P(p[1]) for p in pts]; route = xy + ([xy[0]] if len(pts) == 3 else [])
    line = 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in route); marks, used = '', []
    kx, ky = dist((x0, y0), (x0 + .01, y0)) * 100 * k, dist((x0, y0), (x0, y0 + .01)) * 100 * k; ox, oy = P((x0, y0))
    seen = [(round(ox + (x - x0) * kx), round(oy - (y - y0) * ky)) for x, y in dots if abs(x - x0) < .03 and abs(y - y0) < .03]
    seen = [p for p in seen if 0 <= p[0] <= W and 0 <= p[1] <= H]; shops = ''.join(f'M{x} {y}h0' for x, y in sorted(set(seen)))
    for (n, _, t), (x, y) in sorted(zip(pts, xy), key=lambda p: p[1][1]):
        ty = y + 5
        while any(abs(ty - u) < 19 for u in used): ty += 5
        used.append(ty); left = x > W / 2; tx = x - 17 if left else x + 17; n = n if len(n) < 13 else n[:12] + '…'
        marks += (f'<rect x="{x-9:.1f}" y="{y-9:.1f}" width="18" height="18" class="st"/>' if t == 's' else f'<circle cx="{x:.1f}" cy="{y:.1f}" r="11" class="sp"/><text x="{x:.1f}" y="{y+5:.1f}" class="no">{t}</text>')
        marks += f'<text x="{tx:.1f}" y="{ty:.1f}" text-anchor="{"end" if left else "start"}" class="nm">{h(n)}</text>'
    m = next(m for m in (500, 200, 100, 50) if m * k <= 130 or m == 50)
    return (f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{h(" → ".join(p[0] for p in pts))} 위치 그림"><path d="{shops}" class="dt"/><path d="{line}" class="rt" pathLength="1"/>{marks}'
            f'<path d="M16 {H-14}v5h{m*k:.1f}v-5" class="sc"/><text x="{22+m*k:.1f}" y="{H-8}" class="sl">{m}m</text></svg>'), len(seen)

def gr(kind, s): return f'https://www.genrank.com/ko-kr/' + (f'e/{quote(s["slug"])}' if kind == 'e' else f'c/places-{s["cat"]}/r/seoul-{s["gu"]}')

def stop(no, s, stay, off, week):
    find = 'https://map.kakao.com/link/search/' + quote(f'{GU[s["gu"]]} {s["name"]}'); who, q = s['quote']
    return f'''<li class="stop"><time data-off="{off}"></time><b class="no">{no}</b><div><h3>{h(s['name'])}</h3><p class="ad">{'밥' if no == 1 else '커피'} {stay}분 · {h(s['addr'])}</p>
<blockquote>{h(q)}<cite>{h(who)} 답변에서 발췌</cite></blockquote>
<p><a class="chk" href="{find}">오늘 문 여는지 확인</a></p>
<p class="src">추천한 AI {len(s['ais'])}곳: {h(', '.join(s['ais']))}<br><a href="{gr('e', s)}">GenRank 기록</a> <a href="{gr('c', s)}">{GU[s['gu']]} {'식당' if no == 1 else '카페'} 순위</a> <span>{week} 주 측정</span></p></div></li>'''

def minutes(c):
    w = [walk(x) for x in c['legs']]; return w, sum(w) + MEAL + CAFE

def article(c, week, dots):
    w, total = minutes(c); f, k = c['food'], c['cafe']; o = [w[0], w[0] + MEAL + w[1], w[0] + MEAL + w[1] + CAFE + w[2]]
    pt = lambda n, p: f'{quote(n.replace(",", " ").replace("/", " "))},{p[1]:.6f},{p[0]:.6f}'
    way = 'https://map.kakao.com/link/by/walk/' + '/'.join([pt(*c['a'][:2]), pt(f['name'], f['xy']), pt(k['name'], k['xy']), pt(*c['b'][:2])])
    pic, n = drawing(c, dots)
    return f'''<article data-key="{c['gu']}-{h(c['dong'])}">
<div class="side"><div class="plate"><h2>{h(c['dong'])}</h2><p>{GU[c['gu']]} <span class="trip">걷는 시간 {sum(w)}분</span></p></div>
<figure>{pic}<figcaption>점 하나가 음식점 하나입니다. 이 안의 {n:,}곳 가운데 AI가 추천했고 걸어서 이어지는 두 곳을 이었습니다.</figcaption></figure>
<p><a class="btn" href="{way}">걷는 길 보기</a></p></div>
<ol><li class="go"><time data-off="0"></time><i></i><div><strong>{h(c['a'][0])}</strong>에서 내려 {w[0]}분 걷기</div></li>
{stop(1, f, MEAL, o[0], week)}
<li class="walk"><div>{w[1]}분 걷기</div></li>
{stop(2, k, CAFE, o[1], week)}
<li class="walk"><div>{w[2]}분 걷기</div></li>
<li class="go"><time data-off="{o[2]}"></time><i></i><div><strong>{h(c['b'][0])}</strong>에서 타고 돌아가기</div></li></ol></article>'''

def og_name(file): return f"og{'-' + file[:-5] if file else ''}.png"

def page(title, desc, body, up='', path='', script='', file=''):
    # 공유 그림은 절대 주소여야 해서 SITE_URL 이 있을 때만 단다
    canon = f'<link rel="canonical" href="{SITE_URL}/{quote(path)}{file}"><meta property="og:url" content="{SITE_URL}/{quote(path)}{file}"><meta property="og:image" content="{SITE_URL}/{quote(path)}{og_name(file)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">' if SITE_URL else ''
    return f'''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{h(title)}</title><meta name="description" content="{h(desc)}"><meta property="og:title" content="{h(title)}"><meta property="og:description" content="{h(desc)}"><meta property="og:type" content="website">{canon}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M1 3h10l4 5-4 5H1z' fill='%230a4a9c'/%3E%3C/svg%3E"><link rel="stylesheet" href="{up}{asset("style.css")}"></head><body>
<header><a href="{up or './'}">마실</a></header><main>{body}</main>
<footer><p><b>출처: <a href="https://www.genrank.com/ko-kr">GenRank.com</a></b>. AI가 답변에서 이름을 꺼낸 가게이며, 맛이나 품질의 순위가 아닙니다.</p>
<p>가게 위치는 소상공인시장진흥공단 상가정보(2026년 9월), 역 위치는 서울교통공사와 국가철도공단 자료입니다. 그 뒤 문을 닫거나 옮긴 가게가 있을 수 있으니 나서기 전에 확인하세요. 날씨는 <a href="https://open-meteo.com/">Open-Meteo</a>의 서울시청 기준 예보입니다.</p></footer>{script}</body></html>'''

def asset(f):
    """내용이 바뀌면 주소도 바뀌어 브라우저가 옛 파일을 쓰지 않는다."""
    with open(f'web/{f}', 'rb') as x: return f'{f}?{hashlib.md5(x.read()).hexdigest()[:8]}'

def write(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8') as f: f.write(s)

def main():
    weeks = {json.load(open(f'data/r-{c}-{g}.json', encoding='utf8'))['week_start'] for g in GU for c in ('cafes', 'dining')}; week = min(weeks)
    stations = [(r['역'], (float(r['경도']), float(r['위도']))) for r in csv.DictReader(open('stations.csv', encoding='utf8'))]
    C, dots, st = courses(all_rows(), stations)
    if len(C) < 50: raise SystemExit(f'코스가 {len(C)}개뿐입니다. data/ 를 확인하세요. site/ 는 바꾸지 않았습니다.')
    shutil.rmtree('site', ignore_errors=True)
    by = defaultdict(list)
    for c in C: by[c[0]['gu']].append(c[0])
    data, pics, pages = [], [], []
    for vs in C:
        c = vs[0]; path = f"{c['gu']}/{c['dong']}/"
        names = lambda x: f"{x['food']['name']}, {x['cafe']['name']}"
        file = lambda i: f'{i + 1}.html' if i else './'
        others = ' '.join(f'<a href="../{quote(o["dong"])}/">{h(o["dong"])}</a>' for o in by[c['gu']] if o is not c)
        for i, x in enumerate(vs):
            pics.append((f"site/{path}{og_name(file(i) if i else '')}", x['dong'], f"{GU[x['gu']]} · 걷는 시간 {sum(minutes(x)[0])}분", [x['a'][0], x['food']['name'], x['cafe']['name']]))
            t = f"{GU[x['gu']]} {x['dong']} 마실: {names(x)}"
            more = ''.join(f'<li><a href="{file(j)}">{h(names(y))}</a></li>' for j, y in enumerate(vs) if j != i)
            body = f'''<h1 class="sr">{h(t)}</h1>{article(x, week, dots)}<p class="use"><a class="btn" href="../../#{x['gu']}-{quote(x['dong'])}{f'/{i + 1}' if i else ''}">내 출발지에서 귀가 시각 계산</a></p>''' + (f'<section><h2>{h(x["dong"])}의 다른 가게</h2><ul class="alts">{more}</ul></section>' if more else '') + (f'<section><h2>{GU[c["gu"]]}의 다른 동네</h2><p class="list">{others}</p></section>' if others else '')
            pages.append(body)
            write(f'site/{path}{file(i) if i else "index.html"}', page(t, f"{x['a'][0]}에서 내려 {x['food']['name']}에서 밥 먹고 {x['cafe']['name']}에서 커피 마시고 돌아오는 길. 걷는 시간 {sum(minutes(x)[0])}분.", body, '../../', path, file=file(i) if i else ''))
        data.append(dict(k=f"{c['gu']}-{c['dong']}", p=path, n=c['ais'], v=[dict(a=x['a'][1], b=x['b'][1], m=minutes(x)[1], w=sum(minutes(x)[0])) for x in vs]))
    first = max((vs[0] for vs in C), key=lambda c: (c['ais'], -sum(c['legs'])))
    opts = ''.join(f'<option value="{h(s[0])}">' for s in stations)
    listing = ''.join(f'<p class="list"><b>{GU[g]}</b><span>' + ' '.join(f'<a href="{g}/{quote(c["dong"])}/">{h(c["dong"])}</a>' for c in cs) + '</span></p>' for g, cs in by.items())
    title, desc = '마실: 걸어서 다녀올 오늘의 서울 동네', f'출발역과 남는 시간을 넣으면 걸어서 밥 먹고 커피 마시고 올 서울 동네를 하루 한 곳 골라 줍니다. AI 여섯 곳이 추천한 가게로 이은 {len(C)}개 동네.'
    body = f'''<h1>몇 시간 비었을 때 걸어서 다녀올 동네</h1>
<form id="f"><label><input id="o" list="st" value="시청역" autocomplete="off" aria-label="출발역">에서</label> <label><input id="d" type="time" aria-label="나서는 시각">에 나가</label> <label><select id="b" aria-label="쓸 수 있는 시간"><option value="180">3시간</option><option value="240" selected>4시간</option><option value="300">5시간</option></select> 안에 돌아오기</label><datalist id="st">{opts}</datalist></form>
<div class="bar"><button type="button" id="loc">지금 있는 곳에서 출발</button><p id="msg" role="status" aria-live="polite"></p></div><script>document.documentElement.classList.add("wait")</script><div id="pick">{article(first, week, dots)}</div>
<p class="act" id="act" hidden><button type="button" id="alt">이 동네 다른 가게</button><button type="button" id="skip">오늘은 여기 말고</button><button type="button" id="done">다녀왔어요</button><button type="button" id="share">보내기</button></p><p id="been" role="status"></p>
<section><h2>왜 식당과 카페를 짝지었나</h2><p>AI에게 카페를 물으면 구 전체에서 여기저기 골라 줍니다. 위치를 찾은 추천 카페 {st['cafes']}곳 가운데 {st['cafes']-st['linked']}곳은 400m 안에 AI가 추천한 식당이 없었습니다. 마실은 둘 다 추천받았고 걸어서 이어지는 곳만 씁니다. AI가 말한 가게 {st['all']:,}곳 중 {st['all']-st['placed']:,}곳은 위치나 업종을 확신할 수 없어 뺐습니다.</p>
<p class="src"><a href="https://www.genrank.com/ko-kr/c/places-cafes">카페 순위</a> <a href="https://www.genrank.com/ko-kr/c/places-dining">식당 순위</a> <span>{week} 주 측정, 서울 {len(GU)}개 구</span></p></section>
<section><h2>동네 {len(C)}곳</h2>{listing}</section>'''
    with ProcessPoolExecutor(4) as pool: list(pool.map(og.draw, *zip(*pics)))
    og.draw('site/og.png', '오늘의 동네', '몇 시간 비었을 때 걸어서 다녀올 서울', ['역에서 내려', '밥 먹고 커피 마시고', '제시간에 돌아오기'])
    out = json.dumps(dict(week=week, stations={s[0]: s[1] for s in stations}, courses=data), ensure_ascii=False, separators=(',', ':'))
    write('site/data.json', out)
    # 새 코드가 브라우저에 남은 옛 자료와 섞이지 않게 자료에도 판 번호를 붙인다
    ver = hashlib.md5((out + body + str(pages)).encode()).hexdigest()[:8]
    write('site/index.html', page(title, desc, body, script=f'<script src="{asset("app.js")}" data-v="{ver}" onerror="document.documentElement.classList.remove(`wait`)"></script>'))
    for f in ('style.css', 'app.js'): shutil.copy(f'web/{f}', f'site/{f}')
    write('site/robots.txt', 'User-agent: *\nAllow: /\n' + (f'Sitemap: {SITE_URL}/sitemap.xml\n' if SITE_URL else ''))
    if SITE_URL: write('site/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + ''.join(f'<url><loc>{SITE_URL}/{quote(p)}</loc><lastmod>{week}</lastmod></url>' for p in [''] + [d['p'] for d in data]) + '</urlset>')
    print(f'동네 {len(C)}곳, 코스 {sum(map(len, C))}개, 구 {len(by)}개, 측정 주 {week}', st)

if __name__ == '__main__':
    assert excerpt('- **가나다**: 푸딩이 맛있기로 이름난 조용한 카페입니다. 주차는 어렵습니다.', '가나다') == '푸딩이 맛있기로 이름난 조용한 카페입니다.'
    X = lambda f, c: dict(food=dict(slug=f), cafe=dict(slug=c))
    assert variants(X('a', 'z'), [X('a', 'z'), X('b', 'z'), X('b', 'y'), X('a', 'y')]) == [X('a', 'z'), X('b', 'y')]
    assert excerpt('- **가나다**: 2위예요.\n- **라마바**: 면발이 좋다는 후기가 많은 집이에요.', '가나다') is None
    assert excerpt('- **가나다**\n  면발이 좋다는 후기가 많은 오래된 집이에요.', '가나다')
    assert excerpt('- [가나다](https://map.naver.com/p/1)\n면발이 좋다는 후기가 많은 오래된 집이에요. [1]', '가나다') == '면발이 좋다는 후기가 많은 오래된 집이에요.'
    assert excerpt('[1] [가나다](https://m.place.naver.com/1)\n[2] [라마바 오래된 국수집 본점](https://m.place.naver.com/2)', '가나다') is None
    assert excerpt('| 가나다 | 넓고 조용한 분위기의 카페 |', '가나다') is None
    main()
