#!/usr/bin/env python3
"""렛츠미트 실행 관측 원장 — 메가마트 가격 기록과 KAMIS 소매가 기준표를 실제로 열어 세고,
기준표의 기준일(신선도)을 함께 남긴다.

2026-12-07 확인: data/kamis_benchmark.json 은 정기 수집 작업이 없어 12-03 에 만든 파일이 그대로였다.
같은 날 KAMIS 사이트의 소비자가격 기준일도 2026.12.03 이어서, 3~4일 지연은 주말·공휴일 발행 주기와 겹친 값이다.
그래도 파일이 언제 것인지 원장에 남겨야 허브·관리 화면이 '오래된 기준'을 알아본다.
"""
import csv, hashlib, json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
now = datetime.now(timezone.utc)
source = ROOT / "history" / "prices.csv"
with source.open(newline="", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))
if not rows:
    raise RuntimeError("prices.csv has no persisted rows")
keys = {(row.get("date"), row.get("product_id")) for row in rows}
latest_date = max(row.get("date") or "" for row in rows)
latest_rows = [row for row in rows if row.get("date") == latest_date]
kamis_path = ROOT / "data" / "kamis_benchmark.json"
kamis_data = json.loads(kamis_path.read_text(encoding="utf-8")) if kamis_path.exists() else {}
kamis_cnt = (kamis_data.get("counts") or {}).get("kamis_retail_rows", 0)
mm_vs_kamis = len(kamis_data.get("megamart_vs_kamis") or [])

benchmarks = (kamis_data.get("livestock_benchmarks") or []) + (kamis_data.get("produce_benchmarks") or [])
bench_dates = sorted({str(b.get("latest_date")) for b in benchmarks if b.get("latest_date")})
bench_latest = bench_dates[-1] if bench_dates else None
bench_age_days = None
if bench_latest:
    try:
        bench_age_days = round((now - datetime.fromisoformat(bench_latest + "T00:00:00+09:00")).total_seconds() / 86400, 1)
    except ValueError:
        bench_age_days = None
generated_at = kamis_data.get("generated_at")
kamis_file_age_hours = None
if generated_at:
    try:
        kamis_file_age_hours = round((now - datetime.fromisoformat(str(generated_at).replace("Z", "+00:00"))).total_seconds() / 3600, 1)
    except ValueError:
        pass
# 주말·공휴일에는 KAMIS 소매가가 새로 나오지 않는다 — 4일까지는 지연으로 보지 않는다.
kamis_stale = bool(bench_age_days is not None and bench_age_days > 4)
quality_issues = (0 if len(keys) == len(rows) else len(rows) - len(keys)) + (1 if kamis_stale else 0)

payload = {
    "schema": "lets_observability_v1", "run_id": f"meat-{now.strftime('%Y%m%dT%H%M%SZ')}", "observed_at": now.isoformat(),
    "service_id": "meat", "source": "megamart + kamis.or.kr",
    "stages": {
        "collect": {"status": "success", "ok": len(rows) + kamis_cnt, "external_fetched": kamis_cnt, "ledger_verified": len(rows), "artifact": True},
        "analyze": {"status": "success" if mm_vs_kamis else "not_started", "ok": mm_vs_kamis or None,
                    "detail": f"메가마트 {len(rows)}건 × KAMIS 기준 {kamis_cnt}행 교차 {mm_vs_kamis}건"},
        "quality": {"status": "success" if not quality_issues else "attention", "quality_issue_count": quality_issues,
                    "detail": "; ".join(filter(None, [
                        f"중복 기록 {len(rows) - len(keys)}건" if len(keys) != len(rows) else None,
                        f"KAMIS 기준일 {bench_latest}({bench_age_days}일 전)" if kamis_stale else None])) or "문제 없음"},
        "publish": {"status": "success", "artifact": True},
        "kamis": {"status": "stale" if kamis_stale else ("success" if kamis_cnt else "missing"),
                  "benchmark_date": bench_latest, "age_days": bench_age_days,
                  "file_generated_at": generated_at, "file_age_hours": kamis_file_age_hours,
                  "detail": "KAMIS Open-API 인증키 미설정으로 정기 수집 미연결 — data/kamis_benchmark.json 은 마지막 생성 파일 그대로" if kamis_file_age_hours and kamis_file_age_hours > 48 else "기준표 최신"},
    },
    "counts": {"records": len(rows), "unique_records": len(keys), "kamis_retail_rows": kamis_cnt, "megamart_vs_kamis": mm_vs_kamis,
               "kamis_benchmark_rows": len(benchmarks), "kamis_latest_date": bench_latest, "kamis_age_days": bench_age_days,
               "increment": len(latest_rows), "increment_date": latest_date},
    "artifacts": {"history": hashlib.sha256(source.read_bytes()).hexdigest(),
                  "kamis": hashlib.sha256(kamis_path.read_bytes()).hexdigest() if kamis_path.exists() else ""},
    "note": "Persisted MegaMart price history cross-validated against aT KAMIS retail benchmark (KAMIS 기준일과 경과일을 함께 기록).",
}
out = ROOT / "data" / "observability" / "latest.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Price history rows observed: {len(rows)} · KAMIS 기준일 {bench_latest}({bench_age_days}일 전, 파일 {kamis_file_age_hours}시간 전 생성)")
