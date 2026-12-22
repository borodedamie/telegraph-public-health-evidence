// Deterministic, transparent parsing of a free-text question/claim into a GHO query.
// No LLM: keyword rules + curated country/region maps + year/number extraction.

import { COUNTRIES, REGIONS, ISO3_TO_COUNTRY, ISO3_CODES } from './sources/gho.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Order matters: more specific patterns first.
const TOPIC_RULES = [
  {
    re: /measles|\bmcv\s?[12]\b/i,
    sub: [
      { re: /(second[- ]dose|mcv\s?2)/i, codes: ['MCV2'], topic: 'measles MCV2 vaccination coverage' },
      { re: /(cases|incidence|infections|outbreak)/i, codes: ['WHS3_62'], topic: 'measles reported cases' },
      { re: /(vaccin|immuniz|coverage|mcv\s?1|first[- ]dose)/i, codes: ['WHS8_110'], topic: 'measles MCV1 vaccination coverage' },
      // "reported" alone means cases only when nothing says coverage ("WHO reported ... coverage").
      { re: /reported/i, codes: ['WHS3_62'], topic: 'measles reported cases' },
      { re: /[\s\S]*/, codes: ['WHS8_110', 'WHS3_62'], topic: 'measles (coverage and reported cases)' },
    ],
  },
  { re: /(dtp\s?3|diphtheria|tetanus|pertussis)/i, codes: ['WHS4_100'], topic: 'DTP3 vaccination coverage' },
  {
    re: /polio/i,
    sub: [
      { re: /(vaccin|immuniz|coverage)/i, codes: ['WHS4_544'], topic: 'polio (IPVc) vaccination coverage' },
      { re: /[\s\S]*/, codes: ['WHS3_49'], topic: 'polio reported cases' },
    ],
  },
  {
    re: /(tuberculosis|\btb\b)/i,
    sub: [
      // Deaths: the count and the rate per 100 000 (HIV-negative, WHO's headline split).
      { re: /\b(deaths?|die|dies|died|dying|mortality)\b/i, codes: ['TB_e_mort_exc_tbhiv_num', 'MDG_0000000017'], topic: 'tuberculosis deaths' },
      { re: /[\s\S]*/, codes: ['MDG_0000000020'], topic: 'tuberculosis incidence' },
    ],
  },
  // Bare "vaccination/immunization coverage" with no disease: DTP3, the standard tracer.
  // Only after the catalogue finds nothing more specific (e.g. "HPV vaccination coverage").
  { re: /(vaccin|immuniz)\w*\s+(coverage|rate)/i, codes: ['WHS4_100'], topic: 'immunization coverage (DTP3 tracer)', generic: true },
];

function resolveTopic(text) {
  for (const rule of TOPIC_RULES) {
    if (!rule.re.test(text)) continue;
    if (rule.sub) {
      for (const s of rule.sub) if (s.re.test(text)) return { topic: s.topic, indicatorCodes: [...s.codes] };
    }
    return { topic: rule.topic, indicatorCodes: [...rule.codes], generic: !!rule.generic };
  }
  return { topic: null, indicatorCodes: [], generic: false };
}

// Fold accents and curly apostrophes so "Côte d’Ivoire" matches GHO's "Cote d'Ivoire".
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").toLowerCase();
const NAME_TO_ISO3 = Object.fromEntries(Object.entries(COUNTRIES).map(([name, iso3]) => [fold(name), iso3]));
const COUNTRY_KEYS = Object.keys(NAME_TO_ISO3).sort((a, b) => b.length - a.length);
const REGION_KEYS = Object.keys(REGIONS).sort((a, b) => b.length - a.length);
// ISO3 codes that are also common uppercase words ("AND", "ARE", "CAN", "PER").
const ISO3_STOP = new Set(['AND', 'ARE', 'CAN', 'PER']);

function resolveCountries(text) {
  const hits = []; // [position, iso3]
  // Longest names first; blank each match so "democratic republic of the congo"
  // does not also match "congo", nor "north korea" also match "korea".
  let lower = fold(text);
  for (const name of COUNTRY_KEYS) {
    const re = new RegExp(`(^|[^a-z])${escapeRe(name)}(?=[^a-z]|$)`, 'gi');
    lower = lower.replace(re, (m, pre, at) => {
      hits.push([at + pre.length, NAME_TO_ISO3[name]]);
      return pre + ' '.repeat(m.length - pre.length);
    });
  }
  // Bare uppercase ISO3 tokens ("NGA", "DEU").
  for (const m of text.matchAll(/\b([A-Z]{3})\b/g)) {
    if (ISO3_CODES.has(m[1]) && !ISO3_STOP.has(m[1])) hits.push([m.index, m[1]]);
  }
  const countries = [...new Set(hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]))];
  return { countries, rest: lower };
}

// Runs on the text left after country names are blanked ("south africa" is not the Africa region).
function resolveRegions(lower) {
  const found = [];
  for (const name of REGION_KEYS) {
    const re = new RegExp(`(^|[^a-z])${escapeRe(name)}([^a-z]|$)`, 'i');
    if (re.test(lower) && !found.includes(REGIONS[name])) found.push(REGIONS[name]);
  }
  return found;
}

const YEAR = '(?:19|20)\\d{2}';

function resolveYears(text) {
  const years = new Set();
  let latest = false;
  if (/\b(latest|most recent|current|newest)\b/i.test(text)) latest = true;
  const rangeRes = [
    new RegExp(`(${YEAR})\\s*(?:-|–|—|to|through|until)\\s*(${YEAR})`, 'gi'),
    new RegExp(`between\\s+(${YEAR})\\s+and\\s+(${YEAR})`, 'gi'),
    new RegExp(`from\\s+(${YEAR})\\s+to\\s+(${YEAR})`, 'gi'),
  ];
  for (const re of rangeRes) {
    for (const m of text.matchAll(re)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (b >= a && b - a <= 30) for (let y = a; y <= b; y++) years.add(y);
    }
  }
  for (const m of text.matchAll(new RegExp(`\\b(${YEAR})\\b`, 'g'))) years.add(Number(m[1]));
  return { years: [...years].sort((a, b) => a - b).slice(0, 12), latest };
}

function resolveClaimedValue(text) {
  let comparator = 'eq';
  if (/\b(over|above|more than|exceed\w*|at least|greater than|higher than)\b/i.test(text)) comparator = 'gt';
  else if (/\b(under|below|less than|fewer than|at most|lower than)\b/i.test(text)) comparator = 'lt';
  else if (/\b(about|around|approximately|roughly|nearly|almost)\b/i.test(text)) comparator = 'approx';

  const clean = (s) => Number(String(s).replace(/[ ,](?=\d{3}\b)/g, '').replace(/,/g, ''));
  let m = text.match(/(?<![A-Za-z\d.-])(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)/i);
  if (m) return { value: clean(m[1]), comparator, unitHint: 'percent' };
  m = text.match(/(?<![A-Za-z\d.-])(\d{1,3}(?:[ ,]\d{3})+|\d+(?:\.\d+)?)\s+(?:[a-z]+\s+){0,3}(?:cases|infections|deaths)/i);
  if (m) return { value: clean(m[1]), comparator, unitHint: 'count' };
  // Plain number that is not a year.
  // Digits glued to a name (MCV2, DTP3, PCV3, COVID-19) are never the claimed value.
  for (const mm of text.matchAll(/(?<![A-Za-z\d.-])(\d+(?:\.\d+)?)(?![\d.])/g)) {
    const n = Number(mm[1]);
    if (Number.isInteger(n) && n >= 1900 && n <= 2099 && !/%|percent|cases/i.test(text.slice(mm.index, mm.index + mm[0].length + 12))) continue;
    return { value: n, comparator, unitHint: null };
  }
  return null;
}

// Words that never identify a topic on their own (question filler, measures, places, time).
const STOP = new Set(('what which who whom whose when where why how does did do is are was were be been the a an of in on at for to from by with and or ' +
  'than then that this these those it its as into about between across among per vs versus compare compared comparison country countries region regions ' +
  'global globally world worldwide latest recent current year years data rate rates level levels number numbers trend trends change changed ' +
  'highest lowest most least high low average total population people percent percentage share estimate estimates estimated reported report ' +
  'according who gho value values figure figures statistics statistic since until during over under more less much many there their have has had ' +
  'show tell give list find coverage incidence prevalence mortality deaths cases case vaccination vaccine immunization immunisation ' +
  'vaccinated received receive dose doses among aged age girls boys women men ' +
  'affect affected impact effect region african american european proportion ratio life health public meaning').split(' '));

/** Distinctive topic words for a catalogue search, longest first (e.g. ['malaria'], ['expectancy', 'life']). */
export function topicTerms(text) {
  const words = contentWords(text).filter((w) => !STOP.has(w));
  return [...new Set(words)].sort((a, b) => b.length - a.length);
}

/** All lowercase content words (letters/digits, 2+ chars, not years) for match scoring. */
export function contentWords(text) {
  return (fold(String(text)).match(/[a-z][a-z0-9-]+/g) ?? []).filter((w) => !['the', 'and', 'of', 'in', 'for', 'to', 'was', 'what', 'is'].includes(w));
}

/**
 * Parse a question/claim. Returns {topic, indicatorCodes, countries, regions, years,
 * latest, measure, claimed, raw}. Empty indicatorCodes or no spatial entity means
 * "not resolvable" (research -> 400, factcheck -> Unverified).
 */
export function parseQuery(text) {
  const raw = String(text ?? '');
  const { topic, indicatorCodes, generic } = resolveTopic(raw);
  const { countries, rest } = resolveCountries(raw);
  const regions = resolveRegions(rest);
  const { years, latest } = resolveYears(raw);
  const measure = /coverage|vaccin|immuniz/i.test(raw) ? 'coverage' : /cases|incidence|outbreak/i.test(raw) ? 'cases' : null;
  const claimed = resolveClaimedValue(raw);
  // rest: the text with country names blanked, for catalogue topic words.
  return { topic, indicatorCodes, generic, countries, regions, years, latest: latest && !years.length, measure, claimed, raw, rest };
}

export const countryLabel = (iso3) => ISO3_TO_COUNTRY[iso3] ?? iso3;