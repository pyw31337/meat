import copy
import hashlib
import importlib.util
import json
import sys
import unicodedata
from datetime import datetime
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SERVICE = "meat"
QUEUES = ["data/missing-queue.json", "public/data/missing-queue.json"]
spec = importlib.util.spec_from_file_location("meat_queue_generator", ROOT / "scripts/build_meat_ledger.py")
generator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)

def assert_conforming(item, service):
    allowed = {
        "id", "name", "entity_kind", "owner", "source_service", "context_url",
        "context_snippet", "count", "status", "reason", "first_seen", "last_seen",
        "raw_id", "candidates", "ext",
    }
    assert set(item) <= allowed
    normalized = " ".join(unicodedata.normalize("NFKC", item["name"]).lower().split())
    if item["entity_kind"] == "metro_station" and len(normalized) > 1:
        normalized = normalized.removesuffix("역").strip()
    expected = hashlib.sha1(
        f"{service}|{item['entity_kind']}|{normalized}".encode("utf-8")
    ).hexdigest()[:12]
    assert item["id"] == expected
    assert item["source_service"] == service
    assert item["status"] == "open"
    assert item["reason"] in {"not_found", "ambiguous", "stale", "invalid"}
    assert isinstance(item["ext"], dict)
    if item["reason"] == "ambiguous":
        assert isinstance(item["candidates"], list)


def test_committed_missing_queue_conforms():
    for rel in QUEUES:
        doc = json.loads((ROOT / rel).read_text(encoding="utf-8"))
        assert doc["schema"] == "lets.missing_queue.v1"
        assert doc["service"] == SERVICE
        for item in doc["items"]:
            assert_conforming(item, SERVICE)
    if len(QUEUES) == 2:
        assert (ROOT / QUEUES[0]).read_bytes() == (ROOT / QUEUES[1]).read_bytes()


def test_special_reasons_and_extra_fields():
    base = {
        "name": "  ＡＢＣ   테스트 ",
        "entity_kind": "person",
        "owner": "people",
        "source_service": SERVICE,
        "context_url": "https://example.test/",
        "count": 1,
        "first_seen": "2026-12-31",
        "last_seen": "2026-12-31",
        "reason": "owner_shard_unavailable",
        "legacy_detail": "detail",
    }
    original = copy.deepcopy(base)
    item = generator.standardize_missing_item(base)
    assert_conforming(item, SERVICE)
    assert item["reason"] == "not_found"
    assert item["ext"] == {"cause": "owner_shard_unavailable", "legacy_detail": "detail"}
    assert base == original

    ambiguous = generator.standardize_missing_item({
        **base, "reason": "ambiguous", "candidates": [{"id": "1"}, {"id": "2"}]
    })
    assert_conforming(ambiguous, SERVICE)
    assert len(ambiguous["candidates"]) == 2

@pytest.mark.parametrize("live", [False, True])
def test_generator_emits_standard_items(tmp_path, monkeypatch, live):
    data = tmp_path / "data"
    public = tmp_path / "public"
    data.mkdir()
    (data / "integrated_meat_analytics.json").write_text(json.dumps({
        "products": [{"product_id": "p1", "name": "ＡＢＣ  한우", "category": "한우"}]
    }), encoding="utf-8")
    monkeypatch.setattr(generator, "DATA", data)
    monkeypatch.setattr(generator, "PUBLIC", public)
    monkeypatch.setattr(generator, "check_cart_index_live", lambda: live)
    monkeypatch.setattr(sys, "argv", ["build_meat_ledger.py"])
    assert generator.main() == 0
    doc = json.loads((data / "missing-queue.json").read_text(encoding="utf-8"))
    assert len(doc["items"]) == 1
    item = doc["items"][0]
    assert_conforming(item, SERVICE)
    assert item["reason"] == "not_found"
    assert item["ext"] == ({} if live else {"cause": "owner_shard_unavailable"})
    assert doc == json.loads((public / "data/missing-queue.json").read_text(encoding="utf-8"))
