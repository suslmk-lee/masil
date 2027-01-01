"""GenRank.com 에서 서울 25개 구의 카페 · 식당 추천을 받아 data/ 에 저장한다. 이번 주 것이 있으면 다시 받지 않는다."""
import datetime as dt, http.client, json, os, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = 'https://www.genrank.com/api/v2/'
CATS = ('cafes', 'dining')

def key():
    if k := os.environ.get('GENRANK_API_KEY'): return k
    for line in open('.env', encoding='utf8') if os.path.exists('.env') else ():
        if line.startswith('GENRANK_API_KEY='): return line.split('=', 1)[1].strip().strip('"\'')
    raise SystemExit('GENRANK_API_KEY 가 없습니다. .env 를 확인하세요.')

def get(path):
    req = urllib.request.Request(API + path, headers={'Authorization': 'Bearer ' + key(), 'User-Agent': 'masil/1.0'})
    for _ in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r: return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503): raise
            reset = float(e.headers.get('x-ratelimit-reset') or 0) - time.time()
            time.sleep(min(max(reset, 5), 65))
            why = e
        except (OSError, http.client.IncompleteRead) as e: why = e; time.sleep(5)  # 연결이 끊기거나 늦을 때
    raise SystemExit(f'GenRank API 에서 받지 못했습니다. 연결과 한도를 확인하세요: {path} ({why})')

def week():
    """이번 주 일요일(KST). GenRank 한국 지수의 주 시작일."""
    d = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date()
    return str(d - dt.timedelta(days=(d.weekday() + 1) % 7))

def save(path, d):
    with open(path + '.tmp', 'w', encoding='utf8') as f: json.dump(d, f, ensure_ascii=False)
    os.replace(path + '.tmp', path)

def one(job):
    cat, gu = job; path = f'data/r-{cat}-{gu}.json'
    if os.path.exists(path) and json.load(open(path, encoding='utf8'))['week_start'] == week(): return 0
    save(path, get(f'questions/places-{cat}--seoul-{gu}/results?language=ko')); return 1

if __name__ == '__main__':
    os.makedirs('data', exist_ok=True)
    save('data/regions.json', get('regions?language=ko'))
    gus = [r['slug'][6:] for r in json.load(open('data/regions.json', encoding='utf8'))['regions'] if r['slug'].startswith('seoul-')]
    with ThreadPoolExecutor(4) as ex: n = sum(ex.map(one, [(c, g) for g in gus for c in CATS]))
    print(f'{len(gus)}개 구, 새로 받은 질문 {n}개, 이번 주 {week()}')
