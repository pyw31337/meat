#!/usr/bin/env python3
"""Integrate MegaMart historical price ledger (history/prices.csv) with aT KAMIS
retail & livestock benchmarks into buy-timing & price-spread analytics."""
from __future__ import annotations

import csv
import json
import re
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import median
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]

# Price-contamination guard (shared rule): a per-100g price outside
# 0.35x-3.0x of the product's median is a parsing error, not a sale.
# A half-price event (~0.5x of the median) is kept.
PRICE_GUARD_MIN_RATIO = 0.35
PRICE_GUARD_MAX_RATIO = 3.0

# Buy-signal guards. A price at/near its all-time high is not a "low",
# however favourable a benchmark comparison looks, and a signal whose
# basis date is more than a week old must not be shown as current.
NEAR_HIST_MAX_RATIO = 0.98
SIGNAL_MAX_AGE_DAYS = 7

SIGNAL_STRONG_BUY = "적극매수(저점·전국소매평균 대비 유리)"
SIGNAL_BUY = "매수적정"
SIGNAL_WATCH = "관망"
SIGNAL_WATCH_NEAR_MAX = "관망(역대 최고가 부근)"
SIGNAL_STALE = "기준일 오래됨"
SIGNAL_NO_DATE = "기준일 없음"


def filter_price_outliers(
    by_pid: dict[str, list[dict[str, Any]]],
) -> dict[str, list[dict[str, Any]]]:
    cleaned: dict[str, list[dict[str, Any]]] = {}
    for pid, series in by_pid.items():
        reference = median(item["price_per_100g"] for item in series)
        kept = [
            item for item in series
            if reference * PRICE_GUARD_MIN_RATIO
            <= item["price_per_100g"]
            <= reference * PRICE_GUARD_MAX_RATIO
        ]
        if kept:
            cleaned[pid] = kept
    return cleaned


def parse_date(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None


def spread_pct(current: float, benchmark: Any) -> float | None:
    """Signed % of current vs benchmark: negative only when current is cheaper.

    Always recomputed from the current price. The precomputed
    diff_vs_kamis_pct in kamis_benchmark.json was calculated from the
    MegaMart price on the benchmark collection date, so reusing it after
    the price moves can flip the sign (e.g. a price above the benchmark
    still showing a negative spread).
    """
    if not isinstance(benchmark, (int, float)) or benchmark <= 0:
        return None
    return round((current - benchmark) / benchmark * 100, 1)


def _is_fresh(basis: date | None, reference: date) -> bool:
    return basis is not None and 0 <= (reference - basis).days <= SIGNAL_MAX_AGE_DAYS


def classify_buy_signal(
    *,
    latest_price: float,
    hist_max: float,
    latest_date: date | None,
    today: date,
    spread_vs_30d_pct: float,
    spread_vs_kamis_pct: float | None,
    kamis_benchmark_date: date | None,
) -> str:
    # Stale basis: never present an old observation as a current signal.
    # 기준일은 신호 문구에 끼워 넣지 않고 signal_as_of 필드로 따로 둔다.
    if latest_date is None:
        return SIGNAL_NO_DATE
    if not _is_fresh(latest_date, today):
        return SIGNAL_STALE
    # All-time-high guard: no low/strong-buy (or buy) signal near the max.
    if hist_max > 0 and latest_price >= hist_max * NEAR_HIST_MAX_RATIO:
        return SIGNAL_WATCH_NEAR_MAX
    # A stale KAMIS benchmark cannot support a signal; ignore its spread
    # (the caller still reports the recomputed value with its date).
    kamis_pct = (
        spread_vs_kamis_pct
        if _is_fresh(kamis_benchmark_date, latest_date)
        else None
    )
    spreads = [spread_vs_30d_pct] + ([] if kamis_pct is None else [kamis_pct])
    # A buy signal needs every usable comparison to agree it is not
    # expensive; one favourable spread must not override a positive one.
    if all(s <= 0 for s in spreads) and (
        spread_vs_30d_pct <= -8 or (kamis_pct is not None and kamis_pct <= -10)
    ):
        return SIGNAL_STRONG_BUY
    if all(s <= 0 for s in spreads):
        return SIGNAL_BUY
    return SIGNAL_WATCH


# 2026-12-28 사용자 지시로 보드에서 제외한 4종 삼겹살 (과거 CSV 행은 보존).
EXCLUDED_PORK_IDS = {"14144899", "05637010", "09003415", "03312834"}
EXCLUDED_PORK_WORDS = ("꽃 삼겹살", "꽃삼겹살", "포크밸리", "흑돼지", "흑삼겹살")


def is_excluded_pork_row(product_id: str, name: str) -> bool:
    if str(product_id).strip() in EXCLUDED_PORK_IDS:
        return True
    if any(word in name for word in EXCLUDED_PORK_WORDS) and "삼겹살" in name:
        return True
    return "제주" in name and "삼겹살" in name


GRADE_RE = re.compile(r"(1\+\+|1\+|1|2|3)\s*등급")
KAMIS_STALE_DAYS = 4


def _grade_of(text: Any) -> str | None:
    m = GRADE_RE.search(str(text or ""))
    return m.group(1) if m else None


def correct_kamis_grade_match(match: dict[str, Any], product_name: Any, unit_price: Any, benchmarks: list[dict[str, Any]]) -> dict[str, Any]:
    if not match:
        return match
    product_grade = _grade_of(product_name)
    bench_grade = _grade_of(match.get("kamis_benchmark_name"))
    if not product_grade or not bench_grade or product_grade == bench_grade:
        return match
    target = re.sub(r"\([^)]*등급\)", f"({product_grade}등급)", str(match.get("kamis_benchmark_name") or ""))
    row = next((r for r in benchmarks if r.get("product_name") == target), None)
    if not row or not row.get("price_latest"):
        return {}
    corrected = dict(match)
    corrected["kamis_benchmark_name"] = target
    corrected["kamis_benchmark_price_per_100g"] = row["price_latest"]
    corrected["kamis_benchmark_date"] = row.get("latest_date") or match.get("kamis_benchmark_date")
    corrected["spread_vs_kamis_pct"] = spread_pct(unit_price, row["price_latest"]) if unit_price else None
    corrected["grade_match_corrected"] = True
    return corrected


def benchmark_age_days(value: Any, today: date) -> int | None:
    try:
        parsed = date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None
    return max(0, (today - parsed).days)


# ── 표시용 상품명 정규화 (lets docs/DATA_DISPLAY_STANDARD.md §5 축산물) ─────────────
GRADE_TOKEN_RE = re.compile(r"(1\+\+|1\+|1|2|3)\s*등급")
ORIGIN_RE = re.compile(r"\((국내산|수입산|미국산|호주산|캐나다산|스페인산|칠레산|독일산|덴마크산|네덜란드산|브라질산|우루과이산|뉴질랜드산|멕시코산|오스트리아산)\)")
WEIGHT_RE = re.compile(r"\(?\s*(\d+(?:\.\d+)?)\s*(kg|g)\s*(?:팩|박스|개|개입)?\s*\)?", re.IGNORECASE)


def normalize_weight(number: float, unit: str) -> str:
    """중량 표기 통일: 1,000g 이상은 kg, 괄호·'팩' 꼬리표 제거 — (1kg팩) → 1kg, (100g) → 100g."""
    grams = number * 1000 if str(unit).lower() == "kg" else number
    if grams >= 1000:
        value = grams / 1000
        text = f"{value:.1f}".rstrip("0").rstrip(".")
        return f"{text}kg"
    return f"{int(grams)}g" if grams == int(grams) else f"{grams:g}g"


def normalize_product_name(name: str) -> str:
    """수집 상품명을 표준 슬롯 순서(품명 · 등급 · 원산지 · 중량)로 정리한다.

    `[1++등급] 한우 등심 구이용 (국내산) 600g` → `한우 등심 구이용 1++등급 (국내산) 600g`
    `1등급 한우 냉장 등심 구이용 (국내산) 1kg` → `한우 냉장 등심 구이용 1등급 (국내산) 1kg`
    `돼지 삼겹살 (1kg팩)` → `돼지 삼겹살 1kg`
    """
    s = re.sub(r"\s+", " ", str(name or "")).strip()
    if not s:
        return ""
    grade = ""
    m = re.match(r"^\[([^\]]+)\]\s*", s)
    if m and "등급" in m.group(1):
        grade = m.group(1).strip()
        s = s[m.end():].strip()
    gm = GRADE_TOKEN_RE.search(s)
    if gm:
        grade = grade or f"{gm.group(1)}등급"
        s = (s[:gm.start()] + " " + s[gm.end():]).strip()
    origins = [om.group(1) for om in ORIGIN_RE.finditer(s)]
    if origins:
        s = ORIGIN_RE.sub(" ", s)
    weights = [normalize_weight(float(wm.group(1)), wm.group(2)) for wm in WEIGHT_RE.finditer(s)]
    if weights:
        s = WEIGHT_RE.sub(" ", s)
    base = re.sub(r"\s+", " ", s).strip()
    pieces = [base, grade, f"({origins[0]})" if origins else "", weights[0] if weights else ""]
    return " ".join(piece for piece in pieces if piece).strip() or str(name).strip()


def _row_priority(item: dict[str, Any]) -> tuple[int, str]:
    """같은 날짜에 두 상품 ID(legacy·현재 SKU)가 겹치면 현재 SKU(숫자 ID)를 남긴다."""
    pid = str(item.get("product_id") or "")
    return (1 if pid.isdigit() else 0, item.get("date") or "")


def main() -> int:
    csv_path = ROOT / "history" / "prices.csv"
    kamis_path = ROOT / "data" / "kamis_benchmark.json"
    if not csv_path.exists():
        raise RuntimeError("history/prices.csv missing")

    with csv_path.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    # 같은 SKU가 이름을 바꾼 경우(돼지 냉장 삼겹살 → 한돈 냉장 삼겹살)가 있으므로
    # 숫자 SKU 는 가장 최근 이름 하나로 표시 이름을 고정한다.
    latest_display_by_id: dict[str, tuple[str, str]] = {}
    for row in rows:
        name = str(row.get("product_name") or row.get("name") or "")
        product_id = str(row.get("product_id") or name)
        if not product_id.isdigit():
            continue
        date = row.get("date") or ""
        prev = latest_display_by_id.get(product_id)
        if prev is None or date >= prev[0]:
            latest_display_by_id[product_id] = (date, normalize_product_name(name))

    # 표시 이름 기준으로 묶는다 — 같은 이름의 legacy 행과 현재 SKU 행은 한 상품으로 합친다.
    by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        try:
            p100 = float(row.get("price") or 0)
        except ValueError:
            continue
        if p100 <= 0:
            continue
        name = str(row.get("product_name") or row.get("name") or "")
        product_id = str(row.get("product_id") or name)
        if is_excluded_pork_row(product_id, name):
            continue
        cat = "한우" if "한우" in name else ("한돈·돼지" if ("삼겹" in name or "돼지" in name or "한돈" in name) else "기타축산")
        display = latest_display_by_id[product_id][1] if product_id in latest_display_by_id else normalize_product_name(name)
        by_name[display].append({
            "date": row.get("date") or "",
            "product_id": product_id,
            "name": name,
            "category": cat,
            "price_per_100g": round(p100, 1),
        })

    by_name = filter_price_outliers(by_name)

    kamis = json.loads(kamis_path.read_text(encoding="utf-8")) if kamis_path.exists() else {}
    kamis_matches = {str(m.get("megamart_id") or m.get("megamart_name")): m for m in (kamis.get("megamart_vs_kamis") or [])}

    now = datetime.now(KST)
    today = now.date()
    product_analytics = []
    buy_now_count = 0
    for display_name, series in by_name.items():
        # 같은 날짜가 두 번 나오면(legacy + 현재 SKU) 한 번만, 현재 SKU를 우선한다.
        dedup: dict[str, dict[str, Any]] = {}
        for item in series:
            prev = dedup.get(item["date"])
            if prev is None or _row_priority(item) > _row_priority(prev):
                dedup[item["date"]] = item
        series = [dedup[key] for key in sorted(dedup)]
        if not series:
            continue
        latest = series[-1]
        p100_list = [s["price_per_100g"] for s in series]
        avg_30 = round(sum(p100_list[-30:]) / len(p100_list[-30:]), 1)
        avg_7 = round(sum(p100_list[-7:]) / len(p100_list[-7:]), 1)
        hist_min = min(p100_list)
        hist_max = max(p100_list)

        source_ids = sorted({str(s["product_id"]) for s in series})
        raw_names = sorted({str(s["name"]) for s in series})
        # KAMIS 대조는 현재 SKU ID와 원문 상품명 후보를 모두 살펴본다.
        km: dict[str, Any] = {}
        for key in list(reversed(source_ids)) + list(reversed([s["name"] for s in series])):
            km = kamis_matches.get(key) or {}
            if km:
                break
        km = correct_kamis_grade_match(km, latest["name"], latest["price_per_100g"], kamis.get("livestock_benchmarks") or [])
        kamis_100 = km.get("kamis_benchmark_price_per_100g")
        kamis_benchmark_date = parse_date(km.get("kamis_benchmark_date"))
        kamis_age_days = benchmark_age_days(km.get("kamis_benchmark_date"), today)
        latest_date = parse_date(latest["date"])
        # Recompute from the current price; never trust the stored
        # diff_vs_kamis_pct, which reflects an older MegaMart price.
        spread_vs_kamis_pct = spread_pct(latest["price_per_100g"], kamis_100)
        spread_vs_30d_pct = round((latest["price_per_100g"] - avg_30) / avg_30 * 100, 1) if avg_30 else 0.0

        signal = classify_buy_signal(
            latest_price=latest["price_per_100g"],
            hist_max=hist_max,
            latest_date=latest_date,
            today=today,
            spread_vs_30d_pct=spread_vs_30d_pct,
            spread_vs_kamis_pct=spread_vs_kamis_pct,
            kamis_benchmark_date=kamis_benchmark_date,
        )
        if signal == SIGNAL_STRONG_BUY:
            buy_now_count += 1

        product_id = latest["product_id"] if str(latest["product_id"]).isdigit() else (source_ids[0] if source_ids else latest["product_id"])
        product_analytics.append({
            "product_id": product_id,
            "source_ids": source_ids,
            "name": display_name,
            "raw_names": raw_names,
            "category": latest["category"],
            "latest_date": latest["date"],
            "latest_100g_krw": latest["price_per_100g"],
            "observations": len(series),
            "avg_7d_100g_krw": avg_7,
            "avg_30d_100g_krw": avg_30,
            "hist_min_100g_krw": hist_min,
            "hist_max_100g_krw": hist_max,
            "spread_vs_30d_pct": spread_vs_30d_pct,
            "kamis_match": km.get("kamis_benchmark_name"),
            "kamis_national_100g_krw": kamis_100,
            "kamis_benchmark_date": km.get("kamis_benchmark_date"),
            "kamis_benchmark_stale": bool(km) and not (
                latest_date is not None
                and _is_fresh(kamis_benchmark_date, latest_date)
            ),
            "spread_vs_kamis_pct": spread_vs_kamis_pct,
            "kamis_benchmark_age_days": kamis_age_days,
            "kamis_benchmark_stale_by_age": kamis_age_days is not None and kamis_age_days > KAMIS_STALE_DAYS,
            "kamis_grade_match_corrected": bool(km.get("grade_match_corrected")),
            "signal_as_of": latest["date"],
            "signal_stale": not _is_fresh(latest_date, today),
            "buy_signal": signal,
        })

    signal_rank = {SIGNAL_STRONG_BUY: 0, SIGNAL_BUY: 1}
    product_analytics.sort(key=lambda x: (
        signal_rank.get(x["buy_signal"], 2),
        x["spread_vs_kamis_pct"] if x["spread_vs_kamis_pct"] is not None else 999,
        x["spread_vs_30d_pct"],
    ))
    payload = {
        "schema": "letsmeat.integrated_analytics.v1",
        "generated_at": now.isoformat(),
        "summary": {
            "total_history_rows": len(rows),
            "unique_products_analyzed": len(product_analytics),
            "kamis_retail_benchmarks": (kamis.get("counts") or {}).get("kamis_retail_rows", 0),
            "kamis_matched_products": len(kamis_matches),
            "buy_now_recommended_count": buy_now_count,
        },
        "top_buy_opportunities": [
            p for p in product_analytics
            if p["buy_signal"] in (SIGNAL_STRONG_BUY, SIGNAL_BUY)
        ][:15],
        "products": product_analytics,
    }
    out = ROOT / "data" / "integrated_meat_analytics.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] integrated_meat_analytics.json: products={len(product_analytics)}, buy_now={buy_now_count}, history_rows={len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
