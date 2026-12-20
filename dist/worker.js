var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/http.js
var UA = "PublicHealthEvidence/1.0 (WHO GHO grounded miner; Telegraph Season II Mission 17)";
var UpstreamError = class extends Error {
  constructor(source, message) {
    super(`${source}: ${message}`);
    this.source = source;
    this.upstream = true;
  }
};
__name(UpstreamError, "UpstreamError");
var InputError = class extends Error {
};
__name(InputError, "InputError");
var sleep = /* @__PURE__ */ __name((ms) => new Promise((r) => setTimeout(r, ms)), "sleep");
async function once(url, { method = "GET", body, headers = {}, timeoutMs = 2e4 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      body,
      headers: { "user-agent": UA, accept: "application/json", ...headers },
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(timer);
  }
}
__name(once, "once");
async function request(source, url, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await once(url, opts);
      if (res.status === 400 && opts.allow400)
        return res;
      if (res.status >= 500 || res.status === 429) {
        lastErr = new UpstreamError(source, `HTTP ${res.status}`);
        await sleep(600);
        continue;
      }
      if (!res.ok)
        throw new UpstreamError(source, `HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (err instanceof UpstreamError && !String(err.message).match(/HTTP 5|HTTP 429/))
        throw err;
      lastErr = err instanceof UpstreamError ? err : new UpstreamError(source, err.name === "AbortError" ? "timed out" : err.message);
    }
  }
  throw lastErr;
}
__name(request, "request");
var store = /* @__PURE__ */ new Map();
var MAX = 2e3;
function cached(key, ttlMs, run) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs)
    return hit.value;
  const value = Promise.resolve().then(run);
  store.set(key, { at: Date.now(), value });
  value.catch(() => store.delete(key));
  while (store.size > MAX)
    store.delete(store.keys().next().value);
  return value;
}
__name(cached, "cached");
var clip = /* @__PURE__ */ __name((s, n) => {
  s = String(s ?? "").replace(/\s+/g, " ").trim();
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}\u2026`;
}, "clip");

// src/sources/gho.js
var GHO_BASE = "https://ghoapi.azureedge.net/api/";
var TTL_MS = Number(process.env.GHO_CACHE_TTL_MS ?? 18e5);
var MIN_GAP_MS = Number(process.env.GHO_MIN_GAP_MS ?? 500);
var INDICATORS = {
  WHS8_110: {
    name: "Measles-containing-vaccine first-dose (MCV1) immunization coverage among 1-year-olds (%) (WUENIC)",
    short: "MCV1 measles vaccination coverage",
    units: "percent",
    kind: "coverage"
  },
  MCV2: {
    name: "Measles-containing-vaccine second-dose (MCV2) immunization coverage by the locally recommended age (%) (WUENIC)",
    short: "MCV2 measles vaccination coverage",
    units: "percent",
    kind: "coverage"
  },
  mslv: {
    name: "Measles immunization coverage among one-year-olds (%)",
    short: "measles immunization coverage (one-year-olds)",
    units: "percent",
    kind: "coverage"
  },
  WHS3_62: {
    name: "Measles - number of reported cases",
    short: "measles reported cases",
    units: "count",
    kind: "cases"
  },
  WHS4_100: {
    name: "Diphtheria tetanus toxoid and pertussis third-dose (DTP3) immunization coverage among 1-year-olds (%) (WUENIC)",
    short: "DTP3 vaccination coverage",
    units: "percent",
    kind: "coverage"
  },
  WHS3_49: {
    name: "Poliomyelitis - number of reported cases",
    short: "polio reported cases",
    units: "count",
    kind: "cases"
  },
  poliov: {
    name: "Polio immunization coverage among one-year-olds (%)",
    short: "polio vaccination coverage",
    units: "percent",
    kind: "coverage"
  },
  MDG_0000000020: {
    name: "Incidence of tuberculosis (per 100 000 population per year)",
    short: "tuberculosis incidence",
    units: "rate per 100 000 population per year",
    kind: "incidence"
  }
};
var COUNTRIES = {
  "nigeria": "NGA",
  "germany": "DEU",
  "united kingdom": "GBR",
  "uk": "GBR",
  "britain": "GBR",
  "great britain": "GBR",
  "england": "GBR",
  "united states": "USA",
  "usa": "USA",
  "us": "USA",
  "united states of america": "USA",
  "america": "USA",
  "india": "IND",
  "brazil": "BRA",
  "france": "FRA",
  "china": "CHN",
  "japan": "JPN",
  "canada": "CAN",
  "mexico": "MEX",
  "south africa": "ZAF",
  "kenya": "KEN",
  "ghana": "GHA",
  "ethiopia": "ETH",
  "egypt": "EGY",
  "indonesia": "IDN",
  "pakistan": "PAK",
  "bangladesh": "BGD",
  "vietnam": "VNM",
  "viet nam": "VNM",
  "philippines": "PHL",
  "turkey": "TUR",
  "t\xFCrkiye": "TUR",
  "italy": "ITA",
  "spain": "ESP",
  "poland": "POL",
  "ukraine": "UKR",
  "russia": "RUS",
  "russian federation": "RUS",
  "australia": "AUS",
  "argentina": "ARG",
  "colombia": "COL",
  "peru": "PER",
  "chile": "CHL",
  "saudi arabia": "SAU",
  "iran": "IRN",
  "iraq": "IRQ",
  "afghanistan": "AFG",
  "nepal": "NPL",
  "thailand": "THA",
  "malaysia": "MYS",
  "south korea": "KOR",
  "korea": "KOR",
  "north korea": "PRK",
  "netherlands": "NLD",
  "belgium": "BEL",
  "sweden": "SWE",
  "norway": "NOR",
  "denmark": "DNK",
  "finland": "FIN",
  "switzerland": "CHE",
  "austria": "AUT",
  "portugal": "PRT",
  "greece": "GRC",
  "romania": "ROU",
  "uganda": "UGA",
  "tanzania": "TZA",
  "democratic republic of the congo": "COD",
  "dr congo": "COD",
  "drc": "COD",
  "congo": "COG",
  "cameroon": "CMR",
  "senegal": "SEN",
  "cote d'ivoire": "CIV",
  "ivory coast": "CIV",
  "morocco": "MAR",
  "algeria": "DZA",
  "sudan": "SDN",
  "angola": "AGO",
  "mozambique": "MOZ",
  "zambia": "ZMB",
  "zimbabwe": "ZWE",
  "rwanda": "RWA",
  "new zealand": "NZL",
  "israel": "ISR",
  "singapore": "SGP",
  "ireland": "IRL",
  "cuba": "CUB",
  "venezuela": "VEN",
  "ecuador": "ECU",
  "bolivia": "BOL",
  "paraguay": "PRY",
  "uruguay": "URY",
  "guatemala": "GTM",
  "honduras": "HND",
  "haiti": "HTI",
  "dominican republic": "DOM",
  "jamaica": "JAM",
  "myanmar": "MMR",
  "cambodia": "KHM",
  "laos": "LAO",
  "sri lanka": "LKA",
  "kazakhstan": "KAZ",
  "uzbekistan": "UZB",
  "hungary": "HUN",
  "czechia": "CZE",
  "czech republic": "CZE",
  "serbia": "SRB",
  "croatia": "HRV",
  "bulgaria": "BGR"
};
var ISO3_TO_COUNTRY = Object.entries(COUNTRIES).reduce((acc, [name, iso3]) => {
  if (!acc[iso3] || name.length > acc[iso3].length)
    acc[iso3] = name;
  return acc;
}, {});
Object.assign(ISO3_TO_COUNTRY, {
  USA: "United States",
  GBR: "United Kingdom",
  RUS: "Russia",
  KOR: "South Korea",
  PRK: "North Korea",
  COD: "Democratic Republic of the Congo",
  COG: "Congo",
  CIV: "Cote d'Ivoire",
  VNM: "Vietnam",
  TUR: "Turkey",
  IRN: "Iran",
  LAO: "Laos",
  VEN: "Venezuela",
  BOL: "Bolivia",
  MMR: "Myanmar",
  TZA: "Tanzania"
});
var displayName = /* @__PURE__ */ __name((name) => name.replace(/\b\w/g, (c) => c.toUpperCase()), "displayName");
var REGIONS = {
  "africa": "AFR",
  "african region": "AFR",
  "americas": "AMR",
  "the americas": "AMR",
  "american region": "AMR",
  "south-east asia": "SEAR",
  "southeast asia": "SEAR",
  "south east asia": "SEAR",
  "europe": "EUR",
  "european region": "EUR",
  "eastern mediterranean": "EMR",
  "east mediterranean": "EMR",
  "western pacific": "WPR",
  "west pacific": "WPR"
};
var REGION_NAMES = { AFR: "Africa", AMR: "Americas", SEAR: "South-East Asia", EUR: "Europe", EMR: "Eastern Mediterranean", WPR: "Western Pacific" };
function deriveUnits(indicatorName) {
  const n = String(indicatorName ?? "");
  if (/\(%\)/.test(n) || /percent/i.test(n))
    return "percent";
  if (/number of reported cases/i.test(n))
    return "count";
  if (/per 100[  ,]?000/i.test(n))
    return "rate per 100 000 population per year";
  if (/incidence/i.test(n) && /number/i.test(n))
    return "count";
  if (/rate/i.test(n))
    return "rate";
  return "value";
}
__name(deriveUnits, "deriveUnits");
var nextSlot = 0;
async function gate() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait > 0)
    await new Promise((r) => setTimeout(r, wait));
}
__name(gate, "gate");
function ghoJson(url) {
  return cached(url, TTL_MS, async () => {
    await gate();
    const res = await request("WHO GHO", url, { allow400: true });
    return res.json();
  });
}
__name(ghoJson, "ghoJson");
var isPropertyError = /* @__PURE__ */ __name((body) => body?.error?.message && /Could not find a property named/i.test(body.error.message), "isPropertyError");
function buildUrl(code, filter, extra) {
  return `${GHO_BASE}${code}?$filter=${encodeURIComponent(filter)}${extra}`;
}
__name(buildUrl, "buildUrl");
async function queryWithFallback(code, filter, extra) {
  const url = buildUrl(code, filter, extra);
  let body = await ghoJson(url);
  if (isPropertyError(body)) {
    const altFilter = filter.replace(/\bSpatialDim\b/g, "SpatialDimValueCode").replace(/\bTimeDim\b/g, "TimeDimValueCode");
    const altExtra = extra.replace(/TimeDim/g, "TimeDimValueCode");
    const altUrl = buildUrl(code, altFilter, altExtra);
    body = await ghoJson(altUrl);
    if (body?.error)
      throw new UpstreamError("WHO GHO", body.error.message);
    return { body, url: altUrl };
  }
  if (body?.error)
    throw new UpstreamError("WHO GHO", body.error.message);
  return { body, url };
}
__name(queryWithFallback, "queryWithFallback");
async function lookupIndicator(code) {
  const url = `${GHO_BASE}Indicator?$filter=${encodeURIComponent(`IndicatorCode eq '${code}'`)}&$top=1`;
  const body = await ghoJson(url);
  return body?.value?.[0] ?? null;
}
__name(lookupIndicator, "lookupIndicator");
async function indicatorMeta(code) {
  if (INDICATORS[code])
    return INDICATORS[code];
  const hit = await cached(`meta:${code}`, TTL_MS, () => lookupIndicator(code));
  const name = hit?.IndicatorName ?? code;
  return { name, short: name, units: deriveUnits(name), kind: "other" };
}
__name(indicatorMeta, "indicatorMeta");
function normalizeRecord(raw, code, meta, sourceUrl) {
  const spatial = raw.SpatialDim ?? raw.SpatialDimValueCode ?? null;
  const isRegion = (raw.SpatialDimType ?? "") === "REGION";
  const yearRaw = raw.TimeDim ?? raw.TimeDimValueCode ?? raw.TimeDimensionValue ?? null;
  const year = yearRaw == null ? null : Number(yearRaw);
  let numericValue = typeof raw.NumericValue === "number" ? raw.NumericValue : null;
  if (numericValue == null && raw.Value != null) {
    const n = Number(String(raw.Value).replace(/[^0-9.eE+-]/g, ""));
    numericValue = Number.isFinite(n) ? n : null;
  }
  return {
    indicatorCode: code,
    indicatorName: meta.name,
    country: isRegion ? REGION_NAMES[spatial] ?? spatial : ISO3_TO_COUNTRY[spatial] ? displayName(ISO3_TO_COUNTRY[spatial]) : spatial,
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
    dim1: raw.Dim1 ?? null
  };
}
__name(normalizeRecord, "normalizeRecord");
function keepLatest(records) {
  const best = /* @__PURE__ */ new Map();
  for (const r of records) {
    const key = `${r.iso3}|${r.dim1 ?? ""}`;
    const cur = best.get(key);
    if (!cur || (r.year ?? -Infinity) > (cur.year ?? -Infinity))
      best.set(key, r);
  }
  return [...best.values()];
}
__name(keepLatest, "keepLatest");
async function fetchIndicator(code, { countries = [], regions = [], years = [], latest = false } = {}) {
  const meta = await indicatorMeta(code);
  const spatial = [...countries, ...regions];
  const spatialGroup = spatial.length ? `(${spatial.map((s) => `SpatialDim eq '${s}'`).join(" or ")})` : "";
  const timeGroup = years.length ? `(${years.map((y) => `TimeDim eq ${y}`).join(" or ")})` : "";
  const filter = [spatialGroup, timeGroup].filter(Boolean).join(" and ");
  if (!filter)
    throw new UpstreamError("WHO GHO", `no spatial/temporal filter built for ${code}`);
  const top = Math.min(200, Math.max(4, spatial.length * 4));
  const extra = latest && !years.length ? `&$orderby=${encodeURIComponent("TimeDim desc")}&$top=${top}` : "";
  const { body, url } = await queryWithFallback(code, filter, extra);
  let records = (body.value ?? []).map((r) => normalizeRecord(r, code, meta, url));
  if (latest && !years.length)
    records = keepLatest(records);
  return { records, url, indicatorName: meta.name, units: meta.units, short: meta.short ?? meta.name };
}
__name(fetchIndicator, "fetchIndicator");
var fmtNumber = /* @__PURE__ */ __name((n) => {
  if (n == null || !Number.isFinite(n))
    return String(n);
  return Number.isInteger(n) ? n.toLocaleString("en-US") : String(Number(n.toFixed(4)));
}, "fmtNumber");
var unitSuffix = /* @__PURE__ */ __name((units) => units === "percent" ? "%" : units === "count" ? " reported cases" : units.startsWith("rate") ? ` (${units})` : "", "unitSuffix");
var recordQuote = /* @__PURE__ */ __name((r) => `${r.indicatorCode} (${r.indicatorName}): ${r.country} (${r.iso3}), ${r.year} = ${fmtNumber(r.numericValue)}${unitSuffix(r.units)}` + (r.low != null && r.high != null ? ` [uncertainty ${fmtNumber(r.low)}\u2013${fmtNumber(r.high)}]` : "") + (r.revisedAt ? `, last revised ${String(r.revisedAt).slice(0, 10)}` : "") + (r.region ? `, WHO ${r.region} Region` : ""), "recordQuote");

// src/parse.js
var escapeRe = /* @__PURE__ */ __name((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "escapeRe");
var TOPIC_RULES = [
  {
    re: /measles/i,
    sub: [
      { re: /(second[- ]dose|mcv\s?2)/i, codes: ["MCV2"], topic: "measles MCV2 vaccination coverage" },
      { re: /(cases|incidence|infections|outbreak|reported)/i, codes: ["WHS3_62"], topic: "measles reported cases" },
      { re: /(vaccin|immuniz|coverage|mcv\s?1|first[- ]dose)/i, codes: ["WHS8_110"], topic: "measles MCV1 vaccination coverage" },
      { re: /[\s\S]*/, codes: ["WHS8_110", "WHS3_62"], topic: "measles (coverage and reported cases)" }
    ]
  },
  { re: /(dtp\s?3|diphtheria|tetanus|pertussis)/i, codes: ["WHS4_100"], topic: "DTP3 vaccination coverage" },
  {
    re: /polio/i,
    sub: [
      { re: /(vaccin|immuniz|coverage)/i, codes: ["poliov"], topic: "polio vaccination coverage" },
      { re: /[\s\S]*/, codes: ["WHS3_49"], topic: "polio reported cases" }
    ]
  },
  { re: /(tuberculosis|\btb\b)/i, codes: ["MDG_0000000020"], topic: "tuberculosis incidence" },
  // Bare "vaccination/immunization coverage" with no disease: DTP3, the standard tracer.
  { re: /(vaccin|immuniz)\w*\s+(coverage|rate)/i, codes: ["WHS4_100"], topic: "immunization coverage (DTP3 tracer)" }
];
function resolveTopic(text) {
  for (const rule of TOPIC_RULES) {
    if (!rule.re.test(text))
      continue;
    if (rule.sub) {
      for (const s of rule.sub)
        if (s.re.test(text))
          return { topic: s.topic, indicatorCodes: [...s.codes] };
    }
    return { topic: rule.topic, indicatorCodes: [...rule.codes] };
  }
  return { topic: null, indicatorCodes: [] };
}
__name(resolveTopic, "resolveTopic");
var COUNTRY_KEYS = Object.keys(COUNTRIES).sort((a, b) => b.length - a.length);
var REGION_KEYS = Object.keys(REGIONS).sort((a, b) => b.length - a.length);
var ISO3_SET = new Set(Object.values(COUNTRIES));
function resolveCountries(text) {
  const found = [];
  const lower = text.toLowerCase();
  for (const name of COUNTRY_KEYS) {
    const re = new RegExp(`(^|[^a-z])${escapeRe(name)}([^a-z]|$)`, "i");
    if (re.test(lower)) {
      const iso3 = COUNTRIES[name];
      if (!found.includes(iso3))
        found.push(iso3);
    }
  }
  for (const m of text.matchAll(/\b([A-Z]{3})\b/g)) {
    if (ISO3_SET.has(m[1]) && !found.includes(m[1]))
      found.push(m[1]);
  }
  return found;
}
__name(resolveCountries, "resolveCountries");
function resolveRegions(text) {
  const found = [];
  const lower = text.toLowerCase();
  for (const name of REGION_KEYS) {
    const re = new RegExp(`(^|[^a-z])${escapeRe(name)}([^a-z]|$)`, "i");
    if (re.test(lower) && !found.includes(REGIONS[name]))
      found.push(REGIONS[name]);
  }
  return found;
}
__name(resolveRegions, "resolveRegions");
var YEAR = "(?:19|20)\\d{2}";
function resolveYears(text) {
  const years = /* @__PURE__ */ new Set();
  let latest = false;
  if (/\b(latest|most recent|current|newest)\b/i.test(text))
    latest = true;
  const rangeRes = [
    new RegExp(`(${YEAR})\\s*(?:-|\u2013|\u2014|to|through|until)\\s*(${YEAR})`, "gi"),
    new RegExp(`between\\s+(${YEAR})\\s+and\\s+(${YEAR})`, "gi"),
    new RegExp(`from\\s+(${YEAR})\\s+to\\s+(${YEAR})`, "gi")
  ];
  for (const re of rangeRes) {
    for (const m of text.matchAll(re)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (b >= a && b - a <= 30)
        for (let y = a; y <= b; y++)
          years.add(y);
    }
  }
  for (const m of text.matchAll(new RegExp(`\\b(${YEAR})\\b`, "g")))
    years.add(Number(m[1]));
  return { years: [...years].sort((a, b) => a - b).slice(0, 12), latest };
}
__name(resolveYears, "resolveYears");
function resolveClaimedValue(text) {
  let comparator = "eq";
  if (/\b(over|above|more than|exceed\w*|at least|greater than|higher than)\b/i.test(text))
    comparator = "gt";
  else if (/\b(under|below|less than|fewer than|at most|lower than)\b/i.test(text))
    comparator = "lt";
  else if (/\b(about|around|approximately|roughly|nearly|almost)\b/i.test(text))
    comparator = "approx";
  const clean = /* @__PURE__ */ __name((s) => Number(String(s).replace(/[ ,](?=\d{3}\b)/g, "").replace(/,/g, "")), "clean");
  let m = text.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|per cent)/i);
  if (m)
    return { value: clean(m[1]), comparator, unitHint: "percent" };
  m = text.match(/(\d{1,3}(?:[ ,]\d{3})+|\d+(?:\.\d+)?)\s+(?:[a-z]+\s+){0,3}(?:cases|infections|deaths)/i);
  if (m)
    return { value: clean(m[1]), comparator, unitHint: "count" };
  for (const mm of text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)(?![\d.])/g)) {
    const n = Number(mm[1]);
    if (Number.isInteger(n) && n >= 1900 && n <= 2099 && !/%|percent|cases/i.test(text.slice(mm.index, mm.index + mm[0].length + 12)))
      continue;
    return { value: n, comparator, unitHint: null };
  }
  return null;
}
__name(resolveClaimedValue, "resolveClaimedValue");
function parseQuery(text) {
  const raw = String(text ?? "");
  const { topic, indicatorCodes } = resolveTopic(raw);
  const countries = resolveCountries(raw);
  const regions = resolveRegions(raw);
  const { years, latest } = resolveYears(raw);
  const measure = /coverage|vaccin|immuniz/i.test(raw) ? "coverage" : /cases|incidence|outbreak/i.test(raw) ? "cases" : null;
  const claimed = resolveClaimedValue(raw);
  return { topic, indicatorCodes, countries, regions, years, latest: latest && !years.length, measure, claimed, raw };
}
__name(parseQuery, "parseQuery");
var countryLabel = /* @__PURE__ */ __name((iso3) => {
  const name = ISO3_TO_COUNTRY[iso3];
  return name ? name.replace(/\b\w/g, (c) => c.toUpperCase()) : iso3;
}, "countryLabel");

// src/intents/common.js
async function fetchParsed(p, { maxCodes = 3 } = {}) {
  const codes = p.indicatorCodes.slice(0, maxCodes);
  const records = [];
  const sources = [];
  const failures = [];
  for (const code of codes) {
    try {
      const res = await fetchIndicator(code, {
        countries: p.countries,
        regions: p.regions,
        years: p.years,
        latest: !p.years.length
      });
      records.push(...res.records);
      if (!sources.includes(res.url))
        sources.push(res.url);
    } catch (err) {
      if (!(err instanceof UpstreamError))
        throw err;
      failures.push(err);
    }
  }
  if (codes.length && failures.length === codes.length)
    throw failures[failures.length - 1];
  return { records, sources, codes, failures };
}
__name(fetchParsed, "fetchParsed");

// src/intents/research.js
var shortName = /* @__PURE__ */ __name((r) => INDICATORS[r.indicatorCode]?.short ?? r.indicatorName, "shortName");
function recordSentence(r) {
  const bounds = r.low != null && r.high != null ? ` (uncertainty bounds ${fmtNumber(r.low)}\u2013${fmtNumber(r.high)})` : "";
  const rev = r.revisedAt ? ` (last revised ${String(r.revisedAt).slice(0, 10)})` : "";
  const region = r.region ? `, WHO ${r.region} Region` : "";
  return `${r.country} (${r.iso3}${region}): ${shortName(r)} in ${r.year} was ${fmtNumber(r.numericValue)}${unitSuffix(r.units)}${bounds}${rev}.`;
}
__name(recordSentence, "recordSentence");
function caveats(records) {
  const parts = [];
  const hasCoverage = records.some((r) => r.units === "percent");
  const hasCount = records.some((r) => r.units === "count");
  if (hasCoverage) {
    parts.push("Coverage percentages are WHO/WUENIC estimates, not administrative counts; the denominator is the target population (surviving infants / children of the recommended age), so figures are comparable only for the same indicator, age group and year.");
  }
  if (hasCount) {
    parts.push("Reported-case counts are crude counts, not incidence rates: without a population denominator they cannot be compared across countries of different sizes, and reporting completeness varies.");
  }
  parts.push("GHO values are revised over time; the revision dates above are the as-of dates of the quoted records. Compare like geographies, periods and definitions.");
  return `Comparability: ${parts.join(" ")}`;
}
__name(caveats, "caveats");
async function research(input) {
  const question = String(input?.question ?? "").trim();
  if (!question)
    throw new InputError("question is required");
  if (question.length > 1e3)
    throw new InputError("question may be at most 1000 characters");
  const p = parseQuery(question);
  if (!p.indicatorCodes.length) {
    throw new InputError('no public-health indicator recognised; name a disease and measure, e.g. "measles vaccination coverage in Nigeria in 2022"');
  }
  if (!p.countries.length && !p.regions.length) {
    throw new InputError("no country or WHO region recognised; name a country (e.g. Nigeria) or a WHO region (e.g. Africa)");
  }
  const { records, sources } = await fetchParsed(p);
  const spatialNames = [...p.countries.map(countryLabel), ...p.regions.map((c) => REGION_NAMES[c] ?? c)];
  const yearsText = p.years.length ? p.years.join(", ") : "the most recent available year";
  const names = p.indicatorCodes.map((c) => INDICATORS[c]?.short ?? c).join(" / ");
  let answer;
  let brief;
  if (records.length) {
    const sorted = [...records].sort((a, b) => String(a.country).localeCompare(String(b.country)) || (a.year ?? 0) - (b.year ?? 0));
    answer = `${sorted.map(recordSentence).join(" ")} ${caveats(sorted)}`;
    const r = sorted[0];
    brief = clip(`${r.iso3} ${r.year} ${shortName(r)}: ${fmtNumber(r.numericValue)}${r.units === "percent" ? "%" : ""} (WHO GHO)`, 80);
  } else {
    answer = `No GHO record found for ${names} in ${spatialNames.join(", ")} for ${yearsText}. The WHO Global Health Observatory was queried live but holds no matching record; this is not evidence that the value is zero or that the event did not occur, and no number is invented.`;
    brief = clip(`No GHO record: ${names} \u2014 ${spatialNames.join(", ")} ${yearsText}`, 80);
  }
  return {
    answer,
    source_count: sources.length,
    sources,
    brief,
    records,
    query: { indicatorCodes: p.indicatorCodes, countries: p.countries, regions: p.regions, years: p.years, latest: !p.years.length }
  };
}
__name(research, "research");

// src/intents/factcheck.js
var ROUND_TOL = 0.5;
function framingMismatch(claimText, claimed, r) {
  const rateFraming = /per 100|per capita|incidence rate|rate of|per million/i.test(claimText);
  if (rateFraming && r.units === "count")
    return "the claim frames the number as a population rate, but the register holds a crude count of reported cases with no population denominator";
  if (claimed.unitHint === "percent" && r.units === "count")
    return "the claim gives a percentage, but the register holds a count, not a percentage";
  if (claimed.unitHint === "count" && r.units === "percent")
    return "the claim gives a case count, but the register holds a coverage percentage";
  if (/mcv\s?1|first[- ]dose/i.test(claimText) && r.indicatorCode === "MCV2")
    return "the claim is about MCV1 (first dose), but the matching value belongs to MCV2 (second dose)";
  if (/mcv\s?2|second[- ]dose/i.test(claimText) && r.indicatorCode === "WHS8_110")
    return "the claim is about MCV2 (second dose), but the matching value belongs to MCV1 (first dose)";
  return null;
}
__name(framingMismatch, "framingMismatch");
function evalOne(claimed, r, claimText) {
  const actual = r.numericValue;
  if (actual == null)
    return { tier: "Unverified", note: "the register record has no numeric value" };
  const c = claimed.value;
  let tier;
  if (claimed.comparator === "gt" || claimed.comparator === "lt") {
    const satisfied = claimed.comparator === "gt" ? actual >= c - ROUND_TOL : actual <= c + ROUND_TOL;
    if (satisfied)
      tier = "True";
    else {
      const rel = Math.abs(actual - c) / Math.max(Math.abs(c), 1e-9);
      tier = rel <= 0.05 ? "Mostly True" : "False";
    }
  } else {
    const diff = Math.abs(c - actual);
    const rel = diff / Math.max(Math.abs(actual), 1e-9);
    if (diff <= ROUND_TOL)
      tier = "True";
    else if (rel <= 0.05)
      tier = "Mostly True";
    else if (rel <= 0.3)
      tier = "Mostly False";
    else
      tier = "False";
  }
  const mismatch = framingMismatch(claimText, claimed, r);
  if (mismatch && (tier === "True" || tier === "Mostly True"))
    tier = "Misleading";
  return { tier, mismatch, diff: Math.abs(c - actual), actual };
}
__name(evalOne, "evalOne");
function combine(tiers) {
  if (tiers.every((t) => t === "True"))
    return "True";
  if (tiers.every((t) => t === "True" || t === "Mostly True"))
    return "Mostly True";
  if (tiers.some((t) => t === "Misleading") && !tiers.some((t) => t === "False" || t === "Mostly False"))
    return "Misleading";
  if (tiers.every((t) => t === "False"))
    return "False";
  if (tiers.every((t) => t === "False" || t === "Mostly False"))
    return "Mostly False";
  if (tiers.every((t) => t === "Unverified"))
    return "Unverified";
  return "Mixed";
}
__name(combine, "combine");
function caveatFor(records) {
  const parts = [];
  if (records.some((r) => r.units === "percent"))
    parts.push("coverage % is a WUENIC/WHO estimate whose denominator is the target population of surviving infants, not a headcount");
  if (records.some((r) => r.units === "count"))
    parts.push("reported-case counts are not incidence rates without a population denominator");
  parts.push("GHO values are subject to revision");
  return `Comparability note: ${parts.join("; ")}.`;
}
__name(caveatFor, "caveatFor");
async function factCheck(input) {
  const claim = String(input?.claim ?? "").trim();
  if (!claim)
    throw new InputError("claim is required");
  if (claim.length > 600)
    throw new InputError("claim may be at most 600 characters");
  const p = parseQuery(claim);
  if (!p.indicatorCodes.length || !p.countries.length && !p.regions.length) {
    return {
      claim,
      verdict: "Unverified",
      reasoning: 'The claim does not name a public-health indicator and country/WHO region that the WHO Global Health Observatory holds, so it cannot be checked against this register. Unverified means "not checkable here", not False.',
      sources: []
    };
  }
  const { records, sources } = await fetchParsed(p);
  const spatialNames = [...p.countries.map(countryLabel), ...p.regions.map((c) => REGION_NAMES[c] ?? c)];
  const names = p.indicatorCodes.map((c) => INDICATORS[c]?.short ?? c).join(" / ");
  const yearsText = p.years.length ? p.years.join(", ") : "the most recent available year";
  if (!records.length) {
    return {
      claim,
      verdict: "Unverified",
      reasoning: `WHO GHO was queried live for ${names} in ${spatialNames.join(", ")} for ${yearsText} and holds no matching record. Absence of a register record is not evidence the claim is false; the verdict is Unverified, not False. Queried: ${sources.join(" ; ")}`,
      sources
    };
  }
  const quoted = records.map(recordQuote).join(" | ");
  if (!p.claimed) {
    return {
      claim,
      verdict: "Unverified",
      reasoning: `The register records: ${quoted}. The claim states no numeric value or register status that this record can confirm or refute, so it is Unverified rather than True or False. ${caveatFor(records)}`,
      sources
    };
  }
  let pool = records;
  if (p.years.length) {
    const inYears = records.filter((r) => p.years.includes(r.year));
    if (!inYears.length) {
      const held = [...new Set(records.map((r) => r.year))].sort((a, b) => a - b);
      return {
        claim,
        verdict: "Unverified",
        reasoning: `WHO GHO holds no record for ${names} in ${spatialNames.join(", ")} for the claimed year(s) ${p.years.join(", ")} (it holds ${held.join(", ")}). A claim about a year the register does not cover is Unverified, never False. Register records for other years: ${quoted}.`,
        sources
      };
    }
    pool = inYears;
  }
  const evals = pool.map((r) => ({ r, ...evalOne(p.claimed, r, claim) }));
  const verdict = combine(evals.map((e) => e.tier));
  const lines = evals.map(({ r, tier, mismatch, diff, actual }) => {
    const base = `${r.country} ${r.year}: register ${fmtNumber(actual)}${unitSuffix(r.units)}, claim ${fmtNumber(p.claimed.value)} -> ${tier}`;
    if (mismatch)
      return `${base}. Framing problem: ${mismatch}.`;
    if (tier === "Mostly True")
      return `${base} (directionally right but imprecise; difference ${fmtNumber(diff)}).`;
    if (tier === "False" || tier === "Mostly False")
      return `${base} (the register contradicts the claimed value; difference ${fmtNumber(diff)}).`;
    return base;
  });
  const reasoning = `WHO GHO register record: ${quoted}. ${lines.join(" ")} ${caveatFor(pool)}`;
  return { claim, verdict, reasoning, sources };
}
__name(factCheck, "factCheck");

// src/worker.js
import minerYaml from "./a48a1137c0788439e869697b6c62548f83cebccb-miner.yaml";
var ROUTES = { "/research": research, "/factcheck": factCheck };
var MAX_BODY = 16 * 1024;
var json = /* @__PURE__ */ __name((status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
}), "json");
async function readInput(request2, url) {
  const input = Object.fromEntries(url.searchParams);
  if (request2.method !== "POST")
    return input;
  const raw = await request2.text();
  if (raw.length > MAX_BODY)
    throw new InputError("request body is larger than 16 KB");
  if (!raw.trim())
    return input;
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new InputError("request body is not JSON");
  }
  const flat = body?.params ?? body?.input ?? body;
  return { ...input, ...typeof flat === "object" && flat ? flat : {} };
}
__name(readInput, "readInput");
var worker_default = {
  async fetch(request2) {
    const url = new URL(request2.url);
    try {
      if (url.pathname === "/ping") {
        return new Response("ok", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
      }
      if (url.pathname === "/health") {
        return json(200, { status: "ok", ok: true, name: "Public Health Evidence", source: "WHO Global Health Observatory (GHO) OData API" });
      }
      if (url.pathname === "/") {
        return json(200, {
          name: "Public Health Evidence (WHO GHO coverage & incidence, denominator/revision-aware)",
          intents: { "/research": "RESEARCH_QUERY_GENERAL", "/factcheck": "FACT_CHECK_GENERAL" },
          source: "WHO Global Health Observatory \u2014 https://ghoapi.azureedge.net/api/",
          health: "/health",
          descriptor: "/miner.yaml"
        });
      }
      if (url.pathname === "/miner.yaml") {
        return new Response(minerYaml, { headers: { "content-type": "application/yaml; charset=utf-8", "cache-control": "no-store" } });
      }
      const handler = ROUTES[url.pathname];
      if (!handler)
        return json(404, { error: "NO_ROUTE", message: `no endpoint ${url.pathname}` });
      if (!["GET", "POST"].includes(request2.method))
        return json(405, { error: "METHOD", message: "use GET or POST" });
      const out = await handler(await readInput(request2, url));
      return json(200, out);
    } catch (err) {
      const message = err?.message ?? String(err);
      if (err instanceof InputError)
        return json(400, { error: "INVALID_INPUT", message });
      if (err instanceof UpstreamError || err?.upstream) {
        return json(502, { error: "UPSTREAM_UNAVAILABLE", message: `${message}. This is not a finding about the question.` });
      }
      return json(500, { error: "INTERNAL", message });
    }
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
