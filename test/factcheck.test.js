import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFetch, ghoRouter } from './fixtures.js';

process.env.GHO_MIN_GAP_MS = '0';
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