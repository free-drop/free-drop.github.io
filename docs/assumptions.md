# Assumptions

## Phase 2 data status

- Physical parameters have sourced, assumption, and placeholder statuses. Placeholder values remain provisional and must not be interpreted as measured data; the model reports the placeholder paths used in its output.
- Prototype reference thresholds, the comparison buffer, the sand multiplier, and source ranking were removed when the Phase 5 model-based checks replaced the prototype report.
- The postcode soil letters and water-board drought labels are not used as model inputs. Unknown site soils use the Phase 5 soil envelope, and drought context is calculated from stored station seasonal deficits.
- MCDA scores and criteria weights are placeholders pending agreement with WaterBank and the NGF; the app does not show a placeholder-based ranking. The retired `spph` and `spray` scoring signals are no longer supplied.

## Phase 3 model conventions

- Each demand-model year starts with the configured `Dr = 0 mm` on 1 April and includes observations through 31 October. Dutch winter recharge is represented by this reset, not by simulating winter weather.
- Irrigation is allowed in April–October. One constant Kc is used per surface for the whole season.
- Soil water content uses field capacity at pF 2.0 and wilting point at pF 4.2, as selected by the team. No verified soil measurements have been added; placeholder theta values cannot produce a physically meaningful run.
- Actual ETc is capped by available root-zone water to preserve the daily mass balance when potential ETc exceeds the remaining bucket water.
- Capillary rise is configured at zero mm/day. Surface runoff from turf is not modeled (zero assumption); the separate catchment runoff coefficient remains a placeholder. Shallow groundwater classes set `capillaryRiseIgnored` in model output; the current model does not estimate capillary supply.
- Percentiles use linear interpolation. Sensitivity varies one parameter at a time, not a joint uncertainty distribution.
- The storage function starts at the provided initial volume. The Phase 6 questionnaire check assumes the usable pond volume is full at the start of each season; this may overstate self-sufficiency if the pond is not full.

## Parameter assumptions

- `surfaces.greens.Zr`: Informed by Poro et al.: 85.3% of root mass in 0-10 cm and 96.6% in 0-25 cm for golf turf incl. bentgrass as green and fairway. FAO-56 Table 22 (0.5-1.0 m for turf) does not apply to mown greens. To be replaced by a soil-probe measurement at a course visit.
- `surfaces.greens.MAD`: Irrigation is triggered at p, so greens never enter water stress, matching greenkeeping practice that greens always get enough water (Twentsche Golfclub interview, Phase 1 report Appendix A.2).
- `surfaces.greens.refillTarget`: Baseline refills to field capacity (NY Golf BMPs: 'replenish the root zone to field capacity'). Low end 0.80 represents deficit irrigation; Aamlid et al. (2016) found irrigating to field capacity causes excessive water use. Model requires MAD >= 1 - refillTarget.
- `surfaces.tees.Kc`: No measured Kc for tees found; set between greens (0.81) and fairway (0.91). Same Makkink/PM caveat as greens.
- `surfaces.tees.Zr`: Between greens and fairways; most root mass sits in the top 10-25 cm (Poro et al. 2012). To be measured.
- `surfaces.tees.MAD`: Between the greens trigger (at p, no stress) and the fairway trigger (50% depletion); tees are cut back after fairways in drought (Twentsche interview).
- `surfaces.tees.refillTarget`: As greens.
- `surfaces.fairways.Zr`: 96.6% of root mass in 0-25 cm for golf turf (Poro et al. 2012). To be measured.
- `surfaces.fairways.MAD`: Rutgers E278: letting the soil dry to 50% of plant-available water between irrigations promotes deep rooting. Above p, so some stress is accepted, matching practice of under-watering fairways in drought (Twentsche interview).
- `surfaces.fairways.refillTarget`: As greens.
- `surfaces.other.Zr`: Longer-cut rough roots deeper than fairways; FAO-56 gives 0.5-1.0 m for turf in general, used only as the upper bound. To be measured.
- `surfaces.other.MAD`: As fairways.
- `surfaces.other.refillTarget`: As greens.
- `sandRootzone.thetaWP`: Water content at pF 4.2 for B05 coarse sand = 0.012 and B01 loam-poor fine sand = 0.026, computed with m = 1 - 1/n. USGA gives no wilting point.

The greens and fairways Kc values are based on measurements against FAO Penman-Monteith ETo, while Free Drop uses KNMI Makkink reference evaporation. No source was found for the Makkink/PM ratio in Dutch summers; course measurements and local validation are required.

## Phase 4 pipeline assumptions

- The pipeline uses nearest-station assignment for pc4 centroids and requires at least 95% April–October completeness for both precipitation and Makkink reference evaporation in each season used. Station eligibility additionally requires 20 complete seasons and a latest complete season no more than 2 seasons before the latest season in the dataset; both thresholds are team design choices in `parameters.json`.
- Staringreeks B-block values are provisional pipeline templates until every row is checked against Table 3. O-block data is retained only in the source CSV.
- Test-course soil assignments and groundwater classes require manual course-level entries from the team; no GIS or BOFEK map interpretation is performed in this phase.
- Days with a missing `P_mm` or `ETref_mm` are dropped from the daily water balance rather than filled. This slightly underestimates seasonal demand; years with less than 95% complete season data are excluded entirely.

## Phase 7 location assumptions

- KNMI states that this script-download method stops at the end of 2026; future updates need the KNMI Data Platform (KDP) and an API key.
- `stationDistanceWarningKm` is 25 km, a team design choice rather than a sourced meteorological threshold. Rainfall can vary locally beyond this distance; station-based model checks are therefore marked estimated when a matched station is farther away.
- Eligible stations must have at least 20 configured seasons containing at least 95% valid RH and EV24 observations, and their latest complete season must be no more than 2 seasons before the latest season in the dataset. These are team design choices to avoid unstable dry-year percentiles and closed stations. The rules are applied through one shared function for postcode assignment, station modelling, and address-based station selection; incomplete individual seasons are excluded from model results.
- `stationMinSeasons` (20) and `stationMaxGapSeasons` (2) are provisional eligibility assumptions. The team should review them if station availability or KNMI record lengths change.
- Climate snapshots round to the source resolution of 0.1 mm. Compact arrays preserve the daily values and missing-day nulls while avoiding repeated date and field names.
- PDOK address lookup is optional and network-dependent. Errors, timeouts, and empty results retain the postcode route; the offline postcode flow does not depend on PDOK. Address text is not saved.
- No GIS or BOFEK soil-map lookup is performed in Phase 7. Soil and groundwater facts are shown only for manually checked test courses; other locations rely on the questionnaire soil answer or an explicit unknown.

## Phase 5 report assumptions

- Where a postcode has no assigned site soil, a selected questionnaire soil maps to its Staringreeks unit; otherwise the report runs each sandy soil unit and shows the resulting demand envelope. Clay and peat are not represented and use the sandy-soil envelope with a caveat. Greens use `sandRootzone` unless the user explicitly says they are built on native soil.
- Missing greens, tees or fairways areas may be estimated from the number of holes and `typicalAreasPerHoleM2`. Such model results are labelled estimated. Without areas or a hole count, area-based checks are not assessed.
- The `useBands` thresholds (1.00 and 1.25 relative to P90 demand) are team design choices to confirm with WaterBank and the NGF. They are not sourced standards.
- `DUbyCondition` is a placeholder for future condition-specific distribution uniformity; current model runs continue to use each surface's `DU`.
- Water-source shares are reported factually and are not ranked.

## Phase 6 questionnaire and storage assumptions

- The soil-question mapping in `soils.json#questionnaireMap` is a team choice connecting user-facing descriptions to top-layer Staringreeks units; it is not a BRO/BOFEK soil lookup.
- Fairway practice `survival` is represented by the model's full-care need as an upper bound. `fairwaySurvival.MAD` and `fairwaySurvival.refillTarget` remain placeholders and do not alter the balance equations. `none` excludes fairways from course need and surface comparisons.
- Storage simulations start each season full. They include rain on the pond and runoff from the connected hard-surface catchment, but not captured turf drainage. Seepage is set to the existing zero-valued placeholder, so the self-sufficiency result is optimistic. If catchment area is skipped, it is treated as zero and the result is estimated.
- `selfSufficiencyLowThreshold` of 0.5 is a team design choice, not a regulatory or sourced threshold.

## Phase 8 open team decisions

- Suggestion weights remain the prototype's unverified weights and must not be treated as agreed scores. `lowSelfSufficiency` and `noTrack` have `weight: null`; these flags are shown as open decisions and ignored in ranking until WaterBank and the NGF set weights.
- Suggested relationships for team discussion only: `lowSelfSufficiency` may relate to s3 (seasonal storage), s8 (pond/ditch storage), s10 (aquifer storage), s11 (hard-surface runoff collection), and s12 (drainage-water reuse). `noTrack` may relate to u7 (soil-moisture sensors) and u12 (leak detection and flow metering). These are not scored recommendations.
- The source ranking stays hidden until every MCDA criterion weight and every source score is agreed. The criteria and source list remain visible so the outstanding decisions are explicit.

## Factors named by users but not modelled

- Golfer traffic
- Topography
- Wind
- Wetting agents
