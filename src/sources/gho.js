// WHO Global Health Observatory (GHO) OData client — keyless, live at request time.
// Base: https://ghoapi.azureedge.net/api/
//
// Two dimension schemas exist in GHO: most indicators use SpatialDim/TimeDim,
// some use SpatialDimValueCode/TimeDimValueCode. We try the first and, on an
// OData "Could not find a property named ..." error, retry with the alternate.
// An unreadable API is an UpstreamError (HTTP 502 upstream), never "no data".

import { UpstreamError, request, cached, clip } from '../http.js';
import { GHO_COUNTRIES } from './countries.js';

export const GHO_BASE = 'https://ghoapi.azureedge.net/api/';
// globalThis.process: the Workers runtime has no `process`; tests set these via env.
const env = globalThis.process?.env ?? {};
const TTL_MS = Number(env.GHO_CACHE_TTL_MS ?? 1800_000); // ~1800 s
const MIN_GAP_MS = Number(env.GHO_MIN_GAP_MS ?? 500); // ~2 req/s

// Curated, live-verified indicator codes (names exactly as in the GHO catalogue).
export const INDICATORS = {
  WHS8_110: {
    name: 'Measles-containing-vaccine first-dose (MCV1) immunization coverage among 1-year-olds (%) (WUENIC)',
    short: 'MCV1 measles vaccination coverage',
    units: 'percent',
    kind: 'coverage',
  },
  MCV2: {
    name: 'Measles-containing-vaccine second-dose (MCV2) immunization coverage by the locally recommended age (%) (WUENIC)',
    short: 'MCV2 measles vaccination coverage',
    units: 'percent',
    kind: 'coverage',
  },
  WHS3_62: {
    name: 'Measles - number of reported cases',
    short: 'measles reported cases',
    units: 'count',
    kind: 'cases',
  },
  WHS4_100: {
    name: 'Diphtheria tetanus toxoid and pertussis third-dose (DTP3) immunization coverage among 1-year-olds (%) (WUENIC)',
    short: 'DTP3 vaccination coverage',
    units: 'percent',
    kind: 'coverage',
  },
  WHS3_49: {
    name: 'Poliomyelitis - number of reported cases',
    short: 'polio reported cases',
    units: 'count',
    kind: 'cases',
  },
  // poliov / mslv hold no data in GHO any more; IPVc is the live WUENIC polio coverage series.
  WHS4_544: {
    name: 'Polio vaccine: inactivated second or third-dose polio vaccine (IPVc) immunization coverage by the locally recommended age (%) (WUENIC)',
    short: 'polio (IPVc) vaccination coverage',
    units: 'percent',
    kind: 'coverage',
  },
  MDG_0000000020: {
    name: 'Incidence of tuberculosis (per 100 000 population per year)',
    short: 'tuberculosis incidence',
    units: 'rate per 100 000 population per year',
    kind: 'incidence',
  },
};

// Country name -> ISO3 (GHO SpatialDim for COUNTRY records): every GHO country
// title plus common aliases. No 'us' alias: it matches the pronoun ("tell us").
const ALIASES = {
  'uk': 'GBR', 'britain': 'GBR', 'great britain': 'GBR', 'england': 'GBR', 'united kingdom': 'GBR',
  'united states': 'USA', 'usa': 'USA', 'america': 'USA',
  'vietnam': 'VNM', 'turkey': 'TUR', 'russia': 'RUS', 'south korea': 'KOR', 'korea': 'KOR', 'north korea': 'PRK',
  'dr congo': 'COD', 'drc': 'COD', 'cote d\'ivoire': 'CIV', 'ivory coast': 'CIV', 'tanzania': 'TZA', 'laos': 'LAO',
  'czech republic': 'CZE', 'syria': 'SYR', 'moldova': 'MDA', 'brunei': 'BRN', 'cape verde': 'CPV', 'swaziland': 'SWZ',
  'east timor': 'TLS', 'macedonia': 'MKD', 'hong kong': 'HKG', 'macao': 'MAC', 'macau': 'MAC', 'palestine': 'PSE',
  'the gambia': 'GMB', 'burma': 'MMR', 'holland': 'NLD',
};
export const COUNTRIES = {
  ...Object.fromEntries(Object.entries(GHO_COUNTRIES).map(([iso3, title]) => [title.toLowerCase(), iso3])),
  ...ALIASES,
};

// ISO3 -> display name: GHO title, with short common names for long official titles.
export const ISO3_TO_COUNTRY = {
  ...GHO_COUNTRIES,
  USA: 'United States', GBR: 'United Kingdom', RUS: 'Russia', KOR: 'South Korea', PRK: 'North Korea',
  VNM: 'Vietnam', TUR: 'Turkey', LAO: 'Laos', TZA: 'Tanzania', SYR: 'Syria', MDA: 'Moldova', HKG: 'Hong Kong',
  MAC: 'Macao', PSE: 'occupied Palestinian territory',
};
export const ISO3_CODES = new Set(Object.keys(GHO_COUNTRIES));

// WHO region name -> GHO region code (SpatialDim for REGION records).
export const REGIONS = {
  'africa': 'AFR', 'african region': 'AFR',
  'americas': 'AMR', 'the americas': 'AMR', 'american region': 'AMR',
  'south-east asia': 'SEAR', 'southeast asia': 'SEAR', 'south east asia': 'SEAR',
  'europe': 'EUR', 'european region': 'EUR',
  'eastern mediterranean': 'EMR', 'east mediterranean': 'EMR',
  'western pacific': 'WPR', 'west pacific': 'WPR',
  'global': 'GLOBAL', 'globally': 'GLOBAL', 'world': 'GLOBAL', 'worldwide': 'GLOBAL',
};
export const REGION_NAMES = { GLOBAL: 'Global', AFR: 'Africa', AMR: 'Americas', SEAR: 'South-East Asia', EUR: 'Europe', EMR: 'Eastern Mediterranean', WPR: 'Western Pacific' };

export function deriveUnits(indicatorName) {
  const n = String(indicatorName ?? '');
  if (/\(%/.test(n) || /percent/i.test(n)) return 'percent'; // "(%)" and "(% height-for-age ...)"
  if (/number of reported cases/i.test(n)) return 'count';
  if (/per 100[  ,]?000/i.test(n)) return 'rate per 100 000 population per year';
  const per = n.match(/\((per [^)]+)\)/i);
  if (per) return `rate ${per[1]}`;
  if (/\(years\)/i.test(n)) return 'years';
  if (/incidence/i.test(n) && /number/i.test(n)) return 'count';
  if (/rate/i.test(n)) return 'rate';
  return 'value';
}

// ---- politeness: ~2 req/s gate + TTL cache ----
let nextSlot = 0;
async function gate() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

function ghoJson(url) {
  return cached(url, TTL_MS, async () => {
    await gate();
    const res = await request('WHO GHO', url, { allow400: true });
    // A CDN error page instead of JSON means the register could not be read (502), not a bug (500).
    try { return await res.json(); } catch { throw new UpstreamError('WHO GHO', `non-JSON response (HTTP ${res.status})`); }
  });
}

const isPropertyError = (body) =>
  body?.error?.message && /Could not find a property named/i.test(body.error.message);

function buildUrl(code, filter, extra) {
  return `${GHO_BASE}${code}?$filter=${encodeURIComponent(filter)}${extra}`;
}

// Try SpatialDim/TimeDim; on an OData property error retry with the alternate schema.
async function queryWithFallback(code, filter, extra) {
  const url = buildUrl(code, filter, extra);
  let body = await ghoJson(url);
  if (isPropertyError(body)) {
    const altFilter = filter.replace(/\bSpatialDim\b/g, 'SpatialDimValueCode').replace(/\bTimeDim\b/g, 'TimeDimValueCode');
    const altExtra = extra.replace(/TimeDim/g, 'TimeDimValueCode');
    const altUrl = buildUrl(code, altFilter, altExtra);
    body = await ghoJson(altUrl);
    if (body?.error) throw new UpstreamError('WHO GHO', body.error.message);
    return { body, url: altUrl };
  }
  if (body?.error) throw new UpstreamError('WHO GHO', body.error.message);
  return { body, url };
}

/** Live Indicator catalogue lookup by free text (e.g. 'measles'), case-insensitive. */
export async function fetchCatalogue(term, top = 60) {
  const url = `${GHO_BASE}Indicator?$filter=${encodeURIComponent(`contains(tolower(IndicatorName),'${String(term).toLowerCase().replace(/'/g, "''")}')`)}&$top=${top}`;
  const body = await ghoJson(url);
  if (body?.error) throw new UpstreamError('WHO GHO', body.error.message);
  return body.value ?? [];
}

// Catalogue entries that hold no comparable statistic (or are retired).
const NON_STAT = /archived|existence of|polic(y|ies)|guideline|legislation|voltron|programme|strategy|plan\b/i;
const MEASURE_WORDS = ['coverage', 'incidence', 'prevalence', 'mortality', 'deaths', 'cases', 'rate', 'number', 'expectancy'];

/**
 * Resolve free-text topic words to the best GHO indicator via the live catalogue.
 * terms: distinctive words to search (most specific first); words: all content words
 * of the question, used to score whole-word matches in IndicatorName.
 * ponytail: word-overlap scoring, upgrade to embeddings if picks prove poor.
 */
export async function searchIndicators(terms, words) {
  const seen = new Map();
  for (const term of terms.slice(0, 2)) {
    for (const row of await fetchCatalogue(term)) seen.set(row.IndicatorCode, row);
  }
  const has = (name, w) => new RegExp(`\\b${w.replace(/s$/, '')}s?\\b`, 'i').test(name);
  const scored = [...seen.values()]
    // Prison-population series only when the question is about prisons.
    // At least half the topic words must appear: one stray word ("life") is not a match.
    // The primary (most distinctive) topic term must appear in the indicator name, so a stray
    // claim word ("capital", "France") can never be the sole reason an indicator matches.
    .filter((r) => !NON_STAT.test(r.IndicatorName) && terms.filter((t) => has(r.IndicatorName, t)).length * 2 >= terms.length
      && (!terms.length || has(r.IndicatorName, terms[0]))
      && (words.includes('prison') || !/prison/i.test(r.IndicatorName)))
    .map((r) => ({
      code: r.IndicatorCode,
      name: r.IndicatorName,
      score: words.filter((w) => has(r.IndicatorName, w)).length + (MEASURE_WORDS.some((m) => words.includes(m) && has(r.IndicatorName, m)) ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  const best = scored.slice(0, 3); // best first; the rest are fallbacks when it holds no data
  // Prime indicatorMeta so the data fetch doesn't look the name up again.
  for (const h of best) cached(`meta:${h.code}`, TTL_MS, () => seen.get(h.code));
  return best;
}

async function lookupIndicator(code) {
  const url = `${GHO_BASE}Indicator?$filter=${encodeURIComponent(`IndicatorCode eq '${code}'`)}&$top=1`;
  const body = await ghoJson(url);
  return body?.value?.[0] ?? null;
}

async function indicatorMeta(code) {
  if (INDICATORS[code]) return INDICATORS[code];
  const hit = await cached(`meta:${code}`, TTL_MS, () => lookupIndicator(code));
  const name = hit?.IndicatorName ?? code;
  return { name, short: name, units: deriveUnits(name), kind: 'other' };
}

export function normalizeRecord(raw, code, meta, sourceUrl) {
  const spatial = raw.SpatialDim ?? raw.SpatialDimValueCode ?? null;
  const isRegion = ['REGION', 'GLOBAL'].includes(raw.SpatialDimType ?? '');
  const yearRaw = raw.TimeDim ?? raw.TimeDimValueCode ?? raw.TimeDimensionValue ?? null;
  const year = yearRaw == null ? null : Number(yearRaw);
  let numericValue = typeof raw.NumericValue === 'number' ? raw.NumericValue : null;
  if (numericValue == null && raw.Value != null) {
    const n = Number(String(raw.Value).replace(/[^0-9.eE+-]/g, ''));
    numericValue = Number.isFinite(n) ? n : null;
  }
  return {
    indicatorCode: code,
    indicatorName: meta.name,
    country: isRegion ? (REGION_NAMES[spatial] ?? spatial) : (ISO3_TO_COUNTRY[spatial] ?? spatial),
    iso3: spatial,
    spatialType: raw.SpatialDimType ?? null,
    region: raw.ParentLocation ?? null,
    regionCode: raw.ParentLocationCode ?? null,
    year: Number.isFinite(year) ? year : null,
    value: raw.Value ?? null,
    numericValue,
    low: raw.Low ?? null,
    high: raw.High ?? null,
    units: meta.units ?? deriveUnits(meta.name),
    revisedAt: raw.Date ?? null,
    sourceUrl,
    comments: raw.Comments ?? null,
    dim1: raw.Dim1 ?? null,
  };
}

function keepLatest(records) {
  const best = new Map();
  for (const r of records) {
    const key = `${r.iso3}|${r.dim1 ?? ''}`;
    const cur = best.get(key);
    // "Latest" means the latest year with a published value; GHO also holds null-valued rows.
    const better = !cur || (r.numericValue != null) > (cur.numericValue != null)
      || ((r.numericValue != null) === (cur.numericValue != null) && (r.year ?? -Infinity) > (cur.year ?? -Infinity));
    if (better) best.set(key, r);
  }
  return [...best.values()];
}

/**
 * Fetch one indicator for countries (ISO3) / regions (GHO codes) and years.
 * years empty + latest=true -> most recent year per country ($orderby TimeDim desc).
 * Returns { records, url, indicatorName, units }.
 */
export async function fetchIndicator(code, { countries = [], regions = [], years = [], latest = false } = {}) {
  const meta = await indicatorMeta(code);
  const spatial = [...countries, ...regions];
  const spatialGroup = spatial.length ? `(${spatial.map((s) => `SpatialDim eq '${s}'`).join(' or ')})` : '';
  const timeGroup = years.length ? `(${years.map((y) => `TimeDim eq ${y}`).join(' or ')})` : '';
  const filter = [spatialGroup, timeGroup].filter(Boolean).join(' and ');
  if (!filter) throw new UpstreamError('WHO GHO', `no spatial/temporal filter built for ${code}`);
  const top = Math.min(200, Math.max(4, spatial.length * 4));
  const extra = latest && !years.length ? `&$orderby=${encodeURIComponent('TimeDim desc')}&$top=${top}` : '';
  const { body, url } = await queryWithFallback(code, filter, extra);
  let records = (body.value ?? []).map((r) => normalizeRecord(r, code, meta, url));
  // Disaggregated indicators (sex, age...): keep the both-sexes / total rows when present.
  const total = records.filter((r) => r.dim1 == null || /BTSX|TOTAL|_ALL$/i.test(r.dim1));
  if (total.length) records = total;
  if (latest && !years.length) records = keepLatest(records);
  return { records, url, indicatorName: meta.name, units: meta.units, short: meta.short ?? meta.name };
}

export const fmtNumber = (n) => {
  if (n == null || !Number.isFinite(n)) return String(n);
  if (Number.isInteger(n) || Math.abs(n) >= 1000) return Math.round(n).toLocaleString('en-US');
  return String(Number(n.toPrecision(4))); // 633.6187 -> 633.6, 0.051234 -> 0.05123
};

export const unitSuffix = (units) => (units === 'percent' ? '%' : units === 'count' ? ' reported cases' : units === 'years' ? ' years' : units.startsWith('rate') ? ` (${units})` : '');

export const recordQuote = (r) =>
  `${r.indicatorCode} (${r.indicatorName}): ${r.country} (${r.iso3}), ${r.year} = ${fmtNumber(r.numericValue)}${unitSuffix(r.units)}` +
  (r.low != null && r.high != null ? ` [uncertainty ${fmtNumber(r.low)}–${fmtNumber(r.high)}]` : '') +
  (r.revisedAt ? `, last revised ${String(r.revisedAt).slice(0, 10)}` : '') +
  (r.region ? `, WHO ${r.region} Region` : '');

export { clip };