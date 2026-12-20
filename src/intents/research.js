// RESEARCH_QUERY_GENERAL: grounded public-health evidence from WHO GHO.
// Every number comes from a fetched GHO record; absent data is stated as not-found.
import { InputError, clip } from '../http.js';
import { parseQuery, countryLabel } from '../parse.js';
import { fetchParsed } from './common.js';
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

export async function research(input) {
  const question = String(input?.question ?? '').trim();
  if (!question) throw new InputError('question is required');
  if (question.length > 1000) throw new InputError('question may be at most 1000 characters');
  const p = parseQuery(question);
  if (!p.indicatorCodes.length) {
    throw new InputError('no public-health indicator recognised; name a disease and measure, e.g. "measles vaccination coverage in Nigeria in 2022"');
  }
  if (!p.countries.length && !p.regions.length) {
    throw new InputError('no country or WHO region recognised; name a country (e.g. Nigeria) or a WHO region (e.g. Africa)');
  }

  const { records, sources } = await fetchParsed(p);
  const spatialNames = [...p.countries.map(countryLabel), ...p.regions.map((c) => REGION_NAMES[c] ?? c)];
  const yearsText = p.years.length ? p.years.join(', ') : 'the most recent available year';
  const names = p.indicatorCodes.map((c) => INDICATORS[c]?.short ?? c).join(' / ');

  let answer;
  let brief;
  if (records.length) {
    const sorted = [...records].sort((a, b) => String(a.country).localeCompare(String(b.country)) || (a.year ?? 0) - (b.year ?? 0));
    answer = `${sorted.map(recordSentence).join(' ')} ${caveats(sorted)}`;
    const r = sorted.find((x) => x.numericValue != null) ?? sorted[0];
    const v = r.numericValue == null ? 'no published value' : `${fmtNumber(r.numericValue)}${r.units === 'percent' ? '%' : ''}`;
    brief = clip(`${r.iso3} ${r.year} ${shortName(r)}: ${v} (WHO GHO)`, 80);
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
    query: { indicatorCodes: p.indicatorCodes, countries: p.countries, regions: p.regions, years: p.years, latest: !p.years.length },
  };
}