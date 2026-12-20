// Shared query execution for both intents: fetch every resolved indicator code,
// collect reproducible source URLs, and surface upstream failures honestly.
import { fetchIndicator } from '../sources/gho.js';
import { UpstreamError } from '../http.js';

export async function fetchParsed(p, { maxCodes = 3 } = {}) {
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
  return { records, sources, codes, failures };
}