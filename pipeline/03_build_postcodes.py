import argparse
import csv
import json
import math
from collections import Counter
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def haversine_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(math.radians, (lat1, lon1, lat2, lon2))
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371.0088 * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def seasonal_completeness(daily_path):
    days = complete = 0
    with daily_path.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if "04-01" <= row["date"][5:] <= "10-31":
                days += 1
                if row["P_mm"] not in ("", "null") and row["ETref_mm"] not in ("", "null"):
                    complete += 1
    return complete / days * 100 if days else 0.0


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
    eligible = []
    for station_id in sorted(station_ids):
        station = available[station_id]
        daily_path = daily_dir / f"daily_{station['station']}.csv"
        if not daily_path.exists():
            raise RuntimeError(f"Missing daily data for station {station_id}: {daily_path}")
        completeness = seasonal_completeness(daily_path)
        if completeness >= 95:
            eligible.append(station)
    if not eligible:
        raise RuntimeError("No stations meet the 95% April-October completeness requirement.")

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
