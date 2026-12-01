// Engine tests (no dependencies): start the engine in dev mode and check the rules that make it fair.
//   node test/engine.test.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicKey, verify } from 'node:crypto';
import { buildShoe, commitOf, sicboRound, wheelRound, diceRound, abRound } from '../src/core.mjs';
import { TABLES } from '../src/tables.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18000 + Math.floor(Math.random() * 1000), BASE = `http://127.0.0.1:${PORT}`;
let fail = 0; const ok = (c, name, d = '') => { if (!c) fail++; console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${d ? '  ' + d : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async p => (await fetch(BASE + p)).json();

// 1. pure functions: same seed → same shoe/result, different seed → different
const s1 = 'ab'.repeat(32), s2 = 'cd'.repeat(32);
ok(JSON.stringify(buildShoe('bac', s1)) === JSON.stringify(buildShoe('bac', s1)), 'baccarat shoe is a pure function of the seed');
ok(JSON.stringify(buildShoe('bac', s1).cards) !== JSON.stringify(buildShoe('bac', s2).cards), 'different seed, different shoe');
const shoe = buildShoe('bac', s1);
ok(shoe.cards.length === 416, '8 decks = 416 cards', String(shoe.cards.length));
ok(shoe.cards.length - shoe.cut >= 60 && shoe.cards.length - shoe.cut <= 80, 'cut card 60-80 cards before the end', String(shoe.cards.length - shoe.cut));
ok(commitOf(s1, 'baccarat', 5) === commitOf(s1, 'baccarat', 5) && commitOf(s1, 'baccarat', 5) !== commitOf(s2, 'baccarat', 5), 'commit binds the seed');
ok(JSON.stringify(sicboRound(s1, 3, true)) === JSON.stringify(sicboRound(s1, 3, true)), 'sic bo round is a pure function');
ok(JSON.stringify(wheelRound(s1, 3)) === JSON.stringify(wheelRound(s1, 3)), 'money wheel round is a pure function');
ok(JSON.stringify(diceRound(s1, 3)) === JSON.stringify(diceRound(s1, 3)) && JSON.stringify(abRound(s1, 3)) === JSON.stringify(abRound(s1, 3)), 'dice and andar bahar rounds are pure functions');
ok(TABLES.length >= 18, 'tables in the rule book', String(TABLES.length));

// 2. the running engine
const eng = spawn(process.execPath, [join(ROOT, 'src/engine.mjs')], { env: { ...process.env, ENGINE_PORT: PORT, ENGINE_DATA: mkdtempSync(join(tmpdir(), 'tce-')) + '/', ENGINE_MODE: 'dev' }, stdio: ['ignore', 'inherit', 'inherit'] });
try {
  for (let i = 0; i < 50; i++) { try { await get('/health'); break; } catch { await sleep(100); } }
  const info = await get('/info'), keys = await get('/keys');
  ok(/^[0-9a-f]{40}$/.test(info.git.src_tree || ''), '/info shows the git tree id of src/', info.git.src_tree);
  ok(info.mode === 'dev' && info.tee === null, 'dev mode has no TEE attestation');
  const T = 'sicbo';
  let st = await get('/state?table=' + T);
  ok(st.rd === null && !st.closed || st.closed, 'state before bets close has no result', `t=${st.t} rd=${JSON.stringify(st.rd)}`);
  if (!st.closed) ok(st.rd === null, 'no result while bets are open');
  const r0 = await (await fetch(`${BASE}/record?table=${T}&no=${st.no}`)).json();
  ok(st.closed || r0.error === 'NOT_CLOSED', 'no record while bets are open', r0.error || 'closed already');
  while (!(st = await get('/state?table=' + T)).closed) await sleep(500);
  const r = await get(`/record?table=${T}&no=${st.no}`);
  const pub = createPublicKey(keys.public_key);
  ok(verify(null, Buffer.from(r.msg), pub, Buffer.from(r.sig, 'base64')), 'round record signature verifies with /keys');
  ok(r.record.key_id === keys.key_id && JSON.stringify(r.record.rd) === JSON.stringify(st.rd), 'record = state after close');
  const bad = await fetch(`${BASE}/bets-hash`, { method: 'POST', body: JSON.stringify({ table: T, no: st.no + 1, hash: '0'.repeat(64) }) });
  ok(bad.status === 401, 'bets-hash needs the platform token', String(bad.status));
  const shoeNow = await get(`/shoe?table=${T}&start=${r.record.shoe_start}`);
  ok(shoeNow.ended === false && !shoeNow.seed, 'the seed of a running shoe is not shown');
} finally { eng.kill(); }
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
