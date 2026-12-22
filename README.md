# Public Health Evidence (WHO GHO coverage & incidence, denominator/revision-aware)

A focused, **grounded** [Telegraph](https://telegraphprotocol.com) miner for
**Season II Part 2, Mission 17 (Healthcare & Life Sciences)** — the
*"Public health and service access"* area, consumer outcome **05**: compare
published vaccination coverage / disease incidence across regions and periods,
with denominator / units / geography / revision comparability.

It reads the **WHO Global Health Observatory (GHO) OData API live at request
time**, keyless (no API key, no auth), and returns **actual numeric values**
with units, as-of / last-revision dates, uncertainty bounds, country / WHO
region, and explicit denominator / comparability caveats.

## The gap it fills

Outcome 05 has **no claimed miner**. The current rank-1 miner
`who-health-statistics-research` (#6373) is a generic wrapper that hallucinates
(it answered an EU clinical-trials question using WHO road-traffic data). This
miner is the opposite: **every number comes from a fetched GHO record**. When
data is absent it says so (`no GHO record found` / `Unverified`) — it never
invents a value and never returns a false negative. An unreadable API is an
error (HTTP 502), never "no data" / "false".

## Intents

| Intent | Endpoint | Param | Answer fields |
| --- | --- | --- | --- |
| `RESEARCH_QUERY_GENERAL` | `GET /research` | `question` | `answer`, `source_count`, `sources`, `brief` (≤ 80 chars) |
| `FACT_CHECK_GENERAL` | `GET /factcheck` | `claim` | `claim`, `verdict`, `reasoning`, `sources` |

`verdict` ∈ `True`, `Mostly True`, `Mixed`, `Misleading`, `Mostly False`,
`False`, `Unverified`. Right number with wrong denominator / units / year
framing → `Misleading`. A claim about an indicator / country / year the register
does not hold → `Unverified` (never `False` just because data is absent).

Other routes: `GET /health` → `{status:"ok"}`, `GET /miner.yaml` (the exact
registered descriptor bytes), `GET /` (JSON index), `GET /ping` (plain `ok`).

## Quickstart

```bash
npm install
npm test          # offline unit tests (fixtures, no network)
npm run validate  # YAML structure + live node intent/slug checks
npm start         # serves on PORT (default 8080)
# in another shell:
npm run test:live # live GHO calls against http://localhost:8080 (or BASE_URL=...)
```

Example:

```
GET /research?question=measles vaccination coverage in Nigeria in 2022
→ "Nigeria (NGA, WHO Africa Region): MCV1 measles vaccination coverage in 2022
   was 51% (last revised 2025-07-14). Comparability: coverage percentages are
   WHO/WUENIC estimates ... denominator is the target population of surviving
   infants ... crude reported counts are not incidence rates ... values are
   revised over time."
```

## Data source & licensing

- **WHO Global Health Observatory (GHO)** OData API:
  `https://ghoapi.azureedge.net/api/` — public, keyless.
- Indicator catalogue: `GET /Indicator?$filter=contains(IndicatorName,'measles')`.
- Data: `GET /<IndicatorCode>?$filter=SpatialDim eq 'NGA' and TimeDim eq 2022`.
  Some indicators use `SpatialDimValueCode` / `TimeDimValueCode`; the client
  detects the OData property error and retries with the alternate schema.
- Curated, live-verified codes: `WHS8_110` (MCV1 %), `MCV2` (MCV2 %),
  `WHS3_62` (measles reported cases), `WHS4_100` (DTP3 %), `WHS3_49` (polio
  cases), `WHS4_544` (polio IPVc coverage %), `MDG_0000000020` (TB incidence per
  100 000), `TB_e_mort_exc_tbhiv_num` / `MDG_0000000017` (TB deaths). (`poliov`
  and `mslv` hold no data in GHO any more.) Anything else is resolved through
  the live indicator catalogue (`contains(tolower(IndicatorName), ...)`), scored
  on whole-word overlap with the question; a pick with no data falls back to
  the runner-up.
- A question naming no place is answered for `GLOBAL` plus every WHO region.
  Every non-empty question gets a 200: the Telegraph node counts a 400 as "no
  answer" (registration #6547 was rejected 0/5 for exactly that).
- Each answer cites the **reproducible API query URL** that produced the value.
- WHO GHO data is public health statistics; see WHO's data usage / licensing
  terms. This miner adds no proprietary data.

Politeness: ~2 req/s rate limit, ~1800 s in-memory TTL cache, 20 s timeout, one
retry on transient failure.

## Registration (Sepolia testnet only)

`scripts/register.js` adapts the euromed-evidence conventions. **Testnet only;
test USDC has no value.** The wallet needs a little Sepolia ETH for gas.

```bash
# 1. mint test USDC + approve the bond (quoteMinerBond)
MINER_KEY=0x... PHASE=prep node scripts/register.js
# 2. register (verifies the Diamond address is still published on anjoman.ai,
#    and that the served YAML bytes == local file sha256)
MINER_KEY=0x... PHASE=register YAML_URL=https://<your-host>/miner.yaml node scripts/register.js
# DRY_RUN=1 simulates and sends nothing. PHASE=update + REGISTRATION_ID updates.
```

Constants: Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`, test USDC
`0xcc194e1a843B658526D0D5C431f670028582Ae17`, RPC
`https://ethereum-sepolia-rpc.publicnode.com`, intents
`RESEARCH_QUERY_GENERAL,FACT_CHECK_GENERAL`, price `10000` micro-USDC ($0.01).
The key is read from `MINER_KEY` and never printed.

Before registering, set `base_url` in `telegraph/miner.yaml` to your deployment
and update `docs.repository`, then redeploy so `/miner.yaml` serves the same
bytes.

## Deployment

### Cloudflare Workers (chosen path)

`src/worker.js` is the Workers entry; it reuses the same grounded intent
handlers as the Node server (they use only global `fetch`/`AbortController`/
`setTimeout`). `wrangler.toml` bundles `telegraph/miner.yaml` as a Text module so
`/miner.yaml` serves byte-identical content.

```bash
npm install
npm run deploy:dry   # bundle check (wrangler deploy --dry-run --outdir dist), no auth/deploy
npx wrangler login   # your Cloudflare account
npm run deploy       # publishes to https://publichealth-evidence.<your-subdomain>.workers.dev
```

After deploying, set `base_url` in `telegraph/miner.yaml` to your real
`*.workers.dev` URL and `docs.repository` to your repo, redeploy so `/miner.yaml`
serves the same bytes, then re-run `npm run validate`. Confirm the served YAML
hash matches the local file (the register script enforces this).

### Render / Docker (alternatives)

`render.yaml` (Render web service, Node 20, `npm start`, health check `/health`)
and `Dockerfile` (`node:20-slim`) run the Node server (`src/server.js`) unchanged.

## Evaluation pool material (Track 3)

`eval-pool/generate.mjs` builds preference pairs grounded in **live GHO records**
(reusing the miner's client). Every `truth`/`chosen` is built from an actual
fetched record; `rejected` answers illustrate real failure modes (fabricated
numbers, wrong denominator, no citation, absent-data-treated-as-false).
Provenance is `public_register` with a clean per-record GHO query URL, so rows
are `attested`. Coverage: true/false value claims, denominator traps
(count vs rate → Misleading), absent-year → Unverified, MCV1/MCV2 dose
confusion, and cross-country comparability.

```bash
node eval-pool/generate.mjs        # writes fact_check.jsonl + research_query.jsonl
# submit (no fee/bond; rows credited to the signing address; Sepolia chain 11155111):
CONTRIBUTOR_KEY=0x... INTENT=FACT_CHECK_GENERAL    FILE=eval-pool/fact_check.jsonl    node eval-pool/submit.mjs
CONTRIBUTOR_KEY=0x... INTENT=RESEARCH_QUERY_GENERAL FILE=eval-pool/research_query.jsonl node eval-pool/submit.mjs
# DRY_RUN=1 signs but sends nothing. Check afterwards:
# GET https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=<addr>
```

The signature is EIP-191 `personal_sign` over the exact 5-line message
(`Telegraph eval-pool submission v1` / intent / body_sha256 / nonce / chain_id);
the body is sent as raw `application/x-ndjson` bytes. Each `preference_pair` row
carries a `truth` (the judge reads its first 700 chars).

## Limitations

- `question` ≤ 1000 chars; `claim` ≤ 600 chars.
- Deterministic keyword parsing (no LLM). Name a disease/measure and a country
  (or WHO region); years optional (defaults to the latest available).
- Covers the curated public-health indicators above; not every GHO series.
- Does **not** cover clinical trials or drug labels.

## Safety boundary

Public **aggregate** statistics only, for research and comparison. **Not medical
advice**: no diagnosis, dosing or treatment guidance, and no personal medical
data. Absent data is reported as not-found / `Unverified`, never fabricated.