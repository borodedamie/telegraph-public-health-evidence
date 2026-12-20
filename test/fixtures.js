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