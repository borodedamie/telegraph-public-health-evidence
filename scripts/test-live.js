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
  { name: 'research unparseable -> 400', path: '/research', q: { question: 'what is the meaning of life?' }, status: 400 },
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
  const ok = c.status ? status === c.status : status === 200 && c.check(body);
  if (ok) pass++;
  const summary = body.brief ?? body.verdict ?? body.error ?? '';
  console.log(`${ok ? 'PASS' : 'FAIL'} ${status} ${String(Date.now() - t0).padStart(5)}ms ${c.name}\n     -> ${summary}`);
  if (!ok || process.env.VERBOSE) console.log(JSON.stringify(body, null, 2).slice(0, 3000));
}
console.log(`\n${pass}/${CASES.length} passed`);
process.exit(pass === CASES.length ? 0 : 1);