"""렛츠미트(meat) Wave 3 원장 인덱스 · meat_item 256-버킷 샤드 · cart 갭 큐 테스트."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_meat_ledger_index_and_shards():
    idx = json.loads((ROOT / "public" / "ledger" / "index.json").read_text(encoding="utf-8"))
    assert idx["schema"] == "lets.ledger_index.v1"
    assert idx["owner"] == "meat"
    assert idx["kinds"]["meat_item"]["count"] > 0
    assert idx["kinds"]["meat_item"]["buckets"] == 256
    assert len(list((ROOT / "public" / "ledger" / "name-shards" / "item").glob("*.json"))) == 256


def test_meat_missing_queue_valid():
    mq = json.loads((ROOT / "public" / "data" / "missing-queue.json").read_text(encoding="utf-8"))
    assert mq["schema"] == "lets.missing_queue.v1"
    assert mq["service"] == "meat"
    assert len(mq["items"]) > 0
    assert all(it["owner"] == "cart" for it in mq["items"])
