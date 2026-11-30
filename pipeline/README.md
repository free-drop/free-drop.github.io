# Data pipeline

## Maintenance guide

Phase 4 uses a lean, offline-first pipeline. It does not contain a Python copy of the soil-water model. The existing JavaScript model in `js/model/demand.js` is run by Node in `04_run_model.mjs`.

Create the environment once:

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r pipeline/requirements.txt
```

Real-data commands, in order (all stations that return RH and EV24 observations):

```bash
python3 pipeline/01_download_knmi.py --stations all --end <YYYY>1031
python3 pipeline/02_build_soils.py
python3 pipeline/03_build_postcodes.py --stations all
node pipeline/04_run_model.mjs --stations all
node pipeline/05_compare_course.mjs --case tests/cases/private/<name>.json
python3 -m unittest pipeline/test_pipeline.py
node --test
```

From 2027, use `01b_download_kdp.py`; the old script stops working when KNMI closes the daggegevens service at the end of 2026. Before the first KDP run, the team must verify and fill `KDP_DATASET_NAME`, `KDP_DATASET_VERSION`, and `KDP_FILE_PATTERN` in the script. Store the API key only in `KNMI_KDP_API_KEY`; the downloader sends it in the KDP `Authorization` header and never writes it to a file.

For every KNMI station returned with RH and EV24, script 01 writes unchanged raw text and a request sidecar in `pipeline/raw/knmi/`, plus tidy daily CSV files and `stations_meta.csv`. A season is complete when at least 95% of expected days contain both RH and EV24. The shared `js/data/stationEligibility.js` function then requires at least `stationMinSeasons` complete seasons and a latest complete season no more than `stationMaxGapSeasons` years behind the latest season in the dataset. Scripts 03 and 04 print kept/dropped status and rejection reasons; script 04 also excludes each incomplete season from results. The Python postcode builder calls the shared JavaScript eligibility function through Node, so Node.js must be available for that step too.

The KDP route uses the official Open Data API file-list and temporary-download-URL endpoints. Its dataset and filename format are not selected yet. `01b_download_kdp.py` reuses the KNMI response parser and output writer once the team has confirmed that the chosen files use the same documented daily format; otherwise add and validate a dataset-specific parser before using it. It writes the same `daily_<station>.csv` and `stations_meta.csv` outputs without changing model data.

KNMI states that this script-download method stops at the end of 2026; future updates need the KNMI Data Platform (KDP) and an API key.

Script 02 creates `data/soils.json` from `pipeline/raw/soils/staring2018_tabel3.csv`. Only top-layer B codes are included. Check every Staringreeks row against Table 3 before use.

Script 03 assigns each pc4 to the nearest eligible station by haversine distance and reports the eligible/ineligible station lists with reasons, assignment counts, and maximum postcode-to-station distance. It merges test-course soil assignments from `pipeline/raw/soils/test_courses.csv`. The header-only template is created automatically.

Script 04 imports `runCourse`, `summarise`, and `droughtFrequency` from JavaScript. It writes `data/stations.json` and compact `data/climate/<station>.json` files. Each climate file stores `_meta`, `station`, the first season's `start` date, and per-year `P_mm` and `ETref_mm` arrays in date order (1 April–31 October). Missing values are `null`; values are rounded to the source resolution of 0.1 mm. This stores the same daily information as the legacy `days` objects with substantially less JSON overhead. The browser loader expands the arrays for model use and continues to accept legacy files.

A 1991–2026 climate snapshot is about 53 KB in compact form, down from about 622 KB in the legacy format (roughly 91% smaller). This keeps the browser data footprint practical as eligible station coverage expands.

To add the latest available season, request through 31 October even though the calendar year has not ended:

```bash
python3 pipeline/01_download_knmi.py --stations all --end <YYYY>1031
python3 pipeline/03_build_postcodes.py --stations all
node pipeline/04_run_model.mjs --stations all
```

Script 05 compares a private course case with the matching station climate and emits a Markdown report. Private case files stay local; `tests/cases/private/EXAMPLE.json` is the only tracked file in that directory and contains zeros to demonstrate input validation.

Offline synthetic checks:

```bash
python3 pipeline/01_download_knmi.py --dry-run --output-dir /tmp/free-drop-phase7
python3 pipeline/02_build_soils.py --dry-run --output-dir /tmp/free-drop-phase7
python3 -c 'import json; p=json.load(open("data/parameters.json")); p["stationMinSeasons"]["value"]=2; json.dump(p,open("/tmp/free-drop-phase7/parameters.json","w"))'
python3 pipeline/03_build_postcodes.py --dry-run --output-dir /tmp/free-drop-phase7
node pipeline/04_run_model.mjs --dry-run --output-dir /tmp/free-drop-phase7
python3 -m unittest pipeline/test_pipeline.py
node --test
```

Dry-run mode never writes under `data/` or `pipeline/raw/` real-data locations. Re-run scripts once a year after KNMI has released the previous full year. `--stations all` requests every station in the KNMI response that reports both requested variables; completeness filtering then determines which stations are eligible. The compact all-station climate files avoid storing repeated date/property keys on every daily row, keeping the browser data footprint smaller as station coverage expands. Add a new soil block only after checking the Staringreeks parameters and completing its test-course mapping.
