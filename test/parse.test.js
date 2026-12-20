import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery } from '../src/parse.js';

test('extracts measles coverage topic, country and year', () => {
  const p = parseQuery('What was measles vaccination coverage (MCV1) in Nigeria in 2022?');
  assert.deepEqual(p.indicatorCodes, ['WHS8_110']);
  assert.deepEqual(p.countries, ['NGA']);
  assert.deepEqual(p.years, [2022]);
  assert.equal(p.measure, 'coverage');
});

test('extracts measles cases topic', () => {
  const p = parseQuery('How many reported measles cases did Nigeria have in 2022?');
  assert.deepEqual(p.indicatorCodes, ['WHS3_62']);
  assert.deepEqual(p.countries, ['NGA']);
});

test('MCV2 second dose resolves to MCV2', () => {
  const p = parseQuery('measles MCV2 second-dose coverage in Germany in 2021');
  assert.deepEqual(p.indicatorCodes, ['MCV2']);
  assert.deepEqual(p.countries, ['DEU']);
});

test('multiple countries and a year range', () => {
  const p = parseQuery('measles vaccination coverage in Nigeria and Germany from 2019 to 2022');
  assert.deepEqual(p.countries, ['NGA', 'DEU']);
  assert.deepEqual(p.years, [2019, 2020, 2021, 2022]);
});

test('bare ISO3 tokens and WHO region', () => {
  const p = parseQuery('measles coverage in NGA and the Africa region in 2022');
  assert.ok(p.countries.includes('NGA'));
  assert.ok(p.regions.includes('AFR'));
});

test('latest keyword sets latest with no years', () => {
  const p = parseQuery('latest measles vaccination coverage in Nigeria');
  assert.equal(p.latest, true);
  assert.deepEqual(p.years, []);
});

test('claimed percentage value and comparator', () => {
  const p = parseQuery("Nigeria's MCV1 measles vaccination coverage was 51% in 2022.");
  assert.equal(p.claimed.value, 51);
  assert.equal(p.claimed.unitHint, 'percent');
  assert.equal(p.claimed.comparator, 'eq');
});

test('claimed case count with thousands separator', () => {
  const p = parseQuery('Nigeria had 23,983 measles cases in 2022.');
  assert.equal(p.claimed.value, 23983);
  assert.equal(p.claimed.unitHint, 'count');
});

test('about comparator', () => {
  const p = parseQuery('measles coverage in Nigeria was about 50% in 2022');
  assert.equal(p.claimed.comparator, 'approx');
  assert.equal(p.claimed.value, 50);
});

test('unparseable question yields no indicator and no country', () => {
  const p = parseQuery('what is the meaning of life?');
  assert.deepEqual(p.indicatorCodes, []);
  assert.deepEqual(p.countries, []);
});

test('topic without country is not resolvable spatially', () => {
  const p = parseQuery('measles vaccination coverage in 2022');
  assert.deepEqual(p.indicatorCodes, ['WHS8_110']);
  assert.deepEqual(p.countries, []);
});