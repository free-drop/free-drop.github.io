import argparse
import csv
import json
import re
from datetime import date, datetime, timezone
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


def seasonal_completeness(rows, station):
    seasonal = [
        row for row in rows
        if row["station"] == station and "04-01" <= row["date"][5:] <= "10-31"
    ]
    complete = sum(row["P_mm"] is not None and row["ETref_mm"] is not None for row in seasonal)
    return complete / len(seasonal) * 100 if seasonal else 0.0


def write_outputs(rows, stations, output_root):
    knmi_dir = output_root / "pipeline/raw/knmi"
    knmi_dir.mkdir(parents=True, exist_ok=True)
    for station in sorted(stations):
        station_rows = sorted((row for row in rows if row["station"] == station), key=lambda row: row["date"])
        if not station_rows:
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
            f"missing ETref_mm={missing_et}; "
            f"Apr-Oct completeness={seasonal_completeness(station_rows, station):.1f}%"
        )
    with (knmi_dir / "stations_meta.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["station", "name", "lat", "lon", "elevation_m"])
        writer.writeheader()
        for station in sorted(stations):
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
    write_outputs(rows, stations, output_root)


if __name__ == "__main__":
    main()
