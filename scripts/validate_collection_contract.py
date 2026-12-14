#!/usr/bin/env python3
"""Validate today's meat price projection against the collection contract.

Shadow mode never blocks collection: findings are logged and written to the
status file, and the process exits 0 even when the contract is violated.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CONTRACT = ROOT / "contracts" / "collection_contract.json"
DEFAULT_STATUS = "data/observability/collection_contract_status.json"


def today_kst() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d")


def _price(row: dict) -> int | None:
    try:
        return int(str(row.get("price") or "").replace(",", "").strip())
    except ValueError:
        return None


def validate(contract: dict, fieldnames: list[str] | None, rows: list[dict], date: str, collection_outcome: str = "unknown") -> dict:
    projection = contract.get("projection") or {}
    fields = list(projection.get("fields") or [])
    expected = int(projection.get("expected_product_count") or 11)
    guard = contract.get("price_guard") or {}
    min_ratio = float(guard.get("min_ratio", 0.35))
    max_ratio = float(guard.get("max_ratio", 3.0))
    drop = contract.get("drop_assessment") or {}
    warn_at = float(drop.get("warn_at_or_below_percent", -10.0))
    hold_at = float(drop.get("hold_at_or_below_percent", -20.0))
    mode = str(contract.get("mode") or "shadow")

    violations: list[str] = []
    warnings: list[str] = []
    holds: list[str] = []

    if list(fieldnames or []) != fields:
        violations.append(f"projection_fields_mismatch: expected={fields} actual={list(fieldnames or [])}")

    today_rows = [row for row in rows if str(row.get("date") or "").strip() == date]
    if len(today_rows) != expected:
        violations.append(
            f"today_row_count_mismatch: date={date} expected={expected} actual={len(today_rows)}"
        )

    prior: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for row in rows:
        row_date = str(row.get("date") or "").strip()
        product_id = str(row.get("product_id") or "").strip()
        price = _price(row)
        if row_date < date and product_id and price is not None and price > 0:
            prior[product_id].append((row_date, price))

    seen: set[str] = set()
    products = []
    for row in sorted(today_rows, key=lambda item: str(item.get("product_id") or "")):
        product_id = str(row.get("product_id") or "").strip()
        product_name = str(row.get("product_name") or "").strip()
        price = _price(row)
        if not product_id:
            violations.append("missing_product_id")
        elif product_id in seen:
            violations.append(f"duplicate_product_id: {product_id}")
        seen.add(product_id)
        if not product_name:
            violations.append(f"missing_product_name: {product_id}")
        if price is None or price <= 0:
            violations.append(f"invalid_price: {product_id}={row.get('price')}")

        history = sorted(prior.get(product_id, []))
        median_prior = median([value for _, value in history]) if history else None
        ratio = price / median_prior if price and median_prior else None
        guard_ok = ratio is not None and min_ratio <= ratio <= max_ratio
        if price and median_prior is None:
            warnings.append(f"price_guard_no_reference: {product_id}")
        elif price and not guard_ok:
            violations.append(
                f"price_guard_violation: {product_id} ratio={ratio:.4f} allowed={min_ratio}-{max_ratio}"
            )

        previous_date, previous_price = history[-1] if history else (None, None)
        change_percent = (
            (price - previous_price) / previous_price * 100
            if price and previous_price
            else None
        )
        drop_level = "pass"
        if change_percent is not None and change_percent <= hold_at:
            drop_level = "hold"
            holds.append(
                f"price_drop_hold: {product_id} change_percent={change_percent:.2f} threshold={hold_at}"
            )
        elif change_percent is not None and change_percent <= warn_at:
            drop_level = "warn"
            warnings.append(
                f"price_drop_warning: {product_id} change_percent={change_percent:.2f} threshold={warn_at}"
            )

        products.append(
            {
                "product_id": product_id,
                "product_name": product_name,
                "price": price,
                "median_prior_price": median_prior,
                "price_guard_ratio": round(ratio, 4) if ratio is not None else None,
                "price_guard_ok": guard_ok if ratio is not None else None,
                "previous_date": previous_date,
                "previous_price": previous_price,
                "change_percent": round(change_percent, 2) if change_percent is not None else None,
                "drop_level": drop_level,
            }
        )

    decision = "hold" if holds or violations else "warn" if warnings else "pass"
    return {
        "schema_version": 1,
        "contract": contract.get("name") or "meat-collection-contract",
        "mode": mode,
        "blocking": mode != "shadow",
        "checked_at": datetime.now(KST).isoformat(),
        "date": date,
        "timezone": contract.get("timezone") or "Asia/Seoul",
        "source": contract.get("source") or "history/prices.csv",
        "collection_outcome": collection_outcome,
        "decision": decision,
        "expected_product_count": expected,
        "actual_product_count": len(today_rows),
        "price_guard": {"min_ratio": min_ratio, "max_ratio": max_ratio},
        "drop_assessment": {
            "warn_at_or_below_percent": warn_at,
            "hold_at_or_below_percent": hold_at,
        },
        "counts": {
            "violations": len(violations),
            "warnings": len(warnings),
            "holds": len(holds),
        },
        "violations": violations,
        "warnings": warnings,
        "holds": holds,
        "products": products,
    }


def _error_status(contract: dict, date: str, collection_outcome: str, error: Exception) -> dict:
    mode = str(contract.get("mode") or "shadow")
    return {
        "schema_version": 1,
        "contract": contract.get("name") or "meat-collection-contract",
        "mode": mode,
        "blocking": mode != "shadow",
        "checked_at": datetime.now(KST).isoformat(),
        "date": date,
        "timezone": contract.get("timezone") or "Asia/Seoul",
        "source": contract.get("source") or "history/prices.csv",
        "collection_outcome": collection_outcome,
        "decision": "hold",
        "expected_product_count": int((contract.get("projection") or {}).get("expected_product_count") or 11),
        "actual_product_count": 0,
        "counts": {"violations": 1, "warnings": 0, "holds": 0},
        "violations": [f"validator_error: {type(error).__name__}: {error}"],
        "warnings": [],
        "holds": [],
        "products": [],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contract", type=Path, default=DEFAULT_CONTRACT)
    parser.add_argument("--prices", type=Path, default=None)
    parser.add_argument("--status-out", type=Path, default=None)
    parser.add_argument("--date", default=today_kst())
    parser.add_argument(
        "--collection-outcome",
        default=os.environ.get("COLLECTION_OUTCOME", "unknown"),
    )
    args = parser.parse_args()

    contract: dict = {"mode": "shadow"}
    try:
        contract = json.loads(args.contract.read_text(encoding="utf-8"))
        prices_path = args.prices or ROOT / str(contract.get("source") or "history/prices.csv")
        with prices_path.open(newline="", encoding="utf-8") as handle:
            reader = csv.DictReader(handle)
            status = validate(
                contract,
                reader.fieldnames,
                list(reader),
                args.date,
                args.collection_outcome,
            )
    except Exception as error:  # Shadow mode records instead of blocking.
        status = _error_status(contract, args.date, args.collection_outcome, error)

    status_rel = str((contract.get("shadow") or {}).get("status_path") or DEFAULT_STATUS)
    status_path = args.status_out or ROOT / status_rel
    try:
        status_path.parent.mkdir(parents=True, exist_ok=True)
        status_path.write_text(
            json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    except Exception as error:
        print(f"::warning title=Collection contract status write failed (shadow)::{error}")

    counts = status["counts"]
    print(
        "[collection-contract][{mode}] date={date} collection_outcome={outcome} "
        "rows={actual}/{expected} decision={decision} violations={violations} "
        "warnings={warnings} holds={holds} blocking={blocking} status={status_path}".format(
            mode=status["mode"],
            date=status["date"],
            outcome=status["collection_outcome"],
            actual=status["actual_product_count"],
            expected=status["expected_product_count"],
            decision=status["decision"],
            violations=counts["violations"],
            warnings=counts["warnings"],
            holds=counts["holds"],
            blocking=str(status["blocking"]).lower(),
            status_path=status_rel,
        )
    )
    for finding in status["violations"] + status["warnings"] + status["holds"]:
        print(f"::warning title=Collection contract ({status['mode']})::{finding}")

    if status["mode"] == "shadow":
        return 0
    return 1 if status["decision"] == "hold" else 0


if __name__ == "__main__":
    raise SystemExit(main())
