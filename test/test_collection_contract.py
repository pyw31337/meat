import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "validate_collection_contract", ROOT / "scripts" / "validate_collection_contract.py"
)
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)
CONTRACT = json.loads((ROOT / "contracts" / "collection_contract.json").read_text(encoding="utf-8"))
FIELDS = CONTRACT["projection"]["fields"]
CATALOG = CONTRACT["projection"]["tracked_catalog"]
REQUIRED = [item["product_id"] for item in CATALOG["required"]]
STOCK_DEPENDENT = [item["product_id"] for item in CATALOG["stock_dependent"]]
EXCLUDED = [item["product_id"] for item in CATALOG.get("excluded", [])]


def rows(today_prices, today_ids=None):
    """Build yesterday + today rows for the given tracked product ids."""
    ids = list(today_ids or REQUIRED)
    result = []
    for index, product_id in enumerate(ids):
        price = today_prices[index] if index < len(today_prices) else 10000
        result.append({"date": "2026-12-13", "product_id": product_id, "product_name": product_id, "price": "10000"})
        result.append({"date": "2026-12-14", "product_id": product_id, "product_name": product_id, "price": str(price)})
    return result


class CollectionContractTest(unittest.TestCase):
    def validate(self, today_prices, today_ids=None):
        return validator.validate(CONTRACT, FIELDS, rows(today_prices, today_ids), "2026-12-14", "success")

    def test_required_catalog_passes_when_stock_dependent_are_sold_out(self):
        status = self.validate([10000] * len(REQUIRED))
        self.assertEqual(status["decision"], "pass")
        self.assertEqual(status["actual_product_count"], len(REQUIRED))
        self.assertEqual(status["expected_product_count_min"], len(REQUIRED))
        self.assertEqual(status["expected_product_count_max"], len(REQUIRED) + len(STOCK_DEPENDENT))
        self.assertEqual([item["product_id"] for item in status["stock_dependent_missing"]], STOCK_DEPENDENT)
        self.assertEqual(status["counts"]["stock_dependent_missing"], len(STOCK_DEPENDENT))
        self.assertEqual(status["violations"], [])
        self.assertFalse(status["blocking"])

    def test_stock_dependent_included_still_passes(self):
        status = self.validate(
            [10000] * (len(REQUIRED) + 1), REQUIRED + STOCK_DEPENDENT[:1]
        )
        self.assertEqual(status["decision"], "pass")
        self.assertEqual(status["actual_product_count"], len(REQUIRED) + 1)
        self.assertEqual(len(status["stock_dependent_missing"]), len(STOCK_DEPENDENT) - 1)

    def test_missing_required_product_is_a_violation(self):
        status = self.validate([10000] * (len(REQUIRED) - 1), REQUIRED[1:])
        self.assertEqual(status["decision"], "hold")
        self.assertTrue(any("required_product_missing" in item for item in status["violations"]))
        self.assertEqual(status["counts"]["missing_required"], 1)

    def test_retired_samgyeopsal_ids_are_excluded_not_untracked(self):
        status = self.validate(
            [10000] * (len(REQUIRED) + len(EXCLUDED)), REQUIRED + EXCLUDED
        )
        self.assertEqual(status["decision"], "pass")
        self.assertEqual(status["actual_product_count"], len(REQUIRED))
        self.assertEqual(status["untracked_product_ids"], [])
        self.assertTrue(len(EXCLUDED) == 4)

    def test_drop_thresholds_warn_and_hold(self):
        self.assertEqual(self.validate([9000] + [10000] * (len(REQUIRED) - 1))["decision"], "warn")
        status = self.validate([8000] + [10000] * (len(REQUIRED) - 1))
        self.assertEqual(status["decision"], "hold")
        self.assertEqual(status["counts"]["holds"], 1)

    def test_price_guard_violation(self):
        self.assertTrue(any(
            "price_guard_violation" in item
            for item in self.validate([3000] + [10000] * (len(REQUIRED) - 1))["violations"]
        ))

    def test_untracked_product_is_a_warning_not_a_silent_drop(self):
        status = self.validate([10000] * (len(REQUIRED) + 1), REQUIRED + ["99999999"])
        self.assertEqual(status["decision"], "warn")
        self.assertEqual(status["untracked_product_ids"], ["99999999"])
        self.assertTrue(any("untracked_product_id" in item for item in status["warnings"]))

    def test_legacy_contract_without_catalog_keeps_fixed_count_check(self):
        legacy = json.loads(json.dumps(CONTRACT))
        del legacy["projection"]["tracked_catalog"]
        legacy["projection"]["expected_product_count"] = 11
        legacy_rows = [
            {"date": "2026-12-13", "product_id": f"p{i:02d}", "product_name": f"p{i:02d}", "price": "10000"} for i in range(11)
        ] + [
            {"date": "2026-12-14", "product_id": f"p{i:02d}", "product_name": f"p{i:02d}", "price": "10000"} for i in range(10)
        ]
        status = validator.validate(legacy, FIELDS, legacy_rows, "2026-12-14", "success")
        self.assertTrue(any("today_row_count_mismatch" in item for item in status["violations"]))

    def test_shadow_main_writes_status_without_blocking(self):
        with tempfile.TemporaryDirectory() as directory:
            prices = Path(directory) / "prices.csv"
            prices.write_text("date,product_id,product_name,price\n2026-12-14,p00,p00,100\n", encoding="utf-8")
            status_out = Path(directory) / "status.json"
            argv = sys.argv
            try:
                sys.argv = ["validate", "--prices", str(prices), "--status-out", str(status_out), "--date", "2026-12-14", "--collection-outcome", "failure"]
                self.assertEqual(validator.main(), 0)
            finally:
                sys.argv = argv
            status = json.loads(status_out.read_text(encoding="utf-8"))
            self.assertEqual(status["collection_outcome"], "failure")
            self.assertEqual(status["mode"], "shadow")
            self.assertFalse(status["blocking"])


if __name__ == "__main__":
    unittest.main()
