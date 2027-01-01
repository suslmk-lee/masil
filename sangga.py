"""상가(상권)정보 zip 에서 서울 음식점만 data/seoul-food.csv 로 추린다. 실행: python3 sangga.py 받은파일.zip"""
import csv, io, sys, zipfile

KEEP = ['상호명', '지점명', '상권업종중분류명', '상권업종소분류명', '시군구명', '행정동명', '도로명주소', '지번주소', '경도', '위도']
z = zipfile.ZipFile(sys.argv[1])
for i in z.infolist():
    if i.is_dir() or not i.filename.endswith('.csv'): continue
    with z.open(i) as f:
        r = csv.DictReader(io.TextIOWrapper(f, 'utf-8-sig', newline='')); first = next(r)
        if not first['시도명'].startswith('서울'): continue
        with open('data/seoul-food.csv', 'w', newline='', encoding='utf8') as o:
            w = csv.DictWriter(o, KEEP, extrasaction='ignore'); w.writeheader(); n = 0
            for row in (x for part in ([first], r) for x in part):
                if row['상권업종대분류명'] == '음식': w.writerow(row); n += 1
        print('서울 음식점', n); break
else: raise SystemExit('서울 파일을 찾지 못했습니다.')
