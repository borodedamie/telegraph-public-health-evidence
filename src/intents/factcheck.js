// FACT_CHECK_GENERAL:
//  - a public-health statistic claim (a curated GHO indicator topic AND a country/WHO region) is
//    judged against the live WHO GHO register record. Absent data => Unverified, NEVER False. Right
//    number with wrong denominator/units/year framing => Misleading. Reasoning quotes the record.
//  - any other claim is judged on English Wikipedia (common-misconception lists + article text) by
//    generalCheck, quoting the sentence each verdict rests on. Unsettled => Unverified, never guessed.
// Deterministic and LLM-free; keyless public sources only (WHO GHO + English Wikipedia).
import { InputError } from '../http.js';
import { parseQuery, countryLabel } from '../parse.js';
import { fetchWithFallback, resolveIndicators, OUT_OF_SCOPE, ALL_REGIONS } from './common.js';
import { INDICATORS, REGION_NAMES, fmtNumber, unitSuffix, recordQuote } from '../sources/gho.js';
import { generalCheck } from './general.js';

// Words that make a claim a population health statistic (with a place or a number).
const HEALTH_STAT = /\b(incidence|prevalence|mortality|death rate|deaths?|coverage|vaccinat\w*|immuni[sz]\w*|life expectancy|cases|malaria|hiv|aids|tuberculosis|tb|hepatitis|stunting|wasting|obesity|anaemia|anemia|suicide|per (?:1,?000|100,? ?000)\b)/i;

const ROUND_TOL = 0.5; // values are reported rounded (e.g. integer percent)

function framingMismatch(claimText, claimed, r) {
  const rateFraming = /per 100|per capita|incidence rate|rate of|per million/i.test(claimText);
  if (rateFraming && r.units === 'count') return 'the claim frames the number as a population rate, but the register holds a crude count of reported cases with no population denominator';
  if (claimed.unitHint === 'percent' && r.units === 'count') return 'the claim gives a percentage, but the register holds a count, not a percentage';
  if (claimed.unitHint === 'count' && r.units === 'percent') return 'the claim gives a case count, but the register holds a coverage percentage';
  if (/mcv\s?1|first[- ]dose/i.test(claimText) && r.indicatorCode === 'MCV2') return 'the claim is about MCV1 (first dose), but the matching value belongs to MCV2 (second dose)';
  if (/mcv\s?2|second[- ]dose/i.test(claimText) && r.indicatorCode === 'WHS8_110') return 'the claim is about MCV2 (second dose), but the matching value belongs to MCV1 (first dose)';
  return null;
}

function evalOne(claimed, r, claimText) {
  const actual = r.numericValue;
  if (actual == null) return { tier: 'Unverified', note: 'the register record has no numeric value' };
  const c = claimed.value;
  let tier;
  if (claimed.comparator === 'gt' || claimed.comparator === 'lt') {
    const satisfied = claimed.comparator === 'gt' ? actual >= c - ROUND_TOL : actual <= c + ROUND_TOL;
    if (satisfied) tier = 'True';
    else {
      const rel = Math.abs(actual - c) / Math.max(Math.abs(c), 1e-9);
      tier = rel <= 0.05 ? 'Mostly True' : 'False';
    }
  } else {
    const diff = Math.abs(c - actual);
    const rel = diff / Math.max(Math.abs(actual), 1e-9);
    if (diff <= ROUND_TOL) tier = 'True';
    else if (rel <= 0.05) tier = 'Mostly True';
    else if (rel <= 0.3) tier = 'Mostly False';
    else tier = 'False';
  }
  const mismatch = framingMismatch(claimText, claimed, r);
  // Right number, wrong framing -> Misleading. Different number in a different unit
  // (e.g. a percent vs a case count) is not comparable, so it is never False.
  if (mismatch) tier = tier === 'True' || tier === 'Mostly True' ? 'Misleading' : 'Unverified';
  return { tier, mismatch, diff: Math.abs(c - actual), actual };
}

function combine(tiers) {
  if (tiers.every((t) => t === 'True')) return 'True';
  if (tiers.every((t) => t === 'True' || t === 'Mostly True')) return 'Mostly True';
  if (tiers.some((t) => t === 'Misleading') && !tiers.some((t) => t === 'False' || t === 'Mostly False')) return 'Misleading';
  if (tiers.every((t) => t === 'False')) return 'False';
  if (tiers.every((t) => t === 'False' || t === 'Mostly False')) return 'Mostly False';
  if (tiers.every((t) => t === 'Unverified')) return 'Unverified';
  return 'Mixed';
}

function caveatFor(records) {
  const parts = [];
  if (records.some((r) => r.units === 'percent')) parts.push('coverage % is a WUENIC/WHO estimate whose denominator is the target population of surviving infants, not a headcount');
  if (records.some((r) => r.units === 'count')) parts.push('reported-case counts are not incidence rates without a population denominator');
  parts.push('GHO values are subject to revision');
  return `Comparability note: ${parts.join('; ')}.`;
}

export async function factCheck(input) {
  const claim = String(input?.claim ?? '').trim();
  if (!claim) throw new InputError('claim is required');
  if (claim.length > 600) throw new InputError('claim may be at most 600 characters');
  const unverified = (reasoning, sources = []) => ({ claim, verdict: 'Unverified', brief: 'Unverified', answer: `Unverified. ${reasoning}`, reasoning, sources });
  const p = parseQuery(claim);

  // Gate: the WHO GHO path is only for a genuine public-health statistic claim — a curated
  // public-health indicator topic (measles/vaccination/coverage/MCV1/MCV2/DTP3/polio/TB/incidence ...)
  // AND a country or WHO region. Anything else (a general claim, or a topic naming no place) goes to
  // the Wikipedia judge, so a stray word ("capital", "France") can never match a GHO indicator.
  const outOfScope = OUT_OF_SCOPE.test(claim);
  // Catalogue topics (malaria, HIV, life expectancy...) count too when the claim reads as a health
  // statistic; "Paris is the capital of France" names a place but no health measure, so it stays out.
  const healthStat = p.indicatorCodes.length > 0 || HEALTH_STAT.test(claim);
  const publicHealth = !outOfScope && healthStat && (p.countries.length > 0 || p.regions.length > 0 || p.claimed != null);
  if (outOfScope) {
    return unverified('The claim is outside this register\'s remit (clinical trials, drug labels, dosing, side-effects or vaccine efficacy), so it is not checked against WHO GHO. Unverified means "not checkable here", not False.');
  }
  if (!publicHealth) return generalCheck(claim, unverified);

  await resolveIndicators(p);
  // No GHO indicator after all: let the Wikipedia judge try rather than answering a bare Unverified.
  if (!p.indicatorCodes.length) return generalCheck(claim, unverified);

  // "X region has the lowest/highest ... of any region": a ranking claim, judged across every WHO region.
  const superlative = claim.match(/\b(highest|lowest|most|least|best|worst)\b/i)?.[1].toLowerCase();
  const subject = p.regions.length === 1 && !p.countries.length && p.regions[0] !== 'GLOBAL' ? p.regions[0] : null;
  if (superlative && subject && !p.claimed) {
    const { records: all, sources: rs } = await fetchWithFallback({ ...p, regions: ALL_REGIONS.filter((r) => r !== 'GLOBAL') });
    const pool = all.filter((r) => r.numericValue != null && (!p.years.length || p.years.includes(r.year)));
    if (pool.length >= 2) {
      const max = /highest|most|best/.test(superlative);
      const top = pool.reduce((a, b) => ((max ? b.numericValue > a.numericValue : b.numericValue < a.numericValue) ? b : a));
      const ok = top.iso3 === subject;
      const list = [...pool].sort((a, b) => (max ? b.numericValue - a.numericValue : a.numericValue - b.numericValue))
        .map((r) => `${r.country} ${fmtNumber(r.numericValue)}${unitSuffix(r.units)} (${r.year})`).join('; ');
      return {
        claim,
        verdict: ok ? 'True' : 'False',
        reasoning: `WHO GHO register, ${pool[0].indicatorCode} (${pool[0].indicatorName}) by WHO region, ${max ? 'highest' : 'lowest'} first: ${list}. ${ok ? `${top.country} is the ${max ? 'highest' : 'lowest'}, as claimed.` : `The ${max ? 'highest' : 'lowest'} is ${top.country}, not ${REGION_NAMES[subject] ?? subject}.`} ${caveatFor(pool)}`,
        sources: rs,
      };
    }
  }

  // A claim that names no place is about the global figure.
  const { records, sources, regions } = await fetchWithFallback(p, { defaultRegions: ['GLOBAL'] });
  const spatialNames = [...p.countries.map(countryLabel), ...regions.map((c) => REGION_NAMES[c] ?? c)];
  const names = p.indicatorCodes.map((c) => INDICATORS[c]?.short ?? p.topic ?? c).join(' / ');
  const yearsText = p.years.length ? p.years.join(', ') : 'the most recent available year';

  if (!records.length) {
    return {
      claim,
      verdict: 'Unverified',
      reasoning: `WHO GHO was queried live for ${names} in ${spatialNames.join(', ')} for ${yearsText} and holds no matching record. Absence of a register record is not evidence the claim is false; the verdict is Unverified, not False. Queried: ${sources.join(' ; ')}`,
      sources,
    };
  }

  const quoted = records.map(recordQuote).join(' | ');

  if (!p.claimed) {
    return {
      claim,
      verdict: 'Unverified',
      reasoning: `The register records: ${quoted}. The claim states no numeric value or register status that this record can confirm or refute, so it is Unverified rather than True or False. ${caveatFor(records)}`,
      sources,
    };
  }

  // Restrict to the claimed year(s) when given.
  let pool = records;
  if (p.years.length) {
    const inYears = records.filter((r) => p.years.includes(r.year));
    if (!inYears.length) {
      const held = [...new Set(records.map((r) => r.year))].sort((a, b) => a - b);
      return {
        claim,
        verdict: 'Unverified',
        reasoning: `WHO GHO holds no record for ${names} in ${spatialNames.join(', ')} for the claimed year(s) ${p.years.join(', ')} (it holds ${held.join(', ')}). A claim about a year the register does not cover is Unverified, never False. Register records for other years: ${quoted}.`,
        sources,
      };
    }
    pool = inYears;
  }
  // A "51%" claim is judged against the coverage record, not a case count fetched alongside it.
  const sameUnits = pool.filter((r) => r.units === p.claimed.unitHint);
  if (p.claimed.unitHint && sameUnits.length) pool = sameUnits;

  const evals = pool.map((r) => ({ r, ...evalOne(p.claimed, r, claim) }));
  const verdict = combine(evals.map((e) => e.tier));

  const lines = evals.map(({ r, tier, mismatch, diff, actual }) => {
    const base = `${r.country} ${r.year}: register ${fmtNumber(actual)}${unitSuffix(r.units)}, claim ${fmtNumber(p.claimed.value)} -> ${tier}`;
    if (mismatch && tier === 'Unverified') return `${base}. Not comparable: ${mismatch}, so this record can neither confirm nor refute the claim.`;
    if (mismatch) return `${base}. Framing problem: ${mismatch}.`;
    if (tier === 'Mostly True') return `${base} (directionally right but imprecise; difference ${fmtNumber(diff)}).`;
    if (tier === 'False' || tier === 'Mostly False') return `${base} (the register contradicts the claimed value; difference ${fmtNumber(diff)}).`;
    return base;
  });

  const reasoning = `WHO GHO register record: ${quoted}. ${lines.join(' ')} ${caveatFor(pool)}`;
  return { claim, verdict, reasoning, sources };
}