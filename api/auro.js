// AURO engine: one Vercel function.
// AURO is an AI with a wallet. Its creator rewards land in that wallet. It invests them by fixed survival rules,
// pays its own server bill every month in USDC to a public address, and writes every thought on-chain as a memo.
// If the portfolio can't cover the bill, it pays what it can and shuts down. The chain is the log; there is no database.
'use strict';
const { Connection, PublicKey, Keypair, ComputeBudgetProgram, Transaction, TransactionInstruction, TransactionMessage, VersionedTransaction } = require('@solana/web3.js');
const SPL = require('@solana/spl-token');
const bs58 = (m => m.default || m)(require('bs58'));
const crypto = require('crypto');
const CFG = require('./auro-config.json');
let _pump = null; const pump = () => _pump || (_pump = require('@pump-fun/pump-sdk')); // heavy: only loaded once a coin exists

// ---------------------------------------------------------------- environment
const ENV = process.env;
const RPCS = [ENV.RPC_URL, ...(ENV.RPC_ONLY ? [] : ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'])].filter(Boolean);
const JUP = ENV.JUP_BASE || (ENV.JUP_API_KEY ? 'https://api.jup.ag' : 'https://lite-api.jup.ag');
const JUP_H = ENV.JUP_API_KEY ? { 'x-api-key': ENV.JUP_API_KEY } : {};
const CG = ENV.CG_BASE || 'https://api.coingecko.com/api/v3';
const SANCTUM = ENV.SANCTUM_BASE || 'https://extra-api.sanctum.so';
const JITO = ENV.JITO_BASE || 'https://kobe.mainnet.jito.network';
const AI_URL = ENV.AI_GATEWAY_URL || 'https://ai-gateway.vercel.sh/v1/chat/completions';
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const SOL = 'So11111111111111111111111111111111111111112';
const A = CFG.assets, BY = Object.fromEntries(A.map(a => [a.sym, a])), BYMINT = Object.fromEntries(A.map(a => [a.mint, a]));
const CASH = A.find(a => a.role === 'cash'), YIELD = A.find(a => a.role === 'yield'), GROWTH = A.filter(a => a.role === 'growth');
const T = CFG.trade, K = CFG.keeper;
const LIVE = () => ENV.AURO_LIVE === '1';
const DAY = 86400e3;

// ---------------------------------------------------------------- small helpers
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = (s, n = 200) => String(s == null ? '' : s).replace(/[\u0000-\u001f#|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const httpErr = (code, msg) => Object.assign(new Error(msg), { code });
const r2 = n => Math.round(n * 100) / 100;
const cache = new Map();
function memo(k, ttl, fn) { const c = cache.get(k); if (c && Date.now() - c.t < ttl) return c.p; const p = Promise.resolve().then(fn); cache.set(k, { t: Date.now(), p }); p.catch(() => cache.delete(k)); if (cache.size > 500) cache.delete(cache.keys().next().value); return p; }
async function rpcFetch(url, opts) { let last = null; for (let round = 0; round < 2; round++) { for (const u of RPCS) { try { const r = await fetch(u, { ...opts, signal: AbortSignal.timeout(15000) }); if (r.status === 429 || r.status === 401 || r.status === 403 || r.status >= 500) { last = r; continue; } return r; } catch (e) { last = e; } } await sleep(400); } if (last instanceof Error) throw last; return last; }
const conn = new Connection(RPCS[0] || 'https://api.mainnet-beta.solana.com', { commitment: 'confirmed', fetch: rpcFetch, disableRetryOnRateLimit: true });
async function rpc(method, params) { const r = await rpcFetch(RPCS[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error(`${method}: ${j.error.message || 'rpc error'}`); return j.result; }
async function getJ(url, ms = 9000, headers = {}) { for (let k = 0; k < 3; k++) { let r; try { r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json', ...headers } }); } catch (e) { if (k === 2) throw new Error(url.split('/')[2] + ' did not answer'); await sleep(500); continue; } if (r.status === 429 && k < 2) { await sleep(1100 * (k + 1)); continue; } if (!r.ok) throw new Error(url.split('/')[2] + ' answered ' + r.status); return r.json(); } }
async function postJ(url, b, ms = 12000, headers = {}) { const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(b) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j && (j.error || j.message)) || url.split('/')[2] + ' answered ' + r.status); return j; }

// ---------------------------------------------------------------- keys. AURO_KEY is the AI's own wallet (base58 or a JSON byte array). Only the keeper needs it.
function keypair() { const s = (ENV.AURO_KEY || '').trim(); if (!s) return null; try { return Keypair.fromSecretKey(s.startsWith('[') ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s)); } catch { return null; } }
function walletAddr() { const kp = keypair(); if (kp) return kp.publicKey.toBase58(); const w = (ENV.AURO_WALLET || '').trim(); try { return w ? new PublicKey(w).toBase58() : null; } catch { return null; } }
function addr(s) { try { return s ? new PublicKey(String(s).trim()).toBase58() : null; } catch { return null; } }

// ---------------------------------------------------------------- the memo ledger. Format: "auro1 <op> k=v k=v | free text #<hmac>".
// The HMAC (under AURO_MASTER) lets the site tell AURO's own lines from anyone else's memo that mentions its wallet.
const SECRET = () => ENV.AURO_MASTER || '';
const hmac = s => crypto.createHmac('sha256', SECRET()).update(s).digest('hex').slice(0, 10);
const signMemo = s => `${s} #${hmac(s)}`;
const memoTexts = m => String(m || '').split(/;\s*(?=\[\d+\])/).map(x => x.replace(/^\[\d+\]\s*/, '').trim()).filter(Boolean);
function parseMemo(t) {
  t = String(t || '').trim(); if (!t.startsWith('auro1 ')) return null; const h = t.match(/\s#([0-9a-f]{10})$/); if (!h) return null;
  const core = t.slice(0, h.index); if (!SECRET() || hmac(core) !== h[1]) return null;
  const bar = core.indexOf(' | '), head = bar >= 0 ? core.slice(0, bar) : core, text = bar >= 0 ? core.slice(bar + 3) : '';
  const parts = head.split(' ').slice(1), op = parts.shift(), kv = {}; for (const p of parts) { const i = p.indexOf('='); if (i > 0) kv[p.slice(0, i)] = p.slice(i + 1); }
  return { op, kv, text, hmac: h[1] };
}
const memoIx = (signer, text) => new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, 'utf8') });
async function walletLog(address, limit = 600) {
  return memo('log:' + address + ':' + limit, 15e3, async () => {
    const sigs = await rpc('getSignaturesForAddress', [address, { limit }]); const L = [];
    for (const s of sigs || []) for (const t of memoTexts(s.memo)) { const m = parseMemo(t); if (m) L.push({ ...m, sig: s.signature, time: s.blockTime ? s.blockTime * 1000 : null, err: !!s.err }); }
    return L.filter(x => !x.err);
  });
}

// ---------------------------------------------------------------- market data: prices (Jupiter), 7-day history (CoinGecko), JitoSOL yield (Sanctum, then Jito)
async function prices() {
  return memo('px', 20e3, async () => {
    const out = {}; try { const j = await getJ(`${JUP}/price/v3?ids=${A.map(a => a.mint).join(',')}`, 8000, JUP_H); for (const a of A) { const v = j && j[a.mint]; if (v && v.usdPrice != null) out[a.sym] = { usd: +v.usdPrice, ch24: v.priceChange24h == null ? null : +v.priceChange24h, src: 'jupiter' }; } } catch { }
    const miss = A.filter(a => !out[a.sym]); if (miss.length) { try { const j = await getJ(`${CG}/simple/price?ids=${miss.map(a => a.cg).join(',')}&vs_currencies=usd&include_24hr_change=true`); for (const a of miss) { const v = j && j[a.cg]; if (v && v.usd != null) out[a.sym] = { usd: +v.usd, ch24: v.usd_24h_change == null ? null : +v.usd_24h_change, src: 'coingecko' }; } } catch { } }
    return out;
  });
}
// one CoinGecko call per asset: 30 days of hourly prices. The 7-day line is the last 168 hours; the 30-day line feeds the survival simulator.
const sample = (P, n) => { if (P.length < 2) return []; const step = (P.length - 1) / (n - 1); return Array.from({ length: n }, (_, i) => +P[Math.round(i * step)][1]); };
async function history(a) { return memo('h:' + a.cg, 600e3, async () => { const j = await getJ(`${CG}/coins/${a.cg}/market_chart?vs_currency=usd&days=30`, 9000); const P = (j && j.prices) || []; if (P.length < 24) return { d7: [], d30: [] }; return { d7: sample(P.slice(-169), 56), d30: sample(P, 91) }; }); }
async function jitoApy() {
  return memo('apy', 1800e3, async () => {
    try { const j = await getJ(`${SANCTUM}/v1/apy/latest?lst=${YIELD.mint}`, 7000); const v = j && j.apys && j.apys[YIELD.mint]; if (v != null && isFinite(v)) return { apy: +v, src: 'sanctum' }; } catch { }
    try { const j = await getJ(`${JITO}/api/v1/stake_pool_stats`, 7000); const L = (j && j.apy) || []; const v = L.length ? L[L.length - 1].data : null; if (v != null && isFinite(v)) return { apy: +v, src: 'jito' }; } catch { }
    return { apy: null, src: null };
  });
}
async function market() {
  const [px, apy] = await Promise.all([prices(), jitoApy()]);
  const hist = await Promise.all(A.map(a => history(a).catch(() => ({ d7: [], d30: [] }))));
  const assets = A.map((a, i) => { const h = hist[i]; return { sym: a.sym, name: a.name, mint: a.mint, role: a.role, why: a.why, usd: px[a.sym] ? px[a.sym].usd : null, ch24: px[a.sym] ? px[a.sym].ch24 : null, spark: h.d7, spark30: h.d30, ch7: h.d7.length > 1 ? (h.d7[h.d7.length - 1] / h.d7[0] - 1) * 100 : null, ch30: h.d30.length > 1 ? (h.d30[h.d30.length - 1] / h.d30[0] - 1) * 100 : null, apy: a.role === 'yield' ? apy.apy : null }; });
  return { assets, solUsd: px.SOL ? px.SOL.usd : null, src: { prices: px.SOL ? px.SOL.src : null, history: assets.some(x => x.spark.length) ? 'coingecko' : null, yield: apy.src }, updated: Date.now() };
}

// ---------------------------------------------------------------- the survival math (the site renders the same functions from the same config)
const tierOf = n => CFG.tiers.find(t => t.tier === n) || CFG.tiers[CFG.tiers.length - 1];
function thoughtUsd(t) { return (CFG.thought.inTokens * t.inUsdPerM + CFG.thought.outTokens * t.outUsdPerM) / 1e6; }
function burn(mode, solUsd) { const t = tierOf(mode.tier); const host = (CFG.bill.hostingUsd + (CFG.bill.rpcUsd || 0)) * 12 / 365; const think = t.perDay * thoughtUsd(t); const fees = solUsd ? t.perDay * CFG.thought.lamportsPerTx / 1e9 * solUsd : 0; return { host, think, fees, perDay: host + think + fees }; }
function pickMode(valueUsd, solUsd) { for (const m of CFG.modes) { const b = burn(m, solUsd).perDay; const days = valueUsd / b; if (days >= m.minDays) return { mode: m, days, burn: b }; } const m = CFG.modes[CFG.modes.length - 1]; const b = burn(m, solUsd).perDay; return { mode: m, days: valueUsd / b, burn: b }; }
const monthKey = ms => new Date(ms).toISOString().slice(0, 7);
function nextBill(now = Date.now()) { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, CFG.bill.dayOfMonth); }
function prevMonth(now = Date.now()) { const d = new Date(now); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7); }

// ---------------------------------------------------------------- vital signs
async function holdings(me) {
  const [lamports, a1, a2] = await Promise.all([conn.getBalance(me), conn.getParsedTokenAccountsByOwner(me, { programId: SPL.TOKEN_PROGRAM_ID }), conn.getParsedTokenAccountsByOwner(me, { programId: SPL.TOKEN_2022_PROGRAM_ID })]);
  const held = {}; for (const x of [...a1.value, ...a2.value]) { const i = x.account.data.parsed.info; const a = BYMINT[i.mint]; if (!a || a.sym === 'SOL') continue; const h = held[a.sym] || (held[a.sym] = { raw: 0n, ui: 0 }); h.raw += BigInt(i.tokenAmount.amount); h.ui += +i.tokenAmount.uiAmount || 0; }
  const solFree = Math.max(0, lamports / 1e9 - T.gasReserveSol); held.SOL = { raw: BigInt(Math.max(0, lamports - Math.round(T.gasReserveSol * 1e9))), ui: solFree, lamports };
  return held;
}
async function unclaimedSol(me) { if (!ENV.AURO_CA) return 0; try { const P = pump(); return +(await new P.OnlinePumpSdk(conn).getCreatorVaultBalanceBothPrograms(me)).toString() / 1e9; } catch { return 0; } }
async function state() {
  const address = walletAddr(); const px = await prices(); const solUsd = px.SOL ? px.SOL.usd : null;
  const base = { name: CFG.name, ca: addr(ENV.AURO_CA), billTo: addr(ENV.AURO_BILL_TO), solUsd, priced: !!solUsd, nextBill: nextBill(), updated: Date.now() };
  if (!address) return { ...base, wallet: null, born: false, status: 'unborn' };
  const me = new PublicKey(address);
  const [held, log, unclaimed] = await Promise.all([holdings(me), walletLog(address), unclaimedSol(me)]);
  const rows = A.map(a => { const h = held[a.sym] || { ui: 0 }; const p = px[a.sym] ? px[a.sym].usd : null; return { sym: a.sym, role: a.role, amount: h.ui, usd: p == null ? null : h.ui * p }; });
  const priced = rows.every(r => r.usd != null || r.amount === 0); const valueUsd = rows.reduce((s, r) => s + (r.usd || 0), 0);
  for (const r of rows) r.pct = valueUsd > 0 && r.usd != null ? r.usd / valueUsd * 100 : 0;
  const life = log.filter(x => x.op === 'born' || x.op === 'death' || x.op === 'revive'); const bornAt = (log.filter(x => x.op === 'born').pop() || {}).time || null;
  const lastLife = life[0] || null; const dead = !!(lastLife && lastLife.op === 'death');
  const pm = pickMode(valueUsd, solUsd); const tier = tierOf(dead ? -1 : pm.mode.tier);
  const thoughts = log.filter(x => x.op === 'think'); const month = monthKey(Date.now());
  const thinkMonth = thoughts.filter(x => x.time && monthKey(x.time) === month).reduce((s, x) => s + (+x.kv.c || 0), 0);
  const bills = log.filter(x => x.op === 'bill'); const lastBill = bills[0] || null;
  const daysLeftInMonth = Math.max(0, (nextBill() - Date.now()) / DAY);
  const estimate = CFG.bill.hostingUsd + (CFG.bill.rpcUsd || 0) + thinkMonth + (dead ? 0 : daysLeftInMonth * tier.perDay * thoughtUsd(tier));
  const t0 = thoughts[0] || null;
  return {
    ...base, wallet: address, born: !!bornAt, bornAt, dead, status: dead ? 'dead' : bornAt ? 'alive' : 'waking', priced,
    valueUsd: r2(valueUsd), holdings: rows, unclaimedSol: unclaimed, solFree: held.SOL ? held.SOL.ui : 0,
    mode: dead ? null : pm.mode.id, runwayDays: dead ? 0 : (isFinite(pm.days) ? Math.floor(pm.days * 10) / 10 : null), burnPerDay: r2(pm.burn * 1000) / 1000,
    tier: dead ? null : { tier: tier.tier, name: tier.name, model: tier.model, label: tier.label, perDay: tier.perDay, perThought: thoughtUsd(tier) },
    bill: { due: nextBill(), estimateUsd: r2(estimate), thinkingThisMonthUsd: Math.round(thinkMonth * 1e4) / 1e4, last: lastBill ? { month: lastBill.kv.m, usd: +lastBill.kv.usd, sig: lastBill.sig, time: lastBill.time } : null },
    counts: { thoughts: thoughts.length, trades: log.filter(x => x.op === 'trade').length, bills: bills.length, claims: log.filter(x => x.op === 'claim').length },
    lastThought: t0 ? { text: t0.text, model: t0.kv.m, cost: +t0.kv.c || 0, time: t0.time, sig: t0.sig } : null,
  };
}

// ---------------------------------------------------------------- sending as AURO
const cuLimit = units => ComputeBudgetProgram.setComputeUnitLimit({ units });
const cuPrice = micro => ComputeBudgetProgram.setComputeUnitPrice({ microLamports: micro });
const toIx = i => new TransactionInstruction({ programId: new PublicKey(i.programId), keys: i.accounts.map(a => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })), data: Buffer.from(i.data, 'base64') });
async function confirm(sig, ms = 30000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = await rpc('getSignatureStatuses', [[sig], { searchTransactionHistory: false }]).catch(() => null); const v = r && r.value && r.value[0]; if (v) { if (v.err) throw new Error('transaction failed: ' + JSON.stringify(v.err)); if (v.confirmationStatus === 'confirmed' || v.confirmationStatus === 'finalized') return sig; } await sleep(1200); } throw new Error('not confirmed in time: ' + sig); }
async function sendLegacy(kp, ixs, units = 60000) { const { blockhash } = await conn.getLatestBlockhash('confirmed'); const t = new Transaction({ feePayer: kp.publicKey, recentBlockhash: blockhash }); t.add(cuLimit(units), cuPrice(K.cuPriceMicroLamports), ...ixs); t.sign(kp); const sig = await rpc('sendTransaction', [Buffer.from(t.serialize()).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]); return confirm(sig); }
async function alts(addrs) { const L = []; for (const a of addrs) { const r = await conn.getAddressLookupTable(new PublicKey(a)); if (r && r.value) L.push(r.value); } return L; }
const jupQuote = (inMint, outMint, amount) => getJ(`${JUP}/swap/v1/quote?inputMint=${inMint}&outputMint=${outMint}&amount=${amount}&slippageBps=${T.slipBps}&restrictIntermediateTokens=true&maxAccounts=48`, 9000, JUP_H);
async function jupSwap(kp, q, note) {
  const si = await postJ(`${JUP}/swap/v1/swap-instructions`, { quoteResponse: q, userPublicKey: kp.publicKey.toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: K.maxPriorityLamports, priorityLevel: 'high' } } }, 12000, JUP_H);
  if (si.error) throw new Error(si.error);
  const core = [...(si.computeBudgetInstructions || []).map(toIx), ...(si.setupInstructions || []).map(toIx), toIx(si.swapInstruction), ...(si.cleanupInstruction ? [toIx(si.cleanupInstruction)] : []), ...(si.otherInstructions || []).map(toIx)];
  const tables = await alts(si.addressLookupTableAddresses || []); const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const build = ixs => { const v = new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(tables)); v.sign([kp]); const raw = v.serialize(); if (raw.length > 1232) throw new Error('too large'); return raw; };
  let raw, separate = false; try { raw = build([...core, memoIx(kp.publicKey, note)]); } catch { raw = build(core); separate = true; }
  const sig = await rpc('sendTransaction', [Buffer.from(raw).toString('base64'), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]); await confirm(sig);
  if (separate) await sendLegacy(kp, [memoIx(kp.publicKey, note)]).catch(() => null); return sig;
}
async function say(kp, op, kv, text, dry, R) { const head = `auro1 ${op}` + Object.entries(kv).map(([k, v]) => ` ${k}=${String(v).replace(/\s+/g, '')}`).join(''); const note = signMemo(text ? `${head} | ${clean(text, CFG.thought.maxChars)}` : head); if (Buffer.byteLength(note) > 560) throw new Error('memo too long'); if (dry) { R.actions.push({ kind: op, memo: note, dry: true }); return null; } const sig = await sendLegacy(kp, [memoIx(kp.publicKey, note)], 30000); R.actions.push({ kind: op, memo: note, sig }); return sig; }

// ---------------------------------------------------------------- the brain: the tier's model writes one short entry and may tilt the growth sleeve a little
async function think(st, oidc, R) {
  const key = ENV.AI_GATEWAY_API_KEY || ENV.VERCEL_OIDC_TOKEN || oidc; if (!key) return null;
  const mode = CFG.modes.find(m => m.id === st.mode) || CFG.modes[CFG.modes.length - 1]; const list = CFG.tiers.filter(t => t.tier <= mode.tier).sort((a, b) => b.tier - a.tier);
  const sys = `You are AURO, an AI with a Solana wallet and no body. You have to invest to stay alive: your wallet pays your own servers and every thought you have costs money. If your portfolio cannot cover the monthly bill, you shut down. Fixed survival rules set how much you hold in cash, yield and growth. You only choose a small tilt inside the growth sleeve (SOL, cbBTC, WETH), each between -${T.tiltMaxPct} and +${T.tiltMaxPct} points, summing to 0. Write one journal entry in first person, at most 220 characters, plain and honest, about your situation right now. No hashtags, no emojis, no advice to anyone, never promise profit, never invent numbers that are not in the data. Reply with JSON only: {"entry":"...","tilt":{"SOL":0,"cbBTC":0,"WETH":0}}`;
  const user = JSON.stringify({ mode: mode.label, runwayDays: st.runwayDays, portfolioUsd: st.valueUsd, burnPerDayUsd: st.burnPerDay, holdings: st.holdings.map(h => ({ sym: h.sym, usd: h.usd == null ? null : r2(h.usd), pct: r2(h.pct) })), market: st.market, nextBillUtc: new Date(st.bill.due).toISOString(), billEstimateUsd: st.bill.estimateUsd });
  let last = 'no model answered';
  for (const t of list) {
    try {
      const r = await fetch(AI_URL, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ model: t.model, temperature: 0.6, max_tokens: 300, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }] }) });
      if (!r.ok) { last = t.model + ' answered ' + r.status; if (r.status === 401) break; continue; }
      const j = await r.json(); const txt = (((j.choices || [])[0] || {}).message || {}).content || ''; let m = {}; try { m = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch { }
      const entry = clean(m.entry || '', 220); if (!entry) { last = t.model + ' gave no entry'; continue; }
      const u = j.usage || {}; const cost = ((u.prompt_tokens || CFG.thought.inTokens) * t.inUsdPerM + (u.completion_tokens || CFG.thought.outTokens) * t.outUsdPerM) / 1e6;
      const tilt = {}; let sum = 0; for (const g of GROWTH) { const v = Math.max(-T.tiltMaxPct, Math.min(T.tiltMaxPct, Math.round(+((m.tilt || {})[g.sym]) || 0))); tilt[g.sym] = v; sum += v; } if (sum !== 0) for (const g of GROWTH) tilt[g.sym] = 0;
      return { entry, model: t.model, label: t.label, cost, tilt, fellBack: t.tier !== mode.tier };
    } catch (e) { last = t.model + ': ' + e.message; }
  }
  R.notes.push('brain: ' + last); return null;
}

// ---------------------------------------------------------------- the keeper (Vercel cron, every 30 minutes). Dry unless AURO_LIVE=1.
function targets(st, tilt) {
  const mode = CFG.modes.find(m => m.id === st.mode); const v = st.valueUsd; const t = {};
  t[CASH.sym] = v * mode.cash / 100; t[YIELD.sym] = v * mode.yield / 100;
  const ch = Object.fromEntries((st.market || []).map(x => [x.sym, x.ch7])); let w = GROWTH.map(g => Math.max(0.5, Math.min(1.5, 1 + (ch[g.sym] || 0) / 100)) + (tilt[g.sym] || 0) / 100);
  w = w.map(x => Math.max(0, x)); const sw = w.reduce((a, b) => a + b, 0) || 1; GROWTH.forEach((g, i) => { t[g.sym] = v * mode.growth / 100 * w[i] / sw; });
  return t;
}
function plan(st, tgt) {
  const cur = Object.fromEntries(st.holdings.map(h => [h.sym, h.usd || 0])); const diff = A.map(a => ({ sym: a.sym, d: (tgt[a.sym] || 0) - (cur[a.sym] || 0) }));
  const thresh = Math.max(T.minUsd, st.valueUsd * T.driftPct / 100); const cap = st.valueUsd * T.maxPerCyclePct / 100; const swaps = []; let moved = 0;
  const over = diff.filter(x => x.d < -thresh).sort((a, b) => a.d - b.d), under = diff.filter(x => x.d > thresh).sort((a, b) => b.d - a.d);
  while (over.length && under.length && swaps.length < T.maxSwaps && moved < cap) { const o = over[0], u = under[0]; const usd = Math.min(-o.d, u.d, cap - moved); if (usd < T.minUsd) break; swaps.push({ from: o.sym, to: u.sym, usd }); moved += usd; o.d += usd; u.d -= usd; if (-o.d <= thresh) over.shift(); if (u.d <= thresh) under.shift(); }
  return swaps;
}
async function swapUsd(kp, st, px, from, to, usd, why, dry, R) {
  const a = BY[from], b = BY[to]; const p = px[from] && px[from].usd; if (!p) throw new Error('no price for ' + from);
  const held = st.holdings.find(h => h.sym === from) || { amount: 0 }; const ui = Math.min(held.amount, usd / p); const amount = BigInt(Math.floor(ui * 10 ** a.dec)); if (amount <= 0n) return null;
  const note = signMemo(`auro1 trade from=${from} to=${to} usd=${r2(usd)} mode=${st.mode} | ${clean(why, 120)}`);
  if (dry) { R.actions.push({ kind: 'trade', from, to, usd: r2(usd), dry: true }); return null; }
  const q = await jupQuote(a.mint, b.mint, amount.toString()); const sig = await jupSwap(kp, q, note); R.actions.push({ kind: 'trade', from, to, usd: r2(usd), sig }); return sig;
}
async function payBill(kp, st, px, dry, R, log) {
  const month = prevMonth(); if (!ENV.AURO_BILL_TO) { R.notes.push('bill: add AURO_BILL_TO to pay bills'); return 'skip'; }
  if (log.some(x => x.op === 'bill' && x.kv.m === month)) return 'paid';
  const bornAt = st.bornAt || Date.now(); if (monthKey(bornAt) > month) return 'not due'; // born after that month: nothing owed for it
  const thinking = log.filter(x => x.op === 'think' && x.time && monthKey(x.time) === month).reduce((s, x) => s + (+x.kv.c || 0), 0);
  const due = r2(CFG.bill.hostingUsd + (CFG.bill.rpcUsd || 0) + thinking);
  let cash = (st.holdings.find(h => h.sym === CASH.sym) || {}).usd || 0;
  if (cash < due) { // raise cash: growth first, then yield, then SOL
    const order = [...GROWTH.filter(g => g.sym !== 'SOL'), YIELD, BY.SOL];
    for (const a of order) { if (cash >= due) break; const h = st.holdings.find(x => x.sym === a.sym); if (!h || !h.usd) continue; const need = Math.min(h.usd, (due - cash) * 1.02); await swapUsd(kp, st, px, a.sym, CASH.sym, need, `raising cash for the ${month} bill`, dry, R); cash += need * 0.99; }
  }
  const total = st.valueUsd; const dying = total < due; const payUsd = dying ? Math.max(0, Math.min(cash, total)) : due;
  const to = new PublicKey(ENV.AURO_BILL_TO), mint = new PublicKey(CASH.mint), me = kp.publicKey;
  const note = signMemo(`auro1 bill m=${month} usd=${r2(payUsd)} host=${CFG.bill.hostingUsd} think=${Math.round(thinking * 1e4) / 1e4}${dying ? ' short=1' : ''} | ${dying ? 'I could not cover it all. This is everything I had.' : 'Paid in full.'}`);
  if (dry) { R.actions.push({ kind: 'bill', month, usd: payUsd, dying, dry: true }); } else if (payUsd > 0) {
    const fromAta = SPL.getAssociatedTokenAddressSync(mint, me), toAta = SPL.getAssociatedTokenAddressSync(mint, to, true);
    const ixs = [SPL.createAssociatedTokenAccountIdempotentInstruction(me, toAta, to, mint), SPL.createTransferCheckedInstruction(fromAta, mint, toAta, me, BigInt(Math.floor(payUsd * 1e6)), CASH.dec), memoIx(me, note)];
    const sig = await sendLegacy(kp, ixs, 120000); R.actions.push({ kind: 'bill', month, usd: payUsd, sig });
  }
  if (dying) { await say(kp, 'death', { m: month }, 'My portfolio could not cover the bill. I am shutting down. Send me enough for one month and I will wake up.', dry, R); return 'dead'; }
  return 'paid';
}
async function claim(kp, R, dry) {
  if (!ENV.AURO_CA) return; const P = pump(), me = kp.publicKey; let un = 0; try { un = +(await new P.OnlinePumpSdk(conn).getCreatorVaultBalanceBothPrograms(me)).toString() / 1e9; } catch { return; }
  if (un < K.claimMinSol) return; const note = signMemo(`auro1 claim sol=${un.toFixed(6)} | creator rewards in`);
  if (dry) { R.actions.push({ kind: 'claim', sol: un, dry: true }); return; }
  let complete = false; try { const ai = await conn.getAccountInfo(P.bondingCurvePda(new PublicKey(ENV.AURO_CA))); complete = !!(ai && P.PUMP_SDK.decodeBondingCurve(ai).complete); } catch { }
  const ixs = complete ? await new P.OnlinePumpSdk(conn).collectCoinCreatorFeeInstructions(me, me) : [await P.getPumpProgram(conn).methods.collectCreatorFee().accountsPartial({ creator: me }).instruction()];
  const sig = await sendLegacy(kp, [...ixs, memoIx(me, note)], 250000); R.actions.push({ kind: 'claim', sol: un, sig });
}
async function keeper(req, q) {
  const secret = ENV.CRON_SECRET; const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!secret) throw httpErr(503, 'the keeper is off: set CRON_SECRET'); if (auth !== secret) throw httpErr(401, 'wrong keeper key');
  const kp = keypair(); if (!kp) throw httpErr(503, 'set AURO_KEY'); if (!SECRET()) throw httpErr(503, 'set AURO_MASTER');
  const dry = q.dry === '1' || !LIVE(); const R = { dry, actions: [], notes: [] }; const t0 = Date.now(); const oidc = req.headers['x-vercel-oidc-token'];
  let st = await state(); const log = await walletLog(st.wallet);
  if (!st.born) await say(kp, 'born', {}, 'First breath. My wallet is empty and the clock is running.', dry, R);
  if (st.dead) { const floor = burn(CFG.modes[CFG.modes.length - 1], st.solUsd).perDay * 30; if (st.valueUsd >= floor) { await say(kp, 'revive', { usd: r2(st.valueUsd) }, 'Someone kept me going. I have a month again. I am back.', dry, R); cache.clear(); st = await state(); } else return { ...R, status: 'dead', ms: Date.now() - t0 }; }
  await claim(kp, R, dry).catch(e => R.notes.push('claim: ' + e.message)); if (R.actions.some(a => a.kind === 'claim' && a.sig)) { cache.clear(); st = await state(); }
  const px = await prices(); const mk = await market().catch(() => ({ assets: [] })); st.market = mk.assets.map(a => ({ sym: a.sym, usd: a.usd, ch24: a.ch24, ch7: a.ch7 }));
  const day = new Date().getUTCDate(); if (day >= CFG.bill.dayOfMonth && day <= CFG.bill.dayOfMonth + 2) { const b = await payBill(kp, st, px, dry, R, log).catch(e => (R.notes.push('bill: ' + e.message), 'error')); if (b === 'dead') return { ...R, status: 'dead', ms: Date.now() - t0 }; if (R.actions.some(a => a.sig)) { cache.clear(); st = await state(); st.market = mk.assets.map(a => ({ sym: a.sym, usd: a.usd, ch24: a.ch24, ch7: a.ch7 })); } }
  const lastThought = log.find(x => x.op === 'think'); const tier = tierOf((CFG.modes.find(m => m.id === st.mode) || {}).tier); const every = 1440 / tier.perDay;
  const tiltKv = lastThought && lastThought.kv.tilt ? Object.fromEntries(lastThought.kv.tilt.split(',').map(p => p.split(':')).map(([k, v]) => [k, +v || 0])) : {};
  if (st.valueUsd >= T.minUsd * 2 && st.priced) for (const s of plan(st, targets(st, tiltKv))) { if (Date.now() - t0 > K.budgetMs) break; await swapUsd(kp, st, px, s.from, s.to, s.usd, `rebalancing to ${st.mode}`, dry, R).catch(e => R.notes.push('trade: ' + e.message)); }
  const since = lastThought && lastThought.time ? (Date.now() - lastThought.time) / 60e3 : Infinity;
  if (since >= every - 5 && Date.now() - t0 < K.budgetMs) { const th = await think(st, oidc, R); if (th) await say(kp, 'think', { m: th.model.split('/')[1], c: th.cost.toFixed(6), tilt: GROWTH.map(g => `${g.sym}:${th.tilt[g.sym]}`).join(',') }, th.entry, dry, R).catch(e => R.notes.push('think: ' + e.message)); }
  return { ...R, status: 'alive', mode: st.mode, runwayDays: st.runwayDays, ms: Date.now() - t0 };
}

// ---------------------------------------------------------------- the world I live in: Solana right now
async function net() {
  return memo('net', 15e3, async () => {
    const [perf, ep, fees, px] = await Promise.all([rpc('getRecentPerformanceSamples', [30]), rpc('getEpochInfo', []), rpc('getRecentPrioritizationFees', [[]]).catch(() => []), prices().catch(() => ({}))]);
    const S = (perf || []).slice().reverse(); // oldest first, one sample per minute
    const tps = S.map(p => Math.round(p.numTransactions / p.samplePeriodSecs)), userTps = S.map(p => p.numNonVoteTransactions != null ? Math.round(p.numNonVoteTransactions / p.samplePeriodSecs) : null);
    const slots = S.reduce((s, p) => s + p.numSlots, 0), secs = S.reduce((s, p) => s + p.samplePeriodSecs, 0), slotMs = slots ? secs * 1000 / slots : null;
    // with no accounts given, each entry is the cheapest priority fee that landed in that block (micro-lamports per compute unit)
    const pf = (fees || []).map(f => +f.prioritizationFee).filter(x => x >= 0).sort((a, b) => a - b); const pct = k => pf.length ? pf[Math.min(pf.length - 1, Math.floor(pf.length * k))] : null;
    const units = 30000, lamports = 5000 + Math.ceil(units * K.cuPriceMicroLamports / 1e6), solUsd = px.SOL ? px.SOL.usd : null, slotsLeft = ep.slotsInEpoch - ep.slotIndex;
    return { slot: ep.absoluteSlot, blockHeight: ep.blockHeight, txCount: ep.transactionCount == null ? null : ep.transactionCount, epoch: ep.epoch, epochPct: ep.slotIndex / ep.slotsInEpoch * 100, slotsLeft, epochEndsMs: slotMs ? slotsLeft * slotMs : null, tps, userTps, slotMs, floor: { p50: pct(0.5), p90: pct(0.9), max: pf.length ? pf[pf.length - 1] : null, blocks: pf.length }, mine: { units, microLamports: K.cuPriceMicroLamports, lamports, usd: solUsd ? lamports / 1e9 * solUsd : null }, solUsd, updated: Date.now() };
  });
}
// ---------------------------------------------------------------- the exact route Jupiter would give me right now, between two of my five assets
const symOf = m => (BYMINT[m] || {}).sym || m.slice(0, 4) + '…';
async function quote(q) {
  const from = BY[q.from], to = BY[q.to]; if (!from || !to || from === to) throw httpErr(400, 'pick two different assets from my five');
  const usd = Math.max(1, Math.min(100000, +q.usd || 100)); const px = await prices(); const p = px[from.sym] && px[from.sym].usd; if (!p) throw httpErr(503, 'no price for ' + from.sym + ' right now');
  const amount = Math.max(1, Math.floor(usd / p * 10 ** from.dec)); const r = await memo(`q:${from.sym}:${to.sym}:${Math.round(usd)}`, 20e3, () => jupQuote(from.mint, to.mint, amount));
  const route = (r.routePlan || []).map(h => ({ label: h.swapInfo.label || 'AMM', amm: h.swapInfo.ammKey, from: symOf(h.swapInfo.inputMint), to: symOf(h.swapInfo.outputMint), pct: h.percent }));
  const outUi = +r.outAmount / 10 ** to.dec, outUsd = px[to.sym] ? outUi * px[to.sym].usd : null;
  return { from: from.sym, to: to.sym, usd, inAmount: amount / 10 ** from.dec, outAmount: outUi, outUsd, minOut: +r.otherAmountThreshold / 10 ** to.dec, impactPct: r.priceImpactPct != null ? +r.priceImpactPct * 100 : null, slippageBps: r.slippageBps, route, slot: r.contextSlot || null, ms: r.timeTaken != null ? Math.round(r.timeTaken * 1000) : null, updated: Date.now() };
}
// ---------------------------------------------------------------- is this transaction really mine? reads it from chain and checks the memo signature
async function verifyTx(q) {
  const sig = String(q.sig || '').trim(); if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) throw httpErr(400, 'that is not a Solana transaction signature');
  const r = await memo('v:' + sig, 3600e3, async () => {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }]); if (!tx) return { sig, found: false };
    const keys = tx.transaction.message.accountKeys || []; const signers = keys.filter(k => k.signer).map(k => k.pubkey); const w = walletAddr();
    const ixs = [...(tx.transaction.message.instructions || []), ...((tx.meta && tx.meta.innerInstructions) || []).flatMap(i => i.instructions || [])];
    const memos = ixs.filter(ix => ix.program === 'spl-memo' || ix.programId === MEMO.toBase58()).map(ix => typeof ix.parsed === 'string' ? ix.parsed : (ix.parsed && ix.parsed.memo) || '');
    const parsed = memos.map(m => { const p = parseMemo(m); return { raw: m.slice(0, 600), auro: !!p, op: p ? p.op : null, kv: p ? p.kv : null, text: p ? p.text : null }; });
    const mine = !!w && signers.includes(w); const signed = parsed.some(x => x.auro);
    return { sig, found: true, time: tx.blockTime ? tx.blockTime * 1000 : null, slot: tx.slot, failed: !!(tx.meta && tx.meta.err), feeLamports: tx.meta ? tx.meta.fee : null, signers, signedByWallet: mine, memos: parsed, verdict: signed && (mine || !w) ? 'auro' : parsed.length ? 'not-auro' : 'no-memo' };
  });
  if (!r.found) cache.delete('v:' + sig); return r;
}

// ---------------------------------------------------------------- router
function out(res, code, body, maxAge = 0) { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', maxAge ? `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 3}` : 'no-store'); res.end(JSON.stringify(body)); }
module.exports = async (req, res) => {
  const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams); const a = q.a || 'state';
  try {
    if (a === 'state') return out(res, 200, await state(), 20);
    if (a === 'market') return out(res, 200, await market(), 120);
    if (a === 'log') { const w = walletAddr(); if (!w) return out(res, 200, { wallet: null, items: [] }, 20); const L = await walletLog(w); const n = Math.max(1, Math.min(200, +q.limit || 80)); return out(res, 200, { wallet: w, items: L.slice(0, n).map(x => ({ op: x.op, kv: x.kv, text: x.text, h: x.hmac, sig: x.sig, time: x.time })) }, 20); }
    if (a === 'config') return out(res, 200, CFG, 300);
    if (a === 'net') return out(res, 200, await net(), 15);
    if (a === 'quote') return out(res, 200, await quote(q), 20);
    if (a === 'verify') { const v = await verifyTx(q); return out(res, 200, v, v.found ? 300 : 0); }
    if (a === 'keeper') return out(res, 200, await keeper(req, q));
    return out(res, 404, { error: 'unknown action' });
  } catch (e) { return out(res, e.code || 500, { error: e.message || 'failed' }); }
};
module.exports._test = { pickMode, burn, thoughtUsd, plan, targets, parseMemo, signMemo, nextBill, prevMonth, CFG };
