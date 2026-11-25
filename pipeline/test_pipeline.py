import csv
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PipelineTests(unittest.TestCase):
    def test_knmi_synthetic_parser(self):
        knmi = load_module("download_knmi", ROOT / "pipeline/01_download_knmi.py")
        text = (ROOT / "tests/fixtures/knmi_synthetic.txt").read_text(encoding="utf-8")
        rows, stations = knmi.parse_response(text)
        self.assertEqual(len(rows), 856)
        self.assertEqual(rows[1]["P_mm"], 0.0)
        self.assertTrue(any(row["P_mm"] is None for row in rows))
        self.assertTrue(any(row["ETref_mm"] is None for row in rows))
        self.assertIn("290", stations)

    def test_van_genuchten_b01_b05(self):
        soils = load_module("build_soils", ROOT / "pipeline/02_build_soils.py")
        row_b01 = {"theta_r":"0.02","theta_s":"0.427","alpha_per_cm":"0.0217","n":"1.735"}
        row_b05 = {"theta_r":"0.01","theta_s":"0.381","alpha_per_cm":"0.0428","n":"1.808"}
        b01_fc = soils.theta_mvg(row_b01, 2.0)
        b01_wp = soils.theta_mvg(row_b01, 4.2)
        b05_fc = soils.theta_mvg(row_b05, 2.0)
        b05_wp = soils.theta_mvg(row_b05, 4.2)
        self.assertAlmostEqual(b01_fc, 0.229, delta=0.002)
        self.assertAlmostEqual(b01_wp, 0.026, delta=0.002)
        self.assertAlmostEqual(b05_fc, 0.121, delta=0.002)
        self.assertAlmostEqual(b05_wp, 0.012, delta=0.002)

    def test_partial_calendar_year_can_have_complete_season(self):
        knmi = load_module("download_knmi", ROOT / "pipeline/01_download_knmi.py")
        rows = [
            {"station": "290", "date": date, "P_mm": 1.0, "ETref_mm": 2.0}
            for date in knmi.season_dates(2026, "04-01", "10-31")
        ]
        result = knmi.seasonal_completeness(rows, "290", "04-01", "10-31")
        self.assertEqual(result[2026]["percent"], 100)
        self.assertTrue(result[2026]["complete"])


if __name__ == "__main__":
    unittest.main()
