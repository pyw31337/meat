# 렛츠미트

한우 등심과 국내산 삼겹살의 판매가를 수집해 **100g당 가격**으로 비교하는 GitHub Pages 대시보드입니다.

<https://pyw31337.github.io/meat/>

## 데이터 원칙

- 이력의 기본 키는 `date + product_id`입니다. 같은 등급이라도 실제 상품 SKU가 다르면 별개로 기록합니다.
- 수집기는 같은 SKU를 하루에 한 번만 기록합니다.
- 이전 형식의 이력은 SKU가 없으므로 같은 날짜·상품명의 중복 행을 **최저 100g 단가** 한 건으로 정규화했습니다. 이후 수집분부터는 실제 메가마트 상품 ID를 보존합니다.
- 카드의 미니 그래프는 모든 상품에 공통인 최근 7일 축을 사용합니다. 수집되지 않은 날은 선을 이어 붙이지 않습니다.

CSV 형식:

```csv
date,product_id,product_name,price
2026-11-11,14120817,한우 등심 1++등급 구이용 (국내산) 600g,9300
```

## 로컬 실행

```bash
npm ci
npm run dev
```

검증:

```bash
npm test
npm run build
```

## 가격 수집

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python megamart_checker.py
```

macOS의 Homebrew Python은 시스템 패키지 설치가 차단될 수 있으므로, 로컬 수집은 프로젝트별 `.venv`를 사용합니다. `.venv`는 Git에 포함되지 않으며 새 Mac에서는 위 두 줄만 다시 실행하면 됩니다.

수집기는 `history/prices.csv`를 갱신합니다. 각 행에 메가마트 상품 ID를 함께 저장합니다. `NTFY_TOPIC` 또는 `RECEIVER_EMAIL`을 GitHub Actions secret으로 설정하면 기준 가격 이하 상품을 하루 한 번 통보할 수 있습니다. 브라우저 알림 권한만 요청하는 기능은 의도적으로 제거했습니다.

PWA 알림을 모든 설치 기기로 보내려면 [Web Push 서버 설정 문서](docs/web-push-setup.md)를 따라 `push-server/`를 HTTPS로 실행하고, Pages Secrets에 `VITE_PUSH_SUBSCRIBE_URL`과 `VITE_PUSH_VAPID_PUBLIC_KEY`를 추가합니다.

기존 이력만 별도로 정규화하려면 다음을 실행합니다.

```bash
python3 scripts/migrate_history.py
```

## 메가마트 HOT 세일 수집

`https://www.megamart.com/hotsale`의 행사 상품(약 600개)을 수집해 `data/hotsale_latest.json`과 `history/hotsale_prices.csv`에 일별로 누적합니다. 상품의 판매 단위(100g·100ml·개·마리·매 등)에서 100g/100ml 또는 1개 단가와 10g/10ml 단가를 계산합니다.

```bash
python3 scripts/collect_hotsale.py           # 오늘(KST) 수집
python3 scripts/collect_hotsale.py --dry-run # 파일 쓰기 없이 파싱만 확인
```

- 쿠팡 가격 비교는 추측하지 않습니다. 확인된 항목만 `data/hotsale_coupang.json`에 출처 URL·확인일·유사도와 함께 기록하고, 없으면 화면에서 `쿠팡 비교 대기`로 표시합니다. (2026-12-28 기준 쿠팡 직접 접속은 HTTP 403 차단 → 검색 색인으로 확인한 12개만 기록)
- 과거 `history/prices.csv` 행은 2026-12-28 사용자 지시로 제외한 4종 삼겹살(꽃삼겹살·포크밸리·흑돼지·제주)의 행도 삭제하지 않고 보존합니다. 표시·집계 단계에서만 거릅니다.

## 배포

`main` 브랜치에 push하면 Pages workflow가 의존성 설치, 단위 테스트, Vite 빌드를 차례로 수행한 뒤 `dist/`만 배포합니다. 수집 이력이 갱신되면 같은 흐름으로 대시보드에 반영됩니다.
