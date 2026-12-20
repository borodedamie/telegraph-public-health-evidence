// Boots the real Cloudflare Worker under workerd via `wrangler dev` (same
// wrangler.toml as deploy). Catches what Node-only tests cannot: Node globals at
// module load (e.g. `process`), bundling and the Text-module /miner.yaml rule.
// Offline: only routes that answer before any GHO call are exercised.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';

let proc;
let base;

const freePort = () => new Promise((resolve) => {
  const srv = createServer().listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

before(async () => {
  const [port, inspector] = [await freePort(), await freePort()];
  base = `http://127.0.0.1:${port}`;
  // Run wrangler's bin directly in its own process group (not via npx) so `after`
  // can kill wrangler AND its workerd child; a surviving child holds the test's
  // pipes open and hangs the runner (it did on Linux CI).
  const wrangler = new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url).pathname;
  proc = spawn(process.execPath, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(inspector)], {
    cwd: new URL('..', import.meta.url).pathname,
    detached: true,
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`wrangler dev did not become ready:\n${log}`)), 90_000);
    const onData = (d) => {
      log += d;
      if (/Ready on/.test(log)) { clearTimeout(timer); resolve(); }
      if (/ERROR/.test(log)) { clearTimeout(timer); reject(new Error(`wrangler dev failed:\n${log}`)); }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`wrangler dev exited ${code}:\n${log}`)); });
  });
}, { timeout: 120_000 });

after(() => {
  if (!proc) return;
  try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* already gone */ }
  proc.stdout.destroy();
  proc.stderr.destroy();
  proc.unref();
});

const get = (path, init) => fetch(`${base}${path}`, init);

test('worker boots and /health answers', async () => {
  const res = await get('/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('worker serves /miner.yaml byte-identical to the local descriptor', async () => {
  const res = await get('/miner.yaml');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), readFileSync(new URL('../telegraph/miner.yaml', import.meta.url), 'utf8'));
});

test('worker /research empty question => 400', async () => {
  const res = await get('/research?question=');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'INVALID_INPUT');
});

test('worker /factcheck unresolvable claim => Unverified via POST JSON', async () => {
  const res = await get('/factcheck', { method: 'POST', body: JSON.stringify({ claim: 'Vitamin C cures measles.' }) });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).verdict, 'Unverified');
});

test('worker unknown route => 404', async () => {
  assert.equal((await get('/nope')).status, 404);
});
