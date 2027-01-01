# 마실

출발역과 쓸 수 있는 시간을 넣으면, 걸어서 밥 먹고 커피 마시고 돌아올 서울 동네를 하루 한 곳 골라 줍니다.

바로 쓰기: https://suslmk-lee.github.io/masil/

출처: [GenRank.com](https://www.genrank.com/ko-kr)

## 동네를 고르는 방법

1. GenRank.com API에서 서울 25개 구의 카페 · 식당 질문에 AI 여섯 곳이 한 답을 받습니다.
2. 답에 나온 가게를 상가정보와 맞춰 좌표를 찾습니다. 지점명이 다르거나, 답변 속 주소 · 역 · 동과 위치가 어긋나는 가게는 뺍니다.
3. 직선거리 800m 안의 식당과 카페를 `역 → 식당 → 카페 → 역`으로 잇습니다. 동네마다 여러 AI가 함께 고른 조합부터 5개까지 남깁니다.
4. 화면에서는 시간 안에 돌아올 수 있는 동네 가운데 출발지에서 가까운 곳(3시간 18곳, 4시간 24곳, 5시간 30곳)을 추리고, 그중 추천한 AI가 많은 절반에서 날짜와 출발역, 시간으로 하나를 정합니다. 최근에 나왔거나 다녀온 동네는 뺍니다.

5. 나가 있는 동안의 예보가 비, 눈(강수확률 60% 또는 시간당 0.5mm 이상), 체감 -10도 이하, 33도 이상이면 밖에서 걷는 시간이 15분 이하인 코스에서 고릅니다. 예보를 받지 못하면 날씨 없이 고릅니다.

걷는 시간은 직선거리의 1.3배를 시속 4km로, 이동 시간은 직선거리로 어림한 값입니다.

## 실행

Python 3.9 이상이 필요합니다. `python3 -m pip install pillow`가 필요합니다(공유 그림).

1. [API 키](https://www.genrank.com/api-key)를 받아 `.env`에 `GENRANK_API_KEY=...`로 적습니다.
2. [상가(상권)정보](https://www.data.go.kr/data/15083033/fileData.do) 압축 파일을 받습니다.

```sh
python3 fetch.py                    # GenRank 답변 받기 (이번 주 것이 있으면 건너뜀)
python3 sangga.py 받은파일.zip      # 서울 음식점만 추리기 (분기에 한 번)
python3 match.py                    # 구별 매칭률 보기 (선택)
python3 build.py                    # site/ 만들기. 공개할 때는 SITE_URL=https://... 를 앞에 붙임
python3 -m http.server 8791 -d site # http://localhost:8791
```

GenRank 한국 지수는 매주 바뀝니다. 새 주가 나오면 `fetch.py`와 `build.py`를 다시 실행합니다.

## 쓴 GenRank.com API

- `GET /api/v2/regions`
- `GET /api/v2/questions/places-cafes--seoul-{구}/results`
- `GET /api/v2/questions/places-dining--seoul-{구}/results`

## 자료

- 가게 위치: 소상공인시장진흥공단 상가(상권)정보, 2026년 9월
- 날씨: [Open-Meteo](https://open-meteo.com/) 예보(CC BY 4.0), 서울시청 기준
- 역 위치(`stations.csv`): 서울교통공사 1~8호선 역사 좌표, 국가철도공단 노선별 역위치. 두 자료가 어긋나면 역 이름이 붙은 가게들의 위치로 판정
