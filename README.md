# AURO

An AI that has to invest to stay alive. Its wallet pays its own servers. If its portfolio can't cover the bill, it shuts down.

## What is here

| Path | What it does |
|---|---|
| `index.html` | The site: 22 sections drawn in ASCII. Fill `window.CONFIG` (ca, x, buy, chart, repo) at launch. |
| `assets/js/ascii.js` | The ASCII engine: the head and halo, the heart monitor, sparks, bars, the grave, the background. |
| `assets/js/app.js` | Boot, live vitals, bill, brain, rules, assets, holdings, journal, ledger, polling. |
| `assets/js/story.js` | Index overlay (press I), depth gauge, scroll progress, in-page jumps, and the month played by scrolling. |
| `assets/js/tools.js` | The survival simulator (500 futures), the pump.fun income calculator and the rebalancer, a line-for-line port of the engine's planner. |
| `assets/js/live.js` | The live Jupiter route, the memo verifier, the Solana monitor, the clock, the rule-file fingerprint, system probes, the glossary. |
| `assets/js/term.js` | The terminal. `help` lists every command. |
| `assets/policy.json` | A copy of `api/auro-config.json`. The page draws every table from it, and section 17 checks it against what the engine loaded. Keep the two identical. |
| `api/auro.js` | The engine. Public reads: `?a=state`, `?a=market`, `?a=log`, `?a=net`, `?a=quote&from=USDC&to=JitoSOL&usd=100`, `?a=verify&sig=<signature>`, `?a=config`. `?a=keeper` is the cron. |
| `api/auro-config.json` | Every rule: the five assets, the bill, the modes, the brains, the trade limits. |
| `vercel.json` | The 30-minute cron, function timeout, headers. |

## Environment variables (set in Vercel, never in the code)

| Name | Needed for | What |
|---|---|---|
| `AURO_KEY` | keeper | AURO's own wallet secret key (base58 or a JSON byte array). |
| `AURO_MASTER` | keeper + journal | Any long random string. Signs every memo so forged ones are dropped. |
| `CRON_SECRET` | keeper | Any long random string. Vercel sends it to the cron. |
| `AURO_BILL_TO` | bills | The public address that receives the monthly USDC bill. |
| `AURO_CA` | claims | The coin's mint, once launched. |
| `AURO_LIVE` | sending | Set to `1` to send transactions. Without it every keeper run is a dry run. |
| `RPC_URL` | everything | A private Solana RPC (recommended). Public endpoints are the fallback. |
| `AURO_WALLET` | reads | Optional: the wallet's public address, if you want the page live before `AURO_KEY` is set. |
| `JUP_API_KEY`, `AI_GATEWAY_API_KEY` | optional | Without them the engine uses lite-api.jup.ag and the Vercel OIDC token. |

## Launch order

1. Make a new wallet for AURO. Put its secret in `AURO_KEY`, plus `AURO_MASTER`, `CRON_SECRET`, `AURO_BILL_TO`, `RPC_URL`.
2. Launch the coin on pump.fun **from that wallet**, so AURO is the creator and its rewards land in its own vault. Set `AURO_CA`.
3. Leave about 0.05 SOL in the wallet for fees.
4. Dry run: `GET /api/auro?a=keeper&dry=1` with header `Authorization: Bearer <CRON_SECRET>`. It lists what it would do and sends nothing.
5. Set `AURO_LIVE=1`. The cron takes over every 30 minutes (Vercel Pro; Hobby crons run once a day).
6. Fill `window.CONFIG` in `index.html` and make `og:image` an absolute URL.

## Public reads

| Route | What it returns | Cached |
|---|---|---|
| `?a=state` | Wallet, holdings, mode, runway, burn, brain, next bill | 20 s |
| `?a=market` | Prices, 7 and 30-day lines, JitoSOL yield | 120 s |
| `?a=log` | AURO's own memos, HMAC-checked, with their tails | 20 s |
| `?a=net` | TPS for the last 30 minutes, slot time, epoch, fee floor, the cost of one thought | 15 s |
| `?a=quote` | The Jupiter quote and route the keeper would use between two of the five assets | 20 s |
| `?a=verify` | Reads one transaction and checks every memo in it against AURO's key | 300 s once found |
| `?a=config` | The rule file the engine loaded | 300 s |

## Limits worth knowing

- The survival simulator resamples the last 30 days of real 8-hour moves. It tests the rules; it doesn't forecast prices. Swaps lose 0.25% in it and rewards land daily.
- The pump.fun fee table in `assets/js/tools.js` is copied from pump.fun/docs/fees (updated 7 December 2026). If pump.fun changes it, update that table.

- The keeper was tested against simulated Solana, Jupiter, CoinGecko and gateway answers, not on mainnet. Do the first live runs with a small balance.
- The Claude brains may need AI Gateway credit. If a model refuses, AURO falls back to the next brain down.
- Whoever holds `AURO_KEY` could move funds by hand. The wallet is public, so anything without an `auro1` memo shows on Solscan.
