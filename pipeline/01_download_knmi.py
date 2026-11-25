import argparse
import csv
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
URL = "https://www.daggegevens.knmi.nl/klimatologie/daggegevens"


def parse_response(text):
    stations = {}
    column_names = None
    for line in text.splitlines():
        if not line.startswith("#"):
            continue
        stripped = line.lstrip("#").strip()
        if stripped.startswith("STN,") and "YYYYMMDD" in stripped:
            column_names = [part.strip() for part in stripped.split(",")]
            continue
        if stripped.startswith("STN:"):
            parts = [part.strip() for part in stripped.split(":")]
            if len(parts) == 6:
                _, station, name, lat, lon, elevation = parts
                stations[station] = {
                    "station": station, "name": name, "lat": float(lat),
                    "lon": float(lon), "elevation_m": float(elevation),
                }
            continue
        match = re.match(r"STN\s*[=:]\s*(\d+)\s+(.+?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$", stripped)
        if match:
            station, name, lat, lon, elevation = match.groups()
            stations[station] = {
                "station": station, "name": name, "lat": float(lat),
                "lon": float(lon), "elevation_m": float(elevation),
            }
            continue
        match = re.match(r"(\d{3})\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(.+)$", stripped)
        if match:
            station, lon, lat, elevation, name = match.groups()
            stations[station] = {
                "station": station, "name": name.strip(), "lat": float(lat),
                "lon": float(lon), "elevation_m": float(elevation),
            }
            continue
    if not column_names:
        raise ValueError("Could not find the KNMI column-name header line.")
    rows = []
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        fields = next(csv.reader([line], skipinitialspace=True))
        if len(fields) != len(column_names):
            raise ValueError(f"Row has {len(fields)} fields; expected {len(column_names)}.")
        row = dict(zip(column_names, (field.strip() for field in fields)))
        ymd = row["YYYYMMDD"]
        rh = row.get("RH")
        ev24 = row.get("EV24")
        rows.append({
            "station": row["STN"],
            "date": f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}",
            "P_mm": 0.0 if rh == "-1" else (float(rh) / 10 if rh else None),
            "ETref_mm": float(ev24) / 10 if ev24 else None,
        })
    return rows, stations


def season_dates(year, season_start, season_end):
    start = date.fromisoformat(f"{year}-{season_start}")
    end = date.fromisoformat(f"{year}-{season_end}")
    if end < start:
        raise ValueError("Configured season.endDate must not precede season.startDate.")
    dates = []
    current = start
    while current <= end:
        dates.append(current.isoformat())
        current += timedelta(days=1)
    return dates


def seasonal_completeness(rows, station, season_start, season_end):
    by_year = {}
    for row in rows:
        if row["station"] == station:
            year = int(row["date"][:4])
            by_year.setdefault(year, {})[row["date"]] = row
    report = {}
    for year, station_days in sorted(by_year.items()):
        expected = season_dates(year, season_start, season_end)
        complete = sum(
            day in station_days and
            station_days[day]["P_mm"] is not None and
            station_days[day]["ETref_mm"] is not None
            for day in expected
        )
        report[year] = {
            "completeDays": complete,
            "seasonDays": len(expected),
            "percent": complete / len(expected) * 100,
            "complete": complete / len(expected) >= 0.95,
        }
    return report


def completeness_summary(seasons):
    if not seasons:
        return "no seasonal data"
    complete = sum(result["complete"] for result in seasons.values())
    mean_percent = sum(result["percent"] for result in seasons.values()) / len(seasons)
    return f"{complete}/{len(seasons)} seasons meet 95%; {mean_percent:.1f}% mean completeness"


def write_outputs(rows, stations, output_root, season_start, season_end):
    knmi_dir = output_root / "pipeline/raw/knmi"
    knmi_dir.mkdir(parents=True, exist_ok=True)
    eligibility = {}
    for station in sorted(stations):
        station_rows = sorted((row for row in rows if row["station"] == station), key=lambda row: row["date"])
        if not station_rows:
            eligibility[station] = {}
            print(f"{station}: dropped (no RH and EV24 daily rows returned)")
            continue
        with (knmi_dir / f"daily_{station}.csv").open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["station", "date", "P_mm", "ETref_mm"])
            writer.writeheader()
            writer.writerows(station_rows)
        missing_p = sum(row["P_mm"] is None for row in station_rows)
        missing_et = sum(row["ETref_mm"] is None for row in station_rows)
        print(
            f"{station}: {station_rows[0]['date']} to {station_rows[-1]['date']}; "
            f"{len(station_rows)} days; missing P_mm={missing_p}; "
            f"missing ETref_mm={missing_et}"
        )
        seasons = seasonal_completeness(
            station_rows, station, season_start, season_end
        )
        eligibility[station] = seasons
        complete = sum(result["complete"] for result in seasons.values())
        total = len(seasons)
        coverage = (
            sum(result["percent"] for result in seasons.values()) / total
            if total else 0.0
        )
        state = "kept" if complete else "dropped"
        print(
            f"{station}: {state} ({complete}/{total} seasons meet 95%; "
            f"mean season completeness {coverage:.1f}%)"
        )
    kept = []
    dropped = []
    for station, seasons in eligibility.items():
        label = f"{station} ({completeness_summary(seasons)})"
        if seasons and any(result["complete"] for result in seasons.values()):
            kept.append(label)
        else:
            dropped.append(label)
    print("Stations kept:", ", ".join(kept) if kept else "none")
    print("Stations dropped:", ", ".join(dropped) if dropped else "none")
    with (knmi_dir / "stations_meta.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["station", "name", "lat", "lon", "elevation_m"])
        writer.writeheader()
        for station in sorted(stations):
            if station in eligibility and eligibility[station]:
                writer.writerow(stations[station])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stations", default="290,260")
    parser.add_argument("--start", default="19910101")
    parser.add_argument("--end")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--output-dir")
    args = parser.parse_args()
    end = args.end or f"{date.today().year - 1}1231"
    parameters = json.loads((ROOT / "data/parameters.json").read_text(encoding="utf-8"))
    season_start = parameters["season"]["startDate"]
    season_end = parameters["season"]["endDate"]
    station_arg = "ALL" if args.stations == "all" else args.stations.replace(",", ":")
    output_root = Path(args.output_dir) if args.output_dir else ROOT
    if args.dry_run:
        text = (ROOT / "tests/fixtures/knmi_synthetic.txt").read_text(encoding="utf-8")
    else:
        response = requests.post(
            URL,
            data={"start": args.start, "end": end, "vars": "RH:EV24", "stns": station_arg},
            timeout=120,
        )
        response.raise_for_status()
        text = response.text
        knmi_dir = output_root / "pipeline/raw/knmi"
        knmi_dir.mkdir(parents=True, exist_ok=True)
        stations_label = "all" if args.stations == "all" else args.stations.replace(",", "-")
        raw_name = f"knmi_{stations_label}_{args.start}_{end}.txt"
        (knmi_dir / raw_name).write_text(text, encoding="utf-8")
        sidecar = {
            "url": URL,
            "request": {"start": args.start, "end": end, "vars": "RH:EV24", "stns": station_arg},
            "downloadTimestamp": datetime.now(timezone.utc).isoformat(),
        }
        (knmi_dir / f"{raw_name}.json").write_text(json.dumps(sidecar, indent=2) + "\n", encoding="utf-8")
    rows, stations = parse_response(text)
    write_outputs(rows, stations, output_root, season_start, season_end)


if __name__ == "__main__":
    main()
