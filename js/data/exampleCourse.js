/**
 * A FICTIONAL example course for demonstrations ("Try an example course").
 * Areas are the typical areas per hole in data/parameters.json × 18 holes; every other
 * answer is made up. It is not the data of any real course.
 */
export const EXAMPLE_POSTCODE = { pc4: '7522', shown: '7522 NB' };

export const EXAMPLE_ANSWERS = Object.freeze({
  holes: 18,
  areas: { greens: 13356, tees: 12546, fairways: 109674, other: 0 },
  soil: { answer: 'fineSandLoamPoor' },
  greensRootzone: { answer: 'no' },
  consumption: 48000,
  consumptionYear: 2025,
  consumptionKnown: { answer: 'meter' },
  sources: { Groundwater: 100 },
  distribution: { Greens: 35, Tees: 15, Fairways: 50 },
  allowed: 60000,
  buffers: { answer: 'yes' },
  pondArea: 3000,
  pondVolume: 6000,
  catchmentArea: 20000,
  pondLeakage: { answer: 'no' },
  dayspray: { answer: 'no' },
  fairwayPractice: { answer: 'survival' },
  age: 25,
  condition: { answer: 'fair' },
  moisture: { answer: 'probe' },
  centralControl: { answer: 'yes' },
  tracking: { answer: 'software' },
  altReady: { answer: 'yes' },
  notes: null
});

/** A deep copy, so edits in the questionnaire never change the constant. */
export const exampleAnswers = () => JSON.parse(JSON.stringify(EXAMPLE_ANSWERS));
