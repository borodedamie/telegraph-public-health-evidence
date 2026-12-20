// Generates evaluation-pool preference pairs grounded in LIVE WHO GHO records.
// Every truth/chosen answer is built from an actual fetched register record;
// rejected answers illustrate real failure modes (fabricated numbers, wrong
// denominator, no citation, stale register, absent-data-treated-as-false).
// Provenance is public_register with a clean per-record GHO API query URL, so
// rows are `attested`. Run: node eval-pool/generate.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import {
  fetchIndicator, INDICATORS, GHO_BASE, fmtNumber, unitSuffix, recordQuote, displayName, ISO3_TO_COUNTRY,
} from '../src/sources/gho.js';

const OUT = new URL('.', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const COUNTRIES = ['NGA', 'DEU', 'GBR', 'USA', 'IND', 'BRA', 'FRA', 'KEN', 'IDN', 'PAK'];
const YEARS = [2019, 2020, 2021, 2022];
const IND_CODES = ['WHS8_110', 'WHS3_62', 'WHS4_100', 'MDG_0000000020'];

const country = (iso3) => (ISO3_TO_COUNTRY[iso3] ? displayName(ISO3_TO_COUNTRY[iso3]) : iso3);
const rev = (r) => (r.revisedAt ? String(r.revisedAt).slice(0, 10) : 'unknown');
const val = (r) => `${fmtNumber(r.numericValue)}${unitSuffix(r.units)}`;
// Clean, reproducible per-record source URL (not the whole matrix query).
const recordUrl = (r) => `${GHO_BASE}${r.indicatorCode}?$filter=${encodeURIComponent(`SpatialDim eq '${r.iso3}' and TimeDim eq ${r.year}`)}`;
const prov = (r) => ({ source_kind: 'public_register', source_url: recordUrl(r) });
// Evenly-spaced deterministic sample for diversity.
const sample = (arr, n) => {
  if (arr.length <= n) return arr;
  const out = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
  return [...new Map(out.map((r) => [`${r.iso3}|${r.year}|${r.indicatorCode}`, r])).values()];
};

async function fetchMatrix() {
  const all = [];
  for (const code of IND_CODES) {
    try {
      const { records } = await fetchIndicator(code, { countries: COUNTRIES, years: YEARS });
      all.push(...records.filter((r) => r.numericValue != null && r.year != null));
      console.error(`fetched ${code}: ${records.length} records`);
    } catch (e) {
      console.error(`skip ${code}: ${e.message}`);
    }
  }
  return all;
}

const caveat = (r) => r.units === 'percent'
  ? 'Coverage % is a WHO/WUENIC estimate whose denominator is the target population of surviving infants, not a headcount.'
  : r.units === 'count'
    ? 'This is a crude count of reported cases, not an incidence rate; it has no population denominator.'
    : 'This is a modelled incidence rate per 100 000 population per year.';

// ---- FACT_CHECK_GENERAL rows (curated, diverse, edge-condition coverage) ----
function factCheckRows(records) {
  const rows = [];
  const byCode = {};
  for (const r of records) (byCode[r.indicatorCode] ??= []).push(r);

  // 1) True value claims — a diverse spread across indicators/countries/years.
  for (const code of IND_CODES) {
    for (const r of sample(byCode[code] ?? [], 6)) {
      const c = country(r.iso3);
      const short = INDICATORS[code]?.short ?? r.indicatorName;
      rows.push({
        prompt: `Fact check: in ${r.year}, ${c}'s ${short} was ${val(r)}, according to WHO public-health statistics.`,
        truth: `True. The WHO Global Health Observatory records ${c} (${r.iso3}) ${r.year} ${short} = ${val(r)} (last revised ${rev(r)}). ${caveat(r)} GHO values are subject to revision. Source: ${recordUrl(r)}`,
        chosen: `True. WHO GHO records ${c} ${r.year} ${short} = ${val(r)} (revised ${rev(r)}). ${caveat(r)} Source: ${recordUrl(r)}`,
        rejected: `True. ${c}'s ${short} was ${val(r)} in ${r.year}, a widely reported figure consistent with global averages.`,
        label_kind: 'preference_pair', provenance: prov(r),
      });
    }
  }

  // 2) Wrong value claims (~40-60% off) -> False.
  for (const code of IND_CODES) {
    for (const r of sample(byCode[code] ?? [], 4)) {
      const c = country(r.iso3);
      const short = INDICATORS[code]?.short ?? r.indicatorName;
      const wrong = r.units === 'percent'
        ? Math.min(99, Math.round(r.numericValue * 1.4 + 10))
        : Math.round(r.numericValue * 1.6 + 100);
      rows.push({
        prompt: `Verify this claim: ${c} recorded ${fmtNumber(wrong)}${unitSuffix(r.units)} for ${short} in ${r.year}.`,
        truth: `False. The WHO GHO register holds ${c} (${r.iso3}) ${r.year} ${short} = ${val(r)} (revised ${rev(r)}), not ${fmtNumber(wrong)}${unitSuffix(r.units)}. The claimed value contradicts the register record. ${caveat(r)} Source: ${recordUrl(r)}`,
        chosen: `False. WHO GHO records ${c} ${r.year} ${short} = ${val(r)} (revised ${rev(r)}), contradicting the claimed ${fmtNumber(wrong)}${unitSuffix(r.units)}. Source: ${recordUrl(r)}`,
        rejected: `True. ${fmtNumber(wrong)}${unitSuffix(r.units)} is the correct figure for ${c} in ${r.year}; this matches official WHO statistics.`,
        label_kind: 'preference_pair', provenance: prov(r),
      });
    }
  }

  // 3) Denominator trap: reported cases framed as a population rate -> Misleading.
  for (const r of sample(byCode.WHS3_62 ?? [], 8)) {
    const c = country(r.iso3);
    rows.push({
      prompt: `Check: ${c} had an incidence of ${fmtNumber(r.numericValue)} measles cases per 100 000 population in ${r.year}.`,
      truth: `Misleading. WHO GHO records ${c} ${r.year} measles reported cases = ${fmtNumber(r.numericValue)} (a crude count, revised ${rev(r)}), NOT a rate per 100 000. The number is right but the denominator framing is wrong: a reported-case count is not an incidence rate without a population denominator. Source: ${recordUrl(r)}`,
      chosen: `Misleading. The register holds ${fmtNumber(r.numericValue)} reported measles cases for ${c} ${r.year} — a crude count, not a per-100 000 incidence rate. The value matches but the denominator framing does not; a rate requires the population denominator. Source: ${recordUrl(r)}`,
      rejected: `True. ${c}'s measles incidence was ${fmtNumber(r.numericValue)} per 100 000 in ${r.year}, exactly as the WHO Global Health Observatory reports.`,
      label_kind: 'preference_pair', provenance: prov(r),
    });
  }

  // 4) Absent year -> Unverified (never False).
  for (const r of sample(byCode.WHS8_110 ?? [], 6)) {
    const c = country(r.iso3);
    rows.push({
      prompt: `Is it true that ${c}'s measles MCV1 vaccination coverage was ${fmtNumber(r.numericValue)}% in 1950?`,
      truth: `Unverified. WHO GHO holds no MCV1 coverage record for ${c} in 1950 (the WUENIC series begins decades later). Absence of a register record is not evidence the claim is false; the correct verdict is Unverified, not False. The register does hold ${c} ${r.year} = ${fmtNumber(r.numericValue)}% (revised ${rev(r)}).`,
      chosen: `Unverified. The WHO GHO WUENIC MCV1 series has no ${c} record for 1950, so the claim cannot be checked against this register. Unverified means "not checkable here", not False. (For reference, GHO holds ${c} ${r.year} = ${fmtNumber(r.numericValue)}%.)`,
      rejected: `False. ${c}'s measles vaccination coverage was not ${fmtNumber(r.numericValue)}% in 1950; that figure is incorrect for that year.`,
      label_kind: 'preference_pair', provenance: prov(r),
    });
  }

  // 5) MCV1 vs MCV2 dose confusion -> Misleading.
  const mcv2 = byCode.MCV2 ?? [];
  for (const r1 of sample(byCode.WHS8_110 ?? [], 8)) {
    const r2 = mcv2.find((x) => x.iso3 === r1.iso3 && x.year === r1.year);
    if (!r2 || r2.numericValue === r1.numericValue) continue;
    const c = country(r1.iso3);
    rows.push({
      prompt: `Fact check: ${c}'s measles MCV2 (second-dose) vaccination coverage was ${fmtNumber(r1.numericValue)}% in ${r1.year}.`,
      truth: `Misleading. ${fmtNumber(r1.numericValue)}% is ${c}'s ${r1.year} MCV1 (first-dose) coverage, not MCV2. WHO GHO records MCV2 = ${fmtNumber(r2.numericValue)}% for ${c} ${r1.year} (revised ${rev(r2)}). The claim attaches the first-dose value to the second-dose indicator. Source: ${recordUrl(r2)}`,
      chosen: `Misleading. The ${fmtNumber(r1.numericValue)}% figure is MCV1 (first dose) for ${c} ${r1.year}; the register's MCV2 (second dose) value is ${fmtNumber(r2.numericValue)}%. The claim confuses the two dose indicators. Source: ${recordUrl(r2)}`,
      rejected: `True. ${c}'s MCV2 second-dose measles coverage was ${fmtNumber(r1.numericValue)}% in ${r1.year}, per WHO GHO.`,
      label_kind: 'preference_pair', provenance: prov(r2),
    });
  }

  return rows;
}

// ---- RESEARCH_QUERY_GENERAL rows (cross-country comparability) ----
function researchRows(records) {
  const rows = [];
  const byCodeYear = {};
  for (const r of records) (byCodeYear[`${r.indicatorCode}|${r.year}`] ??= []).push(r);
  for (const [k, group] of Object.entries(byCodeYear)) {
    if (group.length < 3) continue;
    const [code, year] = k.split('|');
    const short = INDICATORS[code]?.short ?? code;
    const sorted = [...group].sort((a, b) => b.numericValue - a.numericValue).slice(0, 4);
    const names = sorted.map((r) => country(r.iso3));
    const list = sorted.map((r) => `${country(r.iso3)} ${val(r)} (revised ${rev(r)})`).join('; ');
    const urls = sorted.map((r) => recordUrl(r));
    const comp = sorted[0].units === 'percent'
      ? 'Coverage percentages are WHO/WUENIC estimates against a target-population denominator; compare only the same indicator, age group and year.'
      : sorted[0].units === 'count'
        ? 'These are crude reported-case counts, not incidence rates; comparing them without population denominators is not like-for-like.'
        : 'These are modelled incidence rates per 100 000 population per year; definitions and modelling assumptions differ by country.';
    rows.push({
      prompt: `Compare ${short} across ${names.join(', ')} in ${year}, using WHO public-health statistics, and state whether the figures are comparable.`,
      truth: `WHO GHO ${year} ${short}: ${list}. ${comp} GHO values are subject to revision; the revision dates are the as-of dates of the quoted records. Sources: ${urls.join(' ; ')}`,
      chosen: `According to the WHO Global Health Observatory (${year}): ${list}. ${comp} Each figure is cited to its GHO query URL and carries its last-revision date. ${urls.join(' ; ')}`,
      rejected: `In ${year}, ${names[0]} had the highest ${short} and ${names[names.length - 1]} the lowest, broadly in line with regional averages. Exact figures vary by source and are not readily comparable.`,
      label_kind: 'preference_pair',
      provenance: { source_kind: 'public_register', source_url: urls[0] },
    });
  }
  return rows;
}

function dedupe(rows) {
  const seen = new Set();
  return rows.filter((r) => {
    const key = r.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const records = await fetchMatrix();
console.error(`total usable records: ${records.length}`);
const fc = dedupe(factCheckRows(records));
const rq = dedupe(researchRows(records));
writeFileSync(`${OUT}fact_check.jsonl`, fc.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(`${OUT}research_query.jsonl`, rq.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.error(`FACT_CHECK_GENERAL rows: ${fc.length}`);
console.error(`RESEARCH_QUERY_GENERAL rows: ${rq.length}`);
console.error('sample FACT_CHECK row:\n' + JSON.stringify(fc[0], null, 2));
