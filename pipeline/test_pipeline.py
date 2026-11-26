import csv
import io
import importlib.util
import unittest
from contextlib import redirect_stdout
from pathlib import Path
import json
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def knmi_response(stations, ymd):
    lines = ["# STN, YYYYMMDD, RH, EV24"]
    for station in stations:
        lines.append(f"# STN: {station}: Station {station}: 52.0: 5.0: 10")
    lines.extend(f"{station},{ymd},1,1" for station in stations)
    return "\n".join(lines) + "\n"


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

    def test_all_station_download_batches_and_merges_station_headers(self):
        knmi = load_module("download_knmi_batches", ROOT / "pipeline/01_download_knmi.py")
        station_ids = [f"{number:03d}" for number in range(1, 7)]
        calls = []

        def fake_post(_url, *, data, timeout):
            calls.append(data.copy())
            ids = station_ids if data["stns"] == "ALL" else data["stns"].split(":")
            return SimpleNamespace(status_code=200, text=knmi_response(ids, data["start"]))

        with tempfile.TemporaryDirectory() as temporary:
            output_root = Path(temporary)
            with patch.object(knmi.requests, "post", side_effect=fake_post), patch.object(knmi.time, "sleep") as pause:
                rows, stations = knmi.download_all_stations("19910101", "20261031", output_root)
                with redirect_stdout(io.StringIO()):
                    knmi.write_outputs(rows, stations, output_root, "04-01", "10-31")

            self.assertEqual(calls[0]["stns"], "ALL")
            self.assertEqual(calls[0]["start"], calls[0]["end"])
            self.assertEqual([len(call["stns"].split(":")) for call in calls[1:]], [5, 1])
            self.assertEqual(len(pause.call_args_list), 2)
            self.assertEqual(len(rows), 6)
            self.assertEqual(set(stations), set(station_ids))
            daily_dir = output_root / "pipeline/raw/knmi"
            with (daily_dir / "stations_meta.csv").open(newline="", encoding="utf-8") as handle:
                self.assertEqual({row["station"] for row in csv.DictReader(handle)}, set(station_ids))
            self.assertTrue(all((daily_dir / f"daily_{station}.csv").exists() for station in station_ids))

    def test_all_station_download_retries_html_and_never_saves_html(self):
        knmi = load_module("download_knmi_retries", ROOT / "pipeline/01_download_knmi.py")
        valid = knmi_response(["290"], "20261031")
        responses = iter([
            SimpleNamespace(status_code=200, text="<html>temporary service page</html>"),
            SimpleNamespace(status_code=200, text=valid),
        ])
        with tempfile.TemporaryDirectory() as temporary:
            output_root = Path(temporary)
            with patch.object(knmi.requests, "post", side_effect=lambda *args, **kwargs: next(responses)) as post, \
                    patch.object(knmi.time, "sleep") as pause:
                text, rows, stations = knmi.request_knmi_data(
                    "20261031", "20261031", "290", "retry-fixture"
                )
                self.assertEqual(len(rows), 1)
                self.assertIn("290", stations)
                self.assertEqual(text, valid)
                self.assertEqual(post.call_count, 2)
                pause.assert_called_once_with(knmi.RETRY_BACKOFF_SECONDS)
                self.assertEqual(list(output_root.iterdir()), [])

            with patch.object(knmi.requests, "post", return_value=SimpleNamespace(
                status_code=200, text="<html>temporary service page</html>"
            )), patch.object(knmi.time, "sleep"):
                with self.assertRaisesRegex(RuntimeError, r"station batch ALL station discovery.*first 200 characters"):
                    knmi.download_all_stations("19910101", "20261031", output_root)
            self.assertEqual(list(output_root.iterdir()), [])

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

    def test_postcode_uses_nearby_eligible_station_from_all_station_fixture(self):
        builder = load_module("build_postcodes", ROOT / "pipeline/03_build_postcodes.py")
        knmi = load_module("download_knmi", ROOT / "pipeline/01_download_knmi.py")
        with tempfile.TemporaryDirectory() as temporary:
            output_root = Path(temporary)
            daily_dir = output_root / "pipeline/raw/knmi"
            daily_dir.mkdir(parents=True)
            fixture = ROOT / "tests/fixtures/stations_meta.csv"
            (daily_dir / "stations_meta.csv").write_text(fixture.read_text(encoding="utf-8"), encoding="utf-8")
            seasons = [
                day
                for year in range(2006, 2026)
                for day in knmi.season_dates(year, "04-01", "10-31")
            ]
            for station in ("260", "290", "999"):
                with (daily_dir / f"daily_{station}.csv").open("w", newline="", encoding="utf-8") as handle:
                    writer = csv.DictWriter(handle, fieldnames=["station", "date", "P_mm", "ETref_mm"])
                    writer.writeheader()
                    writer.writerows({
                        "station": station,
                        "date": day,
                        "P_mm": 1.0,
                        "ETref_mm": 2.0
                    } for day in seasons)

            old_argv = sys.argv
            sys.argv = [
                "03_build_postcodes.py",
                "--stations", "all",
                "--dry-run",
                "--output-dir", str(output_root)
            ]
            try:
                with redirect_stdout(io.StringIO()):
                    builder.main()
            finally:
                sys.argv = old_argv

            postcodes = json.loads((output_root / "postcodes.json").read_text(encoding="utf-8"))
            self.assertEqual(postcodes["pc4"]["9711"]["station"], "999")


if __name__ == "__main__":
    unittest.main()
