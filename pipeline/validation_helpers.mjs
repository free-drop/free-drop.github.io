/**
 * Scale a benchmark volume linearly to the modeled course area and seasonal deficit.
 * @param {number} benchmarkM3 Benchmark seasonal volume in m³
 * @param {number} modelAreaHa Modeled course area in hectares
 * @param {number} deficitMm Modeled station deficit in mm
 * @param {number} benchmarkDeficitMm Benchmark deficit in mm
 * @param {number} benchmarkAreaHa Benchmark course area in hectares
 * @returns {number} Normalized benchmark volume in m³
 * @see docs/data-sources.md#phase-4-lean-pipeline
 */
export function normaliseBenchmark(benchmarkM3, modelAreaHa, deficitMm, benchmarkDeficitMm, benchmarkAreaHa) {
  const inputs = [benchmarkM3, modelAreaHa, deficitMm, benchmarkDeficitMm, benchmarkAreaHa];
  if (!inputs.every(Number.isFinite) || modelAreaHa <= 0 || deficitMm < 0 || benchmarkDeficitMm <= 0 || benchmarkAreaHa <= 0) {
    throw new RangeError('Benchmark normalization requires finite values, positive areas, and a positive benchmark deficit.');
  }
  return benchmarkM3 * (modelAreaHa / benchmarkAreaHa) * (deficitMm / benchmarkDeficitMm);
}
