import argparse
import csv
import json
import math
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371.0088 * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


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


def seasonal_completeness(daily_path, season_start="04-01", season_end="10-31"):
    observed = {}
    with daily_path.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            row_date = row["date"]
            if len(row_date) != 10 or row_date[4] != "-":
                continue
            year = int(row_date[:4])
            try:
                precipitation = float(row["P_mm"])
                et_ref = float(row["ETref_mm"])
                complete = math.isfinite(precipitation) and math.isfinite(et_ref)
            except (TypeError, ValueError):
                complete = False
            observed.setdefault(year, {})[row_date] = complete
    report = {}
    for year, station_days in observed.items():
        expected = season_dates(year, season_start, season_end)
        complete_days = sum(
            station_days.get(day, False) for day in expected
        )
        completeness = complete_days / len(expected) * 100
        report[year] = {
            "completeDays": complete_days,
            "seasonDays": len(expected),
            "percent": completeness,
            "complete": completeness >= 95,
        }
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--stations", default="290,260")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--output-dir")
    args = parser.parse_args()
    output_root = Path(args.output_dir) if args.output_dir else ROOT
    meta_path = (
        output_root / "pipeline/raw/knmi/stations_meta.csv"
        if args.dry_run
        else ROOT / "pipeline/raw/knmi/stations_meta.csv"
    )
    daily_dir = (
        output_root / "pipeline/raw/knmi"
        if args.dry_run
        else ROOT / "pipeline/raw/knmi"
    )
    if not meta_path.exists():
        if not args.dry_run:
            raise RuntimeError("Run 01_download_knmi.py first.")
        raise RuntimeError("Dry-run postcode building requires synthetic KNMI metadata from script 01.")
    with meta_path.open(newline="", encoding="utf-8") as handle:
        all_meta = list(csv.DictReader(handle))
    available = {str(row["station"]): row for row in all_meta}
    station_ids = set(available) if args.stations == "all" else {
        station.strip() for station in args.stations.split(",") if station.strip()
    }
    missing_stations = station_ids - set(available)
    if missing_stations:
        raise RuntimeError(f"Stations missing from {meta_path}: {', '.join(sorted(missing_stations))}")
    parameters = json.loads((ROOT / "data/parameters.json").read_text(encoding="utf-8"))
    season_start = parameters["season"]["startDate"]
    season_end = parameters["season"]["endDate"]
    eligible = []
    station_completeness = {}
    for station_id in sorted(station_ids):
        station = available[station_id]
        daily_path = daily_dir / f"daily_{station['station']}.csv"
        if not daily_path.exists():
            raise RuntimeError(f"Missing daily data for station {station_id}: {daily_path}")
        seasons = seasonal_completeness(daily_path, season_start, season_end)
        station_completeness[station_id] = seasons
        complete_seasons = sum(season["complete"] for season in seasons.values())
        mean_completeness = (
            sum(season["percent"] for season in seasons.values()) / len(seasons)
            if seasons else 0
        )
        status = "kept" if complete_seasons else "dropped"
        print(
            f"Station {station_id}: {status}; {complete_seasons}/{len(seasons)} seasons "
            f"meet 95% (mean completeness {mean_completeness:.1f}%)."
        )
        if complete_seasons:
            eligible.append(station)
    if not eligible:
        raise RuntimeError("No stations meet the 95% April-October completeness requirement.")
    kept = [
        f"{station['station']} ({sum(value['complete'] for value in station_completeness[station['station']].values())}/"
        f"{len(station_completeness[station['station']])} seasons)"
        for station in eligible
    ]
    dropped = []
    for station_id, seasons in station_completeness.items():
        if not any(value["complete"] for value in seasons.values()):
            label = "no seasonal data" if not seasons else (
                f"{sum(value['complete'] for value in seasons.values())}/{len(seasons)} seasons"
            )
            dropped.append(f"{station_id} ({label})")
    print("Eligible stations:", ", ".join(kept))
    print("Ineligible stations:", ", ".join(dropped) if dropped else "none")

    postcodes = json.loads((ROOT / "data/postcodes.json").read_text(encoding="utf-8"))
    test_path = (
        output_root / "pipeline/raw/soils/test_courses.csv"
        if args.dry_run
        else ROOT / "pipeline/raw/soils/test_courses.csv"
    )
    test_path.parent.mkdir(parents=True, exist_ok=True)
    if not test_path.exists():
        with test_path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["course","pc4","staring_top_block","gt","soil_source","checked_by","checked_on"])
            writer.writeheader()
    with test_path.open(newline="", encoding="utf-8") as handle:
        test_courses = list(csv.DictReader(handle))
    test_by_pc4 = {row["pc4"].strip(): row for row in test_courses if row["pc4"].strip()}

    distribution = Counter()
    max_distance = 0.0
    matched = []
    for pc4, record in postcodes["pc4"].items():
        nearest = min(eligible, key=lambda s: haversine_km(record["lat"], record["lon"], float(s["lat"]), float(s["lon"])))
        distance = haversine_km(record["lat"], record["lon"], float(nearest["lat"]), float(nearest["lon"]))
        record["station"] = nearest["station"]
        record["stationDistanceKm"] = round(distance, 2)
        max_distance = max(max_distance, distance)
        distribution[nearest["station"]] += 1
        test = test_by_pc4.get(pc4)
        if test:
            record["soilUnit"] = test["staring_top_block"] or None
            record["gt"] = test["gt"] or None
            record["soilSource"] = test["soil_source"] or None
            record["soilCheckedOn"] = test["checked_on"] or None
            matched.append(test["course"])

    postcodes["_meta"].update({
        "version":"0.1.0","built":date.today().isoformat(),"sources":[],
        "notes":"Nearest-station assignments use stations with at least 95% April-October completeness.",
        "soilEstimate":False,
    })
    output_path = output_root / "data/postcodes.json"
    if args.dry_run:
        output_path = output_root / "postcodes.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(postcodes, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Processed {len(postcodes['pc4'])} pc4 records")
    print("Station distribution:", dict(sorted(distribution.items())))
    print(f"Max distance: {max_distance:.2f} km")
    print("Matched test courses:", ", ".join(matched) if matched else "none")


if __name__ == "__main__":
    main()
