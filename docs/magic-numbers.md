# Magic-number audit (Phase 10.4, release 3.0.0-rc.1)

Every numeric literal in `js/` and the pipeline scripts that is not a unit conversion (×1000 for mm·m² ↔ m³, ×100 for percent), an array index, or drawing geometry was reviewed. Nothing below was moved yet: the brief asks for the list first. Items marked **Move** are proposals for the team; each needs a status (`sourced` or `assumption`) and a note if it goes into `data/parameters.json`.

## Model values hard-coded in code

| Where | Literal | Meaning | Proposal |
|---|---|---|---|
| `js/model/demand.js` (`summarizeSeries`, `summarizeTotal`); `js/ui/reportSections.js`; `pipeline/04_run_model.mjs` | `2018` | The reference drought year shown next to P50 and P90 | **Move** to `parameters.json` as `referenceDroughtYear` (assumption; KNMI 2018 drought report as context). Then a future reference year needs no code change. |
| `pipeline/01_download_knmi.py`, `pipeline/03_build_postcodes.py` (as `95`), `pipeline/04_run_model.mjs` | `0.95` | Minimum share of valid RH and EV24 days for a complete season | **Move** to `parameters.json` as `seasonCompletenessMin` next to `stationMinSeasons`, read by all three scripts. Today the same rule is typed in four places. |
| `js/model/sources.js` | `SENSITIVITY_FRACTION = 0.25` | ±25% change to one MCDA criterion weight when testing whether the top source is stable | **Move** to `data/weights.json` beside the MCDA weights (team choice). |
| `pipeline/04_run_model.mjs` | `LUMBRICUS_NORMAL_M3 = 18000`, `LUMBRICUS_DRY_M3 = 54000`, `LUMBRICUS_AREA_HA = 18`, deficits `100` and `300` mm | Sense-check benchmark (De Boer 2020, table by Lumbricus) | Keep as named constants; already sourced in the comment (`deboer2020`). Not used by the app. |
| `pipeline/04_run_model.mjs` | `SENSE_FACTOR = 2` | Sense check passes within a factor 2 of the benchmark | Keep; team choice for a validation script, documented in `docs/validation-log.md`. |
| `js/ui/pages/questionnaire.js` (`qField`, `readQ`) | `1991` | Earliest accepted "consumption year" | **Change** to the earliest season in `data/stations.json` so it follows the data. Behaviour change, so not done in the clean-up. |

## Definitions and conventions (keep)

| Where | Literal | Why it stays |
|---|---|---|
| `js/model/checks.js`, `js/model/demand.js` | `0.5`, `0.9` in `percentile(...)` | Definitions of P50 and P90. |
| `js/model/demand.js` | `UNCERTAIN_PARAMETERS = ['DU', 'Zr', 'p', 'MAD', 'Kc']` | The set varied in the sensitivity run; structural, documented in `docs/methods.md`. |
| `js/model/units.js` | rounding to 5 and 10 decimals | Numerical tidiness for mm and m³; not a model value. |
| `js/model/storage.js`, `js/model/checks.js` | `(low + high) / 2` | Bisection midpoint when sizing storage. |
| `js/model/waterBalance.js`, `js/model/demand.js` | `month * 100 + day`, `2000` | MMDD encoding and a leap year used only to validate dates. |
| `js/data/location.js` | `EARTH_MEAN_RADIUS_KM = 6371.0088` | IUGG mean Earth radius for haversine distances. |
| `js/data/location.js`, `js/data/live.js` | `4000` ms timeouts, `ADDRESS_SEARCH_ROWS = 5` | Network behaviour, named constants. |
| `js/app/state.js` | `SCHEMA_VERSION = 1` | Saved-answers format version. |

## Drawing geometry (exempt)

`js/ui/pages/location.js` map projection (`3.2`, `95`, `53.6`, `150`), canvas size (`389 × 435`, scale `2`), edge alpha values and the colour-tone hash; `js/ui/pages/home.js` ripple shape; `js/ui/reportSections.js` chart layout (`630`, `168`, `53`, `64`, `15`, `30`). These only place pixels.

## Finding to check (not a magic number)

`js/model/checks.js` reports the storage "P90" overflow as the 90th percentile of overflow across seasons. High overflow happens in **wet** seasons, so this value is not the overflow in a 1-in-10 dry year, unlike the self-sufficiency and shortfall values next to it. Suggest labelling it "overflow, 90th percentile (wet years)" or reporting the overflow of the dry-year season instead. Team decision; not changed.
