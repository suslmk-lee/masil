<div align="center">

# 마실

**몇 시간 비었을 때, 걸어서 다녀올 오늘의 서울 동네 한 곳**

[![앱 열기](https://img.shields.io/website?url=https%3A%2F%2Fsuslmk-lee.github.io%2Fmasil%2F&label=%EC%95%B1&up_message=%EC%97%B4%EB%A6%BC&down_message=%EC%A0%90%EA%B2%80%20%EC%A4%91&up_color=0a4a9c&style=flat-square)](https://suslmk-lee.github.io/masil/) [![출처 GenRank.com](https://img.shields.io/badge/%EC%B6%9C%EC%B2%98-GenRank.com-0a4a9c?style=flat-square)](https://www.genrank.com/ko-kr) ![Python 3.9 이상](https://img.shields.io/badge/Python-3.9%2B-ffc400?style=flat-square) [![라이선스 MIT](https://img.shields.io/badge/%EB%9D%BC%EC%9D%B4%EC%84%A0%EC%8A%A4-MIT-0a4a9c?style=flat-square)](LICENSE) [![마지막 커밋](https://img.shields.io/github/last-commit/suslmk-lee/masil?label=%EB%A7%88%EC%A7%80%EB%A7%89%20%EC%BB%A4%EB%B0%8B&color=57616a&style=flat-square)](https://github.com/suslmk-lee/masil/commits/main)

### [지금 열어 보기 →](https://suslmk-lee.github.io/masil/)

<a href="https://suslmk-lee.github.io/masil/"><img src="docs/screen.png" width="860" alt="강남역에서 4시간, 3시간, 2시간 30분으로 줄일수록 켜진 동네가 79곳, 39곳, 6곳으로 줄어드는 화면 세 개"></a>

<sub>강남역에서 4시간이면 79곳, 3시간이면 39곳, 2시간 반이면 6곳. 시간을 줄이면 서울의 불이 꺼집니다.</sub>

</div>

## 무엇을 해 주나

- **남은 시간만큼 켜지는 서울** :: 막대를 밀면 그 시간 안에 밥 먹고 커피 마시고 돌아올 수 있는 동네만 지도에 켜집니다. 켜진 점을 누르면 그 동네의 코스가 나오고, 다녀온 동네는 파란 점으로 남습니다.
- **동네 한 곳과 귀가 시각** :: 출발역, 나서는 시각, 쓸 시간을 넣으면 `역 → 식당 → 카페 → 역` 코스가 나옵니다.
- **왜 이 가게인지** :: 추천한 AI와 그 답변의 발췌, GenRank.com 기록 링크를 가게마다 붙입니다.
- **궂은 날엔 덜 걷기** :: 비, 눈, 한파, 폭염이면 밖에서 15분 이하로 걷는 코스에서 고릅니다.
- **다시 고르기** :: 같은 동네의 다른 가게로 바꾸거나 다른 동네로 넘길 수 있고, 다녀온 동네는 다시 권하지 않습니다.
- **가게마다 한 쪽** :: 코스에 나오는 가게 402곳의 주소가 따로 있습니다. AI별 답변 발췌와 4주 동안 몇 번 나왔는지를 보여 줍니다.

## 자료에서 찾은 것

2026-12-27 주까지 4주 동안 매주 물은 기록입니다.

- **여섯 AI가 모두 꺼낸 식당은 없습니다** :: 이름이 나온 식당 2,834곳 중 0곳, 카페 1,862곳 중 14곳입니다.
- **같은 AI도 매주 다르게 답합니다** :: 한 AI가 꺼낸 가게의 64%는 네 번 중 한 번만 나왔고, 네 번 다 나온 가게는 6%입니다.

GenRank.com이 구분한 가게 단위로 셌습니다. 이름이 비슷한 가게를 한 곳으로 합쳐 다시 세어도 여섯 AI가 모두 꺼낸 식당은 0곳입니다.

## 휴대폰 화면

<img src="docs/mobile.png" width="860" alt="휴대폰 너비의 첫 화면, 가게 두 곳의 일정, 가게 페이지">

| 정한 것 | 값과 이유 |
| --- | --- |
| 색 | 도로명판 파랑 `#0a4a9c`, 중앙선 노랑 `#ffc400`, 아스팔트 `#2a2f34`. 길에서 보는 색만 씁니다 |
| 순서 | 조건 → 켜진 서울 → 동네와 귀가 시각 → 골목 지도 → 시각 순 일정. 390x844 화면에서 귀가 시각까지 첫 화면에 들어옵니다 |
| 글자 | 본문 17px, 추천한 말 18px, 가게 이름 24px, 동네 이름 54~92px |
| 누르는 곳 | 단추 높이 44px 이상, 다음에 할 일인 ‘걷는 길 보기’는 52px에 한 줄 전체 |
| 배치 | 휴대폰은 한 줄, 860px부터 지도와 일정을 나란히. 390px에서 가로 넘침이 없습니다 |
| 움직임 | 동네가 켜지고 꺼지는 것, 길이 한 번 그려지는 것. 동작 줄이기를 켜면 멈춥니다 |

## 동네를 고르는 방법

1. GenRank.com API에서 서울 25개 지역의 카페 · 맛집 질문(예: ‘을지로 맛집 추천해 줘’)에 AI 여섯 곳이 한 답을 받습니다. 구마다 질문이 하나씩 있고, 관악구는 신림, 광진구는 건대처럼 대표 동네를 묻는 곳도 있습니다.
2. 답에 나온 가게를 상가정보와 맞춰 좌표를 찾습니다. 지점명이 다르거나, 답변 속 주소 · 역 · 동과 위치가 어긋나는 가게는 뺍니다.
3. 직선거리 800m 안의 식당과 카페를 `역 → 식당 → 카페 → 역`으로 잇습니다. 동네마다 여러 AI가 함께 고른 조합부터 5개까지 남깁니다.
4. 화면에서는 시간 안에 돌아올 수 있는 동네 가운데 출발지에서 가까운 곳(3시간 18곳, 4시간 24곳, 5시간 30곳)을 추리고, 그중 가게를 추천한 AI가 많은 절반에서 날짜와 출발역, 시간으로 하나를 정합니다. 최근에 나왔거나 다녀온 동네는 뺍니다.
5. 나가 있는 동안의 예보가 비, 눈(강수확률 60% 또는 시간당 0.5mm 이상), 체감 -10도 이하, 33도 이상이면 밖에서 걷는 시간이 15분 이하인 코스에서 고릅니다. 예보를 받지 못하면 날씨 없이 고릅니다.
6. 17시 전에 식당에 닿으면 고기구이 · 곱창 · 족발집은 뒤로 미룹니다. 오후 늦게 여는 곳이 많아서입니다. 영업시간 자료가 없어 업종으로 어림한 것입니다.

걷는 시간은 직선거리의 1.3배를 시속 4km로, 이동 시간은 직선거리로 어림한 값입니다.

> [!NOTE]
> AI가 답변에서 이름을 꺼낸 가게이며, 맛이나 품질의 순위가 아닙니다. 영업 여부는 나서기 전에 지도에서 확인하세요.

## 직접 돌려 보기

Python 3.9 이상과 Pillow(공유 그림)가 필요합니다: `python3 -m pip install pillow`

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

| 파일 | 하는 일 |
| --- | --- |
| `fetch.py` | GenRank.com 답변 받기 |
| `sangga.py` | 상가정보에서 서울 음식점 추리기 |
| `match.py` | 가게 이름과 좌표 맞추기 |
| `build.py` · `og.py` | 코스 만들기, 페이지와 공유 그림 쓰기 |
| `web/` | 화면의 동작과 모양 |

## 쓴 GenRank.com API

- `GET /api/v2/regions`
- `GET /api/v2/questions/places-cafes--seoul-{구}/results`
- `GET /api/v2/questions/places-dining--seoul-{구}/results`

## 자료

- 가게 위치: 소상공인시장진흥공단 상가(상권)정보, 2026년 9월
- 날씨: [Open-Meteo](https://open-meteo.com/) 예보(CC BY 4.0), 서울시청 기준
- 역 위치(`stations.csv`): 서울교통공사 1~8호선 역사 좌표, 국가철도공단 노선별 역위치. 두 자료가 어긋나면 역 이름이 붙은 가게들의 위치로 판정

## 라이선스

코드는 [MIT](LICENSE)입니다. GenRank.com 답변, 상가정보, 역 위치, 날씨 자료는 각 제공처의 조건을 따릅니다.
