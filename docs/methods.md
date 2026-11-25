# Methods

## Phase 2 data registry

Prototype geography, questionnaire content, solutions, recommendation scores, and reference values are loaded from `data/*.json`. Phase 2 does not change calculation methods: the legacy report still uses the original prototype checks. Its reference values are explicitly isolated in `parameters.json → legacyReferences`; they are not physical-model outputs.

The data loader fetches and validates the data files before starting the app. It exposes the paths and metadata for every configured placeholder parameter. The report warning identifies the unsourced legacy assumptions used in its results; the physical-model placeholders are not used by the legacy calculations.

## Phase 3: soil-water balance and demand

The model simulates each calendar year from **1 April through 31 October**, setting root-zone depletion `Dr` to the configured zero mm on 1 April. Irrigation is permitted in April–October. `Kc` is one constant per surface for the full season; monthly crop factors are not applied. Annual P50/P90 summaries use linear interpolation between sorted observations.

For each day, `TAW = 1000 × (thetaFC − thetaWP) × Zr` and `RAW = p × TAW`. The stress coefficient is 1 while the previous depletion is at or below RAW; above RAW it is `(TAW − Dr) / ((1 − p) × TAW)`, bounded to [0, 1]. Actual `ETc` is the minimum of `Ks × Kc × ETref` and the water available in the root zone that day. This availability limit prevents evapotranspiration from removing more water than the bucket contains. Depletion is updated with precipitation and ETc; water beyond field capacity is `DP`. When allowed by month and `Dr > MAD × TAW`, net irrigation refills the bucket to `(1 − refillTarget) × TAW`; gross irrigation is `Inet / DU`.

The parameter file records the team's selected soil-water reference points: field capacity at pF 2.0 and wilting point at pF 4.2. These are method conventions, not verified BOFEK/Staringreeks measurements. Site soil records must provide thetaFC/thetaWP calculated using those points.

Each model result carries the paths of placeholder parameters and assumptions actually used. It also flags a shallow groundwater class when capillary rise has not been modeled, so a later report can warn about a potentially overestimated irrigation need.

Course demand runs the same daily balance per surface and year. Gross volume is `IgrossMm × areaM2 / 1000`; total depth is the area-weighted gross volume divided by total area. Sensitivity reruns each of DU, Zr, p, MAD and Kc at its low/high bound, one parameter at a time, and reports the resulting envelope and largest parameter range.

The storage balance adds rain on the pond and runoff-adjusted catchment, plus drainage; it subtracts open-water evaporation, seepage and gross irrigation demand, limits storage to capacity, and records overflow and external shortfall. Drought deficit is the maximum April–September cumulative `ETref − P`, with the cumulative value floored at zero each day. No Excel reference CSVs are present yet; the Node test suite includes a CSV loader and skips reference comparisons with an explanatory test result until cases are supplied. Each future CSV needs a same-named JSON sidecar with `expectedAnnual` totals for `inetMm`, `igrossMm`, `dpMm`, and `etcMm`.

## Phase 4: lean data pipeline

KNMI daily observations are requested over complete calendar years. The model only uses 1 April–31 October; drought deficit uses 1 April–30 September. Missing observations are retained as missing, and a station is eligible for postcode assignment only when at least 95% of April–October observations over the downloaded years contain both precipitation and Makkink reference evaporation.

Soil units are temporarily keyed by Staringreeks top-layer building-block codes rather than BOFEK unit IDs. Field capacity and wilting point are calculated with Mualem–van Genuchten parameters at the pF values configured in `parameters.json`. B-block results are rounded to three decimals for the JSON output.

The nearest station is assigned by haversine distance from the pc4 centroid. Test-course soil assignments come from an explicit CSV, because BOFEK map lookup and GIS are deferred.
