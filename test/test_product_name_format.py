"""축산물 상품명·신호 표시 포맷 정제(2026-12-31) — 렛츠미트 P2.

`scripts/build_integrated_meat_analytics.py` 의 normalize_product_name·normalize_weight 를
검사하고, 생성된 data/integrated_meat_analytics.json 에 중복 이름·대괄호 등급·중량 괄호·
`신호없음(...)` 문구가 남지 않았는지 확인한다. history/prices.csv 원본은 바꾸지 않는다.
"""
import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "build_integrated_meat_analytics", ROOT / "scripts" / "build_integrated_meat_analytics.py"
)
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)


class ProductNameFormatTest(unittest.TestCase):
    def test_grade_bracket_moves_to_grade_slot(self):
        self.assertEqual(
            M.normalize_product_name("[1++등급] 한우 등심 구이용 (국내산) 600g"),
            "한우 등심 구이용 1++등급 (국내산) 600g",
        )
        self.assertEqual(
            M.normalize_product_name("한우 등심 1+등급 구이용 (국내산) 100g"),
            "한우 등심 구이용 1+등급 (국내산) 100g",
        )
        self.assertEqual(
            M.normalize_product_name("1등급 한우 냉장 등심 구이용 (국내산) 1kg"),
            "한우 냉장 등심 구이용 1등급 (국내산) 1kg",
        )

    def test_weight_parentheses_are_removed(self):
        self.assertEqual(M.normalize_product_name("돼지 삼겹살 (1kg팩)"), "돼지 삼겹살 1kg")
        self.assertEqual(M.normalize_product_name("돼지 삼겹살 (100g)"), "돼지 삼겹살 100g")
        self.assertEqual(M.normalize_weight(1000, "g"), "1kg")
        self.assertEqual(M.normalize_weight(1.2, "kg"), "1.2kg")
        self.assertEqual(M.normalize_weight(600, "g"), "600g")

    def test_already_clean_name_is_unchanged(self):
        for name in ("한돈 냉장 삼겹살 구이용 (국내산) 1kg", "돼지 삼겹살 구이용 (국내산) 400g"):
            self.assertEqual(M.normalize_product_name(name), name)
            self.assertEqual(M.normalize_product_name(M.normalize_product_name(name)), name)


class AnalyticsDataFormatTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / "data" / "integrated_meat_analytics.json").read_text(encoding="utf-8"))
        cls.products = cls.data["products"]

    def test_no_duplicate_product_names(self):
        names = [p["name"] for p in self.products]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len([p["product_id"] for p in self.products]), len(set(p["product_id"] for p in self.products)))

    def test_no_raw_bracket_or_weight_parentheses_left(self):
        for p in self.products:
            self.assertFalse(p["name"].startswith("["), p["name"])
            self.assertNotRegex(p["name"], r"\((?:100g|\d+kg|\d+g)팩?\)", p["name"])
            self.assertNotRegex(p["name"], r"^\[\d?\+*등급\]")

    def test_stale_signal_text_has_no_embedded_date(self):
        for p in self.products:
            self.assertNotIn("신호없음", p["buy_signal"])
            self.assertNotRegex(p["buy_signal"], r"\d{4}-\d{2}-\d{2}")
            if p["signal_stale"]:
                self.assertEqual(p["buy_signal"], "기준일 오래됨")
                self.assertRegex(p["signal_as_of"], r"^\d{4}-\d{2}-\d{2}$")

    def test_duplicate_name_families_merged_with_source_ids(self):
        by_name = {p["name"]: p for p in self.products}
        for name in (
            "한우 등심 구이용 1++등급 (국내산) 100g",
            "한우 등심 구이용 1+등급 (국내산) 100g",
            "한우 등심 구이용 1등급 (국내산) 100g",
        ):
            self.assertIn(name, by_name)
            self.assertGreaterEqual(len(by_name[name]["source_ids"]), 2, name)


if __name__ == "__main__":
    unittest.main()
