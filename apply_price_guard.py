#!/usr/bin/env python3
"""One-off transform: apply the price-contamination guard.

Run by .github/workflows/apply-price-guard.yml on fix/meat-price-guard;
both files are removed before the resulting commit, so neither lands on main.
Every anchor is asserted against the current main content before patching.
"""
import re
from pathlib import Path


def patch(path, old, new):
    text = Path(path).read_text(encoding="utf-8")
    count = text.count(old)
    assert count == 1, f"anchor mismatch in {path}: count={count} anchor={old[:100]!r}"
    Path(path).write_text(text.replace(old, new), encoding="utf-8")
    print(f"patched {path}: {old.splitlines()[0][:80]}")


def assert_absent(path, needle):
    text = Path(path).read_text(encoding="utf-8")
    assert needle not in text, f"{needle!r} already present in {path}"


# ---------------------------------------------------------------- display ---
assert_absent("src/lib/priceData.js", "PRICE_GUARD_MIN_RATIO")
patch(
    "src/lib/priceData.js",
    "const DAY_MS = 24 * 60 * 60 * 1000;\n",
    '''const DAY_MS = 24 * 60 * 60 * 1000;

// Price-contamination guard (shared rule): a per-100g price outside
// 0.35x-3.0x of its product family's median is a parsing error (for
// example a 1kg pack read as 100g, giving 1,264원 for Hanwoo sirloin),
// not a sale. A half-price event (~0.5x of the median) stays visible.
export const PRICE_GUARD_MIN_RATIO = 0.35;
export const PRICE_GUARD_MAX_RATIO = 3.0;

export function medianPrice(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function isPlausiblePrice(price, median) {
  return median > 0
    && price >= median * PRICE_GUARD_MIN_RATIO
    && price <= median * PRICE_GUARD_MAX_RATIO;
}

export function filterPriceOutliers(observations) {
  const byProduct = new Map();
  for (const item of observations) {
    const group = byProduct.get(item.productId) ?? [];
    group.push(item.price);
    byProduct.set(item.productId, group);
  }
  const medians = new Map(
    [...byProduct].map(([productId, values]) => [productId, medianPrice(values)]),
  );
  return observations.filter((item) => isPlausiblePrice(item.price, medians.get(item.productId)));
}
''',
)
patch(
    "src/lib/priceData.js",
    """  return [...daily.values()].sort((a, b) => (
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.productId.localeCompare(b.productId)
  ));""",
    """  return filterPriceOutliers([...daily.values()]).sort((a, b) => (
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.productId.localeCompare(b.productId)
  ));""",
)

# -------------------------------------------------------------- collector ---
assert_absent("megamart_checker.py", "PRICE_GUARD_MIN_RATIO")
patch(
    "megamart_checker.py",
    "from pathlib import Path\n",
    "from pathlib import Path\nfrom statistics import median\n",
)
patch(
    "megamart_checker.py",
    'CSV_FIELDS = ("date", "product_id", "product_name", "price")\n',
    '''CSV_FIELDS = ("date", "product_id", "product_name", "price")
# Price-contamination guard (shared rule): a per-100g price outside
# 0.35x-3.0x of the product's median is a parsing error, not a sale.
# A half-price event (~0.5x of the median) is kept.
PRICE_GUARD_MIN_RATIO = 0.35
PRICE_GUARD_MAX_RATIO = 3.0
''',
)
patch(
    "megamart_checker.py",
    "def parse_weight_grams(title: str) -> int:\n",
    '''def is_plausible_price(price: float, reference_prices: list[float]) -> bool:
    if not reference_prices:
        return True
    reference = median(reference_prices)
    return reference > 0 and reference * PRICE_GUARD_MIN_RATIO <= price <= reference * PRICE_GUARD_MAX_RATIO


def filter_price_outliers(
    rows: dict[tuple[str, str], dict[str, str]],
) -> dict[tuple[str, str], dict[str, str]]:
    prices_by_product: dict[str, list[int]] = {}
    for row in rows.values():
        prices_by_product.setdefault(row["product_id"], []).append(int(row["price"]))
    return {
        key: row
        for key, row in rows.items()
        if is_plausible_price(int(row["price"]), prices_by_product[row["product_id"]])
    }


def parse_weight_grams(title: str) -> int:
''',
)
patch(
    "megamart_checker.py",
    '''    match = re.search(r"(\\d+(?:\\.\\d+)?)\\s*(kg|g)\\b", title, flags=re.IGNORECASE)
    if not match:
        return 100
''',
    '''    # Compound packs ("600g+600g") are priced for the summed weight;
    # reading only the first component doubles the per-100g price.
    compound = re.search(
        r"\\d+(?:\\.\\d+)?\\s*(?:kg|g)(?:\\s*\\+\\s*\\d+(?:\\.\\d+)?\\s*(?:kg|g))+",
        title,
        flags=re.IGNORECASE,
    )
    if compound:
        return int(sum(
            float(value) * 1000 if unit.lower() == "kg" else float(value)
            for value, unit in re.findall(
                r"(\\d+(?:\\.\\d+)?)\\s*(kg|g)\\b", compound.group(0), flags=re.IGNORECASE
            )
        ))
    match = re.search(r"(\\d+(?:\\.\\d+)?)\\s*(kg|g)\\b", title, flags=re.IGNORECASE)
    if not match:
        return 100
''',
)
patch(
    "megamart_checker.py",
    """            if existing is None or price < int(existing["price"]):
                rows[key] = candidate
        return rows""",
    """            if existing is None or price < int(existing["price"]):
                rows[key] = candidate
        return filter_price_outliers(rows)""",
)
patch(
    "megamart_checker.py",
    """def save_history(observations: list[Observation]) -> None:
    rows = read_history()
    date = today_kst()
    for observation in observations:""",
    '''def save_history(observations: list[Observation]) -> list[Observation]:
    rows = read_history()
    history_prices: dict[str, list[int]] = {}
    for row in rows.values():
        history_prices.setdefault(row["product_id"], []).append(int(row["price"]))
    date = today_kst()
    accepted: list[Observation] = []
    for observation in observations:
        if not is_plausible_price(
            observation.price_per_100g,
            history_prices.get(observation.product_id, []),
        ):
            logging.warning(
                "Skipping implausible price %s for %s (%s)",
                observation.price_per_100g,
                observation.product_id,
                observation.product_name,
            )
            continue
        accepted.append(observation)''',
)
patch(
    "megamart_checker.py",
    '    write_history(rows.values())\n    logging.info("Saved %d unique daily observations", len(rows))\n',
    '    write_history(rows.values())\n    logging.info("Saved %d unique daily observations", len(rows))\n    return accepted\n',
)
patch(
    "megamart_checker.py",
    "        save_history(observations)\n        notify_if_needed(observations)\n",
    "        observations = save_history(observations)\n        notify_if_needed(observations)\n",
)

# --------------------------------------------------------------- analytics --
analytics = "scripts/build_integrated_meat_analytics.py"
assert_absent(analytics, "PRICE_GUARD_MIN_RATIO")
patch(
    analytics,
    "from pathlib import Path\n",
    "from pathlib import Path\nfrom statistics import median\n",
)
patch(
    analytics,
    "ROOT = Path(__file__).resolve().parents[1]\n",
    '''ROOT = Path(__file__).resolve().parents[1]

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
''',
)
patch(
    analytics,
    '    kamis = json.loads(kamis_path.read_text(encoding="utf-8")) if kamis_path.exists() else {}\n',
    '    by_pid = filter_price_outliers(by_pid)\n\n'
    '    kamis = json.loads(kamis_path.read_text(encoding="utf-8")) if kamis_path.exists() else {}\n',
)

# -------------------------------------------------------------------- CSV ---
csv_path = Path("history/prices.csv")
lines = csv_path.read_text(encoding="utf-8").splitlines()
header, data = lines[0], lines[1:]
assert header == "date,product_id,product_name,price", header
assert len(set(data)) == len(data), "duplicate CSV lines"
contaminated_exact = {
    "2026-08-11,legacy:한우-등심-1-plus등급-구이용-국내산-100g,한우 등심 1+등급 구이용 (국내산) 100g,1264",
    "2026-08-11,legacy:한우-등심-1등급-구이용-국내산-100g,한우 등심 1등급 구이용 (국내산) 100g,1280",
}
compound_name = re.compile(r"\d+g\+\d+g")
removed = [line for line in data if line in contaminated_exact or compound_name.search(line)]
assert sum(line in contaminated_exact for line in removed) == 2, removed
assert len(removed) == 10, f"expected 10 contaminated rows, got {len(removed)}: {removed}"
kept = [line for line in data if line not in set(removed)]
assert len(kept) == len(data) - 10
csv_path.write_text("\n".join([header, *kept]) + "\n", encoding="utf-8")
print("removed contaminated CSV rows:")
for line in removed:
    print(" ", line)

# ------------------------------------------------------------------ tests ---
assert_absent("test/priceData.test.js", "price guard")
with Path("test/priceData.test.js").open("a", encoding="utf-8") as file:
    file.write('''
test('price guard drops median outliers but keeps a half-price event', () => {
  const observations = parseObservations([
    'date,product_name,price',
    '2026-01-01,한우 등심 1+등급 구이용 (국내산) 100g,10000',
    '2026-01-02,한우 등심 1+등급 구이용 (국내산) 100g,10200',
    '2026-01-03,한우 등심 1+등급 구이용 (국내산) 100g,9800',
    '2026-01-04,한우 등심 1+등급 구이용 (국내산) 100g,5000',
    '2026-01-05,한우 등심 1+등급 구이용 (국내산) 100g,1264',
    '2026-01-06,한우 등심 1+등급 구이용 (국내산) 100g,35000',
  ].join('\\n'));
  assert.deepEqual(observations.map((item) => item.price), [10000, 10200, 9800, 5000]);
});

test('repository history has no compound-weight or known contaminated rows', () => {
  const csv = fs.readFileSync(new URL('../history/prices.csv', import.meta.url), 'utf8');
  assert.ok(!/\\d+g\\+\\d+g/.test(csv));
  assert.ok(!csv.includes(',1264\\n'));
});
''')
print("appended JS tests")

python_test = Path("test/test_price_guard.py")
assert not python_test.exists(), "test/test_price_guard.py already exists"
python_test.write_text('''import importlib.util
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
''', encoding="utf-8")
print("wrote test/test_price_guard.py")
print("transform complete")
