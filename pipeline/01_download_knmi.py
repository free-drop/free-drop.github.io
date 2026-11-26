import argparse
import csv
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import time

import requests

ROOT = Path(__file__).resolve().parents[1]
URL = "https://www.daggegevens.knmi.nl/klimatologie/daggegevens"
BATCH_SIZE = 5
MAX_RETRIES = 3
REQUEST_PAUSE_SECONDS = 1
RETRY_BACKOFF_SECONDS = 2
REQUEST_TIMEOUT_SECONDS = 120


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


def request_knmi_data(start, end, station_arg, batch_label):
    payload = {"start": start, "end": end, "vars": "RH:EV24", "stns": station_arg}
    for retry in range(MAX_RETRIES + 1):
        try:
            response = requests.post(URL, data=payload, timeout=REQUEST_TIMEOUT_SECONDS)
            text = response.text
            preview = text[:200]
            if response.status_code >= 400:
                raise ValueError(
                    f"HTTP {response.status_code}; first 200 characters: {preview!r}"
                )
            if text.lstrip().startswith("<"):
                raise ValueError(
                    f"KNMI returned an HTML response; first 200 characters: {preview!r}"
                )
            if not any(line.strip() and not line.lstrip().startswith("#") for line in text.splitlines()):
                raise ValueError(
                    f"KNMI returned no data rows; first 200 characters: {preview!r}"
                )
            try:
                rows, stations = parse_response(text)
            except (KeyError, ValueError, csv.Error) as error:
                raise ValueError(
                    f"KNMI response could not be parsed ({error}); "
                    f"first 200 characters: {preview!r}"
                ) from error
            if not rows:
                raise ValueError(
                    f"KNMI returned no data rows; first 200 characters: {preview!r}"
                )
            return text, rows, stations
        except (requests.RequestException, ValueError) as error:
            if retry == MAX_RETRIES:
                raise RuntimeError(
                    f"KNMI request failed for station batch {batch_label} "
                    f"after {MAX_RETRIES} retries: {error}"
                ) from error
            time.sleep(RETRY_BACKOFF_SECONDS * (2 ** retry))


def save_raw_response(text, output_root, filename, request):
    knmi_dir = output_root / "pipeline/raw/knmi"
    knmi_dir.mkdir(parents=True, exist_ok=True)
    (knmi_dir / filename).write_text(text, encoding="utf-8")
    sidecar = {
        "url": URL,
        "request": request,
        "downloadTimestamp": datetime.now(timezone.utc).isoformat(),
    }
    (knmi_dir / f"{filename}.json").write_text(
        json.dumps(sidecar, indent=2) + "\n",
        encoding="utf-8",
    )


def download_all_stations(start, end, output_root):
    text, _, discovered = request_knmi_data(end, end, "ALL", "ALL station discovery")
    save_raw_response(
        text,
        output_root,
        f"knmi_all_station_list_{end}_{end}.txt",
        {"start": end, "end": end, "vars": "RH:EV24", "stns": "ALL"},
    )
    station_ids = sorted(discovered)
    if not station_ids:
        raise RuntimeError(
            f"KNMI station discovery returned no station headers for batch ALL; "
            f"first 200 characters: {text[:200]!r}"
        )

    all_rows = []
    all_stations = dict(discovered)
    for offset in range(0, len(station_ids), BATCH_SIZE):
        batch_number = offset // BATCH_SIZE + 1
        batch = station_ids[offset:offset + BATCH_SIZE]
        station_arg = ":".join(batch)
        batch_label = f"{batch_number} ({station_arg})"
        time.sleep(REQUEST_PAUSE_SECONDS)
        text, rows, stations = request_knmi_data(start, end, station_arg, batch_label)
        all_rows.extend(rows)
        all_stations.update(stations)
        save_raw_response(
            text,
            output_root,
            f"knmi_all_batch_{batch_number:03d}_{'-'.join(batch)}_{start}_{end}.txt",
            {"start": start, "end": end, "vars": "RH:EV24", "stns": station_arg},
        )
    return all_rows, all_stations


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
    rows_by_station = {}
    for row in rows:
        rows_by_station.setdefault(row["station"], []).append(row)
    eligibility = {}
    for station in sorted(stations):
        station_rows = sorted(rows_by_station.get(station, []), key=lambda row: row["date"])
        daily_path = knmi_dir / f"daily_{station}.csv"
        with daily_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(
                handle,
                fieldnames=["station", "date", "P_mm", "ETref_mm"],
                lineterminator="\n",
            )
            writer.writeheader()
            writer.writerows(station_rows)
        if not station_rows:
            eligibility[station] = {}
            print(f"{station}: dropped (no RH and EV24 daily rows returned)")
            continue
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
        writer = csv.DictWriter(
            handle,
            fieldnames=["station", "name", "lat", "lon", "elevation_m"],
            lineterminator="\n",
        )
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
    parameters = json.loads((ROOT / "data/parameters.json").read_text(encoding="utf-8"))
    season_start = parameters["season"]["startDate"]
    season_end = parameters["season"]["endDate"]
    output_root = Path(args.output_dir) if args.output_dir else ROOT
    if args.dry_run:
        text = (ROOT / "tests/fixtures/knmi_synthetic.txt").read_text(encoding="utf-8")
        rows, stations = parse_response(text)
    elif args.stations == "all":
        rows, stations = download_all_stations(args.start, end, output_root)
    else:
        station_arg = args.stations.replace(",", ":")
        text, rows, stations = request_knmi_data(
            args.start,
            end,
            station_arg,
            station_arg,
        )
        stations_label = args.stations.replace(",", "-")
        save_raw_response(
            text,
            output_root,
            f"knmi_{stations_label}_{args.start}_{end}.txt",
            {"start": args.start, "end": end, "vars": "RH:EV24", "stns": station_arg},
        )
    write_outputs(rows, stations, output_root, season_start, season_end)


if __name__ == "__main__":
    main()
