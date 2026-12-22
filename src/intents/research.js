// RESEARCH_QUERY_GENERAL: grounded public-health evidence from WHO GHO.
// Every number comes from a fetched GHO record; absent data is stated as not-found.
import { InputError, clip } from '../http.js';
import { parseQuery, countryLabel } from '../parse.js';
import { fetchWithFallback, resolveIndicators, OUT_OF_SCOPE } from './common.js';
import { INDICATORS, REGION_NAMES, fmtNumber, unitSuffix } from '../sources/gho.js';

const shortName = (r) => INDICATORS[r.indicatorCode]?.short ?? r.indicatorName;

function recordSentence(r) {
  const bounds = r.low != null && r.high != null ? ` (uncertainty bounds ${fmtNumber(r.low)}–${fmtNumber(r.high)})` : '';
  const rev = r.revisedAt ? ` (last revised ${String(r.revisedAt).slice(0, 10)})` : '';
  const region = r.region ? `, WHO ${r.region} Region` : '';
  if (r.numericValue == null) return `${r.country} (${r.iso3}${region}): ${shortName(r)} in ${r.year} has a GHO record with no published value${rev}.`;
  return `${r.country} (${r.iso3}${region}): ${shortName(r)} in ${r.year} was ${fmtNumber(r.numericValue)}${unitSuffix(r.units)}${bounds}${rev}.`;
}

function caveats(records) {
  const parts = [];
  const hasCoverage = records.some((r) => r.units === 'percent');
  const hasCount = records.some((r) => r.units === 'count');
  if (hasCoverage) {
    parts.push('Coverage percentages are WHO/WUENIC estimates, not administrative counts; the denominator is the target population (surviving infants / children of the recommended age), so figures are comparable only for the same indicator, age group and year.');
  }
  if (hasCount) {
    parts.push('Reported-case counts are crude counts, not incidence rates: without a population denominator they cannot be compared across countries of different sizes, and reporting completeness varies.');
  }
  parts.push('GHO values are revised over time; the revision dates above are the as-of dates of the quoted records. Compare like geographies, periods and definitions.');
  return `Comparability: ${parts.join(' ')}`;
}

// Global first, then WHO regions, then countries alphabetically, then year.
const ORDER = { GLOBAL: 0, REGION: 1 };
const byPlace = (a, b) => (ORDER[a.spatialType] ?? 2) - (ORDER[b.spatialType] ?? 2)
  || String(a.country).localeCompare(String(b.country)) || (a.year ?? 0) - (b.year ?? 0);
const MAX_SENTENCES = 14;
const SCOPE = 'This miner answers from WHO GHO country, WHO-region and global statistics such as vaccination coverage (measles MCV1/MCV2, DTP3, polio, HPV), disease incidence and cases (measles, polio, tuberculosis, malaria), mortality and life expectancy.';

const notHeld = (p, why, sources = []) => ({
  answer: `${why} ${SCOPE}`,
  source_count: sources.length,
  sources,
  brief: 'No matching WHO GHO statistic for this question',
  records: [],
  query: { indicatorCodes: [], countries: p.countries, regions: p.regions, years: p.years, latest: !p.years.length },
});

/** "Which region has the highest X?" -> the place with the max/min value among the non-global records. */
function extreme(question, records) {
  const want = /\b(highest|most|largest|greatest|best|top)\b/i.test(question) ? 'max' : /\b(lowest|least|smallest|worst|bottom)\b/i.test(question) ? 'min' : null;
  const pool = records.filter((r) => r.spatialType !== 'GLOBAL' && r.numericValue != null);
  if (!want || pool.length < 2) return null;
  const pick = pool.reduce((a, b) => ((want === 'max' ? b.numericValue > a.numericValue : b.numericValue < a.numericValue) ? b : a));
  return { r: pick, word: want === 'max' ? 'highest' : 'lowest', of: pool.length };
}

export async function research(input) {
  const question = String(input?.question ?? '').trim();
  if (!question) throw new InputError('question is required');
  if (question.length > 1000) throw new InputError('question may be at most 1000 characters');
  const p = parseQuery(question);
  // Every well-formed question gets a 200 answer: the node counts a 400 as "no answer".
  if (OUT_OF_SCOPE.test(question)) {
    return notHeld(p, 'This question is about clinical trials, drug labels or treatment, which the WHO Global Health Observatory does not hold, so no number is given.');
  }
  const { catalogueUrls } = await resolveIndicators(p);
  if (!p.indicatorCodes.length) return notHeld(p, 'The WHO Global Health Observatory indicator catalogue was searched live for this question and holds no matching public-health statistic, so no number is given.', catalogueUrls);

  const { records, sources, regions } = await fetchWithFallback(p);
  const spatialNames = [...p.countries.map(countryLabel), ...regions.map((c) => REGION_NAMES[c] ?? c)];
  const yearsText = p.years.length ? p.years.join(', ') : 'the most recent available year';
  const names = p.indicatorCodes.map((c) => INDICATORS[c]?.short ?? p.topic ?? c).join(' / ');

  let answer;
  let brief;
  if (records.length) {
    const sorted = [...records].sort(byPlace);
    const shown = sorted.slice(0, MAX_SENTENCES);
    const more = sorted.length > shown.length ? ` (${sorted.length - shown.length} further records are in the source query.)` : '';
    const ex = extreme(question, sorted);
    const lead = ex ? `Of the ${ex.of} places compared, ${ex.r.country} has the ${ex.word} ${shortName(ex.r)}: ${fmtNumber(ex.r.numericValue)}${unitSuffix(ex.r.units)} (${ex.r.year}). ` : '';
    answer = `${lead}${shown.map(recordSentence).join(' ')}${more} ${caveats(sorted)}`;
    const r = ex?.r ?? sorted.find((x) => x.numericValue != null) ?? sorted[0];
    const v = r.numericValue == null ? 'no published value' : `${fmtNumber(r.numericValue)}${r.units === 'percent' ? '%' : ''}`;
    // Value first so clipping a long catalogue name never drops the number.
    const name = shortName(r).replace(/\s*\([^)]*\)/g, '');
    brief = ex
      ? clip(`${r.country} is ${ex.word} (${r.year}): ${v} ${name}`, 80)
      : clip(`${r.country} ${r.year}: ${v} ${name}`, 80);
  } else {
    answer = `No GHO record found for ${names} in ${spatialNames.join(', ')} for ${yearsText}. The WHO Global Health Observatory was queried live but holds no matching record; this is not evidence that the value is zero or that the event did not occur, and no number is invented.`;
    brief = clip(`No GHO record: ${names} — ${spatialNames.join(', ')} ${yearsText}`, 80);
  }

  return {
    answer,
    source_count: sources.length,
    sources,
    brief,
    records,
    query: { indicatorCodes: p.indicatorCodes, countries: p.countries, regions, years: p.years, latest: !p.years.length },
  };
}
