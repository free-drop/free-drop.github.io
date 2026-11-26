import { readFileSync } from 'node:fs';
import { evaluateStationEligibility } from '../js/data/stationEligibility.js';

const request = JSON.parse(readFileSync(0, 'utf8'));
const decisions = Object.fromEntries(
  Object.entries(request.stations).map(([station, seasons]) => [
    station,
    evaluateStationEligibility(
      seasons,
      request.latestDataSeason,
      request.minimumSeasons,
      request.maximumGapSeasons
    )
  ])
);

process.stdout.write(JSON.stringify(decisions));
