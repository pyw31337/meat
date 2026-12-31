#!/usr/bin/env python3
"""렛츠미트(meat) Wave 3 정적 원장 인덱스(public/ledger/index.json) · meat_item 256-버킷 샤드 · cart 갭 큐 생성기."""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PUBLIC = ROOT / "public"


def search_text(value: str) -> str:
    s = unicodedata.normalize("NFKC", str(value or "")).lower().strip()
    return " ".join(s.split())


def shard_of(value: str) -> str:
    s = search_text(value)
    h = 0
    for ch in s:
        h = (h * 31 + ord(ch)) % 256
    return f"{h:02x}"


def slugify_id(raw: str) -> str:
    s = re.sub(r"[^a-z0-9_-]+", "-", str(raw or "").strip().lower()).strip("-")
    return s or "item"


def add_entry(buckets: dict[str, dict[str, list[dict[str, Any]]]], key_raw: str, entry: dict[str, Any], cap: int = 8) -> None:
    k = search_text(key_raw)
    if not k:
        return
    sh = shard_of(k)
    arr = buckets[sh][k]
    if any(x.get("id") == entry.get("id") for x in arr):
        return
    if len(arr) < cap:
        arr.append(entry)


def check_cart_index_live() -> bool:
    try:
        req = urllib.request.Request("https://pyw31337.github.io/cart/ledger/index.json", headers={"User-Agent": "LetsMeat-Ledger/1.0"})
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status == 200
    except Exception:
        return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()

    now = datetime.now(KST)
    today = now.strftime("%Y-%m-%d")
    buckets: dict[str, dict[str, list[dict[str, Any]]]] = {f"{i:02x}": defaultdict(list) for i in range(256)}
    seen_ids: dict[str, dict[str, Any]] = {}

    # 1. integrated_meat_analytics.json
    ana_p = DATA / "integrated_meat_analytics.json"
    if ana_p.exists():
        doc = json.loads(ana_p.read_text(encoding="utf-8"))
        for p in doc.get("products", []):
            pid = slugify_id(p.get("product_id") or p.get("name"))
            name = str(p.get("name") or "").strip()
            if not name:
                continue
            price = p.get("latest_100g_krw")
            desc = f"{p.get('category') or ''} · 100g {int(round(price)):,}원".strip(" ·") if price else str(p.get("category") or "")
            entry = {"id": pid, "name": name, "description": desc}
            seen_ids[pid] = entry
            add_entry(buckets, name, entry)
            add_entry(buckets, pid, entry)
            for rn in (p.get("raw_names") or []):
                add_entry(buckets, str(rn), entry)

    # 2. hotsale_latest.json
    hs_p = DATA / "hotsale_latest.json"
    if hs_p.exists():
        hs = json.loads(hs_p.read_text(encoding="utf-8"))
        for idx, p in enumerate(hs.get("products", [])):
            if not isinstance(p, dict):
                continue
            name = str(p.get("name") or p.get("title") or "").strip()
            if not name:
                continue
            pid = slugify_id(p.get("id") or p.get("productId") or f"hs-{idx}")
            entry = {"id": pid, "name": name, "description": str(p.get("category") or "핫딜")}
            seen_ids.setdefault(pid, entry)
            add_entry(buckets, name, entry)

    # Write 256 shards under public/ledger/name-shards/item/
    shard_dir = PUBLIC / "ledger" / "name-shards" / "item"
    shard_dir.mkdir(parents=True, exist_ok=True)
    keys_total = 0
    for hex_id, mapping in buckets.items():
        clean = {k: v for k, v in sorted(mapping.items())}
        keys_total += len(clean)
        (shard_dir / f"{hex_id}.json").write_text(
            json.dumps(clean, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    index_doc = {
        "schema": "lets.ledger_index.v1",
        "owner": "meat",
        "updated_at": now.isoformat(timespec="seconds"),
        "hash_rule": "NFKC -> lowercase -> collapse whitespace; h = (h * 31 + codePoint) % 256; 2-digit lowercase hex",
        "kinds": {
            "meat_item": {
                "count": len(seen_ids),
                "indexed_keys": keys_total,
                "buckets": 256,
                "shard_template": "ledger/name-shards/item/{shard}.json",
                "landing_template": "meat/detail.html?id={id}",
            }
        },
    }
    (PUBLIC / "ledger" / "index.json").write_text(json.dumps(index_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Build missing-queue for meat -> cart unit-price comparison
    cart_live = check_cart_index_live() if not args.offline else False
    missing_items = []
    for pid, entry in sorted(seen_ids.items()):
        missing_items.append({
            "name": entry["name"],
            "entity_kind": "cart_product",
            "owner": "cart",
            "source_service": "meat",
            "context_url": f"https://pyw31337.github.io/meat/detail.html?id={pid}",
            "context_snippet": entry.get("description") or "",
            "count": 1,
            "reason": "owner_shard_unavailable" if not cart_live else "not_found",
            "first_seen": today,
            "last_seen": today,
        })

    mq_doc = {
        "schema": "lets.missing_queue.v1",
        "service": "meat",
        "updated_at": now.isoformat(timespec="seconds"),
        "cart_ledger_reachable": cart_live,
        "items": missing_items,
    }
    (PUBLIC / "data").mkdir(parents=True, exist_ok=True)
    mq_text = json.dumps(mq_doc, ensure_ascii=False, indent=2) + "\n"
    (PUBLIC / "data" / "missing-queue.json").write_text(mq_text, encoding="utf-8")
    (DATA / "missing-queue.json").write_text(mq_text, encoding="utf-8")

    print(json.dumps({"meat_item_count": len(seen_ids), "keys": keys_total, "missing_queue_items": len(missing_items)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
