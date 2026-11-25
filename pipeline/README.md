# Data pipeline

## Maintenance guide

Phase 4 uses a lean, offline-first pipeline. It does not contain a Python copy of the soil-water model. The existing JavaScript model in `js/model/demand.js` is run by Node in `04_run_model.mjs`.

Create the environment once:

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r pipeline/requirements.txt
```

Real-data commands, in order:

```bash
python3 pipeline/01_download_knmi.py --stations 290,260
python3 pipeline/02_build_soils.py
python3 pipeline/03_build_postcodes.py --stations 290,260
node pipeline/04_run_model.mjs --stations 290,260
node pipeline/05_compare_course.mjs --case tests/cases/private/<name>.json
python3 -m unittest pipeline/test_pipeline.py
node --test
```

For every KNMI station, script 01 writes unchanged raw text and a request sidecar in `pipeline/raw/knmi/`, plus tidy daily CSV files and `stations_meta.csv`.

Script 02 creates `data/soils.json` from `pipeline/raw/soils/staring2018_tabel3.csv`. Only top-layer B codes are included. Check every Staringreeks row against Table 3 before use.

Script 03 assigns each pc4 to the nearest sufficiently complete station and merges test-course soil assignments from `pipeline/raw/soils/test_courses.csv`. The header-only template is created automatically.

Script 04 imports `runCourse`, `summarise`, and `droughtFrequency` from JavaScript. It writes `data/stations.json` and `data/climate/<station>.json`.

To add the latest available season, request through 31 October even though the calendar year has not ended:

```bash
python3 pipeline/01_download_knmi.py --stations 290,260 --end <YYYY>1031
node pipeline/04_run_model.mjs --stations 290,260
```

Script 05 compares a private course case with the matching station climate and emits a Markdown report. Private case files stay local; `tests/cases/private/EXAMPLE.json` is the only tracked file in that directory and contains zeros to demonstrate input validation.

Offline synthetic checks:

```bash
python3 pipeline/01_download_knmi.py --dry-run --output-dir /tmp/free-drop-phase4
python3 pipeline/02_build_soils.py --dry-run --output-dir /tmp/free-drop-phase4
python3 pipeline/03_build_postcodes.py --dry-run --output-dir /tmp/free-drop-phase4
node pipeline/04_run_model.mjs --dry-run --output-dir /tmp/free-drop-phase4
python3 -m unittest pipeline/test_pipeline.py
node --test
```

Dry-run mode never writes under `data/` or `pipeline/raw/` real-data locations. Re-run scripts once a year after KNMI has released the previous full year. Add a new station to `--stations`; script 01 will add its metadata and daily CSV. Add a new soil block only after checking the Staringreeks parameters and completing its test-course mapping.
