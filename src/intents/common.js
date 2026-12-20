// Shared query execution for both intents: resolve the indicator (curated rules,
// else the live GHO catalogue), fetch it, collect reproducible source URLs, and
// surface upstream failures honestly.
import { fetchIndicator, searchIndicators, GHO_BASE } from '../sources/gho.js';
import { UpstreamError } from '../http.js';
import { topicTerms, contentWords } from '../parse.js';

// No place named: global figure plus every WHO region, so "which region..." questions answer too.
export const ALL_REGIONS = ['GLOBAL', 'AFR', 'AMR', 'SEAR', 'EUR', 'EMR', 'WPR'];

// Outside WHO GHO's remit (stated in the descriptor): answered as not held, never with a GHO number.
export const OUT_OF_SCOPE = /clinical[- ]trials?|drug labels?|dosage|dosing|side[- ]effects?|adverse (events?|reactions?)|prescri(be|ption)|\b(efficacy|effectiveness)\b|\d\s*%\s*effective\b|effective (at|in) (preventing|protecting)/i;

/**
 * Fill p.indicatorCodes: curated rules first, else the live GHO catalogue. A generic
 * curated match ("vaccination coverage" -> DTP3 tracer) yields to a more specific
 * catalogue hit ("HPV vaccination coverage"). Catalogue runners-up go to p.altCodes.
 */
export async function resolveIndicators(p) {
  p.altCodes = [];
  if (p.indicatorCodes.length && !p.generic) return { catalogueUrls: [] };
  const curated = p.indicatorCodes; // a generic tracer, kept as the last fallback
  const terms = topicTerms(p.rest ?? p.raw);
  if (!terms.length) return { catalogueUrls: [] };
  const hits = await searchIndicators(terms, contentWords(p.rest ?? p.raw));
  const catalogueUrls = terms.slice(0, 2).map((t) => `${GHO_BASE}Indicator?$filter=${encodeURIComponent(`contains(tolower(IndicatorName),'${t}')`)}`);
  if (!hits.length) return { catalogueUrls };
  p.indicatorCodes = [hits[0].code];
  p.altCodes = [...hits.slice(1).map((h) => h.code), ...curated];
  p.topic = hits[0].name;
  return { catalogueUrls };
}

/** fetchParsed, falling back to the catalogue runners-up while the pick holds no record. */
export async function fetchWithFallback(p, opts) {
  let res = await fetchParsed(p, opts);
  const sources = [...res.sources];
  while (!res.records.length && p.altCodes?.length) {
    p.indicatorCodes = [p.altCodes.shift()];
    p.topic = null;
    res = await fetchParsed(p, opts);
    sources.push(...res.sources.filter((u) => !sources.includes(u)));
  }
  // Cite only what the answer is drawn from; when nothing was found, cite every query tried.
  return { ...res, sources: res.records.length ? res.sources : sources };
}

export async function fetchParsed(p, { maxCodes = 3, defaultRegions = ALL_REGIONS } = {}) {
  const codes = p.indicatorCodes.slice(0, maxCodes);
  const regions = p.countries.length || p.regions.length ? p.regions : defaultRegions;
  const records = [];
  const sources = [];
  const failures = [];
  for (const code of codes) {
    try {
      const res = await fetchIndicator(code, {
        countries: p.countries,
        regions,
        years: p.years,
        latest: !p.years.length,
      });
      records.push(...res.records);
      if (!sources.includes(res.url)) sources.push(res.url);
    } catch (err) {
      if (!(err instanceof UpstreamError)) throw err;
      failures.push(err);
    }
  }
  // Every query failed -> the register could not be read (502), never "no data".
  if (codes.length && failures.length === codes.length) throw failures[failures.length - 1];
  return { records, sources, codes, failures, regions };
}
