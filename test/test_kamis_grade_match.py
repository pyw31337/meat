import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from build_integrated_meat_analytics import benchmark_age_days, correct_kamis_grade_match

BENCH = [{'product_name': '소/등심(1++등급)', 'price_latest': 16602, 'latest_date': '2026-12-01'}]
MATCH = {'kamis_benchmark_name': '소/등심(1등급)', 'kamis_benchmark_price_per_100g': 12066, 'kamis_benchmark_date': '2026-12-01', 'spread_vs_kamis_pct': 55.8}


class KamisGradeMatchTest(unittest.TestCase):
    def test_1pp_not_matched_to_grade1(self):
        fixed = correct_kamis_grade_match(dict(MATCH), '한우 등심 1++등급', 18800, BENCH)
        self.assertEqual(fixed['kamis_benchmark_name'], '소/등심(1++등급)')
        self.assertEqual(fixed['spread_vs_kamis_pct'], 13.2)

    def test_mismatch_without_same_grade_dropped(self):
        self.assertEqual(correct_kamis_grade_match(dict(MATCH), '한우 등심 1++등급', 18800, []), {})

    def test_age_days_27(self):
        self.assertEqual(benchmark_age_days('2026-12-01', date(2026, 12, 28)), 27)


if __name__ == '__main__':
    unittest.main()
