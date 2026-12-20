/**
 * Public Health Evidence: a grounded Telegraph miner for WHO GHO public-health
 * statistics (vaccination coverage, disease incidence), read live and keyless.
 *
 *   GET|POST /research?question=...   RESEARCH_QUERY_GENERAL
 *   GET|POST /factcheck?claim=...     FACT_CHECK_GENERAL
 *   GET      /health                  {status:"ok"}
 *   GET      /miner.yaml              the exact registered descriptor bytes
 *   GET      /                        small JSON index
 *   GET      /ping                    plain "ok" for uptime pingers
 *
 * Errors are real HTTP statuses with {error, message}: 400 bad input,
 * 502 the GHO API could not be read. An unreadable API is never "no data"/"false".
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { InputError, UpstreamError } from './http.js';
import { research } from './intents/research.js';
import { factCheck } from './intents/factcheck.js';

const ROUTES = {
  '/research': research,
  '/factcheck': factCheck,
};

const MAX_BODY = 16 * 1024;

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(json) });
  res.end(json);
}

async function readInput(req, url) {
  const input = Object.fromEntries(url.searchParams);
  if (req.method !== 'POST') return input;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY) throw new InputError('request body is larger than 16 KB');
  }
  if (!raw.trim()) return input;
  try {
    const body = JSON.parse(raw);
    const flat = body?.params ?? body?.input ?? body;
    return { ...input, ...(typeof flat === 'object' && flat ? flat : {}) };
  } catch {
    throw new InputError('request body is not JSON');
  }
}

function fail(res, err) {
  const message = err?.message ?? String(err);
  if (err instanceof InputError) return send(res, 400, { error: 'INVALID_INPUT', message });
  if (err instanceof UpstreamError || err?.upstream) {
    return send(res, 502, { error: 'UPSTREAM_UNAVAILABLE', message: `${message}. This is not a finding about the question.` });
  }
  console.error(err);
  return send(res, 500, { error: 'INTERNAL', message });
}

export function buildServer() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const t0 = Date.now();
    try {
      if (url.pathname === '/ping') {
        res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'content-length': 2 });
        return res.end('ok');
      }
      if (url.pathname === '/health') {
        return send(res, 200, { status: 'ok', ok: true, name: 'Public Health Evidence', source: 'WHO Global Health Observatory (GHO) OData API' });
      }
      if (url.pathname === '/') {
        return send(res, 200, {
          name: 'Public Health Evidence (WHO GHO coverage & incidence, denominator/revision-aware)',
          intents: { '/research': 'RESEARCH_QUERY_GENERAL', '/factcheck': 'FACT_CHECK_GENERAL' },
          source: 'WHO Global Health Observatory — https://ghoapi.azureedge.net/api/',
          health: '/health',
          descriptor: '/miner.yaml',
        });
      }
      if (url.pathname === '/miner.yaml') {
        const bytes = await readFile(new URL('../telegraph/miner.yaml', import.meta.url));
        res.writeHead(200, { 'content-type': 'application/yaml; charset=utf-8', 'content-length': bytes.length });
        return res.end(bytes);
      }
      const handler = ROUTES[url.pathname];
      if (!handler) return send(res, 404, { error: 'NO_ROUTE', message: `no endpoint ${url.pathname}` });
      if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'METHOD', message: 'use GET or POST' });
      const out = await handler(await readInput(req, url));
      send(res, 200, out);
    } catch (err) {
      fail(res, err);
    } finally {
      console.log(`${new Date().toISOString()} ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - t0}ms`);
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('server.js')) {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';
  buildServer().listen(port, host, () => console.log(`Public Health Evidence listening on http://${host}:${port}`));
}