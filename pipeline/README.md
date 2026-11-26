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

For every KNMI station returned with RH and EV24, script 01 writes unchanged raw text and a request sidecar in `pipeline/raw/knmi/`, plus tidy daily CSV files and `stations_meta.csv`. It reports each station's completeness by April–October season. A season is complete when at least 95% of expected days contain both RH and EV24; stations with no qualifying season are dropped. Scripts 03 and 04 independently enforce the same rule before assigning or modelling a station, and 04 excludes incomplete seasons from results.

KNMI states that this script-download method stops at the end of 2026; future updates need the KNMI Data Platform (KDP) and an API key.

Script 02 creates `data/soils.json` from `pipeline/raw/soils/staring2018_tabel3.csv`. Only top-layer B codes are included. Check every Staringreeks row against Table 3 before use.

Script 03 assigns each pc4 to the nearest eligible station by haversine distance and reports the eligible/ineligible station lists, assignment counts, and maximum postcode-to-station distance. It merges test-course soil assignments from `pipeline/raw/soils/test_courses.csv`. The header-only template is created automatically.

Script 04 imports `runCourse`, `summarise`, and `droughtFrequency` from JavaScript. It writes `data/stations.json` and compact `data/climate/<station>.json` files. Each climate file stores `_meta`, `station`, the first season's `start` date, and per-year `P_mm` and `ETref_mm` arrays in date order (1 April–31 October). Missing values are `null`; values are rounded to the source resolution of 0.1 mm. This stores the same daily information as the legacy `days` objects with substantially less JSON overhead. The browser loader expands the arrays for model use and continues to accept legacy files.

The two checked-in 1991–2026 climate snapshots are about 53 KB each in compact form, down from about 622 KB each in the legacy format (roughly 91% smaller). At that size, 30 comparable station snapshots would be about 1.6 MB rather than about 18.7 MB, before the station summary file.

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
python3 pipeline/03_build_postcodes.py --dry-run --output-dir /tmp/free-drop-phase7
node pipeline/04_run_model.mjs --dry-run --output-dir /tmp/free-drop-phase7
python3 -m unittest pipeline/test_pipeline.py
node --test
```

Dry-run mode never writes under `data/` or `pipeline/raw/` real-data locations. Re-run scripts once a year after KNMI has released the previous full year. `--stations all` requests every station in the KNMI response that reports both requested variables; completeness filtering then determines which stations are eligible. The compact all-station climate files avoid storing repeated date/property keys on every daily row, keeping the browser data footprint smaller as station coverage expands. Add a new soil block only after checking the Staringreeks parameters and completing its test-course mapping.
