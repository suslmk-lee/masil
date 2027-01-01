"""data/ 의 GenRank 답변과 상가정보로 동네마다 걷기 코스를 하나씩 만들고 site/ 에 정적 페이지를 쓴다."""
import csv, functools, hashlib, json, math, os, re, shutil
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from html import escape as h
from urllib.parse import quote
import og
from match import GU, all_rows, dist, located, norm, variants as forms
from subway import reach

SITE_URL = os.environ.get('SITE_URL', '').rstrip('/')
ROUND = 1.3          # 직선거리를 실제 보행거리로 바꾸는 어림 배수
PACE = 67            # 분당 걷는 거리(m), 시속 4km
MEAL, CAFE = 50, 40  # 머무는 시간(분)
CAFE_KIND = re.compile('카페|빵|아이스크림|떡')
LATE_KIND = re.compile('돼지고기 구이|소고기 구이|곱창|닭/오리고기 구이|족발')  # 오후 늦게 여는 곳이 많은 업종
BAR_KIND = re.compile('주점|구내식당')
AI = {'anthropic/claude-haiku-5.5': 'Claude', 'google/gemini-3.5-flash-lite': 'Gemini', 'openai/gpt-6-luna': 'ChatGPT',
      'serpapi/google-ai-overview': '구글 AI 개요', 'serpapi/naver-ai-mode': '네이버 AI탭', 'serpapi/naver-ai-overview': '네이버 AI 브리핑'}

# 가게를 설명하지 않는 문장: 주소, 평점, 영업 정보, 답변 도구의 안내문
SKIP = re.compile(r'주소|주차|별점|평점|★|다이닝코드|순위|영업|운영|휴무|변동|\d{1,2}:\d{2}|AI 답변|정확하지 않은|확인이 필요|서울(특별시)? \S+구 |^다만|라는 소개가|\d곳|(로|길) ?\d+[^.]{0,12}있(습니다|어요)')

# 가게마다 카카오맵에서 찾아 확인한 것(2027-01-01). 그 주소에 없거나, 설명이 다른 가게 것이거나, 같은 가게가 두 번 잡힌 곳은 뺀다
DROP = {'맨홀커피 (당산역 근처)', '본 투 비 블루', '원조수구레 (마곡/발산 인근)', '경복식당', '빵의시간 목동본점', '성수완당', '윤공', '쭉삼이', '쿠키날', '크래버대게나라 잠실점', '파스타브로 수유본점', '남영동양문 오목교점',
        '동신명가', '무식당 성수본점', '샤브온당 수유역점', '석암생소금구이 종로익선점', '초이다이닝 익선점', '파브리키친', '오봉집 상봉점', '이지브루잉커피', '테라로사 길동점', '할리스 공덕 경의선숲길점', '그라운드8', '시샘달 아뜰리에', '겟뎃샷', '애월빵공장 가산점'}
# 이름 그대로는 지도에서 찾지 못하는 곳의 검색어
FIND = {'라온정 한상 샤브칼국수 올림픽공원 둔촌본점': '라온정', '샤브보트R 신촌점': '샤브보트 신촌', 'ZIZEL Bakery Cafe & Lounge': '지젤베이커리', '내음성': '내음성 카페', '스타벅스 청량리역사점': '스타벅스 청량리역사점'}
# 뜻이 통하지 않거나 사실과 다른 문장
ODD = re.compile(r'나진상가|\(\?\)|한식 대신 기념일|분류되어 있|커피 대신 스톤|다른 후보를|이벤트 중이라|시즌 종료|클리앙|맛집들입니다|등도 목록에')

BOX, MW, MH = (126.76, 37.425, 127.19, 37.705), 390, 320  # 서울 지도의 경위도 범위와 크기

def spot(p): return round((p[0] - BOX[0]) / (BOX[2] - BOX[0]) * MW, 1), round((BOX[3] - p[1]) / (BOX[3] - BOX[1]) * MH, 1)

def walk(m): return max(1, round(m * ROUND / PACE))

def clean(s):
    s = re.sub(r'\(\s*\[[^\]]*\]\([^)]*\)\s*\)', '', s)
    s = re.sub(r'\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)', r'\1', s)
    s = re.sub(r'\[[\d,\s]+\]|https?://\S+|[*`#>_\\]', '', s)
    return re.sub(r'\s+', ' ', s).strip(' -·:|')

def marker(l): return re.match(r'\s*(?:[-*•]\s|\d+[.)]|#+)?', l)[0].rstrip('0123456789.) ') + ('1' if re.match(r'\s*\d+[.)]', l) else '')

def excerpt(text, name, others=()):
    """답변에서 그 가게를 설명한 문장만 옮긴다. 다른 가게 이름이 든 문장은 남는 말이 있으면 뺀다. 없으면 None."""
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
        found = re.sub(r'^(?!대표)[^:.]{2,12}:\s+', '', found)
        said = [s for s in re.split(r'(?<=[.!?])\s+', found) if not SKIP.search(s)]
        own = [s for s in said if not ODD.search(s) and not any(o in norm(s) for o in others)]; out = ''
        for s in own if len(' '.join(own)) >= 18 else [s for s in said if not ODD.search(s)]:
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

@functools.lru_cache(None)
def inside(text, names):
    """답변 하나에 이름이 나온 가게들."""
    t = norm(text); return [n for n in names if n in t]

def shop(r, stations, dongs, names=()):
    if r['name'] in DROP: return None
    me = norm(r['name'])
    xy = located(r)
    if not xy or disputed(r, xy, stations, dongs): return None
    row = r['row'] or r['arow']; kind = r['row'] and r['row']['상권업종소분류명']; mid = (r['row'] or {}).get('상권업종중분류명', '')
    # 상호가 같은 다른 업종의 가게를 걸러 낸다
    if kind and (r['cat'] == 'cafes') != bool(CAFE_KIND.search(kind)): return None
    if BAR_KIND.search(f'{mid} {kind}'): return None
    q = sorted(((len(e), AI.get(m, m), e) for m, t in r['texts'] if (e := excerpt(t, r['name'], [o for o in inside(t, names) if o not in me and me not in o]))), reverse=True)
    dong = re.search(r'구 (\S+?(?:동|가|로))\d* ', row['지번주소'] + ' ')
    each = {}
    for _, who, e in q: each.setdefault(who, e)
    return dict(id=r['id'], each=each, name=r['name'], slug=r['slug'], gu=r['gu'], xy=xy, ais=sorted(AI.get(a, a) for a in r['ais']), addr=' '.join(row['도로명주소'].split()[2:]),
                dong=re.sub(r'\d+가$', '', dong[1]) if dong else None, kind=kind, quote=q[0][1:] if q else None)

def courses(rows, stations):
    """동네(법정동)마다 역 → 식당 → 카페 → 역 코스를 5개까지. 함께 고른 AI 가 많은 쪽, 같으면 덜 걷는 쪽부터."""
    dongs, dots = defaultdict(list), []
    for r in csv.DictReader(open('data/seoul-food.csv', encoding='utf8')):
        p = (float(r['경도']), float(r['위도'])); dots.append(p)
        if m := re.search(r'구 (\S+동)\d* ', r['지번주소']): dongs[m[1]].append(p)
    names = frozenset(n for r in rows if len(n := norm(r['name'])) >= 4 and n not in ('네이버예약', '평양냉면'))  # 짧은 이름은 보통 낱말과 헷갈려 쓰지 않는다
    S = [(dict(r, **s)) for r in rows if (s := shop(r, dict(stations), dongs, names))]
    food = [s for s in S if s['cat'] == 'dining']; cafe = [s for s in S if s['cat'] == 'cafes']
    near = lambda p: min(stations, key=lambda s: dist(s[1], p))
    cands = []
    for c in cafe:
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
    return [variants(v, mine[k]) for k, v in sorted(best.items())], dots, dict(cafes=len(cafe), all=len(rows), placed=len(S))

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
    line = 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in route); marks = ''
    kx, ky = dist((x0, y0), (x0 + .01, y0)) * 100 * k, dist((x0, y0), (x0, y0 + .01)) * 100 * k; ox, oy = P((x0, y0))
    seen = [(round(ox + (x - x0) * kx), round(oy - (y - y0) * ky)) for x, y in dots if abs(x - x0) < .03 and abs(y - y0) < .03]
    seen = [p for p in seen if 0 <= p[0] <= W and 0 <= p[1] <= H]; shops = ''.join(f'M{x} {y}h0' for x, y in sorted(set(seen)))
    # 이름은 오른쪽, 왼쪽, 아래, 위 가운데 다른 점이나 이름과 가장 덜 겹치는 자리에 놓는다
    size = lambda s: sum(15 if c > '\u1100' else 8.5 for c in s); hit = lambda a, b: max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    boxes = [(x - 12, y - 12, x + 12, y + 12) for x, y in xy] + [(0, H - 26, 30 + 130, H)]
    line_at = [(p[0] + (q[0] - p[0]) * i / 12, p[1] + (q[1] - p[1]) * i / 12) for p, q in zip(route, route[1:]) for i in range(13)]
    for i, ((n, _, t), (x, y)) in enumerate(zip(pts, xy)):
        n = n if len(n) < 13 else n[:12] + '…'; w = size(n); best = None
        for tx, ty, anchor, x0_ in ((x + 17, y + 5, 'start', x + 17), (x - 17, y + 5, 'end', x - 17 - w), (x, y + 30, 'middle', x - w / 2), (x, y - 18, 'middle', x - w / 2)):
            box = (x0_, ty - 14, x0_ + w, ty + 4); out = max(0, 4 - box[0]) + max(0, box[2] - W + 4) + max(0, 4 - box[1])
            bad = sum(hit(box, b) for b in boxes) + out * 40 + 12 * sum(box[0] < a < box[2] and box[1] < b < box[3] for a, b in line_at)
            if best is None or bad < best[0]: best = bad, tx, ty, anchor, box
        _, tx, ty, anchor, box = best; boxes.append(box)
        marks += f'<g data-p="{i}">' + (f'<rect x="{x-9:.1f}" y="{y-9:.1f}" width="18" height="18" class="st"/>' if t == 's' else f'<circle cx="{x:.1f}" cy="{y:.1f}" r="11" class="sp"/><text x="{x:.1f}" y="{y+5:.1f}" class="no">{t}</text>')
        marks += f'<text x="{tx:.1f}" y="{ty:.1f}" text-anchor="{anchor}" class="nm">{h(n)}</text></g>'
    m = next(m for m in (500, 200, 100, 50) if m * k <= 130 or m == 50)
    return (f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="{h(" → ".join(p[0] for p in pts))} 위치 그림"><path d="{shops}" class="dt"/><path d="{line}" class="rt" pathLength="1"/>{marks}'
            f'<path d="M16 {H-14}v5h{m*k:.1f}v-5" class="sc"/><text x="{22+m*k:.1f}" y="{H-8}" class="sl">{m}m</text></svg>'), len(seen)

def gr(kind, s): return 'https://www.genrank.com/ko-kr/' + {'e': f'e/{quote(s["slug"])}', 'c': f'c/places-{s["cat"]}/r/seoul-{s["gu"]}', 'q': f'q/places-{s["cat"]}--seoul-{s["gu"]}'}[kind]

def answers():
    """질문 문장과, 가게마다 지난 4주(AI마다 4번) 동안 이름이 나온 횟수."""
    ask, said, where = {}, defaultdict(dict), {}
    for g in GU:
        for cat in ('cafes', 'dining'):
            with open(f'data/r-{cat}-{g}.json', encoding='utf8') as f: d = json.load(f)
            ask[cat, g] = d['question']['text']; where.update({(cat, e['id']): (g, e['name']) for e in d['entities']})
            for x in d['cells_4w']['cells']:
                if x['mentions']: said[cat, x['entity_id']][AI.get(x['model_id'], x['model_id'])] = (x['mentions'], x['trials'])
    return ask, said, where

def facts(said):
    """이름이 나온 가게 수와 그중 여섯 AI가 모두 꺼낸 수, 한 AI가 네 번 중 한 번만 / 네 번 다 꺼낸 비율."""
    out = {c: (len(m := [v for (k, _), v in said.items() if k == c]), sum(len(v) == len(AI) for v in m)) for c in ('dining', 'cafes')}
    times = [n for v in said.values() for n, _ in v.values()]
    return dict(out, once=times.count(1) / len(times), all4=times.count(4) / len(times))

def spoken():
    """이번 주 답에서 줄, 영업시간, 돌아오는 시간을 말한 답을 센다. 질문별 표에도 쓴다."""
    near = re.compile(r'역\s?(\d+번\s?출구)?에서\s?(도보\s?(로\s?)?|걸어서\s?)?(약\s?)?\d+(~\d+)?\s?분'); walked = 0
    say = {'줄이나 대기': r'웨이팅|(?<!기차 )대기(?!업|\s?공간)|줄\s?(을 서|서|이 길|이 긴)', '영업 여부나 시간': r'영업(?!해 온)|휴무|24\s?시간|운영\s?시간|쉬는\s?시간|브레이크\s?타임|까지\s?운영|부터\s?문을\s?여|(?<!점심시간\()(?<!\d)\d{1,2}:\d{2}\s?[~–-]\s?\d', '돌아오는 시간': r'돌아오|돌아가|귀가|막차|왕복'}
    out = {}
    for g in GU:
        for cat in ('cafes', 'dining'):
            with open(f'data/r-{cat}-{g}.json', encoding='utf8') as f: d = json.load(f)
            if new := {r['model_id'] for r in d['responses']} - set(AI): raise SystemExit(f'처음 보는 AI 입니다: {new}. build.py 의 AI 목록에 이름을 더하세요. site/ 는 바꾸지 않았습니다.')
            walked += sum(bool(near.search(r.get('response_text') or '')) for r in d['responses'])
            out[cat, g] = {AI.get(r['model_id'], r['model_id']): [k for k, p in say.items() if re.search(p, r['response_text'])] for r in d['responses'] if r.get('response_text')}
    return say, out, walked

def trips_from(name, p, net, C, limit, coffee=False):
    """한 역에서 limit 분 안에 다녀올 수 있는 동네와 걸리는 시간, 그 코스와 번호. web/app.js 의 plans() 와 같다."""
    near = reach(net, name)
    def ride(s):
        m = dist(p, s[1]) * 1.3; walk = math.floor(m / 67 + .5); train = near.get(s[0]) or math.floor(12 + m / 500 + .5)
        return min(walk, train) if walk <= 20 else train
    cost = lambda x: 2 * (ride(x['b']) + minutes(x)[0][2]) + CAFE if coffee else ride(x['a']) + minutes(x)[1] + ride(x['b'])
    need = [min(((cost(x), i, x) for i, x in enumerate(vs)), key=lambda v: v[:2]) for vs in C]
    return sorted((v for v in need if v[0] <= limit), key=lambda v: v[:2])

def find(s):
    """카카오맵 검색 주소. 괄호나 지점 이름이 있으면 못 찾는 곳이 많아 떼고, 다른 도시의 중구와 강서구가 나오지 않게 서울을 붙인다."""
    if s['name'] in FIND: return 'https://map.kakao.com/link/search/' + quote('서울 ' + FIND[s['name']])
    return 'https://map.kakao.com/link/search/' + quote(f"서울 {GU[s['gu']]} {re.sub(r'(?<=[^ ]) [^ ]+점$', '', re.sub(r'[(].*?[)]', '', s['name']).strip())}")

def source(s, ask, week):
    """자료 바로 옆에 다는 출처: 이 추천이 나온 질문, 가게, 지역 순위와 측정 주."""
    return (f'<p class="src">GenRank.com에서 보기 <span>({week} 주 측정)</span><br><a href="{gr("q", s)}">질문 ‘{h(ask[s["cat"], s["gu"]])}’</a> '
            f'<a href="{gr("e", s)}">{h(s["name"])} 기록</a> <a href="{gr("c", s)}">{h(ask[s["cat"], s["gu"]].split()[0])} {"카페" if s["cat"] == "cafes" else "식당"} 순위</a></p>')

def stop(no, s, stay, off, week, ask, up):
    who, q = s['quote']
    return f'''<li class="stop"><time data-off="{off}"></time><b class="no">{no}</b><div><h3><a href="{up}shop/{quote(s['slug'])}/">{h(s['name'])}</a></h3><p class="ad">{'밥' if no == 1 else '커피'} {stay}분 · {h(s['addr'])}</p>
<blockquote>{h(q)}<cite>{h(who)} 답변에서 발췌. 추천한 AI {len(s['ais'])}곳: {h(', '.join(s['ais']))}</cite></blockquote>
{source(s, ask, week)}
<p><a class="chk" href="{find(s)}">오늘 문 여는지 확인</a></p></div></li>'''

def minutes(c):
    w = [walk(x) for x in c['legs']]; return w, sum(w) + MEAL + CAFE

def article(c, week, dots, ask, up='../../'):
    w, total = minutes(c); f, k = c['food'], c['cafe']; o = [w[0], w[0] + MEAL + w[1], w[0] + MEAL + w[1] + CAFE + w[2]]
    pt = lambda n, p: f'{quote(n.replace(",", " ").replace("/", " "))},{p[1]:.6f},{p[0]:.6f}'
    way = 'https://map.kakao.com/link/by/walk/' + '/'.join([pt(*c['a'][:2]), pt(f['name'], f['xy']), pt(k['name'], k['xy']), pt(*c['b'][:2])])
    pic, n = drawing(c, dots)
    return f'''<article data-key="{c['gu']}-{h(c['dong'])}">
<div class="side"><div class="plate"><h2>{h(c['dong'])}</h2><p>{GU[c['gu']]} <span class="trip">걷는 시간 {sum(w)}분</span></p></div>
<figure>{pic}<figcaption>점 하나가 음식점 하나입니다. 이 안의 {n:,}곳 가운데 AI가 추천했고 걸어서 이어지는 두 곳을 이었습니다.</figcaption></figure>
<p><a class="btn" href="{way}">걷는 길 보기</a></p></div>
<ol><li class="go"><time data-off="0"></time><i></i><div><strong>{h(c['a'][0])}</strong>에서 내려 {w[0]}분 걷기</div></li>
{stop(1, f, MEAL, o[0], week, ask, up)}
<li class="walk"><div>{w[1]}분 걷기</div></li>
{stop(2, k, CAFE, o[1], week, ask, up)}
<li class="walk"><div>{w[2]}분 걷기</div></li>
<li class="go"><time data-off="{o[2]}"></time><i></i><div><strong>{h(c['b'][0])}</strong>에서 타고 돌아가기</div></li></ol></article>'''

HOME = '<p>마실은 돌아올 시각을 정하면, 그때까지 밥 먹고 커피 마시고 돌아올 수 있는 서울 동네를 지도에 켜 주는 앱입니다.</p><p><a class="btn" href="../../">지금 다녀올 동네 보기</a></p>'

def shop_page(s, ask, said, week, trips):
    """가게 하나의 페이지: AI별 답변 발췌와 4주 기록, 이 가게를 지나는 코스."""
    cat = '카페' if s['cat'] == 'cafes' else '식당'; rec = said[s['cat'], s['id']]; n, of = sum(v[0] for v in rec.values()), 4 * len(AI)
    quotes = ''.join(f'<blockquote>{h(e)}<cite>{h(w)} 답변에서 발췌</cite></blockquote>' for w, e in s['each'].items())
    table = ''.join(f'<li><span>{h(w)}</span><span>{f"4번 중 {rec[w][0]}번" if w in rec else "나오지 않음"}</span></li>' for w in AI.values())
    ways = ''.join(f'<li><a href="../../{p}">{h(d)}: {h(names)}</a></li>' for p, d, names in trips)
    return f'''<p class="ad">{GU[s['gu']]} {h(s['dong'] or '')} {cat}</p><h1 class="big">{h(s['name'])}</h1><p class="ad">{h(s['addr'])}</p>
<section><h2>AI가 이 가게를 꺼낸 말</h2>{quotes}{source(s, ask, week)}<p><a class="chk" href="{find(s)}">오늘 문 여는지 확인</a></p></section>
<section><h2>4주 동안 {of}번 물어 {n}번 나왔습니다</h2><p>AI 여섯 곳에 ‘{h(ask[s['cat'], s['gu']])}’를 매주 한 번씩 물은 결과입니다.</p><ul class="rec">{table}</ul></section>
<section><h2>이 가게에 들르는 코스</h2><ul class="alts">{ways}</ul>{HOME}</section>'''

def og_name(file): return f"og{'-' + file[:-5] if file else ''}.png"

def page(title, desc, body, up='', path='', script='', file='', head=''):
    # 공유 그림은 절대 주소여야 해서 SITE_URL 이 있을 때만 단다
    canon = f'<link rel="canonical" href="{SITE_URL}/{quote(path)}{file}"><meta property="og:url" content="{SITE_URL}/{quote(path)}{file}"><meta property="og:image" content="{SITE_URL}/{quote(path)}{og_name(file)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">' if SITE_URL else ''
    return f'''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{h(title)}</title><meta name="description" content="{h(desc)}"><meta property="og:title" content="{h(title)}"><meta property="og:description" content="{h(desc)}"><meta property="og:type" content="website">{canon}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M1 3h10l4 5-4 5H1z' fill='%230a4a9c'/%3E%3C/svg%3E"><link rel="stylesheet" href="{up}{asset("style.css")}">{head}</head><body>
<header><a href="{up or './'}">마실</a></header><main>{body}</main>
<footer><p><b>출처: <a href="https://www.genrank.com/ko-kr">GenRank.com</a></b>. AI가 답변에서 이름을 꺼낸 가게이며, 맛이나 품질의 순위가 아닙니다.</p>
<p>가게 위치는 소상공인시장진흥공단 상가정보(2026년 9월), 역 위치와 지하철 시간은 서울교통공사와 국가철도공단 자료로 계산한 것이며 배차와 혼잡에 따라 달라집니다. 걷는 시간은 직선거리의 1.3배를 시속 4km로 어림했습니다. 그 뒤 문을 닫거나 옮긴 가게가 있을 수 있으니 나서기 전에 확인하세요. 날씨는 <a href="https://open-meteo.com/">Open-Meteo</a>의 서울시청 기준 예보입니다.</p></footer>{script}</body></html>'''

def asset(f):
    """내용이 바뀌면 주소도 바뀌어 브라우저가 옛 파일을 쓰지 않는다."""
    with open(f'web/{f}', 'rb') as x: return f'{f}?{hashlib.md5(x.read()).hexdigest()[:8]}'

def write(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8') as f: f.write(s)

def main():
    weeks = {json.load(open(f'data/r-{c}-{g}.json', encoding='utf8'))['week_start'] for g in GU for c in ('cafes', 'dining')}; week = min(weeks)
    if len(weeks) > 1: raise SystemExit(f'{min(weeks)} 주와 {max(weeks)} 주가 섞여 있습니다. fetch.py 를 다시 실행하세요. site/ 는 바꾸지 않았습니다.')
    say, heard, near = spoken()
    og.font(10)  # 글꼴이 없으면 site/ 를 지우기 전에 멈춘다
    stations = [(r['역'], (float(r['경도']), float(r['위도']))) for r in csv.DictReader(open('stations.csv', encoding='utf8'))]
    found = all_rows(); C, dots, st = courses(found, stations); ask, said, whose = answers()
    if len(C) < 50: raise SystemExit(f'코스가 {len(C)}개뿐입니다. data/ 를 확인하세요. site/ 는 바꾸지 않았습니다.')
    shutil.rmtree('site', ignore_errors=True)
    by = defaultdict(list)
    for c in C: by[c[0]['gu']].append(c[0])
    data, pics, pages, shops = [], [], [], {}
    for vs in C:
        c = vs[0]; path = f"{c['gu']}/{c['dong']}/"
        names = lambda x: f"{x['food']['name']}, {x['cafe']['name']}"
        file = lambda i: f'{i + 1}.html' if i else './'
        others = ' '.join(f'<a href="../{quote(o["dong"])}/">{h(o["dong"])}</a>' for o in by[c['gu']] if o is not c)
        for i, x in enumerate(vs):
            for s in (x['food'], x['cafe']): shops.setdefault(s['slug'], (s, []))[1].append((quote(path) + (file(i) if i else ''), x['dong'], names(x)))
            pics.append((f"site/{path}{og_name(file(i) if i else '')}", x['dong'], f"{GU[x['gu']]} · 걷는 시간 {sum(minutes(x)[0])}분", [x['a'][0], x['food']['name'], x['cafe']['name']]))
            t = f"{GU[x['gu']]} {x['dong']} 마실: {names(x)}"
            more = ''.join(f'<li><a href="{file(j)}">{h(names(y))}</a></li>' for j, y in enumerate(vs) if j != i)
            body = f'''<h1 class="sr">{h(t)}</h1>{article(x, week, dots, ask)}<p class="use"><a class="btn" href="../../#{x['gu']}-{quote(x['dong'])}{f'/{i + 1}' if i else ''}">내 출발지에서 귀가 시각 계산</a></p>''' + (f'<section><h2>{h(x["dong"])}의 다른 가게</h2><ul class="alts">{more}</ul></section>' if more else '') + (f'<section><h2>{GU[c["gu"]]}의 다른 동네</h2><p class="list">{others}</p></section>' if others else '')
            pages.append(body)
            write(f'site/{path}{file(i) if i else "index.html"}', page(t, f"{x['a'][0]}에서 내려 {x['food']['name']}에서 밥 먹고 {x['cafe']['name']}에서 커피 마시고 돌아오는 길. 걷는 시간 {sum(minutes(x)[0])}분.", body, '../../', path, file=file(i) if i else ''))
        data.append(dict(k=f"{c['gu']}-{c['dong']}", p=path, g=spot(c['cafe']['xy']), v=[dict(a=x['a'][1], b=x['b'][1], s=[x['a'][0], x['b'][0]], m=minutes(x)[1], w=sum(minutes(x)[0]), r=minutes(x)[0][2], u=next(j for j, y in enumerate(vs) if y['cafe']['slug'] == x['cafe']['slug']), k=len(x['cafe']['ais']), n=x['ais'], late=int(bool(LATE_KIND.search(x['food']['kind'] or '')))) for x in vs]))
    for slug, (s, trips) in shops.items():
        p = f'shop/{slug}/'; cat = '카페' if s['cat'] == 'cafes' else '식당'; n = sum(v[0] for v in said[s['cat'], s['id']].values())
        pics.append((f'site/{p}og.png', s['name'], f"{GU[s['gu']]} {s['dong'] or ''} {cat}", [f"AI가 4주 동안 {n}번 꺼낸 {cat}", f"추천한 AI: {', '.join(s['ais'])}"]))
        body = shop_page(s, ask, said, week, trips); pages.append(body)
        write(f'site/{p}index.html', page(f"{s['name']} ({GU[s['gu']]} {cat}): AI가 추천한 이유와 걸어서 들르는 길", f"{', '.join(s['ais'])}가 추천한 {GU[s['gu']]} {cat} {s['name']}. 답변 발췌와 4주 기록, 역에서 걸어 들르는 코스.", body, '../../', p))
    with open('subway.json', encoding='utf8') as f: net = json.load(f)
    total = sum(map(len, heard.values())); count = {k: sum(k in v for x in heard.values() for v in x.values()) for k in say}
    # 역마다 한 쪽: 3시간이면 다녀올 동네
    where = dict(stations)
    wide = {n: v for n, p in stations if n in net['names'] for v in [trips_from(n, p, net, C, 180)]}; spots = {n: v for n, v in wide.items() if v}; rank = sorted(spots, key=lambda n: (-len(spots[n]), n))
    top, low = rank[0], min((n for n in ('김포공항역', '노원역', '수서역', '천호역', '강남역') if n in spots), key=lambda n: len(spots[n]))
    def place(n):
        k = sum(len(v) > len(spots[n]) for v in spots.values()) + 1
        return f" 역 {len(rank)}곳 가운데 {'가장' if k == 1 else f'{k}번째로'} 많습니다." if k <= len(rank) / 2 else ''
    for n in rank:
        p = f'from/{n}/'; v = spots[n]; cafe = trips_from(n, where[n], net, C, 120, True); pics.append((f'site/{p}og.png', n, f'3시간이면 다녀올 동네 {len(v)}곳', [c['dong'] for *_, c in v[:3]]))
        rows = ''.join(f'<li><a href="../../{c["gu"]}/{quote(c["dong"])}/{f"{i + 1}.html" if i else ""}">{h(c["dong"])}</a><span>{h(c["food"]["name"])}, {h(c["cafe"]["name"])}</span><b>{t // 60}시간{f" {t % 60}분" if t % 60 else ""}</b></li>' for t, i, c in v)
        body = f'''<p class="ad">밥 50분, 커피 40분, 지하철과 걷는 시간까지</p><h1 class="big">{h(n)}에서 3시간이면 {len(v)}곳</h1><p>{h(n)}에서 나가 밥 먹고 커피 마시고 3시간 안에 돌아올 수 있는 동네입니다.{place(n)} 밥을 빼고 커피만 마시면 2시간에 {len(cafe)}곳입니다.</p><p><a class="btn" href="../../?from={quote(n)}">{h(n)}에서 지도 켜기</a></p>
<section><h2>빨리 다녀올 수 있는 순서</h2><ul class="near">{rows}</ul><p class="src">가게는 GenRank.com의 AI 답변에서 <span>({week} 주 측정)</span><br><a href="https://www.genrank.com/ko-kr/c/places-dining">식당 순위</a> <a href="https://www.genrank.com/ko-kr/c/places-cafes">카페 순위</a></p></section>'''
        pages.append(body); write(f'site/{p}index.html', page(f'{n}에서 3시간 안에 다녀올 서울 동네 {len(v)}곳', f"{n}에서 나가 밥 먹고 커피 마시고 3시간 안에 돌아올 수 있는 동네: {', '.join(c['dong'] for *_, c in v[:5])}. 지하철과 걷는 시간까지 계산했습니다.", body, '../../', p))
    # 질문마다 한 쪽: AI 여섯 곳이 답에서 말한 것과 그 답으로 이은 가게
    # 같은 가게가 이름만 조금 다르게 앞서 나왔으면 새 가게로 치지 않는다
    names = lambda s: forms(re.sub(r'\([^)]*(동|역|점|근처)\)', '', s))
    now = {(r['cat'], r['id']): len(r['ais']) for r in found}
    before = {(g, v) for k, rec in said.items() if sum(v[0] for v in rec.values()) > now.get(k, 0) for g, name in [whose[k]] for v in names(name)}
    fresh = [s for s, _ in shops.values() if not any((s['gu'], v) in before for v in names(s['name']))]
    asks = []
    for (cat, g), text in ask.items():
        p = f'q/{cat}-{g}/'; mine = [s for s, _ in shops.values() if s['cat'] == cat and s['gu'] == g]; asks.append((p, text))
        if not mine: asks.pop(); continue
        pics.append((f'site/{p}og.png', text.split()[0], f'AI 여섯 곳에 물은 ‘{text}’', [s['name'] for s in mine[:3]]))
        mark = ''.join(f'<tr><th scope="row">{h(a)}</th>' + ''.join(f'<td>{"말함" if k in v else "없음"}</td>' for k in say) + '</tr>' for a, v in heard[cat, g].items())
        rows = ''.join(f'<li><a href="../../shop/{quote(s["slug"])}/">{h(s["name"])}</a><span>{h(", ".join(s["ais"]))}</span></li>' for s in mine)
        src = f'<p class="src">GenRank.com에서 보기 <span>({week} 주 측정)</span><br><a href="{gr("q", mine[0])}">질문 ‘{h(text)}’</a> <a href="{gr("c", mine[0])}">{h(text.split()[0])} {"카페" if cat == "cafes" else "식당"} 순위</a></p>'
        body = f'''<p class="ad">{GU[g]} {"카페" if cat == "cafes" else "식당"} 질문</p><h1 class="big">‘{h(text)}’</h1><section><h2>AI 여섯 곳의 답이 말한 것</h2><table><thead><tr><th scope="col">AI</th>{"".join(f'<th scope="col">{k}</th>' for k in say)}</tr></thead><tbody>{mark}</tbody></table>{src}</section>
<section><h2>이 답에서 나와 걷는 코스에 넣은 가게 {len(mine)}곳</h2><ul class="near">{rows}</ul></section><section><h2>{GU[g]}의 동네</h2><p class="list">{" ".join(f'<a href="../../{g}/{quote(c["dong"])}/">{h(c["dong"])}</a>' for c in by[g])}</p>{HOME}</section>'''
        pages.append(body); write(f'site/{p}index.html', page(f'‘{text}’에 AI 여섯 곳이 답한 가게와 걸어서 들르는 길', f"‘{text}’에 AI가 꺼낸 {', '.join(s['name'] for s in mine[:3])}. 답마다 줄, 영업시간, 돌아오는 시간을 말했는지도 적었습니다.", body, '../../', p))
    first = max((vs[0] for vs in C), key=lambda c: (c['ais'], -sum(c['legs'])))
    opts = ''.join(f'<option value="{h(s[0])}">' for s in stations)
    listing = ''.join(f'<p class="list"><b>{GU[g]}</b><span>' + ' '.join(f'<a href="{g}/{quote(c["dong"])}/">{h(c["dong"])}</a>' for c in cs) + '</span></p>' for g, cs in by.items())
    fact = facts(said); title, desc = '마실: 돌아올 시각까지 걸어서 다녀올 서울 동네', f'데리러 갈 시각, 기차 시각처럼 돌아올 시각을 정하면 그때까지 밥 먹고 커피 마시고 올 수 있는 서울 동네만 켜집니다. AI 여섯 곳이 추천한 가게로 이은 {len(C)}개 동네.'
    # 하루 처음 열 때만: 지도 위 노란 등불이 묻고, 시각을 고르면 줄어들어 지도 속 오늘의 동네가 된다
    body = f'''<script>document.documentElement.classList.add("wait");try{{const d=new Date().toDateString();if(!location.hash&&!location.search.includes("from=")&&localStorage.getItem("dawn")!==d){{localStorage.setItem("dawn",d);document.documentElement.classList.add("intro")}}}}catch{{}}</script>
<div id="dawn" role="group" aria-labelledby="askt"><p><b id="askt">몇 시까지 돌아와야 하나요?</b><span id="askfrom"></span></p><p id="picks"></p><button type="button" id="peek">일어날 시각에 꺼지는 탁자 등불, 10초로 보기</button></div><i id="glow"></i>
<h1>데리러 갈 시각, 기차 시각까지 다녀올 동네</h1>
<p id="trip" hidden><span></span> <button type="button" class="btn">등불 켜기</button> <button type="button" class="ln">그만두기</button></p>
<dialog id="lamp" aria-label="탁자 등불" tabindex="-1"><i class="disc"></i><p class="lt" role="status"></p><p class="steps" aria-hidden="true">{'<i></i>' * 10}</p><p class="warn" id="warn"></p><p class="lb"><a class="btn" id="walk">역까지 걷는 길</a><button type="button" id="tell">늦는다고 보내기</button><button type="button" id="off">끄기</button></p></dialog>
<div class="top"><form id="f"><label><input id="o" list="st" value="시청역" autocomplete="off" aria-label="출발역">에서</label> <label><input id="d" type="time" aria-label="나서는 시각">에 나가</label> <label><input id="r" type="time" aria-label="돌아올 시각">까지 돌아오기</label><datalist id="st">{opts}</datalist></form>
<p class="bar"><button type="button" id="loc">여기서 출발</button><button type="button" id="now" hidden>지금 나서기</button></p>
<div id="seoul"><svg id="map" viewBox="0 12 {MW} {MH - 24}" role="img" aria-label="정한 시간 안에 다녀올 수 있는 동네를 켠 서울 지도"><image onerror="this.remove()" href="{{seoul}}" width="{MW}" height="{MH}"/><g id="lamps"></g><circle id="pin" r="8"/><path id="home" d="M-6-6h12v12h-12z"/><text id="name"></text></svg>
<p id="meal" role="group" aria-label="무엇을 할지"><button type="button" aria-pressed="true">밥과 커피</button><button type="button" aria-pressed="false">커피만</button></p><div class="dial"><p id="count"></p><input type="range" id="b" min="60" max="360" value="180" aria-label="돌아올 시각까지 남은 시간"><p id="next"></p><p class="zero"><a href="#zero">AI 추천 {total}편 중 돌아오는 시간을 말한 것은 {count["돌아오는 시간"]}편</a></p></div></div>
<p id="msg" role="status" aria-live="polite"></p></div><div id="pick">{article(first, week, dots, ask, '')}</div>
<div id="act" hidden><p class="lit"><button type="button" class="btn" id="leave">이 코스로 나서기</button><button type="button" class="btn" id="light"></button><button type="button" class="ln" id="quick"></button></p><p class="act"><button type="button" id="alt">이 동네 다른 가게</button><button type="button" id="skip">오늘은 여기 말고</button><button type="button" id="done">다녀왔어요</button><button type="button" id="share">같이 갈 사람에게</button></p></div><p id="been" role="status"></p>
<details id="names" hidden><summary></summary><p></p></details>
<section id="zero"><h2>AI 답 {total}편 가운데 돌아오는 시간을 말한 답은 {count['돌아오는 시간']}편</h2><p>서울 {len(GU)}개 지역의 맛집과 카페를 AI 여섯 곳에 물은 이번 주 답을 모두 세었습니다. 영업 여부나 시간은 {count['영업 여부나 시간']}편, 줄이나 대기는 {count['줄이나 대기']}편이 언급합니다. 역에서 가게까지 몇 분인지를 말한 답도 {near}편 있습니다. 다녀오는 데 모두 얼마나 걸리는지, 몇 시에 일어나야 하는지는 {'한 편도 말하지 않습니다' if not count['돌아오는 시간'] else '거의 말하지 않습니다'}. 묻지 않아서이기도 합니다. 그래서 마실이 그 부분을 계산합니다.</p><p><a href="q/dining-mapo/">‘{h(ask["dining", "mapo"])}’에 여섯 AI가 답한 표 보기</a></p>
<p>그 시간은 나서는 역마다 크게 다릅니다. 같은 3시간이라도 <a href="from/{quote(top)}/">{h(top)}</a>에서는 {len(spots[top])}곳, <a href="from/{quote(low)}/">{h(low)}</a>에서는 {len(spots[low])}곳을 다녀올 수 있습니다.</p>
<details><summary>다른 역에서는</summary><p class="list">{" ".join(f'<a href="from/{quote(n)}/">{h(n)} {len(spots[n])}곳</a>' for n in rank[:60])}</p></details>
<p class="src">GenRank.com 질문 {len(heard)}개, 답 {total}편 <span>({week} 주 측정)</span><br><a href="https://www.genrank.com/ko-kr/c/places-dining">식당 순위</a> <a href="https://www.genrank.com/ko-kr/c/places-cafes">카페 순위</a></p></section>
<section id="lampday"><h2>카페 탁자에 놓으면 등불이 되고, 일어날 때 꺼집니다</h2><p>고른 동네의 노란 점이 폰 화면을 가득 채웠다가 일어날 시각까지 줄어듭니다. 놓아두면 빛만 남고, 들면 남은 시간이 보입니다.</p><p>꺼지면 소리가 나는데, 폰을 들고 열 걸음 걸어야 멈춥니다. 움직임을 알려 주지 않는 기기에서는 화면을 열 번 누릅니다. 바로 꺼야 하면 끄기를 누르세요. 화면을 켜 둔 동안만 울리니, 주머니에 넣을 때는 캘린더 알림을 쓰세요.</p></section>
<section id="fresh"><h2>이번 주 AI 답에 새로 나온 가게 {len(fresh)}곳</h2><p>마실에 실린 가게 {len(shops)}곳 가운데, 앞선 3주에는 어느 AI도 꺼내지 않다가 {week} 주에 이름이 나온 곳입니다. 새로 문을 연 가게라는 뜻은 아닙니다.</p><ul class="near">{"".join(f'<li><a href="shop/{quote(s["slug"])}/">{h(s["name"])}</a><span>{GU[s["gu"]]} {h(s["dong"] or "")}</span></li>' for s in list({s['gu']: s for s in fresh}.values())[:8])}</ul><p class="src">GenRank.com에서 보기 <span>({week} 주 측정)</span><br><a href="https://www.genrank.com/ko-kr/c/places-dining">식당 순위</a> <a href="https://www.genrank.com/ko-kr/c/places-cafes">카페 순위</a></p></section>
<section><details><summary><h2>여섯 AI가 입을 모은 식당은 {fact['dining'][1] or '한'} 곳{'입니다' if fact['dining'][1] else '도 없습니다'}</h2></summary><p>‘성수 맛집 추천해 줘’처럼 서울 {len(GU)}개 지역의 맛집과 카페를 AI 여섯 곳에 4주 동안 매주 물은 기록을 셌습니다. 이름이 나온 식당 {fact['dining'][0]:,}곳 가운데 여섯 AI가 모두 꺼낸 곳은 {fact['dining'][1]}곳, 카페는 {fact['cafes'][0]:,}곳 가운데 {fact['cafes'][1]}곳입니다.</p>
<p>같은 AI도 매주 다르게 답합니다. 한 AI가 꺼낸 가게의 {fact['once']:.0%}는 네 번 중 한 번만 나왔고, 네 번 다 나온 가게는 {fact['all4']:.0%}입니다. 그래서 마실은 되도록 여러 AI가 함께 꺼낸 가게부터, AI가 추천한 식당과 카페가 걸어서 이어지는 곳만 씁니다. 이번 주 AI가 말한 가게 {st['all']:,}곳(식당과 카페를 따로 셈) 중 {st['all']-st['placed']:,}곳은 위치나 업종을 확신할 수 없어 뺐습니다.</p>
<p class="src">GenRank.com에서 보기 <span>({week} 주까지 4주)</span><br><a href="https://www.genrank.com/ko-kr/c/places-dining">식당 순위</a> <a href="https://www.genrank.com/ko-kr/c/places-cafes">카페 순위</a> <a href="https://www.genrank.com/ko-kr/q/places-dining--seoul-seongdong">질문 ‘성수 맛집 추천해 줘’</a></p></details></section>
<section><details><summary><h2>동네 {len(C)}곳</h2></summary>{listing}</details></section>
<section><details><summary><h2>AI에게 물은 질문 {len(asks)}개</h2></summary><p class="list">{" ".join(f'<a href="{p}">{h(t)}</a>' for p, t in asks)}</p></details></section>'''
    og.seoul('site/seoul.png', map(spot, dots), MW, MH)
    with open('site/seoul.png', 'rb') as f: body = body.replace('{seoul}', 'seoul.png?' + hashlib.md5(f.read()).hexdigest()[:8])
    with ProcessPoolExecutor(4) as pool: list(pool.map(og.draw, *zip(*pics)))
    lit = {(c['gu'], c['dong']) for *_, c in spots['시청역']}
    og.home('site/og.png', 'site/seoul.png', [(spot(vs[0]['cafe']['xy']), (vs[0]['gu'], vs[0]['dong']) in lit) for vs in C], ['몇 시까지', '돌아와야 하나요?'], [f'시청역에서 3시간이면 {len(lit)}곳', '밥 먹고 커피 마시고 돌아올', '서울 동네만 켭니다'])
    out = json.dumps(dict(week=week, net={k: net[k] for k in ('lines', 'names', 'edges', 'change')}, box=[*BOX, MW, MH], stations={s[0]: s[1] for s in stations}, courses=data), ensure_ascii=False, separators=(',', ':'))
    write('site/data.json', out)
    # 새 코드가 브라우저에 남은 옛 자료와 섞이지 않게 자료에도 판 번호를 붙인다
    ver = hashlib.md5((out + body + str(pages)).encode()).hexdigest()[:8]
    write('site/index.html', page(title, desc, body, head='<link rel="preconnect" href="https://api.open-meteo.com" crossorigin>', script=f'<script src="{asset("app.js")}" data-v="{ver}" onerror="document.documentElement.className=`off`"></script>'))
    for f in ('style.css', 'app.js'): shutil.copy(f'web/{f}', f'site/{f}')
    write('site/robots.txt', 'User-agent: *\nAllow: /\n' + (f'Sitemap: {SITE_URL}/sitemap.xml\n' if SITE_URL else ''))
    if SITE_URL: write('site/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + ''.join(f'<url><loc>{SITE_URL}/{quote(p)}</loc><lastmod>{week}</lastmod></url>' for p in [''] + [d['p'] for d in data] + [f'shop/{s}/' for s in shops] + [f'from/{n}/' for n in rank] + [p for p, _ in asks]) + '</urlset>')
    print(f'동네 {len(C)}곳, 코스 {sum(map(len, C))}개, 가게 {len(shops)}곳, 구 {len(by)}개, 측정 주 {week}', st, fact)

if __name__ == '__main__':
    assert facts({('dining', 1): {a: (1, 4) for a in AI.values()}, ('cafes', 2): {'Claude': (4, 4)}}) == {'dining': (1, 1), 'cafes': (1, 0), 'once': 6 / 7, 'all4': 1 / 7}
    assert excerpt('- **가나다**: 푸딩이 맛있기로 이름난 조용한 카페입니다. 주차는 어렵습니다.', '가나다') == '푸딩이 맛있기로 이름난 조용한 카페입니다.'
    X = lambda f, c: dict(food=dict(slug=f), cafe=dict(slug=c))
    assert variants(X('a', 'z'), [X('a', 'z'), X('b', 'z'), X('b', 'y'), X('a', 'y')]) == [X('a', 'z'), X('b', 'y')]
    assert excerpt('- **가나다**: 2위예요.\n- **라마바**: 면발이 좋다는 후기가 많은 집이에요.', '가나다') is None
    assert excerpt('- **가나다**\n  면발이 좋다는 후기가 많은 오래된 집이에요.', '가나다')
    assert excerpt('- [가나다](https://map.naver.com/p/1)\n면발이 좋다는 후기가 많은 오래된 집이에요. [1]', '가나다') == '면발이 좋다는 후기가 많은 오래된 집이에요.'
    assert excerpt('[1] [가나다](https://m.place.naver.com/1)\n[2] [라마바 오래된 국수집 본점](https://m.place.naver.com/2)', '가나다') is None
    assert excerpt('- **가나다**: 면발이 좋다는 후기가 많은 집이에요. 회식이라면 라마바국수도 좋아요.', '가나다', ['라마바국수']) == '면발이 좋다는 후기가 많은 집이에요.'
    assert excerpt('| 가나다 | 넓고 조용한 분위기의 카페 |', '가나다') is None
    main()
