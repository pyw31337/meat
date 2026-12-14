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


def rows(today_prices):
    result = []
    for index, price in enumerate(today_prices):
        product_id = f"p{index:02d}"
        result.append({"date": "2026-12-13", "product_id": product_id, "product_name": product_id, "price": "10000"})
        result.append({"date": "2026-12-14", "product_id": product_id, "product_name": product_id, "price": str(price)})
    return result


class CollectionContractTest(unittest.TestCase):
    def validate(self, today_prices):
        return validator.validate(CONTRACT, FIELDS, rows(today_prices), "2026-12-14", "success")

    def test_eleven_product_projection_passes(self):
        status = self.validate([10000] * 11)
        self.assertEqual(status["decision"], "pass")
        self.assertEqual(status["actual_product_count"], 11)
        self.assertFalse(status["blocking"])

    def test_drop_thresholds_warn_and_hold(self):
        self.assertEqual(self.validate([9000] + [10000] * 10)["decision"], "warn")
        status = self.validate([8000] + [10000] * 10)
        self.assertEqual(status["decision"], "hold")
        self.assertEqual(status["counts"]["holds"], 1)

    def test_price_guard_and_count_are_violations(self):
        self.assertTrue(any("price_guard_violation" in item for item in self.validate([3000] + [10000] * 10)["violations"]))
        self.assertTrue(any("today_row_count_mismatch" in item for item in self.validate([10000] * 10)["violations"]))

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
