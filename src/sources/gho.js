// WHO Global Health Observatory (GHO) OData client — keyless, live at request time.
// Base: https://ghoapi.azureedge.net/api/
//
// Two dimension schemas exist in GHO: most indicators use SpatialDim/TimeDim,
// some use SpatialDimValueCode/TimeDimValueCode. We try the first and, on an
// OData "Could not find a property named ..." error, retry with the alternate.
// An unreadable API is an UpstreamError (HTTP 502 upstream), never "no data".

import { UpstreamError, request, cached, clip } from '../http.js';

export const GHO_BASE = 'https://ghoapi.azureedge.net/api/';
const TTL_MS = Number(process.env.GHO_CACHE_TTL_MS ?? 1800_000); // ~1800 s
const MIN_GAP_MS = Number(process.env.GHO_MIN_GAP_MS ?? 500); // ~2 req/s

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
  mslv: {
    name: 'Measles immunization coverage among one-year-olds (%)',
    short: 'measles immunization coverage (one-year-olds)',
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
  poliov: {
    name: 'Polio immunization coverage among one-year-olds (%)',
    short: 'polio vaccination coverage',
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

// Country name -> ISO3 (GHO SpatialDim for COUNTRY records).
export const COUNTRIES = {
  'nigeria': 'NGA', 'germany': 'DEU', 'united kingdom': 'GBR', 'uk': 'GBR', 'britain': 'GBR', 'great britain': 'GBR', 'england': 'GBR',
  'united states': 'USA', 'usa': 'USA', 'us': 'USA', 'united states of america': 'USA', 'america': 'USA',
  'india': 'IND', 'brazil': 'BRA', 'france': 'FRA', 'china': 'CHN', 'japan': 'JPN', 'canada': 'CAN', 'mexico': 'MEX',
  'south africa': 'ZAF', 'kenya': 'KEN', 'ghana': 'GHA', 'ethiopia': 'ETH', 'egypt': 'EGY', 'indonesia': 'IDN',
  'pakistan': 'PAK', 'bangladesh': 'BGD', 'vietnam': 'VNM', 'viet nam': 'VNM', 'philippines': 'PHL', 'turkey': 'TUR', 'türkiye': 'TUR',
  'italy': 'ITA', 'spain': 'ESP', 'poland': 'POL', 'ukraine': 'UKR', 'russia': 'RUS', 'russian federation': 'RUS',
  'australia': 'AUS', 'argentina': 'ARG', 'colombia': 'COL', 'peru': 'PER', 'chile': 'CHL', 'saudi arabia': 'SAU',
  'iran': 'IRN', 'iraq': 'IRQ', 'afghanistan': 'AFG', 'nepal': 'NPL', 'thailand': 'THA', 'malaysia': 'MYS',
  'south korea': 'KOR', 'korea': 'KOR', 'north korea': 'PRK', 'netherlands': 'NLD', 'belgium': 'BEL', 'sweden': 'SWE',
  'norway': 'NOR', 'denmark': 'DNK', 'finland': 'FIN', 'switzerland': 'CHE', 'austria': 'AUT', 'portugal': 'PRT',
  'greece': 'GRC', 'romania': 'ROU', 'uganda': 'UGA', 'tanzania': 'TZA', 'democratic republic of the congo': 'COD',
  'dr congo': 'COD', 'drc': 'COD', 'congo': 'COG', 'cameroon': 'CMR', 'senegal': 'SEN', "cote d'ivoire": 'CIV',
  'ivory coast': 'CIV', 'morocco': 'MAR', 'algeria': 'DZA', 'sudan': 'SDN', 'angola': 'AGO', 'mozambique': 'MOZ',
  'zambia': 'ZMB', 'zimbabwe': 'ZWE', 'rwanda': 'RWA', 'new zealand': 'NZL', 'israel': 'ISR', 'singapore': 'SGP',
  'ireland': 'IRL', 'cuba': 'CUB', 'venezuela': 'VEN', 'ecuador': 'ECU', 'bolivia': 'BOL', 'paraguay': 'PRY',
  'uruguay': 'URY', 'guatemala': 'GTM', 'honduras': 'HND', 'haiti': 'HTI', 'dominican republic': 'DOM', 'jamaica': 'JAM',
  'myanmar': 'MMR', 'cambodia': 'KHM', 'laos': 'LAO', 'sri lanka': 'LKA', 'kazakhstan': 'KAZ', 'uzbekistan': 'UZB',
  'hungary': 'HUN', 'czechia': 'CZE', 'czech republic': 'CZE', 'serbia': 'SRB', 'croatia': 'HRV', 'bulgaria': 'BGR',
};

export const ISO3_TO_COUNTRY = Object.entries(COUNTRIES).reduce((acc, [name, iso3]) => {
  if (!acc[iso3] || name.length > acc[iso3].length) acc[iso3] = name;
  return acc;
}, {});
// Prefer canonical display names for a few codes.
Object.assign(ISO3_TO_COUNTRY, {
  USA: 'United States', GBR: 'United Kingdom', RUS: 'Russia', KOR: 'South Korea', PRK: 'North Korea',
  COD: 'Democratic Republic of the Congo', COG: 'Congo', CIV: "Cote d'Ivoire", VNM: 'Vietnam', TUR: 'Turkey',
  IRN: 'Iran', LAO: 'Laos', VEN: 'Venezuela', BOL: 'Bolivia', MMR: 'Myanmar', TZA: 'Tanzania',
});
export const displayName = (name) => name.replace(/\b\w/g, (c) => c.toUpperCase());

// WHO region name -> GHO region code (SpatialDim for REGION records).
export const REGIONS = {
  'africa': 'AFR', 'african region': 'AFR',
  'americas': 'AMR', 'the americas': 'AMR', 'american region': 'AMR',
  'south-east asia': 'SEAR', 'southeast asia': 'SEAR', 'south east asia': 'SEAR',
  'europe': 'EUR', 'european region': 'EUR',
  'eastern mediterranean': 'EMR', 'east mediterranean': 'EMR',
  'western pacific': 'WPR', 'west pacific': 'WPR',
};
export const REGION_NAMES = { AFR: 'Africa', AMR: 'Americas', SEAR: 'South-East Asia', EUR: 'Europe', EMR: 'Eastern Mediterranean', WPR: 'Western Pacific' };

export function deriveUnits(indicatorName) {
  const n = String(indicatorName ?? '');
  if (/\(%\)/.test(n) || /percent/i.test(n)) return 'percent';
  if (/number of reported cases/i.test(n)) return 'count';
  if (/per 100[  ,]?000/i.test(n)) return 'rate per 100 000 population per year';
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
    return res.json();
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

/** Live Indicator catalogue lookup by free text (e.g. 'measles'). */
export async function fetchCatalogue(term, top = 25) {
  const url = `${GHO_BASE}Indicator?$filter=${encodeURIComponent(`contains(IndicatorName,'${String(term).replace(/'/g, "''")}')`)}&$top=${top}`;
  const body = await ghoJson(url);
  if (body?.error) throw new UpstreamError('WHO GHO', body.error.message);
  return body.value ?? [];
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
  const isRegion = (raw.SpatialDimType ?? '') === 'REGION';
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
    country: isRegion ? (REGION_NAMES[spatial] ?? spatial) : (ISO3_TO_COUNTRY[spatial] ? displayName(ISO3_TO_COUNTRY[spatial]) : spatial),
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
    if (!cur || (r.year ?? -Infinity) > (cur.year ?? -Infinity)) best.set(key, r);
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
  if (latest && !years.length) records = keepLatest(records);
  return { records, url, indicatorName: meta.name, units: meta.units, short: meta.short ?? meta.name };
}

export const fmtNumber = (n) => {
  if (n == null || !Number.isFinite(n)) return String(n);
  return Number.isInteger(n) ? n.toLocaleString('en-US') : String(Number(n.toFixed(4)));
};

export const unitSuffix = (units) => (units === 'percent' ? '%' : units === 'count' ? ' reported cases' : units.startsWith('rate') ? ` (${units})` : '');

export const recordQuote = (r) =>
  `${r.indicatorCode} (${r.indicatorName}): ${r.country} (${r.iso3}), ${r.year} = ${fmtNumber(r.numericValue)}${unitSuffix(r.units)}` +
  (r.low != null && r.high != null ? ` [uncertainty ${fmtNumber(r.low)}–${fmtNumber(r.high)}]` : '') +
  (r.revisedAt ? `, last revised ${String(r.revisedAt).slice(0, 10)}` : '') +
  (r.region ? `, WHO ${r.region} Region` : '');

export { clip };