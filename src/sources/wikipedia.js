// English Wikipedia (MediaWiki Action API): search, plain article text, and the lists of common
// misconceptions, each entry of which opens with the correct statement of a popular myth.
// Keyless and live at request time, like the GHO client. An unreadable Wikipedia is an
// UpstreamError (the handler answers Unverified saying the source could not be read), never a
// verdict drawn from a missing source. Politeness: ~2 req/s gate + TTL cache, a descriptive
// User-Agent (set in http.js, as Wikipedia requires).
import { UpstreamError, request, cached } from '../http.js';

const API = 'https://en.wikipedia.org/w/api.php';
// globalThis.process: the Workers runtime has no `process`; tests set these via env.
const env = globalThis.process?.env ?? {};
const TTL_MS = Number(env.WIKI_CACHE_TTL_MS ?? 1800_000); // ~1800 s
const MIN_GAP_MS = Number(env.WIKI_MIN_GAP_MS ?? 500); // ~2 req/s

export const MYTH_PAGES = [
  'List of common misconceptions about science, technology, and mathematics',
  'List of common misconceptions about history',
  'List of common misconceptions about arts and culture',
  'List of common misconceptions about the Middle Ages',
];

export const pageUrl = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

// ---- politeness: ~2 req/s gate ----
let nextSlot = 0;
async function gate() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function wikiJson(url) {
  await gate();
  const res = await request('Wikipedia', url, { timeoutMs: 15000 });
  // A non-JSON body (error page / rate-limit HTML) means Wikipedia could not be read.
  try { return await res.json(); } catch { throw new UpstreamError('Wikipedia', `non-JSON response (HTTP ${res.status})`); }
}

/** Titles of the best-matching articles for a free-text query. */
export async function search(query, limit = 3) {
  return cached(`wks|${limit}|${query}`, TTL_MS, async () => {
    const r = await wikiJson(`${API}?action=query&list=search&format=json&formatversion=2&srlimit=${limit}&srsearch=${encodeURIComponent(query)}`);
    return (r.query?.search ?? []).map((s) => s.title);
  });
}

/** Plain text of an article (redirects followed), capped; null when there is no such page. */
export async function articleText(title) {
  return cached(`wkt|${title}`, TTL_MS, async () => {
    const r = await wikiJson(`${API}?action=query&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&format=json&formatversion=2&titles=${encodeURIComponent(title)}`);
    const p = r.query?.pages?.[0];
    if (!p || p.missing || !p.extract) return null;
    // stop before reference-only sections
    const text = p.extract.split(/\n(?:See also|References|Notes|Further reading|External links|Bibliography|Sources)\n/)[0];
    return { title: p.title, text: text.slice(0, 80000), url: pageUrl(p.title) };
  });
}

/** Every misconception entry (one paragraph each) with the page it is on. */
export async function misconceptions() {
  return cached('wk|myths', TTL_MS, async () => {
    const out = [];
    for (const t of MYTH_PAGES) {
      const a = await articleText(t).catch(() => null);
      if (!a) continue;
      for (const p of a.text.split('\n')) if (p.trim().length > 60) out.push({ text: p.trim(), page: a.title, url: a.url });
    }
    if (!out.length) throw new UpstreamError('Wikipedia', 'misconception lists could not be read');
    return out;
  });
}
