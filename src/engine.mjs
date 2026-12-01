// 텐카지노 게임 엔진 서버 — 슈·카드·결과를 가진 유일한 곳. 나중에 이 폴더만 TEE 로 옮긴다.
// 밖으로 주는 것: 판이 시작될 때 커밋(해시), 베팅이 마감된 뒤 그 판 카드, 끝난 판 기록(엔진 서명), 끝난 슈의 시드.
// 진행 중인 판의 카드·남은 슈는 어떤 경로로도 나가지 않는다. 파트너와는 통신하지 않는다.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { randomBytes, createHmac, generateKeyPairSync, createPrivateKey, createPublicKey, sign, timingSafeEqual } from 'node:crypto';
import { ENGINE_VERSION, buildShoe, abRound, diceRound, sicboRound, wheelRound, bolts, boltMult, resultAt, commitOf, sha256, TIMING } from './core.mjs';
import { TABLES, TABLE, SHOE_KIND, BLOCK, hasShuffle, betKeys, limits } from './tables.mjs';
import { dstackAttestation, reportDataFor } from './attest.mjs';
import { treeId, blobId } from './gitid.mjs';
import { aiPage } from './ai.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = +(process.env.ENGINE_PORT || 8790), HOST = process.env.ENGINE_HOST || '127.0.0.1';
// dev = 일반 서버, dstack = Phala Cloud TDX 안(뜨기 전에 증명서를 받는다, 토큰 필수)
const MODE = process.env.ENGINE_MODE || 'dev', COMMIT = process.env.ENGINE_COMMIT || 'unknown';
if (MODE !== 'dev' && MODE !== 'dstack') throw new Error('unknown ENGINE_MODE ' + MODE);
const DATA = process.env.ENGINE_DATA || new URL('./data/', import.meta.url).pathname;
const TOKEN = process.env.ENGINE_TOKEN || '';           // 플랫폼(돈 쪽)만 아는 값 — 베팅 해시를 넣을 때만 쓴다(카드·결과를 여는 경로는 없다)
if (MODE === 'dstack' && TOKEN.length < 32) throw new Error('ENGINE_TOKEN (32+ chars) is required in dstack mode');
const EPOCH = Date.UTC(2026, 0, 1);
mkdirSync(DATA, { recursive: true, mode: 0o700 });

// 비밀: 마스터 시드·서명 키. 처음 뜰 때 엔진 안에서 만든다. TEE 에서는 DATA 가 TEE 만 여는 암호화 디스크(/data)라 운영자도 못 읽는다.
function secretFile(name, make) {
  const f = DATA + name; if (existsSync(f)) return readFileSync(f, 'utf8');
  const v = make(); writeFileSync(f, v, { mode: 0o600 }); return v;
}
const MASTER = secretFile('master.hex', () => randomBytes(32).toString('hex')).trim();
const KEY_PEM = secretFile('sign_key.pem', () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
const PRIV = createPrivateKey(KEY_PEM), PUB_PEM = createPublicKey(PRIV).export({ type: 'spki', format: 'pem' });
const KEY_ID = sha256(PUB_PEM).slice(0, 16);
// 엔진이 실제로 읽은 소스의 git id — GitHub 의 같은 커밋과 문자열로 비교한다(gitid.mjs)
const SRC = dirname(fileURLToPath(import.meta.url));
const GIT = (() => { try { const o = { src_tree: treeId(SRC, ['data']) }; try { o.package_json_blob = blobId(readFileSync(join(SRC, '..', 'package.json'))); } catch { } return o; } catch (e) { return { error: String(e.message || e) }; } })();
// TDX 증명서: 서명 공개키를 하드웨어 증명서에 묶는다(attest.mjs). dstack 에서 못 받으면 뜨지 않는다.
const ATT = MODE === 'dstack' ? await dstackAttestation(PUB_PEM) : null;
// 공개 저장소·공개 주소(검증 보고서 링크용 — 값이 틀리면 보고서의 비교가 틀어질 뿐 게임에는 영향 없음)
const REPO = process.env.ENGINE_REPO || 'tencasinoofficial/tencasino-engine';
const PUBLIC_URL = process.env.ENGINE_PUBLIC_URL || (ATT && ATT.appId ? `https://${ATT.appId}-${PORT}.dstack-pha1-prod5.phala.network` : '');
// 이 엔진의 TDX quote 를 Phala TEE Attestation Explorer 에 올려 Intel 인증서 확인 보고서 주소를 받아 둔다(공개 자료만 보냄)
let INTEL_REPORT = null;
if (ATT) (async () => { for (let i = 0; i < 5 && !INTEL_REPORT; i++) { try { const fd = new FormData(); fd.append('hex', String(ATT.quote).replace(/^0x/, '')); const r = await (await fetch('https://proof.t16z.com/api/upload', { method: 'POST', body: fd, signal: AbortSignal.timeout(20000) })).json(); if (r && r.success && (r.checksum || r.id)) INTEL_REPORT = `https://proof.t16z.com/reports/${r.checksum || r.id}`; } catch { } if (!INTEL_REPORT) await new Promise(r => setTimeout(r, 30000)); } })();
const lastRec = new Map();   // 표마다 마지막으로 서명한 판(보고서에 링크)
// 보고서에 넣을 최근 마감 판: 테이블마다 베팅이 마감된 가장 최근 판(기록이 있는 것만)
function recentRounds(now) { const o = []; for (const x of TABLES) { const T = TIMING[x.type]; let n = slotNo(x, now); if (now - EPOCH - n * T.ms < T.betEnd) n--; for (let k = 0; k < 3 && o.length < 18; k++, n--) { const r = record(x, n, now); if (r.record) { o.push({ table: x.id, no: n, start: r.record.shoe_start }); break; } } } return o; }
// 슈 시드는 그 슈가 시작한 판 번호(시각에서 나옴, 계속 커짐)로 만든다 — 상태 파일을 잃어도 지난 슈 시드가 다시 쓰이지 않는다
const shoeSeed = (table, start) => createHmac('sha256', Buffer.from(MASTER, 'hex')).update(`tc-v1|${table}|shoe@${start}`).digest('hex');

// 슈 시간표: 테이블마다 (슈 번호, 시작 판 번호) 기준점을 저장하고 앞으로만 넘긴다.
const STATE_F = DATA + 'state.json';
const state = existsSync(STATE_F) ? JSON.parse(readFileSync(STATE_F, 'utf8')) : { anchors: {}, betsHash: {} };
state.betsHash ||= {}; state.ended ||= {};   // 테이블마다 최근에 끝난 슈(시작 판·커밋) — 보고서 예시용, 공개 정보만
let dirty = false;
function save() { if (!dirty) return; dirty = false; const tmp = STATE_F + '.tmp'; writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 }); renameSync(tmp, STATE_F); }
setInterval(save, 2000).unref();

const cache = new Map();
function shoeOf(tb, start, shoeNo) {
  const ck = tb.id + '|' + start; if (cache.has(ck)) return cache.get(ck);
  const seed = shoeSeed(tb.id, start), commit = commitOf(seed, tb.id, start);
  let s;
  if (SHOE_KIND[tb.type]) s = buildShoe(SHOE_KIND[tb.type], seed);
  else { const n = BLOCK[tb.type], rounds = []; for (let k = 1; k <= n; k++) rounds.push(tb.type === 'ab' ? abRound(seed, k) : tb.type === 'sicbo' || tb.type === 'lsicbo' ? sicboRound(seed, k, tb.type === 'lsicbo') : tb.type === 'wheel' ? wheelRound(seed, k) : diceRound(seed, k)); s = { rounds, total: tb.type === 'ab' ? 52 : 0 }; }
  if (tb.bolt) for (const rd of s.rounds) { rd.bolts = bolts(seed, rd.k, tb.type === 'dt' ? 'dt' : 'bac'); rd.mult = boltMult(rd, rd.bolts, tb.bolt); }
  for (const rd of s.rounds) rd.resultAt = resultAt(tb.type, rd, tb.squeeze);
  const o = { ...s, seed, commit, shoeNo, start, len: s.rounds.length + (hasShuffle(tb.type) ? 1 : 0) };
  cache.set(ck, o); if (cache.size > 60) cache.delete(cache.keys().next().value);
  return o;
}
const slotNo = (tb, now) => Math.floor((now - EPOCH) / TIMING[tb.type].ms);
function locate(tb, n) {
  let a = state.anchors[tb.id];
  if (!a) { a = state.anchors[tb.id] = { shoeNo: 1, startN: n }; dirty = true; }
  if (n < a.startN) return null;
  let s = shoeOf(tb, a.startN, a.shoeNo), moved = false;
  while (n >= a.startN + s.len) { const e = (state.ended[tb.id] ||= []); e.push({ start: a.startN, commit: s.commit }); if (e.length > 3) e.shift(); a = { shoeNo: a.shoeNo + 1, startN: a.startN + s.len }; s = shoeOf(tb, a.startN, a.shoeNo); moved = true; }
  if (moved) { state.anchors[tb.id] = a; dirty = true; }
  return { a, s };
}
// 판 번호 n 의 위치(슈 안 k). 지난 슈를 찾을 때는 기준점 앞에서도 거꾸로 셀 수 없으므로 기록(archive)을 쓴다.
const archive = new Map();   // table|n → { shoeNo, k }
function at(tb, n) {
  const L = locate(tb, n); if (!L) return null;
  const k = n - L.a.startN, sh = hasShuffle(tb.type);
  const rd = sh ? (k === 0 ? null : L.s.rounds[k - 1]) : L.s.rounds[k];
  return { shoe: L.s, k, rd, shuffle: sh && k === 0 };
}
const pub = rd => { if (!rd) return null; const { bolts: b, mult, ...rest } = rd; return rest; };

function stateFor(tb, now, withHist) {
  const n = slotNo(tb, now), T = TIMING[tb.type], t = now - EPOCH - n * T.ms, p = at(tb, n);
  if (!p) return { table: tb.id, no: n, t, shuffle: true, server_now: now };
  const open = t >= T.betEnd;                  // 베팅 마감 전에는 이번 판 카드를 주지 않는다
  const o = {
    table: tb.id, type: tb.type, no: n, t, ms: T.ms, betEnd: T.betEnd, server_now: now,
    shoeNo: p.shoe.shoeNo, shoeStart: p.shoe.start, k: p.k, shuffle: p.shuffle, commit: p.shoe.commit, total: p.shoe.total,
    rounds_in_shoe: p.shoe.rounds.length, closed: open,
    rd: open && p.rd ? pub(p.rd) : null, bolts: open && p.rd && p.rd.bolts ? p.rd.bolts : null,
    resultAt: open && p.rd ? p.rd.resultAt : null,
  };
  if (withHist) { const upto = p.shuffle ? 0 : (hasShuffle(tb.type) ? p.k - 1 : p.k); o.history = p.shoe.rounds.slice(0, upto).map(pub); }
  return o;
}
// 끝난(마감된) 판 기록 — 엔진 서명. 플랫폼은 이것만 보고 정산한다.
function record(tb, n, now) {
  const T = TIMING[tb.type], tNow = now - EPOCH - n * T.ms; if (tNow < T.betEnd) return { error: 'NOT_CLOSED' };
  const p = at(tb, n); if (!p) return { error: 'UNKNOWN_ROUND' }; if (!p.rd) return { error: 'SHUFFLE_SLOT' };
  const body = {
    v: 1, engine: ENGINE_VERSION, key_id: KEY_ID, table: tb.id, type: tb.type, no: n, shoe_no: p.shoe.shoeNo, shoe_start: p.shoe.start, k: p.k,
    commit: p.shoe.commit, rd: pub(p.rd), bolts: p.rd.bolts || null, mult: p.rd.mult || 1, result_at: p.rd.resultAt,
    bets_hash: state.betsHash[tb.id + '|' + n] || null, starts_at: EPOCH + n * T.ms,
  };
  const msg = JSON.stringify(body); lastRec.set(tb.id, { table: tb.id, no: n, start: p.shoe.start });
  return { record: body, sig: sign(null, Buffer.from(msg), PRIV).toString('base64'), msg };
}
function shoeInfo(tb, start, now) {
  const cur = locate(tb, slotNo(tb, now)); if (!cur) return { error: 'UNKNOWN' };
  if (!(start > 0) || start > cur.a.startN) return { error: 'NOT_STARTED' };
  const s = shoeOf(tb, start, null), ended = start < cur.a.startN;
  const o = { table: tb.id, shoe_start: start, commit: s.commit, ended, rounds: s.rounds.length };
  if (ended) Object.assign(o, { seed: s.seed, burn_card: s.burnCard, cut: s.cut, cards: s.cards, note: 'commit = sha256("tc-shoe-v1|"+seed+"|"+table+"|"+shoe_start)' });
  return o;
}
const json = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); res.end(b); };
const authed = req => { const h = req.headers.authorization || ''; const a = Buffer.from(h), b = Buffer.from('Bearer ' + TOKEN); return TOKEN && a.length === b.length && timingSafeEqual(a, b); };
const readBody = req => new Promise(r => { let s = ''; req.on('data', c => { s += c; if (s.length > 1e5) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(s || '{}')); } catch { r({}); } }); });

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), path = u.pathname, now = Date.now();
  const tb = TABLE[u.searchParams.get('table') || ''];
  try {
    if (path === '/health') return json(res, 200, { ok: true, engine: ENGINE_VERSION, key_id: KEY_ID, tables: TABLES.length });
    if (path === '/keys') return json(res, 200, { key_id: KEY_ID, alg: 'ed25519', public_key: PUB_PEM, engine: ENGINE_VERSION, mode: MODE });
    if (path === '/info') return json(res, 200, { engine: ENGINE_VERSION, mode: MODE, commit: COMMIT, git: GIT, key_id: KEY_ID, public_key: PUB_PEM, report_data: reportDataFor(PUB_PEM), report_data_rule: 'sha256("tc-engine-key-v1|" + public_key)', tee: ATT ? { type: ATT.type, appId: ATT.appId, composeHash: ATT.composeHash, attest: '/attest', intel_report: INTEL_REPORT } : null, repo: REPO, report: '/ai' });
    if (path === '/ai' || path === '/ai.html') {
      const html = aiPage({ repo: REPO, commit: COMMIT, git: GIT, keyId: KEY_ID, pubPem: PUB_PEM, reportData: reportDataFor(PUB_PEM), att: ATT, base: PUBLIC_URL || `http://${req.headers.host}`, version: ENGINE_VERSION, tables: TABLES.length, recent: recentRounds(now), ended: TABLES.flatMap(x => (state.ended[x.id] || []).slice(-1).map(e => ({ table: x.id, ...e }))).slice(0, 8), srcDir: SRC, intelReport: INTEL_REPORT });
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); return res.end(html);
    }
    if (path === '/') { res.writeHead(302, { location: '/ai' }); return res.end(); }
    if (path === '/attest') return ATT ? json(res, 200, { key_id: KEY_ID, public_key: PUB_PEM, ...ATT }) : json(res, 404, { error: 'NOT_IN_TEE', mode: MODE });
    if (path === '/tables') return json(res, 200, { engine: ENGINE_VERSION, epoch: EPOCH, tables: TABLES.map(x => ({ ...x, ms: TIMING[x.type].ms, betEnd: TIMING[x.type].betEnd, shuffle_slot: hasShuffle(x.type), keys: betKeys(x), limits: limits(x) })) });
    if (path === '/state') { if (!tb) return json(res, 404, { error: 'TABLE' }); return json(res, 200, stateFor(tb, now, u.searchParams.get('hist') === '1')); }
    if (path === '/live') return json(res, 200, { server_now: now, tables: TABLES.map(x => stateFor(x, now, false)) });
    if (path === '/shoe') { if (!tb) return json(res, 404, { error: 'TABLE' }); return json(res, 200, shoeInfo(tb, +u.searchParams.get('start'), now)); }
    if (path === '/record') {
      if (!tb) return json(res, 404, { error: 'TABLE' });
      const r = record(tb, +u.searchParams.get('no'), now); return json(res, r.error ? 409 : 200, r);
    }
    if (path === '/bets-hash' && req.method === 'POST') {
      if (!authed(req)) return json(res, 401, { error: 'AUTH' });
      const b = await readBody(req), t2 = TABLE[b.table]; if (!t2 || !/^[0-9a-f]{64}$/.test(b.hash || '')) return json(res, 400, { error: 'BAD' });
      const T = TIMING[t2.type], tNow = now - EPOCH - b.no * T.ms;
      if (tNow >= T.betEnd || tNow < 0) return json(res, 409, { error: 'NOT_OPEN' });
      const key = t2.id + '|' + b.no; state.betsHash[key] = b.hash; dirty = true;
      const keys = Object.keys(state.betsHash); if (keys.length > 20000) for (const k of keys.slice(0, keys.length - 20000)) delete state.betsHash[k];
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'NOT_FOUND' });
  } catch (e) { console.error('[engine]', e); json(res, 500, { error: 'ENGINE' }); }
}).listen(PORT, HOST, () => console.log(`[engine] ${ENGINE_VERSION} ${MODE} ${HOST}:${PORT} key ${KEY_ID} tables ${TABLES.length} src ${GIT.src_tree || '-'}`));
process.on('SIGTERM', () => { save(); process.exit(0); });
