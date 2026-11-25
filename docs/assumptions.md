# Assumptions

## Phase 2 data status

- Every future physical model parameter is currently a placeholder with a provisional zero value, zero low/high bounds, a null source, and a `TODO(team): source needed` note. These values are not used by the current prototype report.
- Prototype reference thresholds, the comparison buffer, the sand multiplier, and source ranking remain in `parameters.json → legacyReferences` as unsourced assumptions. They are retained only to preserve Phase 1 behaviour and are marked for removal in Phase 5.
- The prototype's postcode soil letters and High/Low drought labels are carried forward unchanged; they are not verified BOFEK assignments or a drought-frequency calculation. The team must verify them before relying on location results.
- MCDA scores and criteria weights are placeholders pending agreement with WaterBank and the NGF. Legacy suggestion scores remain alongside schema-conforming weights so the prototype recommendations behave as before.

## Phase 3 model conventions

- Each year starts with the configured `Dr = 0 mm` on 1 April and includes observations through 31 October. Dutch winter recharge is represented by this reset, not by simulating winter weather.
- Irrigation is allowed in April–October. One constant Kc is used per surface for the whole season.
- Soil water content uses field capacity at pF 2.0 and wilting point at pF 4.2, as selected by the team. No verified soil measurements have been added; placeholder theta values cannot produce a physically meaningful run.
- Actual ETc is capped by available root-zone water to preserve the daily mass balance when potential ETc exceeds the remaining bucket water.
- Capillary rise is configured at zero mm/day. Surface runoff from turf is not modeled (zero assumption); the separate catchment runoff coefficient remains a placeholder. Shallow groundwater classes set `capillaryRiseIgnored` in model output; the current model does not estimate capillary supply.
- Percentiles use linear interpolation. Sensitivity varies one parameter at a time, not a joint uncertainty distribution.
- Storage starts at the provided initial volume; callers must state that volume. It is not assumed to be full at the start of the season.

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

- The lean pipeline uses nearest-station assignment for pc4 centroids and requires at least 95% April–October completeness for both precipitation and Makkink reference evaporation.
- Staringreeks B-block values are provisional pipeline templates until every row is checked against Table 3. O-block data is retained only in the source CSV.
- Test-course soil assignments and groundwater classes require manual course-level entries from the team; no GIS or BOFEK map interpretation is performed in this phase.
- Days with a missing `P_mm` or `ETref_mm` are dropped from the daily water balance rather than filled. This slightly underestimates seasonal demand; years with less than 95% complete season data are excluded entirely.
