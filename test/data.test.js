import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { POPULATION } from '../shared/population-data.js';

test('generated module matches data/processed/summary.json and the raw file hash', () => {
  const summary = JSON.parse(readFileSync(new URL('../data/processed/summary.json', import.meta.url), 'utf8'));
  assert.deepEqual(POPULATION, summary);
  const raw = readFileSync(new URL('../data/raw/FedCycleData071012.csv', import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'), POPULATION.source.sha256);
});

test('dataset statistics agree with the published literature', () => {
  assert.equal(POPULATION.counts.cycles, 1665);
  assert.equal(POPULATION.counts.women, 159);
  assert.ok(Math.abs(POPULATION.cycleLength.mean - 29.3) < 0.15, 'Bull et al. 2019 report 29.3 days');
  assert.ok(POPULATION.lutealPhase.mean > 12 && POPULATION.lutealPhase.mean < 14);
  assert.ok(POPULATION.cycleLength.pctExactly28 > 10 && POPULATION.cycleLength.pctExactly28 < 18);
});

test('backtest: Vesprel beats a 28-day count and the plain average; ovulation helps most', () => {
  const m = POPULATION.backtest.methods;
  assert.ok(m.vesprel.mae < m.naive28.mae);
  assert.ok(m.vesprel.mae <= m.calendarMean.mae);
  assert.ok(m.vesprelOv.mae < m.vesprel.mae);
  assert.ok(m.vesprel.coverage80 >= 75, 'the 80 % window is not over-confident');
});

test('processed CSV keeps only cycle columns (no demographics)', () => {
  const header = readFileSync(new URL('../data/processed/cycles.csv', import.meta.url), 'utf8').split('\n')[0];
  for (const bad of ['Religion', 'Income', 'Intercourse', 'Ethnicity', 'Weight']) assert.ok(!header.includes(bad), bad);
});
