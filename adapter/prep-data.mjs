// Prepares adapter training data from the grounded FACT_CHECK pool rows.
// The telegraph-wasm-baseline kit trains on {prompt, truth, chosen, rejected}.
// Splits into train + held-out (the kit checks held-out ordering accuracy).
// Run: node adapter/prep-data.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const OUT = new URL('.', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const rows = readFileSync(new URL('../eval-pool/fact_check.jsonl', import.meta.url), 'utf8')
  .trim().split('\n').map((l) => JSON.parse(l));

const four = (r) => ({ prompt: r.prompt, truth: r.truth, chosen: r.chosen, rejected: r.rejected });
const train = [];
const heldout = [];
rows.forEach((r, i) => (i % 5 === 4 ? heldout : train).push(four(r)));

writeFileSync(`${OUT}pairs.jsonl`, train.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(`${OUT}heldout.jsonl`, heldout.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.error(`adapter train pairs: ${train.length}, held-out: ${heldout.length} (from ${rows.length} FACT_CHECK rows)`);
console.error('NOTE: this is a seed set. Expand with more diverse grounded pairs before training;');
console.error('the kit quality gate warns if a closest-to-reference rule already solves the data.');
