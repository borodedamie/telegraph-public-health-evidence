// Live end-to-end check against a RUNNING server (BASE_URL env, default http://localhost:8080).
// Start the server first: `npm start` (or PORT=8080 node src/server.js), then `npm run test:live`.
// Makes real, keyless WHO GHO calls. Asserts grounded values and correct verdicts.
const base = (process.env.BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');

const CASES = [
  { name: 'health', path: '/health', q: {}, check: (b) => b.status === 'ok' || b.ok === true },
  // RESEARCH_QUERY_GENERAL — grounded anchors
  { name: 'research NGA MCV1 2022', path: '/research',
    q: { question: 'What was measles vaccination coverage (MCV1) among 1-year-olds in Nigeria in 2022?' },
    check: (b) => /51/.test(b.answer) && /Nigeria/i.test(b.answer) && /2022/.test(b.answer) && /%/.test(b.answer)
      && Array.isArray(b.sources) && b.sources.length > 0 && b.source_count === b.sources.length && b.brief.length <= 80
      && /WHS8_110/.test(b.sources.join(' ')) },
  { name: 'research NGA measles cases 2022', path: '/research',
    q: { question: 'How many reported measles cases did Nigeria have in 2022?' },
    check: (b) => /23[, ]?983/.test(b.answer) && /WHS3_62/.test(b.sources.join(' ')) && b.brief.length <= 80 },
  { name: 'research no-data 1950', path: '/research',
    q: { question: 'measles vaccination coverage in Nigeria in 1950' },
    check: (b) => /no gho record found/i.test(b.answer) && b.sources.length > 0 },
  // The node counts any non-200 as "no answer" (registration #6547 was rejected 0/5 on 400s).
  { name: 'research non-health -> 200 not-held', path: '/research', q: { question: 'what is the meaning of life?' },
    check: (b) => /no matching public-health statistic/.test(b.answer) && b.brief.length <= 80 },
  { name: 'research empty -> 400', path: '/research', q: { question: '' }, status: 400 },
  { name: 'research no place -> global + regions', path: '/research',
    q: { question: 'What is the global measles vaccination coverage (MCV1) for the most recent year?' },
    check: (b) => /^Global \(GLOBAL\)/.test(b.answer) && /%/.test(b.brief) },
  { name: 'research "which region highest" names it', path: '/research',
    q: { question: 'Which WHO region has the highest tuberculosis incidence?' },
    check: (b) => /has the highest tuberculosis incidence/.test(b.answer) && /is highest/.test(b.brief) },
  { name: 'research uncurated topic via catalogue (malaria)', path: '/research',
    q: { question: 'What is the estimated malaria incidence in Nigeria?' },
    check: (b) => /MALARIA_EST_INCIDENCE/.test(b.sources.join(' ')) && /Nigeria/.test(b.answer) },
  { name: 'research HPV beats the DTP3 tracer', path: '/research',
    q: { question: 'What is HPV vaccination coverage among girls in the UK?' },
    check: (b) => /HPV/.test(b.answer) && !/WHS4_100/.test(b.sources.join(' ')) },
  { name: 'research out of scope (clinical trials) -> not held', path: '/research',
    q: { question: 'What are the EU clinical trial results for a new measles vaccine?' },
    check: (b) => /does not hold/.test(b.answer) && b.sources.length === 0 },
  // FACT_CHECK_GENERAL
  { name: 'factcheck true (51%)', path: '/factcheck',
    q: { claim: "Nigeria's MCV1 measles vaccination coverage among 1-year-olds was 51% in 2022." },
    check: (b) => b.verdict === 'True' && /51/.test(b.reasoning) && b.sources.length > 0 },
  { name: 'factcheck mostly true (about 50%)', path: '/factcheck',
    q: { claim: "Nigeria's MCV1 measles vaccination coverage was about 50% in 2022." },
    check: (b) => b.verdict === 'Mostly True' },
  { name: 'factcheck false (95%)', path: '/factcheck',
    q: { claim: "Nigeria's MCV1 measles vaccination coverage was 95% in 2022." },
    check: (b) => b.verdict === 'False' },
  { name: 'factcheck misleading (count as rate)', path: '/factcheck',
    q: { claim: 'Nigeria had 23,983 measles cases per 100,000 population in 2022.' },
    check: (b) => b.verdict === 'Misleading' && /23/.test(b.reasoning) },
  { name: 'factcheck unverifiable (absent year 1950)', path: '/factcheck',
    q: { claim: "Nigeria's MCV1 measles vaccination coverage was 51% in 1950." },
    check: (b) => b.verdict === 'Unverified' },
  // Regressions found in review (2026-12-20)
  { name: 'factcheck "WHO reported ... coverage 51%" -> True (not cases/False)', path: '/factcheck',
    q: { claim: 'WHO reported measles vaccination coverage in Nigeria was 51% in 2022.' },
    check: (b) => b.verdict === 'True' && /WHS8_110/.test(b.sources.join(' ')) },
  { name: 'research "tell us" does not add the USA', path: '/research',
    q: { question: 'tell us measles vaccination coverage in Kenya in 2021' },
    check: (b) => /Kenya/.test(b.answer) && !/'USA'/.test(decodeURIComponent(b.sources.join(' '))) },
  { name: 'research DRC does not add Congo (COG)', path: '/research',
    q: { question: 'measles cases in the Democratic Republic of the Congo in 2022' },
    check: (b) => /'COD'/.test(decodeURIComponent(b.sources.join(' '))) && !/'COG'/.test(decodeURIComponent(b.sources.join(' '))) },
  { name: 'research Niger (previously unmapped) resolves', path: '/research',
    q: { question: 'DTP3 vaccination coverage in Niger in 2022' },
    check: (b) => /Niger \(NER/.test(b.answer) && !/null/.test(b.answer) },
  { name: 'factcheck ranking claim (Africa lowest MCV2) -> True', path: '/factcheck',
    q: { claim: 'The African Region has the lowest MCV2 coverage of any WHO region.' },
    check: (b) => b.verdict === 'True' && /Africa/.test(b.reasoning) },
  { name: 'factcheck efficacy -> Unverified (not coverage)', path: '/factcheck',
    q: { claim: 'The measles vaccine is 97% effective after two doses.' },
    check: (b) => b.verdict === 'Unverified' },
  { name: 'factcheck global claim (no place named)', path: '/factcheck',
    q: { claim: 'Global MCV1 coverage was 83% in 2023.' },
    check: (b) => ['True', 'Mostly True'].includes(b.verdict) && /GLOBAL/.test(b.reasoning) },
  { name: 'factcheck unresolvable -> Unverified', path: '/factcheck',
    q: { claim: 'Vitamin C cures measles.' },
    check: (b) => b.verdict === 'Unverified' },
];

let pass = 0;
for (const c of CASES) {
  const url = `${base}${c.path}?${new URLSearchParams(c.q)}`;
  const t0 = Date.now();
  let status = 0;
  let body;
  try {
    const res = await fetch(url);
    status = res.status;
    body = await res.json();
  } catch (err) {
    body = { error: err.message };
  }
  // A malformed/unexpected body (e.g. an HTML page from the wrong server) must report FAIL, not crash.
  let ok = false;
  try { ok = c.status ? status === c.status : status === 200 && c.check(body); } catch { ok = false; }
  if (ok) pass++;
  const summary = body.brief ?? body.verdict ?? body.error ?? '';
  console.log(`${ok ? 'PASS' : 'FAIL'} ${status} ${String(Date.now() - t0).padStart(5)}ms ${c.name}\n     -> ${summary}`);
  if (!ok || process.env.VERBOSE) console.log(JSON.stringify(body, null, 2).slice(0, 3000));
}
console.log(`\n${pass}/${CASES.length} passed`);
process.exit(pass === CASES.length ? 0 : 1);