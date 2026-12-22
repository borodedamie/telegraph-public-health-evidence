import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NGA_MCV1_2022, NGA_CASES_2022, ALT_MCV1_2022, installFetch } from './fixtures.js';

process.env.GHO_MIN_GAP_MS = '0';
const { clearCache, UpstreamError } = await import('../src/http.js');
const { fetchIndicator, normalizeRecord, deriveUnits, INDICATORS, fetchCatalogue } = await import('../src/sources/gho.js');

beforeEach(() => clearCache());

test('normalizes the primary SpatialDim/TimeDim schema', () => {
  const r = normalizeRecord(NGA_MCV1_2022, 'WHS8_110', INDICATORS.WHS8_110, 'https://example/query');
  assert.equal(r.country, 'Nigeria');
  assert.equal(r.iso3, 'NGA');
  assert.equal(r.region, 'Africa');
  assert.equal(r.year, 2022);
  assert.equal(r.numericValue, 51);
  assert.equal(r.units, 'percent');
  assert.equal(r.revisedAt, '2025-07-14T16:23:12.92+02:00');
  assert.equal(r.sourceUrl, 'https://example/query');
});

test('normalizes the alternate SpatialDimValueCode/TimeDimValueCode schema', () => {
  const r = normalizeRecord(ALT_MCV1_2022, 'WHS8_110', INDICATORS.WHS8_110, 'https://example/query');
  assert.equal(r.iso3, 'NGA');
  assert.equal(r.year, 2022);
  assert.equal(r.numericValue, 51);
});

test('normalizes reported-case counts (Value has a thousands space)', () => {
  const r = normalizeRecord(NGA_CASES_2022, 'WHS3_62', INDICATORS.WHS3_62, 'https://example/query');
  assert.equal(r.numericValue, 23983);
  assert.equal(r.units, 'count');
});

test('derives units from the indicator name', () => {
  assert.equal(deriveUnits('Measles-containing-vaccine first-dose (MCV1) immunization coverage among 1-year-olds (%) (WUENIC)'), 'percent');
  assert.equal(deriveUnits('Measles - number of reported cases'), 'count');
  assert.equal(deriveUnits('Incidence of tuberculosis (per 100 000 population per year)'), 'rate per 100 000 population per year');
});

test('fetchIndicator builds the OData filter and returns normalized records', async () => {
  installFetch((url) => {
    assert.ok(url.includes('/WHS8_110'));
    assert.ok(url.includes(encodeURIComponent("SpatialDim eq 'NGA'")));
    assert.ok(url.includes(encodeURIComponent('TimeDim eq 2022')));
    return { body: { value: [NGA_MCV1_2022] } };
  });
  const { records, url } = await fetchIndicator('WHS8_110', { countries: ['NGA'], years: [2022] });
  assert.equal(records.length, 1);
  assert.equal(records[0].numericValue, 51);
  assert.ok(url.startsWith('https://ghoapi.azureedge.net/api/WHS8_110?$filter='));
});

test('fetchIndicator retries with the alternate schema on an OData property error', async () => {
  installFetch((url) => {
    if (url.includes('SpatialDimValueCode')) return { body: { value: [ALT_MCV1_2022] } };
    return { status: 400, body: { error: { message: "The query specified in the URI is not valid. Could not find a property named 'SpatialDim' on type 'Default.WHS8_110'." } } };
  });
  const { records, url } = await fetchIndicator('WHS8_110', { countries: ['NGA'], years: [2022] });
  assert.equal(records.length, 1);
  assert.equal(records[0].iso3, 'NGA');
  assert.equal(records[0].year, 2022);
  assert.ok(url.includes('SpatialDimValueCode'));
});

test('an unreadable API is an UpstreamError, never empty data', async () => {
  installFetch(() => ({ status: 400, body: { error: { message: 'The query specified in the URI is not valid.' } } }));
  await assert.rejects(() => fetchIndicator('WHS8_110', { countries: ['NGA'], years: [2022] }), UpstreamError);
});

test('fetchCatalogue returns the indicator list', async () => {
  installFetch((url) => {
    assert.ok(url.includes('/Indicator?'));
    assert.ok(url.includes(encodeURIComponent("contains(tolower(IndicatorName),'measles')")));
    return { body: { value: [{ IndicatorCode: 'WHS8_110', IndicatorName: 'MCV1 (%)' }] } };
  });
  const list = await fetchCatalogue('measles');
  assert.equal(list[0].IndicatorCode, 'WHS8_110');
});
test('non-JSON upstream body (CDN error page) => UpstreamError (502), not a 500', async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } });
  await assert.rejects(() => fetchIndicator('WHS8_110', { countries: ['NGA'], years: [2022] }), UpstreamError);
});

test('latest skips a newer null-valued row in favour of the latest published value', async () => {
  const nullRow = { ...NGA_MCV1_2022, Id: 9, TimeDim: 2024, Value: null, NumericValue: null };
  installFetch((url) => (url.includes('/Indicator?') ? { body: { value: [] } } : { body: { value: [nullRow, NGA_MCV1_2022] } }));
  const { records } = await fetchIndicator('WHS8_110', { countries: ['NGA'], latest: true });
  assert.equal(records.length, 1);
  assert.equal(records[0].year, 2022);
  assert.equal(records[0].numericValue, 51);
});
