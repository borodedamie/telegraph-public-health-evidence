# Track 2 — FACT_CHECK evaluator adapter runbook (deferred training)

Training is **deferred**: it needs **Linux x86_64, Python 3.10+, Go 1.25.7+, a C
compiler, and a GPU (recommended)** to train the 435M-parameter MiniCheck
foundation LoRA. This macOS machine is not the training host. Spin up a Linux GPU
box (or use the kit on a Linux machine), then follow this runbook.

The kit is the sibling repo **`telegraph-wasm-baseline`** (the official Telegraph
Evaluator Adapter Kit). The adapter is registered on the **family prefix
`FACT_CHECK`** (not `FACT_CHECK_GENERAL`), class `judgment`, `lora-v2`,
`max-tokens 512`, foundation identity
`ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726`.

## 0. Before training — check the incumbent (important)

A challenger adapter competes against the **live adapter on `FACT_CHECK`**, or
the **foundation's own score** when there is none, on the same hidden pairs, and
must win **at least 2 more pairs** than that opponent. `FACT_CHECK_GENERAL`
already has ~24 miners and likely an incumbent adapter. Check the current
champion and its score before investing in training:

- `GET https://devnode.telegraphprotocol.com/engine/v1/intents/FACT_CHECK_GENERAL`
- the Anjoman eval page: `https://anjoman.ai/dashboard/eval?intent=FACT_CHECK_GENERAL`

If a strong incumbent exists, the adapter must measurably beat it on public-health
denominator/revision/absent-data cases — our niche. If `FACT_CHECK` has no
champion, the bar is the foundation's own score (easier).

## 1. Data

`adapter/pairs.jsonl` (43 train) + `adapter/heldout.jsonl` (10) are derived from
the grounded FACT_CHECK pool rows (`{prompt, truth, chosen, rejected}`). **This is
a seed set.** Expand it with more diverse grounded pairs before training (extend
`eval-pool/generate.mjs`): the kit quality gate warns if a rule that just picks
the answer closest to the reference already solves the data, and checks held-out
ordering accuracy. Aim for enough representative + edge-condition pairs
(denominator traps, absent-year Unverified, dose confusion, revisions) to pass.

Regenerate after expanding the pool:

```bash
node eval-pool/generate.mjs && node adapter/prep-data.mjs
```

## 2. Set up the kit (on the Linux GPU box)

```bash
cd telegraph-wasm-baseline
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt          # GPU: install a CUDA-enabled PyTorch build
go build -o adapterbuild ./cmd/adapterbuild
go build -o adapterexec  ./cmd/adapterexec
bash scripts/download-foundation.sh foundation --training-base
```

Copy `adapter/pairs.jsonl` + `adapter/heldout.jsonl` from this repo to the box.

## 3. Quality gate, then train

```bash
python -m float_runtime.train_adapter --intent FACT_CHECK --data pairs.jsonl --check-data
python -m float_runtime.train_adapter --intent FACT_CHECK --data pairs.jsonl --out runs/FACT_CHECK
```

Defaults: query/value LoRA rank 8, alpha 16, two-class classifier; pairwise reward
`logit[1] - logit[0]`. Input is the node's exact `### Task / ### Reference /
### Answer` render cut to 512 tokens. A local training PASS does **not** qualify
the adapter for network use.

## 4. Export the lora-v2 package

```bash
python tools/minicheck/export_adapter.py \
  --peft runs/FACT_CHECK/adapter \
  --manifest foundation/foundation.json \
  --class judgment --intent FACT_CHECK --max-tokens 512 \
  --out runs/FACT_CHECK/FACT_CHECK.safetensors
```

## 5. Validate + smoke-score the actual package (bit-identical twice)

```bash
./adapterbuild lora \
  --intent FACT_CHECK \
  --package runs/FACT_CHECK/FACT_CHECK.safetensors \
  --foundation foundation/foundation.json \
  --score \
  --engine foundation/foundation_engine.wasm \
  --engine-hash 7927d9c857e575ac21b3f2a7b6d5b2fa0d1af8f2c8dd68ef75078ff56ef9a5e8
```

Prints the artifact's **Ethereum Keccak-256** (register this; NIST SHA3-256 is
different), SHA-256 and validation manifest.

## 6. Serve the runnable endpoint (public HTTPS, keep up during validation)

```bash
export FOUNDATION_MODEL_PATH="$PWD/foundation/foundation.json"
export FOUNDATION_MODEL_HASH=ec915083f2861de46875bfafee1a9c93070d81d71a91cb22689a4adb4705b726
export FOUNDATION_MODEL_VERSION=minicheck-deberta-v3-large
export FOUNDATION_ENGINE_WASM_PATH="$PWD/foundation/foundation_engine.wasm"
export FOUNDATION_ENGINE_WASM_HASH=7927d9c857e575ac21b3f2a7b6d5b2fa0d1af8f2c8dd68ef75078ff56ef9a5e8
./adapterexec --package runs/FACT_CHECK/FACT_CHECK.safetensors --listen 127.0.0.1:8080
```

`POST /runnable {"batch":[{"tokens":[...]}]}` → one raw-F32 `score` per item.
Put it behind a public HTTPS reverse proxy; validators compare its results with
their own execution of the downloaded artifact.

## 7. Host + register

Host the immutable `.safetensors` at an HTTPS/IPFS URL. `registerWasm` with its
**Keccak-256**, the family prefix `FACT_CHECK`, your fee address and runnable URL
(Sepolia). Follow the kit's registration guide for network addresses, bond and
transaction examples. Registration is followed by compatibility checks and the
hidden competition (must beat the opponent by ≥2 pairs). An on-chain registration
alone does **not** make the adapter Active.

## Evidence to capture for /submit

Versioned artifact + Keccak-256, `adapterbuild --score` manifest, held-out
ordering accuracy, the incumbent/foundation baseline comparison under equivalent
conditions, runnable URL, and the registration tx. Keep private evaluation
material out of public comments.
