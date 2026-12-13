import importlib.util
import sys
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

try:
    import selenium  # noqa: F401
except ModuleNotFoundError:
    # The collector binds Selenium names at module level; the price-guard
    # helpers need no browser, so stub those names when Selenium is absent.
    selenium = types.ModuleType("selenium")
    selenium.webdriver = types.SimpleNamespace()
    sys.modules["selenium"] = selenium
    for _name in (
        "selenium.common",
        "selenium.common.exceptions",
        "selenium.webdriver",
        "selenium.webdriver.chrome",
        "selenium.webdriver.chrome.options",
        "selenium.webdriver.common",
        "selenium.webdriver.common.by",
        "selenium.webdriver.support",
        "selenium.webdriver.support.ui",
    ):
        sys.modules[_name] = types.ModuleType(_name)
    _exceptions = sys.modules["selenium.common.exceptions"]
    _exceptions.TimeoutException = type("TimeoutException", (Exception,), {})
    _exceptions.WebDriverException = type("WebDriverException", (Exception,), {})
    sys.modules["selenium.webdriver.chrome.options"].Options = object
    sys.modules["selenium.webdriver.common.by"].By = object
    sys.modules["selenium.webdriver.support"].expected_conditions = types.SimpleNamespace()
    sys.modules["selenium.webdriver.support.ui"].WebDriverWait = object

import megamart_checker as checker  # noqa: E402

_spec = importlib.util.spec_from_file_location(
    "build_integrated_meat_analytics",
    ROOT / "scripts" / "build_integrated_meat_analytics.py",
)
analytics = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(analytics)


class PriceGuardTest(unittest.TestCase):
    def test_compound_weight_is_summed(self):
        title = "[1++등급] 한우 갈비살+등심 구이용 (국내산) 600g+600g"
        self.assertEqual(checker.parse_weight_grams(title), 1200)
        self.assertEqual(checker.parse_weight_grams("한우 등심 구이용 600g"), 600)
        self.assertEqual(checker.parse_weight_grams("한우 등심 구이용 1kg"), 1000)
        self.assertEqual(checker.parse_weight_grams("한우 등심 구이용 100g"), 100)
        self.assertEqual(checker.parse_weight_grams("한우 등심 구이용"), 100)

    def test_plausible_price_uses_median_ratio(self):
        history = [9800, 10000, 10200, 10000]
        self.assertFalse(checker.is_plausible_price(1264, history))
        self.assertFalse(checker.is_plausible_price(35000, history))
        self.assertTrue(checker.is_plausible_price(5000, history))  # half-price event
        self.assertTrue(checker.is_plausible_price(1264, []))  # no history yet

    def test_collector_filter_drops_outliers_keeps_half_price(self):
        rows = {
            (f"2026-01-0{index}", "sku"): {
                "date": f"2026-01-0{index}",
                "product_id": "sku",
                "product_name": "한우 등심",
                "price": str(price),
            }
            for index, price in enumerate([10000, 10200, 9800, 5000, 1264], start=1)
        }
        kept = checker.filter_price_outliers(rows)
        self.assertEqual(
            [int(row["price"]) for row in kept.values()],
            [10000, 10200, 9800, 5000],
        )

    def test_analytics_filter_drops_outliers_keeps_half_price(self):
        series = [
            {"price_per_100g": price}
            for price in (10000, 10200, 9800, 5000, 1264, 35000)
        ]
        kept = analytics.filter_price_outliers({"sku": series})["sku"]
        self.assertEqual(
            [item["price_per_100g"] for item in kept],
            [10000, 10200, 9800, 5000],
        )


if __name__ == "__main__":
    unittest.main()
