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

test('unparseable question => InputError (400)', async () => {
  await assert.rejects(() => research({ question: 'what is the meaning of life?' }), InputError);
});

test('topic without a country => InputError (400)', async () => {
  await assert.rejects(() => research({ question: 'measles vaccination coverage in 2022' }), InputError);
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
