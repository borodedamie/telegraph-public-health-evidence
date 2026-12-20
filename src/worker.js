// Cloudflare Workers entry. Reuses the exact same grounded intent handlers as
// the Node server (src/intents/*), which use only global fetch/AbortController/
// setTimeout — all available in the Workers runtime. The registered descriptor
// is bundled as a Text module so /miner.yaml serves byte-identical content.
//
//   GET|POST /research?question=...   RESEARCH_QUERY_GENERAL
//   GET|POST /factcheck?claim=...     FACT_CHECK_GENERAL
//   GET      /health | / | /ping | /miner.yaml
//
// Errors: 400 bad input, 502 the GHO API could not be read (never "no data").
import { InputError, UpstreamError } from './http.js';
import { research } from './intents/research.js';
import { factCheck } from './intents/factcheck.js';
import minerYaml from '../telegraph/miner.yaml';

const ROUTES = { '/research': research, '/factcheck': factCheck };
const MAX_BODY = 16 * 1024;

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

async function readInput(request, url) {
  const input = Object.fromEntries(url.searchParams);
  if (request.method !== 'POST') return input;
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw new InputError('request body is larger than 16 KB');
  if (!raw.trim()) return input;
  let body;
  try { body = JSON.parse(raw); } catch { throw new InputError('request body is not JSON'); }
  const flat = body?.params ?? body?.input ?? body;
  return { ...input, ...(typeof flat === 'object' && flat ? flat : {}) };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/ping') {
        return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
      }
      if (url.pathname === '/health') {
        return json(200, { status: 'ok', ok: true, name: 'Public Health Evidence', source: 'WHO Global Health Observatory (GHO) OData API' });
      }
      if (url.pathname === '/') {
        return json(200, {
          name: 'Public Health Evidence (WHO GHO coverage & incidence, denominator/revision-aware)',
          intents: { '/research': 'RESEARCH_QUERY_GENERAL', '/factcheck': 'FACT_CHECK_GENERAL' },
          source: 'WHO Global Health Observatory — https://ghoapi.azureedge.net/api/',
          health: '/health',
          descriptor: '/miner.yaml',
        });
      }
      if (url.pathname === '/miner.yaml') {
        return new Response(minerYaml, { headers: { 'content-type': 'application/yaml; charset=utf-8', 'cache-control': 'no-store' } });
      }
      const handler = ROUTES[url.pathname];
      if (!handler) return json(404, { error: 'NO_ROUTE', message: `no endpoint ${url.pathname}` });
      if (!['GET', 'POST'].includes(request.method)) return json(405, { error: 'METHOD', message: 'use GET or POST' });
      const input = await readInput(request, url);
      // Logged (Workers Logs) so the node's validation questions can be reviewed after a rejection.
      console.log(JSON.stringify({ path: url.pathname, q: String(input.question ?? input.claim ?? '').slice(0, 500) }));
      const out = await handler(input);
      console.log(JSON.stringify({ path: url.pathname, status: 200, brief: out.brief ?? out.verdict }));
      return json(200, out);
    } catch (err) {
      const message = err?.message ?? String(err);
      console.log(JSON.stringify({ path: url.pathname, error: message }));
      if (err instanceof InputError) return json(400, { error: 'INVALID_INPUT', message });
      if (err instanceof UpstreamError || err?.upstream) {
        return json(502, { error: 'UPSTREAM_UNAVAILABLE', message: `${message}. This is not a finding about the question.` });
      }
      return json(500, { error: 'INTERNAL', message });
    }
  },
};
