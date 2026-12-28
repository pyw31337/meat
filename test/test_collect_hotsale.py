import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("collect_hotsale", ROOT / "scripts" / "collect_hotsale.py")
collector = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(collector)


class CollectHotsaleTest(unittest.TestCase):
    def test_parse_weight_and_compound_packs(self):
        self.assertEqual(collector.parse_quantity("100g"), ("weight", 100.0, "g"))
        self.assertEqual(collector.parse_quantity("1.5kg내외/박스"), ("weight", 1500.0, "g"))
        self.assertEqual(collector.parse_quantity("900ml*2")[:2], ("volume", 1800.0))
        self.assertEqual(collector.parse_quantity("500g+500g")[:2], ("weight", 1000.0))
        self.assertEqual(collector.parse_quantity("70G*4")[:2], ("weight", 280.0))

    def test_parse_count_packs_and_sheets(self):
        self.assertEqual(collector.parse_quantity("5마리"), ("count", 5.0, "마리"))
        self.assertEqual(collector.parse_quantity("200매*3입"), ("count", 600.0, "매"))
        self.assertEqual(collector.parse_quantity("60매*6입"), ("count", 360.0, "매"))
        self.assertEqual(collector.parse_quantity("2.2g/10매"), ("count", 10.0, "매"))
        self.assertEqual(collector.parse_quantity("1코(4미)"), ("count", 4.0, "마리"))
        self.assertEqual(collector.parse_quantity("30mX30롤"), ("count", 30.0, "롤"))
        self.assertIsNone(collector.parse_quantity("봉"))
        self.assertEqual(collector.parse_quantity("1개"), ("count", 1.0, "개"))
        single = collector.unit_price_payload(7900, "1개", "배")
        self.assertEqual(single["unitKind"], "unknown")
        self.assertIsNone(single["unitPrice"])

    def test_unit_price_uses_100g_and_10g(self):
        weight = collector.unit_price_payload(1996, "100g", "한돈 냉장 삼겹살")
        self.assertEqual(weight["unitKind"], "weight")
        self.assertEqual(weight["unitPrice"], 1996)
        self.assertEqual(weight["unitPrice10"], 199.6)
        self.assertEqual(weight["unitLabel"], "100g당")

        volume = collector.unit_price_payload(3980, "900ml*2", "부산우유 위너 365 우유기획")
        self.assertEqual(volume["unitKind"], "volume")
        self.assertEqual(volume["unitQty"], 1800.0)
        self.assertEqual(volume["unitPrice"], 221)
        self.assertEqual(volume["unitPrice10"], 22.1)
        self.assertEqual(volume["unitLabel"], "100ml당")

        count = collector.unit_price_payload(11800, "5마리", "전복 특")
        self.assertEqual(count["unitKind"], "count")
        self.assertEqual(count["unitPrice"], 2360)
        self.assertEqual(count["unitLabel"], "1마리당")
        self.assertIsNone(count["unitPrice10"])

    def test_unit_price_falls_back_to_name_when_gage_has_no_quantity(self):
        payload = collector.unit_price_payload(4900, "봉", "꿀만나 고구마 1.2kg")
        self.assertEqual(payload["unitKind"], "weight")
        self.assertEqual(payload["unitSource"], "name")
        self.assertEqual(payload["unitPrice"], 408)

    def test_unknown_gage_leaves_unit_price_empty(self):
        payload = collector.unit_price_payload(28140, "24CM", "테팔 인덕션 쏘 라이트 프라이팬")
        self.assertEqual(payload["unitKind"], "unknown")
        self.assertIsNone(payload["unitPrice"])
        self.assertIsNone(payload["unitLabel"])

    def test_build_product_uses_discount_price_and_cleans_category_path(self):
        doc = {
            "PRODUCT_CODE": "13757212",
            "PRODUCT_NAME": "한돈 냉장 삼겹살",
            "DISCOUNT_PRICE": "1996",
            "ORG_SALE_PRICE": "2980",
            "DISCOUNT_RATE": "33",
            "PRODUCT_GAGE": "100g",
            "EXHBN_CATE_ID": "14",
            "CATNM_KO": "정육/계란\t정육/계란 > 돼지고기\t정육/계란 > 돼지고기 > 삼겹살/목심/구이용/수육용",
            "IMG_PC": "/product/image/1375/13757212/13757212_1_270.jpg",
            "MANUFACTURER_NAME": "국내산",
            "EXHBN_START_DT": "20261223000000",
            "EXHBN_END_DT": "20261231235959",
        }
        product = collector.build_product(doc, rank=5, collected_date="2026-12-28")
        self.assertEqual(product["productCode"], "13757212")
        self.assertEqual(product["price"], 1996)
        self.assertEqual(product["regularPrice"], 2980)
        self.assertEqual(product["discountRate"], 33)
        self.assertEqual(product["unitPrice"], 1996)
        self.assertEqual(product["unitLabel"], "100g당")
        self.assertEqual(product["category"], "정육/계란")
        self.assertEqual(product["categoryPath"], "정육/계란 > 돼지고기 > 삼겹살/목심/구이용/수육용")
        self.assertTrue(product["image"].startswith("https://static.megamart.com/product/image/"))
        self.assertEqual(product["url"], "https://www.megamart.com/product/13757212")
        self.assertEqual(product["eventStart"], "2026-12-23")
        self.assertEqual(product["eventEnd"], "2026-12-31")

    def test_repository_hotsale_files_are_consistent(self):
        latest = json.loads((ROOT / "data" / "hotsale_latest.json").read_text(encoding="utf-8"))
        coupang = json.loads((ROOT / "data" / "hotsale_coupang.json").read_text(encoding="utf-8"))
        self.assertEqual(latest["total"], len(latest["products"]))
        self.assertGreater(latest["total"], 100)
        codes = {product["productCode"] for product in latest["products"]}
        self.assertEqual(len(codes), latest["total"])
        # Every Coupang comparison must point at a real hot sale product and carry a source URL + date.
        for code, item in coupang["items"].items():
            self.assertIn(code, codes)
            self.assertGreater(item["coupang_price"], 0)
            self.assertGreater(item["coupang_unit_price"], 0)
            self.assertTrue(item["url"].startswith("https://"))
            self.assertTrue(item["checked_at"] if "checked_at" in item else coupang["checked_at"])
        with (ROOT / "history" / "hotsale_prices.csv").open(encoding="utf-8") as handle:
            header = handle.readline().strip().split(",")
        self.assertEqual(header, list(collector.HISTORY_FIELDS))


if __name__ == "__main__":
    unittest.main()
