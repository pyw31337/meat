import importlib.util
import pathlib
import unittest
from datetime import date, timedelta


ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "build_integrated_meat_analytics",
    ROOT / "scripts" / "build_integrated_meat_analytics.py",
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

TODAY = date(2026, 12, 23)


def signal(**overrides):
    kwargs = {
        "latest_price": 800.0,
        "hist_max": 1000.0,
        "latest_date": TODAY,
        "today": TODAY,
        "spread_vs_30d_pct": -10.0,
        "spread_vs_kamis_pct": -20.0,
        "kamis_benchmark_date": TODAY - timedelta(days=1),
    }
    kwargs.update(overrides)
    return MODULE.classify_buy_signal(**kwargs)


class MeatSignalGuardTest(unittest.TestCase):
    def test_spread_sign_recomputed_from_current_price(self):
        # Above the benchmark must be positive, below it negative.
        self.assertEqual(MODULE.spread_pct(15800, 12066), 30.9)
        self.assertEqual(MODULE.spread_pct(9980, 12066), -17.3)
        self.assertIsNone(MODULE.spread_pct(1000, None))

    def test_no_strong_buy_at_all_time_high(self):
        result = signal(
            latest_price=15800.0,
            hist_max=15800.0,
            spread_vs_30d_pct=23.2,
            spread_vs_kamis_pct=MODULE.spread_pct(15800, 12066),
        )
        self.assertEqual(result, "관망(역대 최고가 부근)")

    def test_no_buy_near_all_time_high_even_if_spreads_look_cheap(self):
        result = signal(latest_price=990.0, hist_max=1000.0)
        self.assertEqual(result, "관망(역대 최고가 부근)")

    def test_stale_basis_date_shows_clean_label_and_date_is_separate(self):
        # 신호 문구에는 날짜를 넣지 않는다 — 날짜는 signal_as_of 필드가 따로 갖는다.
        stale = TODAY - timedelta(days=22)
        result = signal(latest_date=stale)
        self.assertEqual(result, "기준일 오래됨")
        self.assertEqual(signal(latest_date=None), "기준일 없음")

    def test_stale_kamis_benchmark_cannot_trigger_strong_buy(self):
        result = signal(
            spread_vs_30d_pct=13.9,
            spread_vs_kamis_pct=-46.6,
            kamis_benchmark_date=TODAY - timedelta(days=22),
        )
        self.assertEqual(result, "관망")

    def test_positive_spread_blocks_buy_signal(self):
        result = signal(spread_vs_30d_pct=0.0, spread_vs_kamis_pct=100.1)
        self.assertEqual(result, "관망")

    def test_fresh_genuine_low_still_strong_buy(self):
        self.assertTrue(signal().startswith("적극매수"))


if __name__ == "__main__":
    unittest.main()
