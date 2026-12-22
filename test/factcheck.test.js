import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFetch, ghoRouter, wikiRouter, NGA_MCV1_2022, MYTH_SCIENCE, SUGAR_MYTH } from './fixtures.js';

process.env.GHO_MIN_GAP_MS = '0';
process.env.WIKI_MIN_GAP_MS = '0';
const { clearCache, InputError } = await import('../src/http.js');
const { factCheck } = await import('../src/intents/factcheck.js');

beforeEach(() => {
  clearCache();
  installFetch(ghoRouter((url) => (url.includes('1950') ? { body: { value: [] } } : null)));
});

test('True: exact match to the register (51% NGA 2022)', async () => {
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage among 1-year-olds was 51% in 2022." });
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /51/);
  assert.match(out.reasoning, /2025-07-14/);
  assert.match(out.reasoning, /WHS8_110/);
  assert.ok(out.sources.length > 0);
  assert.equal(out.claim, "Nigeria's MCV1 measles vaccination coverage among 1-year-olds was 51% in 2022.");
});

test('Mostly True: directionally right but imprecise (about 50%)', async () => {
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage was about 50% in 2022." });
  assert.equal(out.verdict, 'Mostly True');
});

test('Mostly False: moderately wrong value (60%)', async () => {
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage was 60% in 2022." });
  assert.equal(out.verdict, 'Mostly False');
});

test('False: clearly wrong value (95%)', async () => {
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage was 95% in 2022." });
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /51/);
});

test('Misleading: right number, wrong denominator/units (count framed as a rate)', async () => {
  const out = await factCheck({ claim: 'Nigeria had 23,983 measles cases per 100,000 population in 2022.' });
  assert.equal(out.verdict, 'Misleading');
  assert.match(out.reasoning, /23,983/);
  assert.match(out.reasoning, /crude count|no population denominator/);
});

test('Unverified: absent year is never False', async () => {
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage was 51% in 1950." });
  assert.equal(out.verdict, 'Unverified');
  assert.notEqual(out.verdict, 'False');
  assert.match(out.reasoning, /Unverified, not False|not evidence the claim is false/);
});

test('Unverified: claim that names no checkable indicator/country', async () => {
  const out = await factCheck({ claim: 'Vitamin C cures measles.' });
  assert.equal(out.verdict, 'Unverified');
});

test('Unverified: qualitative claim with no numeric value', async () => {
  const out = await factCheck({ claim: 'Nigeria has low measles vaccination coverage.' });
  assert.equal(out.verdict, 'Unverified');
  assert.match(out.reasoning, /51/); // still quotes the register record
});

test('missing claim => InputError (400)', async () => {
  await assert.rejects(() => factCheck({}), InputError);
});

test('over-long claim => InputError (400)', async () => {
  await assert.rejects(() => factCheck({ claim: 'measles coverage in Nigeria was 51% in 2022. '.repeat(30) }), InputError);
});
// Regression: "reported" used to route a coverage claim to case counts, and the
// percent-vs-count mismatch then scored a TRUE claim as False.
test('True: "WHO reported ... coverage ... 51%" is checked against coverage, not cases', async () => {
  const out = await factCheck({ claim: 'WHO reported measles vaccination coverage in Nigeria was 51% in 2022.' });
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /WHS8_110/);
});

test('a percent claim with no measure word is judged on the coverage record, not the case count', async () => {
  const out = await factCheck({ claim: 'Measles in Nigeria: 51% in 2022.' });
  assert.equal(out.verdict, 'True');
});

test('wrong number in a non-comparable unit is Unverified, never False', async () => {
  const out = await factCheck({ claim: 'Nigeria had 500 measles cases per 100,000 population in 2022.' });
  assert.equal(out.verdict, 'Unverified');
  assert.match(out.reasoning, /Not comparable/);
});

test('digits inside a name (MCV2) are not the claimed value', async () => {
  const { parseQuery } = await import('../src/parse.js');
  assert.equal(parseQuery('The African Region has the lowest MCV2 coverage of any WHO region.').claimed, null);
  assert.equal(parseQuery('COVID-19 cases in Nigeria').claimed, null);
  assert.equal(parseQuery('MCV2 coverage in Nigeria was 40% in 2022').claimed.value, 40);
});

test('ranking claim ("lowest of any WHO region") is judged across every region', async () => {
  const reg = (code, v) => ({ ...NGA_MCV1_2022, IndicatorCode: 'MCV2', SpatialDimType: 'REGION', SpatialDim: code, ParentLocation: null, NumericValue: v, Value: String(v) });
  installFetch(ghoRouter((url) => (url.includes('/MCV2') ? { body: { value: [reg('AFR', 58), reg('EUR', 91), reg('EMR', 74)] } } : null)));
  const yes = await factCheck({ claim: 'The African Region has the lowest MCV2 coverage of any WHO region.' });
  assert.equal(yes.verdict, 'True');
  assert.match(yes.reasoning, /Africa 58%.*Eastern Mediterranean 74%.*Europe 91%/);
  const no = await factCheck({ claim: 'Europe has the lowest MCV2 coverage of any WHO region.' });
  assert.equal(no.verdict, 'False');
});

test('vaccine efficacy is not a GHO statistic => Unverified, never compared with coverage', async () => {
  const out = await factCheck({ claim: 'The measles vaccine is 97% effective after two doses.' });
  assert.equal(out.verdict, 'Unverified');
});

// ---- routing: general claims go to Wikipedia, public-health claims stay on GHO ----
const wikiParis = wikiRouter({
  myths: { [MYTH_SCIENCE]: SUGAR_MYTH },
  searches: { 'Paris is the capital of France.': ['Paris', 'France'], Paris: ['Paris'], France: ['France'] },
  articles: {
    Paris: 'Paris is the capital and most populous city of France. It is located on the Seine river in the north of the country.',
    France: 'France is a country in Western Europe. Its capital is Paris.',
  },
});

test('a general claim routes to the Wikipedia judge, not GHO', async () => {
  const seen = [];
  installFetch((url) => { seen.push(url); return wikiParis(url) ?? ghoRouter()(url); });
  const out = await factCheck({ claim: 'Paris is the capital of France.' });
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /Wikipedia/);
  assert.ok(out.sources.some((u) => u.includes('en.wikipedia.org')));
  // the gate must keep the claim away from the GHO catalogue entirely
  assert.ok(!seen.some((u) => u.includes('ghoapi.azureedge.net')), 'no GHO call for a general claim');
});

test('a public-health claim still uses the GHO register', async () => {
  installFetch((url) => wikiParis(url) ?? ghoRouter()(url));
  const out = await factCheck({ claim: "Nigeria's MCV1 measles vaccination coverage among 1-year-olds was 51% in 2022." });
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /WHS8_110/);
  assert.ok(out.sources.some((u) => u.includes('ghoapi.azureedge.net')));
  assert.ok(!out.sources.some((u) => u.includes('en.wikipedia.org')));
});

test('"capital" never matches a GHO indicator (the dementia-carer bug is gone)', async () => {
  const seen = [];
  // A catalogue that WOULD match the stray word "capital" if it were ever searched.
  const trap = ghoRouter((url) => (url.includes('/Indicator?')
    ? { body: { value: [{ IndicatorCode: 'GDO_q12x2x1x1_3', IndicatorName: 'Dementia carer accessibility in capital cities' }] } }
    : null));
  installFetch((url) => { seen.push(url); return wikiParis(url) ?? trap(url); });
  const out = await factCheck({ claim: 'Paris is the capital of France.' });
  assert.equal(out.verdict, 'True'); // from Wikipedia, not a GHO dementia indicator
  assert.ok(!seen.some((u) => u.includes('/Indicator?')), 'catalogue must not be searched for a general claim');
  assert.ok(!out.reasoning.includes('GDO_q12x2x1x1_3'));
});

// Review 2026-12-21: catalogue health topics (malaria, HIV, life expectancy) had regressed to the
// Wikipedia judge and answered Unverified; they belong on GHO.
test('a catalogue health statistic with a place stays on GHO (malaria)', async () => {
  const ROW = { ...NGA_MCV1_2022, IndicatorCode: 'MALARIA_EST_INCIDENCE', NumericValue: 294.3, Value: '294.3' };
  const seen = [];
  installFetch((url) => {
    seen.push(url);
    if (url.includes('/Indicator?') && url.includes('malaria')) {
      return { body: { value: [{ IndicatorCode: 'MALARIA_EST_INCIDENCE', IndicatorName: 'Estimated malaria incidence (per 1000 population at risk)' }] } };
    }
    if (url.includes('/MALARIA_EST_INCIDENCE?')) return { body: { value: [ROW] } };
    return { body: { value: [] } };
  });
  const out = await factCheck({ claim: 'Malaria incidence in Nigeria is 294 per 1000 population at risk.' });
  assert.equal(out.verdict, 'True');
  assert.ok(!seen.some((u) => u.includes('wikipedia')), 'no Wikipedia call for a GHO statistic');
});
