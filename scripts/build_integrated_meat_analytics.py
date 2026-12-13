#!/usr/bin/env python3
"""Integrate MegaMart historical price ledger (history/prices.csv) with aT KAMIS
retail & livestock benchmarks into buy-timing & price-spread analytics."""
from __future__ import annotations

import csv
import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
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


def main() -> int:
    csv_path = ROOT / "history" / "prices.csv"
    kamis_path = ROOT / "data" / "kamis_benchmark.json"
    if not csv_path.exists():
        raise RuntimeError("history/prices.csv missing")

    with csv_path.open(newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    by_pid: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        try:
            p100 = float(row.get("price") or 0)
        except ValueError:
            continue
        if p100 <= 0:
            continue
        name = str(row.get("product_name") or row.get("name") or "")
        cat = "한우" if "한우" in name else ("한돈·돼지" if ("삼겹" in name or "돼지" in name or "한돈" in name) else "기타축산")
        by_pid[str(row.get("product_id") or name)].append({
            "date": row.get("date") or "",
            "name": name,
            "category": cat,
            "price_per_100g": round(p100, 1),
        })

    by_pid = filter_price_outliers(by_pid)

    kamis = json.loads(kamis_path.read_text(encoding="utf-8")) if kamis_path.exists() else {}
    kamis_matches = {str(m.get("megamart_id") or m.get("megamart_name")): m for m in (kamis.get("megamart_vs_kamis") or [])}

    product_analytics = []
    buy_now_count = 0
    for pid, series in by_pid.items():
        series.sort(key=lambda x: x["date"])
        latest = series[-1]
        p100_list = [s["price_per_100g"] for s in series]
        avg_30 = round(sum(p100_list[-30:]) / len(p100_list[-30:]), 1)
        avg_7 = round(sum(p100_list[-7:]) / len(p100_list[-7:]), 1)
        hist_min = min(p100_list)
        hist_max = max(p100_list)

        km = kamis_matches.get(pid) or kamis_matches.get(latest["name"]) or {}
        kamis_100 = km.get("kamis_benchmark_price_per_100g")
        spread_vs_kamis_pct = km.get("diff_vs_kamis_pct")
        spread_vs_30d_pct = round((latest["price_per_100g"] - avg_30) / avg_30 * 100, 1) if avg_30 else 0.0

        if (isinstance(spread_vs_kamis_pct, (int, float)) and spread_vs_kamis_pct <= -10) or spread_vs_30d_pct <= -8:
            signal = "적극매수(저점·전국소매평균 대비 유리)"
            buy_now_count += 1
        elif (isinstance(spread_vs_kamis_pct, (int, float)) and spread_vs_kamis_pct <= 0) or spread_vs_30d_pct <= 0:
            signal = "매수적정"
        else:
            signal = "관망"

        product_analytics.append({
            "product_id": pid,
            "name": latest["name"],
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
            "spread_vs_kamis_pct": spread_vs_kamis_pct,
            "buy_signal": signal,
        })

    product_analytics.sort(key=lambda x: (x["spread_vs_kamis_pct"] if x["spread_vs_kamis_pct"] is not None else 999, x["spread_vs_30d_pct"]))
    payload = {
        "schema": "letsmeat.integrated_analytics.v1",
        "generated_at": datetime.now(KST).isoformat(),
        "summary": {
            "total_history_rows": len(rows),
            "unique_products_analyzed": len(product_analytics),
            "kamis_retail_benchmarks": (kamis.get("counts") or {}).get("kamis_retail_rows", 0),
            "kamis_matched_products": len(kamis_matches),
            "buy_now_recommended_count": buy_now_count,
        },
        "top_buy_opportunities": product_analytics[:15],
        "products": product_analytics,
    }
    out = ROOT / "data" / "integrated_meat_analytics.json"
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] integrated_meat_analytics.json: products={len(product_analytics)}, buy_now={buy_now_count}, history_rows={len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
