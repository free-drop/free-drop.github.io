import argparse
import csv
import json
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "Heinen, Bakker & Wösten (2020), WENR Rapport 2978, Tabel 3, p. 20"

TEMPLATE_ROWS = [
    ["B01","leemarm, zeer fijn tot matig fijn zand",0.02,0.427,0.0217,1.735,0.981,31.23],
    ["B02","zwak lemig, zeer fijn tot matig fijn zand",0.02,0.434,0.0216,1.349,7.202,83.24],
    ["B03","sterk lemig, zeer fijn tot matig fijn zand",0.02,0.443,0.0150,1.505,0.139,19.08],
    ["B04","zeer sterk lemig, zeer fijn tot matig fijn zand",0.02,0.462,0.0149,1.397,0.295,34.88],
    ["B05","grof zand",0.01,0.381,0.0428,1.808,0.024,63.65],
    ["O01","leemarm, zeer fijn tot matig fijn zand",0.01,0.366,0.0160,2.163,2.868,22.32],
    ["O02","zwak lemig, zeer fijn tot matig fijn zand",0.02,0.387,0.0161,1.524,2.440,22.76],
    ["O03","sterk lemig, zeer fijn tot matig fijn zand",0.01,0.340,0.0172,1.703,0.000,12.37],
    ["O04","zeer sterk lemig, zeer fijn tot matig fijn zand",0.01,0.364,0.0136,1.488,2.179,25.81],
    ["O05","grof zand",0.01,0.337,0.0303,2.888,0.074,17.42],
]


def theta_mvg(row, pF):
    theta_r = float(row["theta_r"])
    theta_s = float(row["theta_s"])
    alpha = float(row["alpha_per_cm"])
    n = float(row["n"])
    m = 1 - 1 / n
    h = 10 ** pF
    return theta_r + (theta_s - theta_r) / ((1 + (alpha * h) ** n) ** m)


def ensure_template(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        return
    with path.open("w", newline="", encoding="utf-8") as handle:
        handle.write("# CHECK EVERY ROW AGAINST TABEL 3 BEFORE USE; add clay/peat blocks if a test course needs them\n")
        writer = csv.writer(handle)
        writer.writerow(["code","description","theta_r","theta_s","alpha_per_cm","n","lambda","ks_cm_per_day","source"])
        for row in TEMPLATE_ROWS:
            writer.writerow([*row, SOURCE])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--output-dir")
    args = parser.parse_args()
    template = ROOT / "pipeline/raw/soils/staring2018_tabel3.csv"
    ensure_template(template)
    with template.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(line for line in handle if not line.startswith("#")))
    parameters = json.loads((ROOT / "data/parameters.json").read_text(encoding="utf-8"))
    pF_fc = parameters["soilWaterReference"]["fieldCapacityPF"]["value"]
    pF_wp = parameters["soilWaterReference"]["wiltingPointPF"]["value"]
    units = {}
    for row in rows:
        code = row["code"].strip()
        if not code.startswith("B"):
            continue
        theta_fc = round(theta_mvg(row, pF_fc), 3)
        theta_wp = round(theta_mvg(row, pF_wp), 3)
        units[code] = {
            "name": row["description"].strip(),
            "staringCode": code,
            "thetaFC": {"value":theta_fc,"unit":"m³/m³","low":theta_fc,"high":theta_fc,"source":"staring2018","status":"sourced","note":f"Computed at pF {pF_fc:.1f} from Mualem-van Genuchten parameters"},
            "thetaWP": {"value":theta_wp,"unit":"m³/m³","low":theta_wp,"high":theta_wp,"source":"staring2018","status":"sourced","note":f"Computed at pF {pF_wp:.1f} from Mualem-van Genuchten parameters"},
        }
    def check(code, fc, wp):
        actual_fc = units[code]["thetaFC"]["value"]
        actual_wp = units[code]["thetaWP"]["value"]
        if abs(actual_fc - fc) > 0.002 or abs(actual_wp - wp) > 0.002:
            raise RuntimeError(f"{code} self-check failed: FC={actual_fc}, WP={actual_wp}")
    check("B01", 0.229, 0.026)
    check("B05", 0.121, 0.012)
    result = {
        "_meta":{"version":"0.1.0","built":date.today().isoformat(),"sources":["staring2018"],"notes":"Top-layer Staringreeks building blocks; BOFEK map lookup deferred."},
        "units":units,
    }
    output_root = Path(args.output_dir) if args.output_dir else ROOT
    soils_path = output_root / "data/soils.json"
    if args.dry_run:
        soils_path = output_root / "soils.json"
    soils_path.parent.mkdir(parents=True, exist_ok=True)
    soils_path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(units)} top-layer soil units to {soils_path}")
    print("Self-check: B01 and B05 values are within tolerance.")


if __name__ == "__main__":
    main()
