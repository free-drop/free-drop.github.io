# Methods

## Phase 2 data registry

Prototype geography, questionnaire content, solutions, and recommendation scores are loaded from `data/*.json`. Report calculations use the soil-water model described below; prototype reference checks have been removed.

The data loader fetches and validates the data files before starting the app. It exposes placeholder parameter paths and loads station climate data on demand, validating and caching it per station.

## Phase 3: soil-water balance and demand

The model simulates each calendar year from **1 April through 31 October**, setting root-zone depletion `Dr` to the configured zero mm on 1 April. Irrigation is permitted in April–October. `Kc` is one constant per surface for the full season; monthly crop factors are not applied. Annual P50/P90 summaries use linear interpolation between sorted observations.

For each day, `TAW = 1000 × (thetaFC − thetaWP) × Zr` and `RAW = p × TAW`. The stress coefficient is 1 while the previous depletion is at or below RAW; above RAW it is `(TAW − Dr) / ((1 − p) × TAW)`, bounded to [0, 1]. Actual `ETc` is the minimum of `Ks × Kc × ETref` and the water available in the root zone that day. This availability limit prevents evapotranspiration from removing more water than the bucket contains. Depletion is updated with precipitation and ETc; water beyond field capacity is `DP`. When allowed by month and `Dr > MAD × TAW`, net irrigation refills the bucket to `(1 − refillTarget) × TAW`; gross irrigation is `Inet / DU`.

The parameter file records the team's selected soil-water reference points: field capacity at pF 2.0 and wilting point at pF 4.2. These are method conventions, not verified BOFEK/Staringreeks measurements. Site soil records must provide thetaFC/thetaWP calculated using those points.

Each model result carries the paths of placeholder parameters and assumptions actually used. It also flags a shallow groundwater class when capillary rise has not been modeled, so a later report can warn about a potentially overestimated irrigation need.

Course demand runs the same daily balance per surface and year. Gross volume is `IgrossMm × areaM2 / 1000`; total depth is the area-weighted gross volume divided by total area. Sensitivity reruns each of DU, Zr, p, MAD and Kc at its low/high bound, one parameter at a time, and reports the resulting envelope and largest parameter range.

The storage balance adds rain on the pond and runoff-adjusted catchment, plus drainage; it subtracts open-water evaporation, seepage and gross irrigation demand, limits storage to capacity, and records overflow and external shortfall. Drought deficit is the maximum April–September cumulative `ETref − P`, with the cumulative value floored at zero each day. No Excel reference CSVs are present yet; the Node test suite includes a CSV loader and skips reference comparisons with an explanatory test result until cases are supplied. Each future CSV needs a same-named JSON sidecar with `expectedAnnual` totals for `inetMm`, `igrossMm`, `dpMm`, and `etcMm`.

## Phase 4: lean data pipeline

KNMI daily observations are requested over complete calendar years. The model only uses 1 April–31 October; drought deficit uses 1 April–30 September. Missing observations are retained as missing. A season is complete when at least 95% of its expected April–October days contain both precipitation and Makkink reference evaporation. A station is eligible only when it has at least `stationMinSeasons` complete seasons and its latest complete season is no more than `stationMaxGapSeasons` years before the latest season in the dataset. The same shared eligibility function is used for postcode matching, station modelling, and browser address matching; incomplete individual seasons remain excluded.

Soil units are temporarily keyed by Staringreeks top-layer building-block codes rather than BOFEK unit IDs. Field capacity and wilting point are calculated with Mualem–van Genuchten parameters at the pF values configured in `parameters.json`. B-block results are rounded to three decimals for the JSON output.

The nearest station is assigned by haversine distance from the pc4 centroid. Test-course soil assignments come from an explicit CSV; GIS and BOFEK map lookup remain out of scope.

## Validation tools (between Phase 4 and 5)

The season can be downloaded before the calendar year ends by setting the KNMI request end date to 31 October. A season is assessed against all expected dates from `parameters.json → season`; a year is eligible when at least 95% of those days contain both precipitation and reference evaporation. No December observations are required for an April–October season.

The station sense check reports both the unadjusted Lumbricus benchmark and a normalized benchmark. Normalization is linear in model course area and the station's observed seasonal deficit: `benchmark × (modelAreaHa / 18) × (deficitMm / benchmarkDeficitMm)`. The unadjusted result is retained for transparency; neither comparison changes model outputs or parameters.

`pipeline/05_compare_course.mjs` filters the station climate to a case's stated period, runs the existing course model, and uses the existing one-at-a-time `sensitivity` envelope (P50 basis) to report per-surface and total modelled gross demand. It reports measured/modelled as measured volume divided by the base model volume, and marks whether measured volumes fall within the sensitivity range. Every case area must be positive; missing or zero areas cause an explicit refusal. The result records area and measured-use source notes and the parameter version.

## Phase 5: model-based checks

The report compares annual consumption with course demand for the stated year when that year exists in the station climate; otherwise it uses P90 (the 1-in-10 dry-year percentile). P50 and P90 remain visible alongside a selected-year comparison. Demand ranges combine each surface's one-at-a-time sensitivity envelope with the soil envelope where no site soil is known. A postcode soil unit takes precedence over the questionnaire selection; otherwise the Staringreeks mapping in `soils.json#questionnaireMap` maps the selected sand type to B01–B05. Clay and peat have no soil unit in the tool, so their results use the sandy-soil envelope and are explicitly caveated. Greens use `sandRootzone` unless the user says they are not built on a sand root zone, in which case they use the selected site soil. Areas come from the questionnaire or, when requested or missing, from `typicalAreasPerHoleM2 × holes`; estimated inputs are labelled.

Use bands classify the consumption-to-P90 ratio: at or below 1.00 is on target; above 1.00 through 1.25 is above; greater than 1.25 is well above. These thresholds are team design assumptions pending confirmation with WaterBank and the NGF, not regulatory standards. Total use is also converted to mm over the irrigated area, and surface use is the stated distribution share multiplied by total annual consumption. Missing inputs are listed with a reason rather than inferred.

Drought context uses the station's stored seasonal deficit series to report the median, 2018, latest season, and threshold exceedance count. Water sources are reported as user-entered shares without ranking. System condition and age are context only; condition does not alter distribution uniformity, which continues to use `surfaces.*.DU`. When fairways are not irrigated they are excluded from modelled need and surface comparison. Survival irrigation is shown against full-care fairway need as an upper bound; the survival parameters remain placeholders and do not alter model equations.

## Phase 6: questionnaire and storage

Questionnaire soil choices map through the data-driven Staringreeks top-layer map. A postcode soil unit takes precedence; unknown, clay and peat choices use the all-sandy-soil envelope, with a warning that this range may not apply to clay or peat. Greens use the sand root zone by default, and use the site soil only when the user explicitly says they are not built on a sand root zone. Missing areas may be estimated from holes; ticking the area-unknown option requests that estimate.

When a consumption year is present in station climate, total and per-surface use compare with the modelled demand for that year, with P50/P90 shown for context. An unavailable or skipped year falls back to P90. The method used to obtain consumption is reported, and an estimate is labelled.

Fairway practice `none` removes fairways from demand and per-surface comparison. Practice `survival` reports the existing full-care need as an upper bound; no survival equation is introduced because `fairwaySurvival.MAD` and `fairwaySurvival.refillTarget` are unsourced placeholders.

Storage runs once per climate season. From 3.0.0-rc.3, a reported leaking pond with a level-drop reading uses seepage = max(0, drop/7 − `openWaterFactor` × mean season ETref) in mm per day (`storage.js#seepageFromLevelDrop`); otherwise the placeholder below applies. Each run starts with the usable pond volume (capacity) full. Daily demand is the course's modelled gross irrigation volume summed over surfaces; inflows are precipitation on the pond and the connected hard-surface catchment using `runoffCoefficientDefault`. Open-water evaporation uses `openWaterFactor`; seepage uses the zero-valued placeholder `seepageMmPerDay`. Therefore leakage is not included and calculated self-sufficiency is optimistic, especially when noticeable leakage is reported. If catchment area is skipped, it is treated as 0 m² and the result is labelled estimated. `storageNeededForSelfSufficiency` also starts each tested capacity full. For storage, the key named `P90` is the 10th percentile (a 1-in-10 dry year) of self-sufficiency; shortfall and overflow P90 remain the 90th percentile because larger values are worse.

## Phase 7: location and station coverage

The KNMI request can select all stations returning both RH and EV24. The 95% completeness test is applied independently to each configured April–October season. A station must have at least 20 complete seasons and a latest complete season within 2 seasons of the latest season in the dataset; the counts and recency thresholds are team assumptions in `parameters.json`. Stations with no qualifying seasons are reported as incomplete; stations can also be rejected for too few seasons or a closed record. The pipeline reports each station's complete/incomplete seasons and eligibility reasons.

Climate snapshots compact the daily rows into per-season `P_mm` and `ETref_mm` arrays ordered from 1 April through 31 October. Nulls preserve missing days and values are rounded to the KNMI 0.1 mm resolution. `loadClimate()` expands the arrays to the dated rows expected by the model while retaining support for the legacy `days` format.

Postcodes are matched to the nearest eligible station by haversine distance from the pc4 centroid. Eligibility uses the same shared function for postcode assignments, station summaries, and address-coordinate matches. The 25 km `stationDistanceWarningKm` value is a team assumption: beyond it, local rainfall may differ from the station, so model-based use and storage checks are marked estimated and explain the distance limitation. Address search is an optional PDOK Locatieserver route; when selected, the address coordinates determine the nearest eligible station and the page labels the result as address-based. On lookup failure or timeout the existing postcode selection remains available. Only postcode, coordinates, and station are persisted, not the address string. When a station has no complete 2018 season, its stored per-surface `y2018` values are `null` and the location page says that 2018 is not available for that station.

The location page presents water-board, station, soil, groundwater-class, and drought context with provenance. Soil and groundwater facts are shown only for explicitly checked test courses; other locations are marked unknown rather than inferred. If a station summary is absent, drought context is calculated using the same `droughtCheck` logic from that station's climate snapshot. GIS and BOFEK map lookup remain out of scope; questionnaire soil selection continues to provide the non-test-course soil input.

## Phase 8: report, suggestions, review, and exports

The report leads with the selected-year or 1-in-10 dry-year modelled need, actual use, their gap in m³ and percent, and the modelled range. If total use cannot be assessed, the headline names the missing input and links back to its questionnaire question. The per-surface SVG compares P50, P90, and 2018 gross irrigation depths; actual-use markers appear only when both the use and surface share are known. A text table provides the same values. Missing 2018 output is labelled unavailable. Storage follows in plain language and retains the full-start and seepage caveats; detailed checks follow, then location provenance and every reported placeholder and source-null team assumption.

Suggestion scores sum configured numeric weights for active check flags. A `null` weight is an open team decision and contributes zero; cards list all matched flags, including unweighted matches. At most three solutions are shown per category. If no flags are raised, the page presents the existing general practices with an explicit non-recommendation label. NGF chapters remain ordered by matched flags.

The MCDA source ranking is withheld unless every criterion weight and source score has an agreed non-placeholder value. Once values are entered, the normalized weighted sum ranks sources, and sensitivity changes each criterion weight by ±25% individually before renormalizing and checking whether the top source changes.

The review step lists each current questionnaire answer or “Skipped” by chapter. Editing a question returns to the review step after the answer is changed; application state persists through the existing local-storage mechanism. CSV downloads contain the questionnaire answers, yearly per-surface gross demand and drought deficit, and every parameter object with bounds, provenance, status, and note. Each UTF-8 CSV includes a BOM for spreadsheet compatibility.

## Phase 9: live-data scaffold (off in the test release)

- `js/data/live.js#getSeason` returns climate with a provenance label: **live** (from `LIVE_ENDPOINT`, validated with `climateFormat.js`, 4 s timeout), then **cached** (the last valid live copy in browser storage), then **baked** (the JSON shipped with this version). Each fallback adds a plain note explaining why. With `LIVE_DATA_ENABLED = false` (the release setting) the app reads the baked files directly.
- The report header carries one weather line: "Weather data: KNMI, seasons *first*–*last*; newest season used: *last*; baked into this version on *date*" (or "live/cached copy as of *date*"), plus any fallback note.
- `proxy/worker.js` is a Cloudflare Worker that would hold the KNMI Data Platform API key server-side and return one station's current season in compact format. Its KDP dataset name, version and file pattern are `TODO(team)`; it is not deployed. `pipeline/01b_download_kdp.py` is the offline equivalent for the yearly rebuild from 2027 (key in `KNMI_KDP_API_KEY`).

## Phase 10: hardening

- **Errors.** `js/app/errorHandler.js` catches uncaught errors and rejected promises and shows "Something went wrong; your answers are saved…" instead of a blank page; details go to the console. Unreadable or wrong-schema saved state is cleared with a notice (`js/app/state.js`); unavailable storage starts a fresh session. A failed climate download gives a plain "check your internet connection" message and is retried on the next attempt. Choosing a location starts the station's climate download, so the report still works if the connection drops afterwards.
- **Accessibility.** Every input has a label or `aria-label`; each page move puts focus on the new page heading; focus rings are visible (`:focus-visible`); decorative SVGs are `aria-hidden`; the chart has a title, description and a table alternative. Contrast (WCAG 2.x formula): ink on background 14.4:1, muted text 4.71:1, accent 5.82:1 in light mode; 6.71:1 and 6.97:1 for muted and accent in dark mode. The whole route works keyboard-only (checked headlessly) and at 375 px without horizontal scrolling. `tests/a11y.test.js` keeps the static checks.
- **Performance.** Measured in headless Chrome with 4× CPU throttling (Chrome DevTools protocol), course with unknown soil so all soil units run. Before: first contentful paint 0.27 s, map build 0.70 s, report render **41.7 s**. After: 0.26 s, 0.62–0.77 s and **1.5–1.6 s**. Unthrottled, a known-soil report went from 2.2 s to 0.22 s. The cause was the sensitivity analysis re-simulating all four surfaces for every parameter change and re-validating the climate dates on each run. `sensitivity()` now simulates only the varied surface (its summary never depended on the others), and validated climate groupings and season selections are reused per climate array. Results are byte-identical (`runChecks` output compared before and after; `tests/performance.test.js` also compares every sensitivity bound with a full-course run). The map stays under 1 s, so it was not pre-rendered.
- **Code structure.** The prototype's single page script is split into `js/ui/pages/home.js`, `location.js`, `questionnaire.js` (with the review page), `report.js`, `suggestions.js` and `shared.js`; `legacy.js` now only boots the router and registers the pages. Report and suggestions text was compared before and after the split in a scripted browser run and is identical. Remaining numeric literals are listed in `docs/magic-numbers.md`.
- **Release.** Test-release banner (dismissible per session), privacy note and `mailto:` feedback link with version and page in the subject; relative URLs only, so the site runs from any static host (`docs/deploy.md`).

## Number formats (from 3.0.0-rc.2)

Every number shown uses one rule per quantity (`js/ui/format.js`): volumes in m³, depths in mm, areas in m² and percentages as whole numbers with comma thousands separators; ratios of use to need with two decimals; distances in km with one decimal; parameter values as stored, up to three decimals. Rounding is for display only: calculations, CSV exports and tests use unrounded values.

## Consumption year and the headline range (from 3.0.0-rc.3)

The consumption-year question accepts years from the first to the last climate season of the course's KNMI station (`stations.json`, `stationEligibility.js#stationYearRange`), capped at the current year; before a station is known it uses the range over all stations. The hard-coded 1991 lower bound is gone.

The report headline has a "What does the range mean?" note in plain language: the range is the one-at-a-time envelope of DU, root depth, p/MAD and Kc (plus the sandy-soil envelope when the soil is unknown), not year-to-year weather, which is shown separately as P50, P90 and 2018.

## Language (from 3.0.0-rc.3)

The site is Dutch by default with an English switch. Translation does not touch the calculation: the model receives the same answers and parameters in both languages and only its explanation sentences change (`data.lang`). Display numbers follow the language (nl-NL or en-GB separators) with the same rounding rules. See `docs/changelog.md` for the structure and what is left in English.
