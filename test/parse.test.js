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
// Realistic phrasings -> [indicator codes, countries, regions]. Each row guards a past or likely misparse.
const TABLE = [
  ['WHO reported measles vaccination coverage in Nigeria was 51% in 2022', ['WHS8_110'], ['NGA'], []],
  ['measles cases reported in Nigeria in 2022', ['WHS3_62'], ['NGA'], []],
  ['How many measles infections did Germany have in 2023?', ['WHS3_62'], ['DEU'], []],
  ['measles outbreak in the DRC 2019', ['WHS3_62'], ['COD'], []],
  ['tell us measles coverage in Kenya in 2021', ['WHS8_110'], ['KEN'], []],
  ['measles cases in the Democratic Republic of the Congo in 2022', ['WHS3_62'], ['COD'], []],
  ['measles cases in the Congo in 2022', ['WHS3_62'], ['COG'], []],
  ['polio coverage in North Korea in 2020', ['WHS4_544'], ['PRK'], []],
  ['polio coverage in South Korea in 2020', ['WHS4_544'], ['KOR'], []],
  ['polio cases in Pakistan and Afghanistan 2021', ['WHS3_49'], ['PAK', 'AFG'], []],
  ['DTP3 coverage in Niger in 2022', ['WHS4_100'], ['NER'], []],
  ['DTP3 coverage in Nigeria and Niger', ['WHS4_100'], ['NGA', 'NER'], []],
  ['pertussis vaccine coverage in Mali, Chad and Burkina Faso', ['WHS4_100'], ['MLI', 'TCD', 'BFA'], []],
  ['TB incidence in Guinea-Bissau and Papua New Guinea', ['MDG_0000000020'], ['GNB', 'PNG'], []],
  ['tuberculosis in Guinea 2022', ['MDG_0000000020'], ['GIN'], []],
  ['measles cases in Dominican Republic and Dominica', ['WHS3_62'], ['DOM', 'DMA'], []],
  ['measles coverage in Côte d’Ivoire 2022', ['WHS8_110'], ['CIV'], []],
  ['measles coverage in Türkiye 2022', ['WHS8_110'], ['TUR'], []],
  ['measles coverage in Viet Nam and the Lao PDR', ['WHS8_110'], ['VNM'], []],
  ['measles coverage in Bolivia', ['WHS8_110'], ['BOL'], []],
  ['measles coverage in the United States and the UK', ['WHS8_110'], ['USA', 'GBR'], []],
  ['measles in South Africa and the Africa region', ['WHS8_110', 'WHS3_62'], ['ZAF'], ['AFR']],
  ['measles cases in the Americas in 2022', ['WHS3_62'], [], ['AMR']],
  ['immunization coverage in the Eastern Mediterranean region', ['WHS4_100'], [], ['EMR']],
  ['MEASLES COVERAGE AND CASES IN NGA', ['WHS3_62'], ['NGA'], []],
  ['measles cases per 100k in USA vs CAN', ['WHS3_62'], ['USA'], []],
  ['TB rate per 100 000 in India 2023', ['MDG_0000000020'], ['IND'], []],
  ['Covid deaths in Nigeria 2021', [], ['NGA'], []],
  ['measles in Oman among women', ['WHS8_110', 'WHS3_62'], ['OMN'], []],
];
for (const [q, codes, countries, regions] of TABLE) {
  test(`parse: ${q}`, () => {
    const p = parseQuery(q);
    assert.deepEqual(p.indicatorCodes, codes, 'indicator');
    assert.deepEqual(p.countries, countries, 'countries');
    assert.deepEqual(p.regions, regions, 'regions');
  });
}

test('parse: tuberculosis deaths route to the TB deaths count and rate', () => {
  assert.deepEqual(parseQuery('How many people die of tuberculosis each year globally?').indicatorCodes, ['TB_e_mort_exc_tbhiv_num', 'MDG_0000000017']);
  assert.deepEqual(parseQuery('TB incidence in India').indicatorCodes, ['MDG_0000000020']);
});
