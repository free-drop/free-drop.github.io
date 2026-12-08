# Free Drop – build brief for GitHub Copilot (Agent mode)

> **How to use this brief.** Save this file in the project root as `COPILOT-BRIEF.md`. In Copilot Chat (Agent mode), start each session with:
> *"Read COPILOT-BRIEF.md in full. We are doing Phase N only. Follow the brief's rules, do the steps for Phase N, run the checks listed for it, update docs/changelog.md, then stop and summarise what you changed and what I need to do next."*
> Do one phase per session. Do not ask Copilot to do the whole brief at once.

---

## 0. Your role and the ground rules

You are helping a University of Twente student team rebuild **Free Drop**, a decision-support web tool that helps Dutch golf courses (a) understand how much irrigation water they actually need, (b) compare that with what they use, and (c) assess alternative water sources and storage. Clients: De WaterBank (residual water broker) and the NGF (Royal Dutch Golf Federation).

The original prototype was `legacy/prototype-v1.html`; it was removed from the published site in v3.0.0-rc.2 and is kept in the git history (commit 16045d8). It is the **baseline for look, flow and wording**, not for its calculations: its reference values are unsourced and are being replaced by a physically based model.

**Hard rules – never break these:**

1. **Never invent a sourced number.** Every physical parameter, threshold, weight or coefficient lives in a data file with `value`, `unit`, `low`, `high`, `source` and `status`. If you do not have a verified source, set `"status": "placeholder"` and `"source": null`, use a clearly provisional value, and add a `TODO(team): source needed` note. The team fills these in from the literature themselves. The UI must show a visible warning whenever a placeholder value is used in a result.
2. **No magic numbers in code.** Code reads every constant from `data/*.json`. The only literals allowed in code are unit conversions (e.g. 1000, 10000) and loop bounds.
3. **`js/model/` is pure.** No DOM, no `document`, no `fetch`, no HTML strings. Numbers and plain objects in, numbers and plain objects out. Every model function is unit-testable with Node.
4. **No frameworks, no build step.** Plain ES modules, `<script type="module">`, served with VS Code Live Server. No npm dependencies in the browser code. Node is used only for tests (`node --test`), with no packages.
5. **Units in names.** `etRefMm`, `areaM2`, `volumeM3`, `depthM`, `fraction`. Never an unnamed unit.
6. **Do not touch:** `model-excel/`, anything in `pipeline/raw/`, and the visual design in `css/` (you may add classes; do not restyle existing ones unless asked).
7. **Private data stays private.** Never write real course data (names, pumping records, areas from a named club) into tracked files. Real cases go in `tests/cases/private/` (git-ignored). Test fixtures in tracked files use invented courses.
8. **Explain, don't hide.** Every non-trivial function gets a JSDoc comment stating its equation, units and source key in `parameters.json`.
9. **After every phase:** append an entry to `docs/changelog.md` (what changed, why, what evidence or requirement drove it) and update `docs/methods.md`, `docs/assumptions.md` and `docs/data-sources.md` where relevant. These become appendices of the report.
10. **Stop and ask** before deleting any behaviour the prototype had, and whenever the brief is ambiguous.

---

## 1. Folder map and responsibilities

```
index.html                 page shell; one <section data-step> per page; loads js/main.js
css/base.css               tokens, typography, layout, dark mode
css/components.css         buttons, gauges, cards, chips, fields, banners
css/print.css              PDF/print layout of the report
js/main.js                 boot: load data, register pages, go to home
js/app/router.js           page engine (ported from WW in the prototype)
js/app/state.js            app state + save/load (localStorage) + JSON export/import
js/model/units.js          conversions and rounding
js/model/waterBalance.js   FAO-56 daily soil-water balance (one surface, one year)
js/model/demand.js         course demand: all surfaces, all years, percentiles, ranges
js/model/storage.js        daily pond/storage balance and self-sufficiency
js/model/checks.js         report checks → structured results (no text)
js/model/sources.js        source assessment (MCDA) and ranking sensitivity
js/model/suggestions.js    scoring of solutions against flags
js/data/loadData.js        loads data/*.json; validates; reports placeholders
js/data/live.js            (Phase 9, optional) live season data with fallback
js/ui/pages/*.js           one module per page: home, location, questionnaire, report, suggestions
js/ui/components/*.js      map.js, gauge.js, format.js (+ any new small components)
js/ui/i18n.js              UI language (Dutch default, NL/EN switch), t(), static-page translation
js/i18n/translate.js       pure translate() and per-language number format, used by model and UI
js/i18n/nl.js              Dutch text keyed by the English text (checked by tests/i18n.test.js)
js/i18n/localizeData.js    translates text in the loaded data files; ids and answer keys unchanged
data/*.json                all knowledge the tool uses (schemas in §4)
pipeline/*.py              offline Python that builds data/*.json from public sources
tests/model.test.js        Node tests for js/model against reference cases
tests/cases/               reference cases exported from Excel as CSV/JSON
docs/*.md                  methods, assumptions, data sources, changelog
proxy/worker.js            (Phase 9, optional) serverless proxy for live KNMI data
(legacy/prototype-v1.html  original prototype – removed in rc.2, see git history)
model-excel/               the team's Excel reference model – you cannot read it
```

**About the Excel model:** you cannot open `.xlsx`. The student exports reference results from Excel to `tests/cases/*.csv` (format in §6). Treat those CSVs as the ground truth your JavaScript and Python must reproduce.

---

## 2. What the tool does (user flow)

1. **Home:** name *Free Drop*, tagline *"Every drop should have a job."*, start button. Keep the prototype's intro look.
2. **Location:** postcode (4 digits + optional letters) → map pin, waterschap, nearest KNMI station, soil unit, groundwater class, drought frequency. Keep the prototype's map and postcode flow.
3. **Your course (questionnaire):** areas per surface, actual water use, current sources, storage, system, irrigation practice. Every question skippable; "I don't know" options; save and resume.
4. **Situation report:** decision-first. Top: modelled need vs actual use (m³ and %), with a range and the year basis; dry-year picture (P50 / P90 / 2018); per-surface breakdown; storage and self-sufficiency; data provenance and any placeholder warnings. Then the detailed checks.
5. **Suggestions:** NGF guide chapters and recommended solutions matched to the flags, plus the source assessment ranking and the full solution database.
6. **Export:** print/PDF (board-ready) and CSV (inputs, yearly results, assumptions).

---

## 3. The theory the model implements

All depths in mm, areas in m², volumes in m³, time step one day. 1 mm over 1 m² = 1 litre; volume m³ = depth mm × area m² / 1000.

### 3.1 Inputs per day (from KNMI, per station)
- `P` precipitation (mm/day). KNMI `RH` is in 0.1 mm; `-1` means < 0.05 mm → use 0.
- `ETref` Makkink reference evaporation (mm/day). KNMI `EV24`, in 0.1 mm.

### 3.2 Parameters per surface (greens, tees, fairways, other)
From `data/parameters.json` (each with value, unit, range, source, status):
- `Kc` crop factor relative to **Makkink** (not FAO Penman–Monteith). Optionally monthly.
- `Zr` effective rooting depth (m).
- `p` depletion fraction for no stress (–).
- `MAD` management-allowed depletion: irrigation trigger as a fraction of TAW (–). Encodes playing-quality policy (greens strict, fairways lenient / survival irrigation).
- `refillTarget` fraction of TAW to refill to when irrigating (–); < 1 models deficit irrigation.
- `DU` distribution uniformity (lower quarter) or application efficiency (–).
- `irrigationMonths` months in which irrigation is allowed (e.g. 4–10).
- Greens use a **sand root-zone soil** from `parameters.json` (USGA-type build, perched water table noted as an assumption); other surfaces use the **site soil** from `soils.json`.

### 3.3 Soil water holding (FAO-56 ch. 8)
```
TAW = 1000 × (θFC − θWP) × Zr          [mm]
RAW = p × TAW                           [mm]
```
θFC and θWP (m³/m³) come from `soils.json` (Staringreeks values per BOFEK2020 unit). Record which pF defines field capacity in `docs/methods.md`.

### 3.4 Daily root-zone balance (FAO-56 eq. 85, adapted)
State: depletion `Dr` (mm below field capacity), 0 ≤ Dr ≤ TAW.

For each day i:
```
Ks   = 1                                   if Dr_{i-1} ≤ RAW
     = (TAW − Dr_{i-1}) / ((1 − p) × TAW)  otherwise          (FAO-56 eq. 84)
ETc  = Ks × Kc × ETref_i
Dr   = Dr_{i-1} − P_i + ETc
DP   = max(0, −Dr);  Dr = max(Dr, 0)       (deep percolation: rain beyond field capacity drains)
Dr   = min(Dr, TAW)
if month(i) ∈ irrigationMonths and Dr > MAD × TAW:
    Inet = Dr − (1 − refillTarget) × TAW   (refill to target)
    Dr   = Dr − Inet
else Inet = 0
Igross = Inet / DU
```
- **Annual reset:** set `Dr = 0` on 1 April each year (Dutch winters refill the soil; also prevents errors carrying between years). Simulate each year independently from 1 January with the reset on 1 April, or from 1 April to 31 October – make the choice a parameter (`seasonStart`, `seasonEnd`) and document it.
- **Capillary rise** `CR = 0`. If the location's groundwater class is shallow (classes listed in `parameters.json → shallowGroundwaterClasses`), set a flag `capillaryRiseIgnored: true` so the UI can warn that need may be overestimated.
- **Runoff** = 0 (sandy turf); document as an assumption.
- Return per year: Σ Inet, Σ Igross, Σ DP, Σ ETc, number of irrigation events, and (optionally) the daily series for charts.

### 3.5 Course demand
For each surface s with area A_s:
```
volumeGross_s,y [m³] = IgrossMm_s,y × A_s / 1000
```
Over all years: P50 and P90 (linear-interpolation percentiles) and the 2018 value, per surface and in total. Report both mm/yr (comparable between courses) and m³/yr (for the business case).

### 3.6 Ranges (uncertainty shown in the tool)
Run the model with each uncertain parameter (`DU`, `Zr`, `p`, `MAD`, `Kc`) at its `low` and `high` (one at a time) and keep the min–max envelope. Show results as a range, e.g. "Greens: 380–460 mm in a dry year". Also return the parameter whose range moves the result most (for the report's sensitivity section). Keep this function separate (`demand.sensitivity()`), so the main run stays fast.

### 3.7 Comparing with actual use
- Actual use A (m³/yr) from the questionnaire, with the year it refers to if given.
- Compare with the modelled gross need for that year if the station data covers it; otherwise with P50, and say so.
- Status bands from `parameters.json → useBands` (e.g. on target / above / well above) – placeholder thresholds until the team sets them. Show the ratio and the absolute gap in m³.
- If per-surface shares are given, compare per surface the same way.
- If areas are unknown, offer an estimate path (typical areas per hole from `parameters.json`, flagged as estimates) and mark every derived result "estimated".

### 3.8 Storage and self-sufficiency (supply side)
Daily balance of a storage pond (volume S, capacity Smax), fed by rain and catchment, drawn down by irrigation:
```
inflow  = P × A_pond/1000 + P × A_catch × C_runoff/1000 + Q_drainage
E_ow    = f_ow × ETref                      (open-water evaporation, f_ow from parameters.json)
outflow = E_ow × A_pond/1000 + seepage_mm × A_pond/1000 + demandGross_m3(day)
S       = clamp(S + inflow − outflow, 0, Smax);  overflow when S would exceed Smax
shortfall(day) = demand that could not be met when S = 0  → must come from an external source
```
Outputs per year: share of demand self-supplied (%), external shortfall (m³), overflow lost (m³). Then P50/P90. Also `storageNeededForSelfSufficiency(yearBasis='P90')` by bisection on Smax. Inputs come from the questionnaire (pond area, depth or capacity, catchment area, runoff coefficient default from `parameters.json`, seepage estimate). Daily demand comes from the surface balances summed.

### 3.9 Drought frequency (replaces the old High/Low label)
Per station: the KNMI-style precipitation deficit = maximum over 1 April–30 September of the cumulative Σ(ETref − P), floored at 0 each day. Report this year's or a chosen year's percentile among 1991–latest, and "years with a deficit ≥ X mm: n of N" with X from `parameters.json → droughtThresholdMm` (placeholder until set).

### 3.10 Source assessment (MCDA)
Sources: groundwater, surface water, drinking water, treated effluent, industrial residual water, rainwater/runoff harvesting, stored water (pond/aquifer storage). For each source and criterion, a score 0–1 from `data/sources.json` (create it: per source per criterion, with `basis` text). Criteria and weights in `data/weights.json` (`mcda.criteria`: availability in peak months, water quality fit, permit complexity, cost per m³, alignment with the brief / environmental effect). Weighted sum → ranking. Sensitivity: perturb each weight ±25% (renormalised) and report whether the top-ranked source changes. Weights and scores are **placeholders until set with WaterBank and the NGF**; the UI must label them so. Location modifies availability where data allows (e.g. surface water in a waterschap with frequent restrictions scores lower in peak months) – only via data, never hard-coded.

### 3.11 Suggestions
Keep the prototype's idea (solutions scored by how strongly they address active flags), but:
- Flags come from `checks.js` and the model (e.g. `overUse`, `greensOverUse`, `lowSelfSufficiency`, `drinkingWaterUsed`, `noStorage`, `daytimeIrrigation`, `oldSystem`, `noTracking`, `capillaryRiseIgnored`…).
- Weights move to `data/weights.json → suggestions` with a `rationale` per weight.
- Show the top **three** per category (reduce use / change source), each with "addresses: …".
- Free-text answers are no longer parsed with regexes; replace those with explicit yes/no/unknown questions.

---

## 4. Data file schemas

All files are UTF-8 JSON. Every file starts with a `_meta` object: `{ "version": "x.y.z", "built": "YYYY-MM-DD", "sources": ["key", ...], "notes": "..." }`.

**`parameters.json`**
```json
{
  "_meta": {...},
  "surfaces": {
    "greens":   { "Kc": P, "Zr": P, "p": P, "MAD": P, "refillTarget": P, "DU": P, "soil": "sandRootzone" },
    "tees":     { ... , "soil": "site" },
    "fairways": { ... , "soil": "site" },
    "other":    { ... , "soil": "site" }
  },
  "sandRootzone": { "thetaFC": P, "thetaWP": P },
  "season": { "resetDate": "04-01", "irrigationMonths": [4,5,6,7,8,9,10] },
  "openWaterFactor": P,
  "runoffCoefficientDefault": P,
  "shallowGroundwaterClasses": ["I","II","III"],
  "droughtThresholdMm": P,
  "useBands": { "onTargetMax": P, "aboveMax": P },
  "typicalAreasPerHoleM2": { "greens": P, "tees": P, "fairways": P }
}
```
where every `P` is a parameter object:
```json
{ "value": 0.0, "unit": "–", "low": 0.0, "high": 0.0, "source": "key-in-data-sources or null", "status": "sourced|placeholder|assumption", "note": "" }
```

**`soils.json`** – `{ "_meta":…, "units": { "<BOFEK unit id>": { "name": "", "thetaFC": P, "thetaWP": P, "staringCode": "" } } }`

**`postcodes.json`** – `{ "_meta":…, "pc4": { "7511": { "lat": 52.22, "lon": 6.90, "waterschap": 6, "station": "290", "soilUnit": "<id>", "gt": "VI" } } }` (pipeline output; until the pipeline runs, port the prototype's `PCDATA` here with `station`, `soilUnit`, `gt` set to null and the old soil letter kept as `soilLetter`).

**`stations.json`** – `{ "_meta":…, "stations": { "290": { "name": "Twenthe", "lat":…, "lon":…, "years": [1991, …], "deficitMm": {"1991": …}, "results": { "<soilUnit>": { "greens": {"P50":…, "P90":…, "y2018":…}, … } } } } }`. A `y2018` value is `null` when the station has no complete 2018 season. Optional: a separate `climate/<station>.json` with the daily P and ETref for the P50 year, P90 year and 2018 so the browser can run the model live.

**`waterschappen.json`, `coastline.json`** – port the prototype's `R`, `WS`, `DROUGHT` (drop this one once drought frequency exists), `LAND`, `HOLE`, `DIKES`, `ISLAND_OWNER` unchanged.

**`questions.json`** – array of question objects (`id`, `chapter`, `text`, `hint`, `type`: `num | split | areas | yn | yni | choice | text`, `unit`, `options`, `required: false`), replacing the prototype's `QS`. See §5 Phase 6 for the new questions.

**`solutions.json`** – the prototype's `SOL`, unchanged in content, plus `"status"` for incomplete entries.

**`sources.json`** – per source: `{ "label": "", "scores": { "<criterion>": { "value": 0–1, "basis": "", "status": "placeholder|sourced" } } }`.

**`weights.json`** – `{ "_meta":…, "mcda": { "criteria": { "<id>": { "label": "", "weight": P } } }, "suggestions": { "<solutionId>": { "<flag>": { "weight": 0-3, "rationale": "" } } } }`.

**`meta.json`** – overall data version, build date, and a source registry: `{ "sources": { "key": { "title": "", "author": "", "year": 0, "url": "", "accessed": "" } } }`. Every `source` key elsewhere must exist here.

`js/data/loadData.js` must validate these shapes, list every parameter with `status: "placeholder"`, and expose that list so the UI can show the warning banner.

---

## 5. Phases (do one per session)

### Phase 1 – Foundations
1. Port the prototype's page engine (`WW`) to `js/app/router.js` and its state to `js/app/state.js`. Add `save()`, `load()`, `clear()` (localStorage key `freedrop.v1`, with a `schemaVersion`), and `exportJSON()` / `importJSON()`.
2. Port the prototype's CSS into `css/base.css`, `css/components.css`, `css/print.css` without visual changes (if not already done).
3. Build `index.html` from the prototype's markup: sections for home, location, quiz, report, suggest. Rename "Water on the course" to **Free Drop** everywhere; keep the tagline.
4. `js/main.js` boots the app with the old behaviour still working (temporarily import legacy logic into `ui/pages/*` as-is).
5. Fix the prototype's doubled `<html>/<body>` wrapper.

**Check:** the app runs under Live Server and behaves like the original prototype (git history), renamed; refresh keeps answers.

### Phase 2 – Data files and loader
1. Move every constant and dataset out of code into `data/*.json` per §4: `R`/`WS`/`LAND`/`HOLE`/`DIKES`/`ISLAND_OWNER` → `waterschappen.json`, `coastline.json`; `PCDATA` → `postcodes.json`; `QS` → `questions.json`; `SOL` → `solutions.json`; `WGT` → `weights.json`; the old `REF`, `SAND_FACTOR`, `BUF`, `SRC_RANK`, `DROUGHT` → a clearly named `legacyReferences` block in `parameters.json` with `status: "assumption"` and note *"prototype value, unsourced, to be removed in Phase 5"*.
2. Create `parameters.json`, `soils.json`, `sources.json`, `meta.json` with the schema and **placeholder** values (status `placeholder`, source null, a TODO note on each).
3. Write `js/data/loadData.js` (fetch all files, validate, collect placeholders).
4. Add a reusable warning banner component that lists placeholder parameters in use.

**Check:** app still behaves the same; `grep` for numeric literals in `js/` shows none apart from unit conversions.

### Phase 3 – The model (pure, tested)
1. `units.js`: conversions, percentile (linear interpolation), rounding helpers.
2. `waterBalance.js`: `runSurfaceYear(days, surfaceParams, soil, options) → { inetMm, igrossMm, dpMm, etcMm, events, daily? }` implementing §3.3–3.4 exactly.
3. `demand.js`: `runCourse(climate, course, params, soils) → per surface × year`; `summarise(results) → P50/P90/2018 per surface and total, mm and m³`; `sensitivity(...)` per §3.6.
4. `storage.js` per §3.8; drought frequency per §3.9 (put it in `demand.js` or a small `drought.js`).
5. `tests/model.test.js` with Node's built-in runner:
   - hand-checkable 10-day cases (write them in the test file with expected values worked out in comments);
   - mass balance: for every year, `ΣP + ΣInet − ΣETc − ΣDP = −ΔDr` within 0.01 mm;
   - limits: no irrigation outside `irrigationMonths`; Dr always within [0, TAW]; a wetter series never needs more water than a drier one with the same ETref;
   - reference cases from `tests/cases/*.csv` (format in §6) must match within 0.1 mm/day and 0.5 mm/yr. If no CSVs exist yet, write the loader and skip those tests with a clear message.

**Check:** `node --test tests/` passes.

### Phase 4 – Data pipeline (Python, offline)
Lean Phase 4 scope agreed for this project:
1. `requirements.txt`: only `pandas`, `numpy`, and `requests`.
2. `01_download_knmi.py`: download or parse KNMI daily `RH` and `EV24`, with robust header parsing and synthetic `--dry-run` support.
3. `02_build_soils.py`: read the hand-made Staringreeks template and compute top-layer B-block field capacity and wilting point.
4. `03_build_postcodes.py`: assign nearest stations meeting 95% April–October completeness and merge test-course soil overrides.
5. `04_run_model.mjs`: precompute station results with the existing JavaScript model and write climate JSON.
6. No GIS/BOFEK map lookup and no Python model twin in this phase.

**Check:** scripts run with `--dry-run` offline; Python and Node tests pass if runtimes are available.

### Phase 5 – Replace the old checks with the model
1. `checks.js` exports pure `runChecks(answers, location, data, climate)` and returns results with `status`, `value`, `unit`, `reference`, optional `range`, `basis` (`P50`, `P90`, or `y<YYYY>`), `estimated`, `flags`, `placeholdersUsed`, `reason`, and `explanation`.
2. Compare total and per-surface use with modelled P90 demand and show P50 context and sensitivity ranges. If site soil is unknown, show the envelope across soil units; use `sandRootzone` for greens. Estimate missing areas from holes only when possible, and identify estimated inputs. Use `useBands` (on target ≤1.00; above ≤1.25) as explicit team design assumptions.
3. Report station drought context, water-source shares without ranking, system age/scheduling as information, and permitted extraction as a fact comparison. Storage remains not assessed with a reason until Phase 6 adds pond and catchment questions. Keep `DUbyCondition` as a placeholder; the model continues to use `surfaces.*.DU`.
4. Load station climate on demand and cache it after validating the shape. A climate-load failure makes model-based checks not assessed with reasons; the rest of the report still renders.
5. Remove the prototype thresholds, per-surface reference distribution, comparison buffer, source ladder, sprayers-per-hectare check and spraying-days check. Keep questionnaire questions for sprayers and spraying days, but do not judge them. Do not edit suggestion weights; stop supplying the obsolete `spph` and `spray` flags to scoring.

**Check:** synthetic tests cover the use-band boundaries, soil envelope, hole-based area estimate, explicit not-assessed reasons, placeholder paths, and an end-to-end synthetic course. The browser report shows model ranges, basis, estimated labels, and reasons; `legacyReferences`, `SAND_FACTOR`, and `SRC_RANK` are not read from `js/` or `data/`.

### Phase 6 – Questionnaire update
Update `data/questions.json`, the questionnaire renderer, and `checks.js`:
- Keep all questions optional; support yes/no/don't know, data-driven choices, year inputs, unknown-area estimates, and legacy saved answers.
- Use the ordered course, water, storage, irrigation/system, and notes questions in `data/questions.json`. Storage details show only when buffers are answered yes; areas may be estimated from holes.
- Map soil answers via `soils.json#questionnaireMap`; postcode soil takes precedence, unknown/clay/peat choices use the sandy-soil envelope, and greens use the sand root zone unless the user answers no.
- Compare consumption with its stated year when climate exists; otherwise fall back to P90 and explain why. Report whether consumption came from a meter, software, or an estimate.
- Fairways marked not irrigated are excluded from demand and surface comparison. Survival irrigation is shown as an upper bound using full-care need; the survival parameters remain placeholders.
- When pond area and volume are supplied, simulate storage for every climate year, starting each season full. Use catchment runoff, open-water evaporation and the seepage placeholder; report P50/P90 self-sufficiency, shortfall, overflow and P90 storage needed for full self-sufficiency. Flag P90 self-sufficiency below the team-choice 50% threshold.
- Report condition, moisture measurement, central control, water-use tracking and alternative-source readiness. Keep `DUbyCondition` as a placeholder and do not change suggestion weights or model equations.
- Do not add questions for golfer traffic, topography, wind or wetting agents; list these as factors not yet modelled. Use irrigation wording in all user-facing text.

**Check:** tests cover skipped/legacy answers, soil mapping and caveats, year selection/fallback, fairway practice, storage monotonicity and questionnaire wording; skipped questions never throw.

### Phase 7 – Location upgrade
1. Download all KNMI stations returning both RH and EV24. Apply the 95% completeness test per configured April–October season, then require at least `stationMinSeasons` complete seasons and a latest complete season within `stationMaxGapSeasons` seasons of the latest season in the dataset. Use one shared eligibility function for postcode matching, station modelling, and browser address matching. Print each station's completeness and kept/dropped status with rejection reasons; incomplete seasons are excluded from results. Assign every pc4 to the nearest eligible station by haversine distance and print the maximum assignment distance.
2. Store each station climate in compact `{ "_meta": ..., "station": "...", "start": "YYYY-04-01", "seasons": { "YYYY": { "P_mm": [...], "ETref_mm": [...] } } }` form. Arrays cover the configured season in date order, preserve missing observations as `null`, and round to KNMI resolution (0.1 mm). `loadClimate()` expands compact records to the model's daily rows and remains compatible with legacy `days` files; equivalent compact and legacy data must produce identical model results.
3. Add `stationDistanceWarningKm` as a 25 km assumption. Show a visible warning on the location page and report when exceeded, and mark model-based use/storage results estimated with the same reason.
4. The location page shows water board, KNMI station and distance, checked test-course soil and groundwater class (or explicit unknowns), and median/2018/latest drought deficit plus threshold exceedance count. Show provenance for each. Reuse `droughtCheck` for station-climate fallback; if climate is unavailable, state that it has not been built and keep the page working. Do not show the old soil letter or High/Low drought label.
5. Optional address search via PDOK Locatieserver (`https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=…&fq=type:adres&rows=5`) may return up to five suggestions. Use selected WGS84 coordinates to find the nearest eligible station; label the result address-based. A 4-second timeout, error, or no result retains the postcode route. Persist postcode, coordinates, and station only, never the address text. The postcode route must work offline.
6. No GIS or BOFEK lookup in this phase; manually checked test-course soil data remains the only location-page soil/groundwater fact. Questionnaire soil continues to supply other course cases.
7. Test station selection with synthetic station metadata, distance warnings on both sides of the threshold, compact/legacy climate equivalence, address success/error/timeout fallback, and the postcode-only offline path. Update the pipeline guide, methods, assumptions, sources, and changelog.

**Operational run (after implementation):**
```bash
source .venv/bin/activate
python3 pipeline/01_download_knmi.py --stations all --end <last 31 October, YYYY1031>
python3 pipeline/03_build_postcodes.py --stations all
node pipeline/04_run_model.mjs --stations all
node --test
```

### Phase 8 – Report, suggestions, exports
1. Report page, decision-first: headline numbers (need vs use, gap in m³ and %, range, basis), dry-year chart (P50/P90/2018 bars per surface, inline SVG, no libraries, with a text-table alternative), plain-language storage/self-sufficiency, detailed checks, then location provenance, every placeholder path used, and team-choice assumptions. If total use is not assessed, state what is missing and link to that question; label unavailable 2018 values explicitly.
2. Suggestions page: NGF chapters ordered by matched flags; top three solutions per category scored only by non-null configured weights, each with "addresses: …"; null-weight decisions stay visible but unscored. When nothing is flagged, label the general starting points "No specific issues were found; these are general good practices", not recommendations. Hide the source ranking while any MCDA weight or score is a placeholder, but show criteria and sources; retain and test the weighted ranking and ±25% weight-sensitivity path with synthetic values. Keep the full database.
3. Exports: `print.css` layout for a 2–3 page board summary with course postcode, date, station, parameter version, headline, chart, storage, top suggestions and a short data/assumptions box. Offer separate UTF-8-with-BOM CSV downloads: `inputs.csv` (question id/text/answer), `results_by_year.csv` (year/surface/gross mm/gross m³/deficit mm), and `parameters.csv` (path/value/bounds/unit/status/source key/title/note).
4. Save & review: answers persist; add a chapter-grouped review step before the report, show “Skipped” for blank answers, and provide question-level Edit links that return to review after editing.

### Phase 9 – Live data (scaffold done; off in 3.0.0-rc.1)
Status 2026-11-26: `js/config.js`, `js/data/live.js` (live → cached → baked with provenance and notes), the report's weather provenance line, `proxy/worker.js` + `proxy/README.md` and `pipeline/01b_download_kdp.py` exist and are tested. Open: the KDP dataset name, version and file pattern (`TODO(team)`), deploying the Worker, and showing the current-season deficit next to the historical distribution once live data is switched on. Do not set `LIVE_DATA_ENABLED = true` before the proxy is reviewed.

### Phase 10 – Hardening and documentation (done for 3.0.0-rc.1)
Status 2026-11-26: error handler and corrupt-state recovery; accessibility pass (labels, heading focus, contrast ≥ 4.5:1, keyboard-only route, 375 px); performance (report at 4× throttling 41.7 s → 1.6 s; map < 1 s so not pre-rendered); `legacy.js` split into page modules; test banner, privacy note, feedback link; docs: `methods.md`, `assumptions.md` (table with effects), `data-sources.md` (KNMI CC BY 4.0 verified), `handover.md`, `deploy.md`, `magic-numbers.md`, `changelog.md`; `data/meta.json` and `js/config.js` at `3.0.0-rc.1`. After testing with the challenge providers, tag `v3.0.0`. Open proposals for the team are in `docs/magic-numbers.md` and `docs/handover.md` §3.

---

## 6. Reference cases from Excel (`tests/cases/`)

The student exports from Excel, per case, one CSV with a header row:
```
date,P_mm,ETref_mm,surface,Kc,Zr_m,p,MAD,refillTarget,DU,thetaFC,thetaWP,Dr_mm,ETc_mm,DP_mm,Inet_mm,Igross_mm
```
plus a small JSON with the case name and expected annual totals. Tests read every CSV in `tests/cases/` (not `private/`), run `runSurfaceYear` with the same inputs, and compare day by day. If a mismatch appears, report the first differing day and the intermediate values – do not "fix" the test.

---

## 7. Coding conventions

- ES2022 modules, `const`/`let`, no globals, small functions (< 40 lines where practical).
- JSDoc on every exported function: purpose, parameters with units, returns, equation, `@see parameters.json#…`.
- Numbers shown to users: use the formatters in `js/ui/format.js` (from 3.0.0-rc.2: m³, mm, m² and % whole with separators; ratios 2 decimals; km and mm/day 1 decimal); always show the unit.
- User-provided text is inserted with `textContent`, never `innerHTML`.
- Status colours (from 3.0.0-rc.4): use `--ok`, `--warn` and `--bad` from `css/base.css` (with an icon or text, never colour alone); `--accent` is for links, focus and highlights, not for status.
- Language (from 3.0.0-rc.3): every text a user sees goes through `t('English text', { vars })` in `js/ui/` or `say(...)` in `js/model/checks.js`, with the Dutch in `js/i18n/nl.js` under the same English key and the same `{placeholders}`. Numbers in text use the formatters, never `toFixed`. `tests/i18n.test.js` fails when a Dutch entry is missing.
- Keep the prototype's look, fonts (self-host them in `assets/fonts/` so the tool works offline), and wording style: short, plain, specific.
- Commit-sized steps: after each logical change, summarise what to commit with a one-line message.

---

## 8. Definition of done for the whole build

- `node --test tests/` passes, including Excel reference cases and mass-balance checks.
- No numeric constant in `js/` outside unit conversions; every parameter has a source or a visible placeholder warning.
- The report shows need vs use with a range and basis year, the dry-year picture, storage self-sufficiency and drought frequency for any Dutch postcode.
- Suggestions and source ranking are driven by data files with stated rationale.
- The tool runs offline from the baked snapshot; live data (if built) degrades gracefully.
- `docs/` contains everything needed for the report's methods appendix, assumptions table, data sources list and iterations section.
