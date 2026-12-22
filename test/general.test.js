// The general-claim Wikipedia judge: deterministic, LLM-free, no network (mocked fixtures).
// Covers the logic level (judgeArticle / matchMyth / names) and end-to-end generalCheck:
// a misconception -> False, a capital claim -> True, a contradiction -> False, a negated myth
// -> True, and an unreadable Wikipedia -> Unverified (never a verdict from a missing source).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  installFetch, wikiRouter, MYTH_SCIENCE, SUGAR_MYTH, GREAT_WALL_MYTH,
} from './fixtures.js';

process.env.WIKI_MIN_GAP_MS = '0';
process.env.GHO_MIN_GAP_MS = '0';
const { clearCache } = await import('../src/http.js');
const { generalCheck, judgeArticle, matchMyth, names, parseGeneral, parseCapital, extractCapital, parsePhase, extractPhaseTemp } = await import('../src/intents/general.js');

const unverified = (reasoning, sources = []) => ({ claim: 'x', verdict: 'Unverified', brief: 'Unverified', answer: `Unverified. ${reasoning}`, reasoning, sources });

beforeEach(() => clearCache());

// ---- logic level (adapted from the reference judge's own tests) ----
const PARIS = 'Paris is the capital and largest city of France, with an estimated population of 2 million.\nThe city is a major railway hub.';
const TORONTO = 'Toronto is the most populous city in Canada and the capital city of the Canadian province of Ontario.';
const HAMLET = 'Hamlet is a tragedy written by William Shakespeare sometime between 1599 and 1601.';
const TITANIC = 'RMS Titanic was a British ocean liner that sank in the North Atlantic Ocean on 15 April 1912 after striking an iceberg.';

test('names are capitalised words after the first; possessives dropped', () => {
  assert.deepEqual(names('The Eiffel Tower is in Berlin'), ['eiffel', 'tower', 'berlin']);
  assert.deepEqual(names("Charles Dickens's novel"), ['dicken']);
});

test('a lead sentence stating every part of the claim supports it', () => {
  const j = judgeArticle(parseGeneral('Paris is the capital of France'), 'Paris', PARIS);
  assert.equal(j.support.cov, 1);
  assert.equal(j.support.lead, true);
  assert.ok(judgeArticle(parseGeneral('William Shakespeare wrote Hamlet'), 'Hamlet', HAMLET).support);
});

test('the relation must apply to the claimed value, in order', () => {
  assert.equal(judgeArticle(parseGeneral('Toronto is the capital of Canada'), 'Toronto', TORONTO)?.support ?? null, null);
});

test('another value beside the same relation contradicts', () => {
  const t = judgeArticle(parseGeneral('The Titanic sank in 1915'), 'Titanic', TITANIC);
  assert.deepEqual(t.contra.other, ['1912']);
  assert.ok(judgeArticle(parseGeneral('Charles Dickens wrote Hamlet'), 'Hamlet', HAMLET)?.contra);
});

test('myth entries: a claim on the topic states the myth unless it denies a negated correction', () => {
  const entries = [
    { text: SUGAR_MYTH, page: 'p', url: 'u' },
    { text: 'Lightning can, and often does, strike the same place twice.', page: 'p', url: 'u' },
    { text: 'The signing of the Declaration of Independence did not occur on 4 July 1776.', page: 'p', url: 'u' },
  ];
  assert.ok(matchMyth(parseGeneral('Sugar causes hyperactivity in children'), entries).text.startsWith('Sugar'));
  assert.ok(matchMyth(parseGeneral('Lightning never strikes the same place twice'), entries).text.startsWith('Lightning'));
  assert.equal(matchMyth(parseGeneral('The Declaration of Independence was signed in 1776'), entries), null);
});

// ---- end-to-end generalCheck with mocked Wikipedia ----
const myths = { [MYTH_SCIENCE]: SUGAR_MYTH }; // readable, unrelated to geography

test('misconception claim -> False (Great Wall visible from the Moon)', async () => {
  installFetch(wikiRouter({ myths: { [MYTH_SCIENCE]: GREAT_WALL_MYTH } }));
  const out = await generalCheck('The Great Wall of China is visible from the Moon with the naked eye.', unverified);
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /misconceptions/i);
  assert.match(out.reasoning, /not visible from the Moon/);
  assert.ok(out.sources[0].includes('en.wikipedia.org'));
  assert.ok(out.brief.length <= 80);
});

test('negated myth -> True (Great Wall is NOT visible from the Moon)', async () => {
  installFetch(wikiRouter({ myths: { [MYTH_SCIENCE]: GREAT_WALL_MYTH } }));
  const out = await generalCheck('The Great Wall of China is not visible from the Moon with the naked eye.', unverified);
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /agrees with the correction/);
});

test('capital claim -> True (Paris is the capital of France)', async () => {
  installFetch(wikiRouter({
    myths,
    searches: { 'Paris is the capital of France.': ['Paris', 'France'], Paris: ['Paris'], France: ['France'] },
    articles: {
      Paris: 'Paris is the capital and most populous city of France. It is located on the Seine river in the north of the country.',
      France: 'France is a country in Western Europe. Its capital is Paris.',
    },
  }));
  const out = await generalCheck('Paris is the capital of France.', unverified);
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /Wikipedia/);
  assert.match(out.reasoning, /capital/);
  assert.ok(out.sources.some((u) => u.includes('en.wikipedia.org')));
});

test('contradiction -> False (Sydney is the capital of Australia vs Canberra)', async () => {
  installFetch(wikiRouter({
    myths,
    searches: { 'Sydney is the capital of Australia.': ['Sydney', 'Australia'], Sydney: ['Sydney'], Australia: ['Australia'] },
    articles: {
      Sydney: "Sydney is the most populous city in Australia and the capital city of New South Wales. It is located on Australia's east coast.",
      Australia: 'Australia is a country in the Southern Hemisphere, and Sydney is its largest city. The city of Canberra serves as the capital of Australia.',
    },
  }));
  const out = await generalCheck('Sydney is the capital of Australia.', unverified);
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /Canberra/);
});

test('unreadable Wikipedia -> Unverified, never a verdict from a missing source', async () => {
  installFetch(wikiRouter({ fail: true }));
  const out = await generalCheck('Paris is the capital of France.', unverified);
  assert.equal(out.verdict, 'Unverified');
  assert.match(out.reasoning, /could not be read/);
  assert.notEqual(out.verdict, 'False');
});

test('a claim Wikipedia cannot settle -> Unverified', async () => {
  installFetch(wikiRouter({
    myths,
    searches: { 'Zorglub is the capital of Blorpi.': ['Zorglub', 'Blorpi'], Zorglub: ['Zorglub'], Blorpi: ['Blorpi'] },
    articles: { Zorglub: 'Zorglub is a fictional character in comic books.', Blorpi: 'Blorpi is a fictional place in comic books.' },
  }));
  const out = await generalCheck('Zorglub is the capital of Blorpi.', unverified);
  assert.equal(out.verdict, 'Unverified');
});

// ---- deterministic relation checkers (capital cities, phase-change temperatures) ----
test('parseCapital: both word orders and the possessive form', () => {
  assert.deepEqual(parseCapital('Sydney is the capital of Australia.'), { x: 'Sydney', y: 'Australia' });
  assert.deepEqual(parseCapital('The capital of Canada is Toronto.'), { x: 'Toronto', y: 'Canada' });
  assert.deepEqual(parseCapital("Ottawa is Canada's capital."), { x: 'Ottawa', y: 'Canada' });
  assert.equal(parseCapital('Water boils at 100 degrees Celsius.'), null);
  assert.equal(parseCapital('Sydney is not the capital of Australia.'), null); // a denial is left to the generic judge
});

test('extractCapital: "Z is the capital", "Its capital is Z", and an appositive', () => {
  assert.equal(extractCapital("Canberra is the nation's capital, while its most populous cities are Sydney and Melbourne.").capital, 'Canberra');
  assert.equal(extractCapital('Its capital is Ottawa and its three largest metropolitan areas are Toronto, Montreal, and Vancouver.').capital, 'Ottawa');
  assert.equal(extractCapital('Its capital, largest city and main cultural and economic centre is Paris, with a metropolitan population of over 13 million.').capital, 'Paris');
  assert.equal(extractCapital('The city of Canberra serves as the capital of Australia.').capital, 'Canberra');
  // historical / non-defining uses are not the present capital
  assert.equal(extractCapital('While it was being constructed, Melbourne served as the temporary capital from 1901 to 1927.'), null);
});

test('capital claim -> False when the country article names another capital (Sydney / Australia)', async () => {
  installFetch(wikiRouter({
    myths,
    articles: {
      Australia: "Australia is a country comprising the mainland of the Australian continent. Canberra is the nation's capital, while its most populous cities are Sydney and Melbourne.",
      Sydney: 'Sydney is the capital of the state of New South Wales and the largest city in Australia.',
    },
  }));
  const out = await generalCheck('Sydney is the capital of Australia.', unverified);
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /Canberra/);
  assert.match(out.reasoning, /not Sydney/);
});

test('capital claim, reversed form -> False (The capital of Canada is Toronto)', async () => {
  installFetch(wikiRouter({
    myths,
    articles: { Canada: 'Canada is a country in North America. Its capital is Ottawa and its three largest metropolitan areas are Toronto, Montreal, and Vancouver.' },
  }));
  const out = await generalCheck('The capital of Canada is Toronto.', unverified);
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /Ottawa/);
});

test('capital claim -> True when it names the real capital (Canberra / Ottawa)', async () => {
  installFetch(wikiRouter({
    myths,
    articles: {
      Australia: "Australia is a country comprising the mainland of the Australian continent. Canberra is the nation's capital, while its most populous cities are Sydney and Melbourne.",
      Canada: 'Canada is a country in North America. Its capital is Ottawa and its three largest metropolitan areas are Toronto, Montreal, and Vancouver.',
    },
  }));
  assert.equal((await generalCheck('Canberra is the capital of Australia.', unverified)).verdict, 'True');
  assert.equal((await generalCheck('The capital of Canada is Ottawa.', unverified)).verdict, 'True');
});

test('parsePhase + extractPhaseTemp: the boiling point at sea level', () => {
  assert.deepEqual(parsePhase('Water boils at 100 degrees Celsius at sea level.'), { subject: 'Water', verb: 'boils', value: 100, unit: 'celsius' });
  assert.equal(parsePhase('Water boils at 100 °C.').value, 100);
  assert.equal(parsePhase('Water boils at 100 °C.').unit, 'celsius');
  const et = extractPhaseTemp('At sea level, the boiling point of water is 100 °C (212 °F).', 'boils', 'celsius');
  assert.equal(et.value, 100);
});

test('simple fact -> True (Water boils at 100 degrees Celsius at sea level)', async () => {
  installFetch(wikiRouter({
    myths,
    articles: { Water: 'Water is an inorganic compound with the chemical formula H2O. At sea level, the boiling point of water is 100 °C (212 °F).' },
  }));
  const out = await generalCheck('Water boils at 100 degrees Celsius at sea level.', unverified);
  assert.equal(out.verdict, 'True');
  assert.match(out.reasoning, /boiling point/);
});

test('simple fact -> False with the stated value (Water boils at 50 degrees Celsius)', async () => {
  installFetch(wikiRouter({
    myths,
    articles: { Water: 'Water is an inorganic compound with the chemical formula H2O. At sea level, the boiling point of water is 100 °C (212 °F).' },
  }));
  const out = await generalCheck('Water boils at 50 degrees Celsius at sea level.', unverified);
  assert.equal(out.verdict, 'False');
  assert.match(out.reasoning, /100/);
});

test('un-negated claim on an un-negated entry is Unverified, not False (lightning)', async () => {
  const LIGHTNING = 'Lightning can, and often does, strike the same place twice. Tall structures such as the Empire State Building are struck many times a year.';
  installFetch((url) => wikiRouter({ myths: { [MYTH_SCIENCE]: `${SUGAR_MYTH}\n${LIGHTNING}` } })(url) ?? { body: {} });
  const out = await generalCheck('Lightning can strike the same place twice.', unverified);
  assert.equal(out.verdict, 'Unverified');
  assert.match(out.reasoning, /common misconceptions/);
  const neg = await generalCheck('Lightning never strikes the same place twice.', unverified);
  assert.equal(neg.verdict, 'False');
});
