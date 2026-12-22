// Shared upstream access: timeouts, one retry on transient failure, a TTL cache.
// Mirrors the conventions of the euromed-evidence miner.

const UA = 'PublicHealthEvidence/1.0 (Telegraph miner; WHO GHO + English Wikipedia; +https://github.com/borodedamie/telegraph-public-health-evidence)';

export class UpstreamError extends Error {
  constructor(source, message) {
    super(`${source}: ${message}`);
    this.source = source;
    this.upstream = true;
  }
}

export class InputError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once(url, { method = 'GET', body, headers = {}, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      body,
      headers: { 'user-agent': UA, accept: 'application/json', ...headers },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function request(source, url, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await once(url, opts);
      if (res.status === 400 && opts.allow400) return res;
      if (res.status >= 500 || res.status === 429) {
        lastErr = new UpstreamError(source, `HTTP ${res.status}`);
        await sleep(600);
        continue;
      }
      if (!res.ok) throw new UpstreamError(source, `HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (err instanceof UpstreamError && !String(err.message).match(/HTTP 5|HTTP 429/)) throw err;
      lastErr = err instanceof UpstreamError ? err : new UpstreamError(source, err.name === 'AbortError' ? 'timed out' : err.message);
    }
  }
  throw lastErr;
}

export const getJson = async (source, url, opts) => (await request(source, url, opts)).json();

const store = new Map();
const MAX = 2000;

/** Memoise `run` under `key` for `ttlMs`. Concurrent callers share one in-flight promise. */
export function cached(key, ttlMs, run) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = Promise.resolve().then(run);
  store.set(key, { at: Date.now(), value });
  value.catch(() => store.delete(key));
  while (store.size > MAX) store.delete(store.keys().next().value);
  return value;
}

export function clearCache() {
  store.clear();
}

export const clip = (s, n) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
};