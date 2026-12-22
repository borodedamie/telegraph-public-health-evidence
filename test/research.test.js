import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NGA_MCV1_2022, installFetch, ghoRouter } from './fixtures.js';

process.env.GHO_MIN_GAP_MS = '0';
const { clearCache, InputError, UpstreamError } = await import('../src/http.js');
const { research } = await import('../src/intents/research.js');

beforeEach(() => clearCache());

test('grounded answer: NGA 2022 MCV1 = 51% with units, revision date and caveat', async () => {
  installFetch(ghoRouter());
  const out = await research({ question: 'What was measles vaccination coverage (MCV1) among 1-year-olds in Nigeria in 2022?' });
  assert.match(out.answer, /Nigeria/);
  assert.match(out.answer, /51%/);
  assert.match(out.answer, /2022/);
  assert.match(out.answer, /2025-07-14/);
  assert.match(out.answer, /Africa/);
  assert.match(out.answer, /Comparability/);
  assert.match(out.answer, /denominator/);
  assert.equal(out.source_count, out.sources.length);
  assert.ok(out.sources.length > 0);
  assert.ok(out.sources[0].includes('WHS8_110'));
  assert.ok(out.sources[0].includes(encodeURIComponent("SpatialDim eq 'NGA'")));
  assert.ok(out.brief.length <= 80);
  assert.equal(out.records[0].numericValue, 51);
});

test('reported-case answer uses the count, not a percent', async () => {
  installFetch(ghoRouter());
  const out = await research({ question: 'How many reported measles cases did Nigeria have in 2022?' });
  assert.match(out.answer, /23,983/);
  assert.match(out.answer, /reported cases/);
  assert.match(out.answer, /not incidence rates/);
});

test('resolvable but absent data => explicit not-found, never a fabricated number', async () => {
  installFetch(ghoRouter(() => ({ body: { value: [] } })));
  const out = await research({ question: 'measles vaccination coverage in Nigeria in 1950' });
  assert.match(out.answer, /No GHO record found/i);
  assert.ok(!/51%/.test(out.answer));
  assert.ok(out.sources.length > 0); // the queried URLs are still cited
  assert.equal(out.records.length, 0);
});

// The node counts a 400 as "no answer" (registration #6547 was rejected 0/5 for this).
test('non-health question => 200 "no matching statistic", never a 400 or a number', async () => {
  installFetch(ghoRouter());
  const out = await research({ question: 'what is the meaning of life?' });
  assert.match(out.answer, /holds no matching public-health statistic/);
  assert.equal(out.records.length, 0);
  assert.ok(out.brief.length <= 80);
  assert.equal(out.source_count, out.sources.length);
});

test('topic without a place => global + every WHO region, Global first', async () => {
  const GLOBAL = { ...NGA_MCV1_2022, SpatialDimType: 'GLOBAL', SpatialDim: 'GLOBAL', ParentLocation: null, NumericValue: 83, Value: '83' };
  const AFR = { ...NGA_MCV1_2022, SpatialDimType: 'REGION', SpatialDim: 'AFR', ParentLocation: null, NumericValue: 70, Value: '70' };
  let seen = '';
  installFetch(ghoRouter((url) => { if (url.includes('/WHS8_110')) { seen = decodeURIComponent(url); return { body: { value: [AFR, GLOBAL] } }; } return null; }));
  const out = await research({ question: 'measles vaccination coverage in 2022' });
  for (const code of ['GLOBAL', 'AFR', 'AMR', 'SEAR', 'EUR', 'EMR', 'WPR']) assert.match(seen, new RegExp(`'${code}'`));
  assert.match(out.answer, /^Global \(GLOBAL\): .* was 83%/);
  assert.match(out.brief, /^Global 2022/);
});

test('uncurated topic resolves through the live catalogue (malaria)', async () => {
  const ROW = { ...NGA_MCV1_2022, IndicatorCode: 'MALARIA_EST_INCIDENCE', NumericValue: 280.5, Value: '280.5' };
  installFetch((url) => {
    if (url.includes('/Indicator?') && url.includes('malaria')) {
      return { body: { value: [
        { IndicatorCode: 'MALARIA_ACT_TREATED', IndicatorName: 'Number of malaria cases treated with artemisinin-based combination therapies (ACTs)' },
        { IndicatorCode: 'MALARIA_EST_INCIDENCE', IndicatorName: 'Estimated malaria incidence (per 1000 population at risk)' },
        { IndicatorCode: 'MALARIA_POLICY', IndicatorName: 'Existence of national malaria policy' },
      ] } };
    }
    if (url.includes('/Indicator?')) return { body: { value: [] } };
    if (url.includes('/MALARIA_EST_INCIDENCE?')) return { body: { value: [ROW] } };
    return { body: { value: [] } };
  });
  const out = await research({ question: 'What was malaria incidence in Nigeria in 2022?' });
  assert.equal(out.query.indicatorCodes[0], 'MALARIA_EST_INCIDENCE');
  assert.match(out.answer, /280\.5 \(rate per 1000 population at risk\)/);
});

test('missing question => InputError (400)', async () => {
  await assert.rejects(() => research({}), InputError);
});

test('over-long question => InputError (400)', async () => {
  await assert.rejects(() => research({ question: 'measles coverage in Nigeria '.repeat(60) }), InputError);
});

test('unreadable GHO API => UpstreamError (502), not "no data"', async () => {
  installFetch(() => ({ status: 400, body: { error: { message: 'The query specified in the URI is not valid.' } } }));
  await assert.rejects(() => research({ question: 'measles vaccination coverage in Nigeria in 2022' }), UpstreamError);
});
test('a record with no published value is stated as such, never printed as "null"', async () => {
  installFetch(ghoRouter((url) => (url.includes('/WHS8_110') ? { body: { value: [{ ...NGA_MCV1_2022, Value: null, NumericValue: null }] } } : null)));
  const out = await research({ question: 'measles vaccination coverage in Nigeria in 2022' });
  assert.doesNotMatch(out.answer, /null/);
  assert.doesNotMatch(out.brief, /null/);
  assert.match(out.answer, /no published value/);
});

test('out-of-scope (clinical trials) => 200 not-held answer, no GHO number', async () => {
  installFetch(ghoRouter());
  const out = await research({ question: 'What are the EU clinical trial results for a new measles vaccine?' });
  assert.match(out.answer, /does not hold/);
  assert.equal(out.records.length, 0);
});

const catalogue = (rows) => (url) => (url.includes('/Indicator?') ? { body: { value: rows } } : null);
const row = (code, spatial, type, value) => ({ ...NGA_MCV1_2022, IndicatorCode: code, SpatialDim: spatial, SpatialDimType: type, ParentLocation: null, NumericValue: value, Value: String(value) });

test('"which region has the highest" names the region in the answer and brief', async () => {
  installFetch(ghoRouter((url) => (url.includes('/MDG_0000000020')
    ? { body: { value: [row('MDG_0000000020', 'GLOBAL', 'GLOBAL', 129), row('MDG_0000000020', 'AFR', 'REGION', 201), row('MDG_0000000020', 'EUR', 'REGION', 22)] } }
    : null)));
  const out = await research({ question: 'Which WHO region has the highest tuberculosis incidence?' });
  assert.match(out.answer, /^Of the 2 places compared, Africa has the highest tuberculosis incidence: 201/);
  assert.match(out.brief, /^Africa is highest/);
});

test('catalogue pick with no data falls back to the runner-up indicator', async () => {
  installFetch((url) => {
    if (url.includes('/Indicator?')) return { body: { value: [
      { IndicatorCode: 'u5mr', IndicatorName: 'Under-five mortality rate (deaths per 1000 live births)' },
      { IndicatorCode: 'MDG_0000000007', IndicatorName: 'Under-five mortality rate (probability of dying by age 5 per 1000 live births)' },
    ] } };
    if (url.includes('/MDG_0000000007?')) return { body: { value: [row('MDG_0000000007', 'TCD', 'COUNTRY', 103.2)] } };
    return { body: { value: [] } };
  });
  const out = await research({ question: 'What is the under-five mortality rate in Chad?' });
  assert.match(out.answer, /103\.2/);
  assert.equal(out.sources.length, 1);
  assert.match(out.sources[0], /MDG_0000000007/);
});

test('a specific catalogue topic beats the generic DTP3 tracer (HPV)', async () => {
  installFetch((url) => {
    if (url.includes('/Indicator?') && url.includes('hpv')) return { body: { value: [
      { IndicatorCode: 'SDGHPVRECEIVED', IndicatorName: 'HPV immunization coverage estimates among primary target cohort (9-14 years old girls) (%)' },
    ] } };
    if (url.includes('/Indicator?')) return { body: { value: [] } };
    if (url.includes('/SDGHPVRECEIVED?')) return { body: { value: [row('SDGHPVRECEIVED', 'GBR', 'COUNTRY', 86)] } };
    return { body: { value: [] } };
  });
  const out = await research({ question: 'What is HPV vaccination coverage among girls in the UK?' });
  assert.equal(out.query.indicatorCodes[0], 'SDGHPVRECEIVED');
  assert.match(out.brief, /86%/);
});
