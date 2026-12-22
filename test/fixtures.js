// Fixtures anchored to live-verified WHO GHO records (no network in unit tests).
// NGA 2022 MCV1 (WHS8_110) = 51%, revised 2025-07-14.
// NGA 2022 measles reported cases (WHS3_62) = 23983, revised 2025-07-14.

export const NGA_MCV1_2022 = {
  Id: 2260061, IndicatorCode: 'WHS8_110', SpatialDimType: 'COUNTRY', SpatialDim: 'NGA',
  ParentLocationCode: 'AFR', TimeDimType: 'YEAR', ParentLocation: 'Africa',
  Dim1Type: null, Dim1: null, TimeDim: 2022, Dim2Type: null, Dim2: null, Dim3Type: null, Dim3: null,
  Value: '51', NumericValue: 51.0, Low: null, High: null, Comments: null,
  Date: '2025-07-14T16:23:12.92+02:00', TimeDimensionValue: '2022',
  TimeDimensionBegin: '2022-01-01T00:00:00+01:00', TimeDimensionEnd: '2022-12-31T00:00:00+01:00',
};

export const NGA_CASES_2022 = {
  Id: 5558945, IndicatorCode: 'WHS3_62', SpatialDimType: 'COUNTRY', SpatialDim: 'NGA',
  ParentLocationCode: 'AFR', TimeDimType: 'YEAR', ParentLocation: 'Africa',
  Dim1Type: null, Dim1: null, TimeDim: 2022, Dim2Type: null, Dim2: null, Dim3Type: null, Dim3: null,
  Value: '23 983', NumericValue: 23983.0, Low: null, High: null, Comments: null,
  Date: '2025-07-14T16:36:19.017+02:00', TimeDimensionValue: '2022',
  TimeDimensionBegin: '2022-01-01T00:00:00+01:00', TimeDimensionEnd: '2022-12-31T00:00:00+01:00',
};

// Alternate dimension schema (SpatialDimValueCode / TimeDimValueCode).
export const ALT_MCV1_2022 = {
  Id: 1, IndicatorCode: 'WHS8_110', SpatialDimType: 'COUNTRY', SpatialDimValueCode: 'NGA',
  ParentLocationCode: 'AFR', ParentLocation: 'Africa', TimeDimValueCode: '2022',
  Value: '51', NumericValue: 51.0, Low: null, High: null, Comments: null,
  Date: '2025-07-14T16:23:12.92+02:00',
};

export function installFetch(handler) {
  globalThis.fetch = async (url) => {
    const r = handler(String(url)) ?? { body: { value: [] } };
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  };
}

// Default router: serves the anchor records; `extra(url)` can override per-URL.
export function ghoRouter(extra) {
  return (url) => {
    if (extra) { const r = extra(url); if (r) return r; }
    if (url.includes('/Indicator?')) return { body: { value: [] } };
    if (url.includes('/WHS8_110')) return { body: { value: [NGA_MCV1_2022] } };
    if (url.includes('/WHS3_62')) return { body: { value: [NGA_CASES_2022] } };
    return { body: { value: [] } };
  };
}

// ---- English Wikipedia fixtures (no network) for the general-claim judge ----
export const MYTH_SCIENCE = 'List of common misconceptions about science, technology, and mathematics';
export const MYTH_HISTORY = 'List of common misconceptions about history';
export const MYTH_ARTS = 'List of common misconceptions about arts and culture';
export const MYTH_MIDDLE = 'List of common misconceptions about the Middle Ages';
// An entry that corrects by negation; unrelated to geography claims, so misconceptions() is
// readable (non-empty) without matching them.
export const SUGAR_MYTH = 'Sugar does not cause hyperactivity in children. Double-blind trials show no difference.';
export const GREAT_WALL_MYTH = 'The Great Wall of China is not visible from the Moon with the naked eye. None of the Apollo astronauts reported seeing any specific human-made object from the Moon, and even Earth-orbiting astronauts can barely see it.';

/**
 * Mock Wikipedia Action API. `searches` maps a srsearch query to result titles; `articles` and
 * `myths` map a titles param to plain extract text (absent => missing page). `fail` makes every
 * Wikipedia call an upstream error (HTTP 400), so the judge answers Unverified. Non-Wikipedia URLs
 * return null so a GHO router can be composed after it.
 */
export function wikiRouter({ searches = {}, articles = {}, myths = {}, fail = false } = {}) {
  return (url) => {
    if (!url.includes('en.wikipedia.org')) return null;
    if (fail) return { status: 400, body: {} };
    const u = new URL(url);
    if (u.searchParams.get('list') === 'search') {
      const q = u.searchParams.get('srsearch');
      return { body: { query: { search: (searches[q] ?? []).map((t) => ({ title: t })) } } };
    }
    const title = u.searchParams.get('titles');
    const extract = articles[title] ?? myths[title];
    if (extract == null) return { body: { query: { pages: [{ missing: true }] } } };
    return { body: { query: { pages: [{ title, extract }] } } };
  };
}