# Workflow handoff

- Canonical handoff: https://github.com/pyw31337/macmini-workflow-handoff
- Read the canonical repository `AGENTS.md` and latest `inventory/workflows.json` before changing automated jobs.
- Any change to `.github/workflows/`, collection cadence, deployment triggers, secrets names, or local scheduler replacements must update this file and the canonical handoff repository in the same change.
- Never commit secret values, `.env` files, tokens, cookies, or machine-specific paths.

The authoritative workflow files remain in this repository under `.github/workflows/`. GitHub-hosted Actions do not depend on the old Mac.

## 2026-11-18 operational update

- `pages.yml` retains its existing `push` and manual triggers and now also deploys after a successful `Megamart Price Monitor` run. This is required because a `GITHUB_TOKEN` push from the collector does not trigger another workflow.
- Pages waits briefly after uploading its artifact to avoid the intermittent Actions artifact-registration race seen on `workflow_run` deployments. The monitor uses a non-cancelling concurrency group so scheduled runs cannot race while pushing data commits.
- The monitor now publishes history, notification health, and the observability ledger in one commit, with three fetch/rebase/push attempts. This avoids the former two-commit race and preserves data publication if notification delivery fails.
- `health_monitor.yml` runs hourly and after successful collection/Pages runs. It checks local history freshness, public Pages freshness, and notification health; failures are written to the Actions summary and sent through `NTFY_TOPIC` when available.
- The health monitor stores a 14-day report artifact and performs bounded remediation: stale local history can trigger one collector run (only when no recent collector run exists), and stale Pages can trigger a publication run. It never changes secrets, thresholds, or source data automatically.
- `megamart_monitor.yml` records non-secret notification health in `history/notification_status.json` and emits a visible workflow error when eligible prices are found but all configured channels fail. Data collection and history commits continue even when notification delivery fails.
- Notification secret names are `RECEIVER_EMAIL`, `NTFY_TOPIC`, `WEB_PUSH_DISPATCH_URL`, and `WEB_PUSH_DISPATCH_TOKEN`; values remain in GitHub Actions Secrets only.

## 2026-12-14 operational update

- `megamart_monitor.yml` now runs `scripts/validate_collection_contract.py` in shadow mode after every non-cancelled collection cycle, including collector failures. It validates today's 11-product projection from `contracts/collection_contract.json`, the 0.35/3.0 median price guard, and -10% warning / -20% hold drop decisions without blocking collection.
- The validator writes `data/observability/collection_contract_status.json`. Successful cycles publish it with the collected data; failure cycles commit only that status file so partial price or analytics data is never shipped.

## 2026-12-28 operational update (contract catalog fix — no workflow change)

- MegaMart hides sold-out SKUs from search, so the fixed `expected_product_count: 11` produced a permanent `today_row_count_mismatch` (actual 10 on 2026-12-28). Verified on megamart.com product pages at 2026-12-28 10:20 KST: `09002692` and `09161924` are `soldOut='Y'` (품절); the other 10 SKUs are `soldOut='N'` and appear in the search API.
- `contracts/collection_contract.json` now carries `projection.tracked_catalog`: 10 `required` SKUs that must appear every day, plus 2 `stock_dependent` SKUs that may be absent when sold out. `expected_product_count` is the required minimum (10); the maximum tracked set is 12.
- `scripts/validate_collection_contract.py` reports `required_product_missing` as a violation, records absent stock-dependent SKUs in `stock_dependent_missing` (visible, not silently normalized), and flags unknown SKUs as `untracked_product_id` warnings. Contracts without a catalog keep the old fixed-count check.
- KAMIS: `data/kamis_benchmark.json` is still the one-off 2026-12-03 file (livestock 기준일 2026-12-01, produce 2026-12-02). There is no KAMIS collector in this repository and no scheduled job; the KAMIS Open-API (`kamis.or.kr/service/price/xml.do`, `p_cert_key`/`p_cert_id`) requires a key issued to the user, and kamis.or.kr was unreachable (TCP 80/443 timeout) from the workspace on 2026-12-28. Until the key is available the site states the KAMIS 기준일 on the home cards and MyPage, and the observability ledger records the missing key as the reason.


## 2026-12-28 operational update (핫세일 분류·4종 삼겹살 제외 — 이 PR은 `.github/workflows/`를 수정하지 않음)

- `scripts/collect_hotsale.py`가 `https://www.megamart.com/hotsale`의 전시 검색 API(`/api/search/exhibition`, `cornType=hotsale`)로 행사 상품 전체(628개)를 수집해 `data/hotsale_latest.json`·`history/hotsale_prices.csv`에 기록한다. 스크립트는 새 워크플로가 없어도 수동 실행(`python3 scripts/collect_hotsale.py`)이 가능하다.
- 일일 자동 수집을 연결하려면 별도 워크플로(`.github/workflows/hotsale_monitor.yml`)를 추가해야 하며, 정확한 YAML은 PR 본문에 복사용 스니펫으로 적었다. 워크플로 파일이 레포에 반영될 때 이 문서와 `pyw31337/macmini-workflow-handoff`의 `inventory/workflows.json`을 함께 갱신한다.
- `contracts/collection_contract.json`의 `tracked_catalog`에서 꽃삼겹살(14144899)·포크밸리(05637010)·흑돼지(09003415)·제주(03312834) 4종을 `excluded`로 옮겼다. `required`는 6종, `stock_dependent`는 2종 그대로이며 최대 추적은 8종이다. validator는 `excluded` SKU를 당일 투영에서 제외하므로 과거 CSV 행을 지우지 않아도 경고가 나지 않는다.
