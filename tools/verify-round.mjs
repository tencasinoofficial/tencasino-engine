#!/usr/bin/env node
// Verify one round from the live engine with this repository's code (no dependencies, Node 22+).
//
//   node tools/verify-round.mjs <engine address> <table> <round no> [platform address]
//
// The engine serves records of rounds in the current shoe. For an older round give the platform address
// (https://api.tencasino.bet): it keeps every signed record it settled with, exactly as the engine signed it.
//
// 1. The round record is signed by the engine key (Ed25519), and that key is bound to the TEE quote (report_data).
// 2. The shoe commit was public before the round (it is in every state of the shoe) and equals
//    sha256("tc-shoe-v1|" + seed + "|" + table + "|" + shoe_start) once the shoe has ended and its seed is shown.
// 3. Recomputing the round from that seed with src/core.mjs gives exactly the signed result.
import { createPublicKey, verify, createHash } from 'node:crypto';
import { buildShoe, abRound, diceRound, sicboRound, wheelRound, bolts, boltMult, resultAt, commitOf } from '../src/core.mjs';
import { TABLE, SHOE_KIND, hasShuffle } from '../src/tables.mjs';

const [BASE0, table, no, PLAT0] = process.argv.slice(2), BASE = String(BASE0 || '').replace(/\/+$/, ''), PLAT = String(PLAT0 || '').replace(/\/+$/, '');
if (!BASE || !table || !no) { console.error('usage: node tools/verify-round.mjs <engine address> <table> <round no>'); process.exit(2); }
const get = async p => (await fetch(BASE + p)).json();
let failed = 0; const step = (ok, name, d) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${d ? '\n      ' + d : ''}`); };

const keys = await get('/keys');
let rec = await get(`/record?table=${encodeURIComponent(table)}&no=${+no}`);
if (!rec.record && PLAT) { const v = await (await fetch(`${PLAT}/play-api/verify?table=${encodeURIComponent(table)}&no=${+no}`)).json(); const d = v.data || v; if (d.record) rec = { record: d.record, sig: d.sig, msg: JSON.stringify(d.record) }; }
if (!rec.record) { console.error('no record:', JSON.stringify(rec)); process.exit(1); }
const r = rec.record, tb = TABLE[table];
step(verify(null, Buffer.from(rec.msg), createPublicKey(keys.public_key), Buffer.from(rec.sig, 'base64')) && r.key_id === keys.key_id, 'record signed by the engine key', `key ${keys.key_id}`);
try {
  const a = await get('/attest'), want = createHash('sha256').update('tc-engine-key-v1|' + keys.public_key).digest('hex');
  step(a.reportData === want && String(a.quote).replace(/^0x/, '').slice(1136, 1200).toLowerCase() === want, 'engine key is bound to the TEE quote (report_data)', 'check the quote itself with tools/check-deployment.mjs');
} catch (e) { step(false, 'engine key is bound to the TEE quote', e.message); }

const shoe = await get(`/shoe?table=${encodeURIComponent(table)}&start=${r.shoe_start}`);
step(shoe.commit === r.commit, 'the record carries the shoe commit published since the shoe started', r.commit);
if (!shoe.ended) { console.log(`\nshoe still running — its seed is shown when it ends (start ${r.shoe_start}). Run again later for step 3.`); process.exit(failed ? 1 : 0); }
step(commitOf(shoe.seed, table, r.shoe_start) === r.commit, 'sha256("tc-shoe-v1|seed|table|shoe_start") = commit');

// recompute the round exactly as src/engine.mjs does
// record.k = position in the shoe; a shoe with a shuffle slot starts with it (k=0), so its round number is k, otherwise k + 1
const kk = hasShuffle(tb.type) ? r.k : r.k + 1;
let rd;
if (SHOE_KIND[tb.type]) rd = buildShoe(SHOE_KIND[tb.type], shoe.seed).rounds[kk - 1];
else rd = tb.type === 'ab' ? abRound(shoe.seed, kk) : tb.type === 'sicbo' || tb.type === 'lsicbo' ? sicboRound(shoe.seed, kk, tb.type === 'lsicbo') : tb.type === 'wheel' ? wheelRound(shoe.seed, kk) : diceRound(shoe.seed, kk);
if (tb.bolt) { rd.bolts = bolts(shoe.seed, rd.k, tb.type === 'dt' ? 'dt' : 'bac'); rd.mult = boltMult(rd, rd.bolts, tb.bolt); }
rd.resultAt = resultAt(tb.type, rd, tb.squeeze);
const { bolts: b, mult, ...pub } = rd;
step(JSON.stringify(pub) === JSON.stringify(r.rd) && JSON.stringify(b || null) === JSON.stringify(r.bolts) && (mult || 1) === r.mult, 'recomputed from the seed with src/core.mjs = the signed result', JSON.stringify(r.rd));
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);
