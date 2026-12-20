// Signed evaluation-pool submission (EIP-191 personal_sign), per
// https://anjoman.ai/docs/scoring/contribute-evaluation-data
// No fee or bond. Rows are credited to the signing address.
//
//   CONTRIBUTOR_KEY=0x... INTENT=FACT_CHECK_GENERAL FILE=eval-pool/fact_check.jsonl node eval-pool/submit.mjs
//   DRY_RUN=1 builds and signs but sends nothing (prints the message + headers).
//
// The signature covers the EXACT request body bytes (body_sha256), the intent,
// a fresh single-use nonce, and the node chain ID (Sepolia 11155111). The body
// is sent as raw bytes (application/x-ndjson), never form-encoded.
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';

const NODE = process.env.NODE_URL ?? 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = process.env.CHAIN_ID ?? '11155111';
const INTENT = process.env.INTENT;
const FILE = process.env.FILE;
const DRY_RUN = process.env.DRY_RUN === '1';
const raw = process.env.CONTRIBUTOR_KEY?.trim();
if (!raw) throw new Error('CONTRIBUTOR_KEY is not set');
if (!INTENT) throw new Error('INTENT is not set (e.g. FACT_CHECK_GENERAL)');
if (!FILE) throw new Error('FILE is not set (path to the .jsonl rows)');

const account = privateKeyToAccount(raw.startsWith('0x') ? raw : `0x${raw}`);
const body = readFileSync(FILE); // exact bytes
const bodySha = createHash('sha256').update(body).digest('hex');
const nonce = randomBytes(16).toString('hex'); // 32 chars, single-use
const message = [
  'Telegraph eval-pool submission v1',
  `intent_id: ${INTENT}`,
  `body_sha256: ${bodySha}`,
  `nonce: ${nonce}`,
  `chain_id: ${CHAIN_ID}`,
].join('\n'); // no trailing newline

const signature = await account.signMessage({ message });
const url = `${NODE}/api/evalpool/submissions?intent_id=${encodeURIComponent(INTENT)}&submitter=${account.address}`;
const headers = {
  'Content-Type': 'application/x-ndjson',
  'X-Evalpool-Signature': signature,
  'X-Evalpool-Nonce': nonce,
};

console.log(JSON.stringify({ submitter: account.address, intent: INTENT, rows: body.toString('utf8').trim().split('\n').length, bodySha, nonce, chainId: CHAIN_ID, dryRun: DRY_RUN }));
if (DRY_RUN) {
  console.log('--- message signed ---\n' + message + '\n--- signature ---\n' + signature);
  process.exit(0);
}

const res = await fetch(url, { method: 'POST', headers, body });
const text = await res.text();
console.log(`HTTP ${res.status}`);
try { console.log(JSON.stringify(JSON.parse(text), null, 2)); } catch { console.log(text); }
if (!res.ok) process.exit(1);
console.log(`\nCheck rows: GET ${NODE}/api/evalpool/submissions/mine?submitter=${account.address}`);
