// 텐카지노 게임 엔진 — 순수 함수(시계·파일·네트워크 없음). 나중에 TEE 에 그대로 올린다.
// 같은 슈 시드(seedHex)를 넣으면 누구나 같은 카드·결과를 다시 계산할 수 있다.
import { createHmac, createHash } from 'node:crypto';

export const ENGINE_VERSION = 'tc-engine-1.1.0';
const RANKS = 'A23456789TJQK', SUITS = 'SHDC';
export const bacVal = c => { const i = RANKS.indexOf(c[0]); return i >= 9 ? 0 : i + 1; };
export const rankVal = c => RANKS.indexOf(c[0]) + 1;          // 드래곤 타이거·안다르 바하르: A=1 … K=13

// 난수: HMAC-SHA256(시드, 라벨|카운터) 를 4바이트씩. 거부 표본으로 치우침 없음.
export function stream(seedHex, label) {
  const key = Buffer.from(seedHex, 'hex'); let ctr = 0, buf = Buffer.alloc(0), off = 0;
  const next = () => { if (off + 4 > buf.length) { buf = createHmac('sha256', key).update(label + '|' + (ctr++)).digest(); off = 0; } const v = buf.readUInt32BE(off); off += 4; return v; };
  const int = n => { const lim = Math.floor(0x100000000 / n) * n; let v; do v = next(); while (v >= lim); return v % n; };
  return { int, float: () => next() / 0x100000000 };
}
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export const commitOf = (seedHex, table, shoeStart) => sha256(`tc-shoe-v1|${seedHex}|${table}|${shoeStart}`);

function deck(decks, seedHex, label) {
  const cards = []; for (let d = 0; d < decks; d++) for (const s of SUITS) for (const k of RANKS) cards.push(k + s);
  const r = stream(seedHex, label);
  for (let i = cards.length - 1; i > 0; i--) { const j = r.int(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  return cards;
}

// 바카라 한 판(표준 세 번째 카드 규칙)
export function dealBac(cards, pos) {
  const P = [cards[pos], cards[pos + 2]], B = [cards[pos + 1], cards[pos + 3]]; let n = pos + 4;
  const tot = h => h.reduce((s, c) => s + bacVal(c), 0) % 10;
  let p = tot(P), b = tot(B); const order = ['P1', 'B1', 'P2', 'B2'];
  if (p < 8 && b < 8) {
    let p3 = null;
    if (p <= 5) { p3 = cards[n++]; P.push(p3); order.push('P3'); }
    let bDraw;
    if (p3 === null) bDraw = b <= 5;
    else { const v = bacVal(p3); bDraw = b <= 2 || (b === 3 && v !== 8) || (b === 4 && v >= 2 && v <= 7) || (b === 5 && v >= 4 && v <= 7) || (b === 6 && (v === 6 || v === 7)); }
    if (bDraw) { B.push(cards[n++]); order.push('B3'); }
  }
  const natural = tot(P.slice(0, 2)) >= 8 || tot(B.slice(0, 2)) >= 8;
  p = tot(P); b = tot(B);
  return { P, B, order, cards: cards.slice(pos, n), p, b, win: p > b ? 'P' : b > p ? 'B' : 'T', pp: P[0][0] === P[1][0], bp: B[0][0] === B[1][0], natural };
}
export function dealDT(cards, pos) {
  const D = cards[pos], G = cards[pos + 1], p = rankVal(D), b = rankVal(G);
  return { P: [D], B: [G], order: ['P1', 'B1'], cards: [D, G], p, b, win: p > b ? 'P' : b > p ? 'B' : 'T', st: p === b && D[1] === G[1], pp: false, bp: false };
}

// 8덱 슈: 첫 장을 펼쳐 그 숫자만큼 태우고(10·그림은 10장), 컷 카드는 끝에서 60~80장 앞에 꽂는다.
// 컷 카드가 나온 판을 마치고 한 판을 더 한 뒤 슈를 끝낸다 — 컷 뒤 카드는 쓰지 않는다.
export const CUT_MIN = 60, CUT_SPAN = 21;
export function buildShoe(kind, seedHex) {
  const cards = deck(8, seedHex, 'deck'), burn = bacVal(cards[0]) || 10;
  const cut = cards.length - (CUT_MIN + stream(seedHex, 'cut').int(CUT_SPAN));
  const deal = kind === 'dt' ? dealDT : dealBac, need = kind === 'dt' ? 2 : 6;
  const rounds = []; let pos = 1 + burn, cutSeen = false;
  while (pos + need <= cards.length) {
    const rd = deal(cards, pos); rd.k = rounds.length + 1; rd.startPos = pos; pos += rd.cards.length; rd.used = pos;
    rounds.push(rd);
    if (cutSeen) { rd.last = true; break; }
    if (pos > cut) { cutSeen = true; rd.cut = true; }
  }
  return { cards, burnCard: cards[0], burn, cut, rounds, total: cards.length };
}

// 안다르 바하르: 판마다 새 52장. 가운데 조커, 안다르(P)·바하르(B) 번갈아 깔다가 조커와 같은 숫자가 나온 쪽이 이김
export function abRound(seedHex, k) {
  const d = deck(1, seedHex, 'ab|' + k), J = d[0], P = [], B = [], order = ['J'], map = { J };
  let i = 1, win = null;
  while (i < d.length) {
    const toP = (i % 2) === 1, c = d[i++];
    if (toP) { P.push(c); const s = 'P' + P.length; order.push(s); map[s] = c; } else { B.push(c); const s = 'B' + B.length; order.push(s); map[s] = c; }
    if (c[0] === J[0]) { win = toP ? 'P' : 'B'; break; }
  }
  return { J, P, B, order, map, win, p: P.length, b: B.length, n: P.length + B.length, cards: d.slice(0, i), pp: false, bp: false, startPos: 0, k };
}

// 다이스 보드: 주사위 2개 + 판마다 1~3칸 배당 올림
export const DICE_PAY = { 2: 3.5, 3: 3, 4: 2.5, 5: 2, 6: 1.5, 7: 4, 8: 1.5, 9: 2, 10: 2.5, 11: 3, 12: 3.5 };
export function diceRound(seedHex, k) {
  const r = stream(seedHex, 'dice|' + k), d1 = 1 + r.int(6), d2 = 1 + r.int(6);
  const nums = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(n => [n, r.float()]).sort((a, b) => a[1] - b[1]).map(a => a[0]).slice(0, 1 + r.int(3));
  const boosts = nums.map(n => [n, Math.round((DICE_PAY[n] + 1 + r.float() * 4) * 2) / 2]);
  const pay = { ...DICE_PAY }; for (const [n, p] of boosts) pay[n] = p;
  return { d1, d2, sum: d1 + d2, boosts, pay, k };
}

// 식보: 주사위 3개. 번개 식보는 베팅 마감 뒤 1~5칸에 배수(주사위와 따로 뽑음)
const SB_COMBOS = []; for (let a = 1; a <= 6; a++) for (let b = a + 1; b <= 6; b++) SB_COMBOS.push('C' + a + b);
export const SB_LIT_KEYS = [...Array.from({ length: 14 }, (_, i) => 'T' + (i + 4)), ...[1, 2, 3, 4, 5, 6].map(n => 'D' + n), ...[1, 2, 3, 4, 5, 6].map(n => 'TR' + n), ...SB_COMBOS];
const SB_MULT = { T: [[2, 30], [3, 25], [5, 20], [10, 15], [25, 7], [50, 3]], D: [[2, 35], [3, 30], [5, 20], [10, 10], [25, 5]], TR: [[5, 40], [10, 30], [25, 20], [50, 10]], C: [[2, 35], [3, 30], [5, 20], [10, 15]] };
const pickW = (r, list) => { let x = r.int(100); for (const [v, w] of list) { if (x < w) return v; x -= w; } return list[list.length - 1][0]; };
export function sicboRound(seedHex, k, lightning) {
  const r = stream(seedHex, 'sicbo|' + k), d = [1 + r.int(6), 1 + r.int(6), 1 + r.int(6)];
  const rd = { d, sum: d[0] + d[1] + d[2], triple: d[0] === d[1] && d[1] === d[2], k };
  if (lightning) {
    const q = stream(seedHex, 'sblit|' + k), w = q.int(100), n = w < 30 ? 1 : w < 60 ? 2 : w < 80 ? 3 : w < 92 ? 4 : 5;
    const pool = SB_LIT_KEYS.slice(), lit = [];
    for (let i = 0; i < n; i++) { const key = pool.splice(q.int(pool.length), 1)[0]; lit.push([key, pickW(q, SB_MULT[key.startsWith('TR') ? 'TR' : key[0]])]); }
    rd.lit = lit;
  }
  return rd;
}
// 식보 칸이 맞았는지: 숫자 칸(N)은 나온 개수(0~3), 나머지는 0/1
export function sicboHit(key, d) {
  const s = d[0] + d[1] + d[2], tr = d[0] === d[1] && d[1] === d[2], cnt = n => d.filter(x => x === n).length;
  if (key === 'SM') return +(s <= 10 && !tr); if (key === 'BG') return +(s >= 11 && !tr);
  if (key === 'OD') return +(s % 2 === 1 && !tr); if (key === 'EV') return +(s % 2 === 0 && !tr);
  if (key === 'AT') return +tr;
  if (key.startsWith('TR')) return +(tr && d[0] === +key[2]);
  if (key[0] === 'T') return +(s === +key.slice(1));
  if (key[0] === 'N') return cnt(+key[1]);
  if (key[0] === 'D') return +(cnt(+key[1]) >= 2);
  if (key[0] === 'C') return +(cnt(+key[1]) > 0 && cnt(+key[2]) > 0);
  return 0;
}
// 머니 휠: 64칸(1×27 2×18 5×9 10×5 25×2 50×1, 보너스 x3·x5). 보너스가 나오면 배수를 곱하고 다시 돌린다(최대 3번, 세 번째는 숫자 칸만)
export const WHEEL = ['50','1','2','1','5','1','2','1','10','2','1','5','1','2','1','2','x3','25','5','1','2','10','1','2','1','5','1','2','1','1','2','1','x5','5','10','2','1','1','2','1','5','2','1','1','1','2','10','5','25','2','1','1','2','1','5','2','1','1','1','10','2','5','2','1'];
const WHEEL_NUM = WHEEL.map((v, i) => v[0] === 'x' ? -1 : i).filter(i => i >= 0);
export function wheelRound(seedHex, k) {
  const r = stream(seedHex, 'wheel|' + k), spins = []; let multiplier = 1;
  for (let s = 0; s < 3; s++) {
    const i = s === 2 ? WHEEL_NUM[r.int(WHEEL_NUM.length)] : r.int(WHEEL.length); spins.push(i);
    const v = WHEEL[i]; if (v[0] === 'x') { multiplier *= +v.slice(1); continue; }
    return { spins, win: v, multiplier, k };   // mult 는 번개 바카라 이름이라 공개 전에 지워짐 — 쓰지 않는다
  }
}

// 번개 카드(라이트닝): 판마다 슈 시드에서 — 베팅 마감 뒤에 공개
export function bolts(seedHex, k, kind) {
  const r = stream(seedHex, 'bolt|' + k), w = r.float(), out = [], seen = new Set();
  const n = kind === 'dt' ? (w < .4 ? 1 : w < .72 ? 2 : w < .92 ? 3 : 4) : (w < .35 ? 1 : w < .65 ? 2 : w < .85 ? 3 : w < .96 ? 4 : 5);
  while (out.length < n) { const c = RANKS[r.int(13)] + SUITS[r.int(4)]; if (seen.has(c)) continue; seen.add(c); out.push({ c, m: [2, 2, 3, 3, 4, 5, 8][r.int(7)] }); }
  return out;
}
export function boltMult(rd, bs, max) {
  if (!rd.win) return 1; const map = new Map(bs.map(b => [b.c, b.m]));
  const hand = rd.win === 'P' ? rd.P : rd.win === 'B' ? rd.B : rd.P.concat(rd.B);
  let m = 1; for (const c of hand) if (map.has(c)) m *= map.get(c); return Math.min(max, m);
}

// 판 진행 시각(판 시작 기준 ms) — 화면 연출과 같은 값. 결과 시각에 정산한다.
export const TIMING = {
  bac: { ms: 25000, betEnd: 14000, deal: [15000, 15900, 16800, 17700], p3: 18900, b3: 19900, resultMin: 19200 },
  speed: { ms: 15000, betEnd: 7000, deal: [7600, 8200, 8800, 9400], p3: 10100, b3: 10800, resultMin: 10600 },
  dt: { ms: 20000, betEnd: 12000, resultMin: 15600 },
  ab: { ms: 30000, betEnd: 13000, deal: [14000, 14800], resultMin: 15500 },
  dice: { ms: 40000, betEnd: 14000, playAt: 15000 },   // 주사위 여러 번 튕김(12-01) — 36초 → 40초
  sicbo: { ms: 32000, betEnd: 15000, playAt: 17000, diceMs: 8000 },   // 마감 → (번개 공개) → 흔들기 8초 → 결과
  wheel: { ms: 42000, betEnd: 15000, spinAt: 16000, spinMs: 6500, gap: 2000 },
};
TIMING.lsicbo = TIMING.sicbo;
TIMING.light = TIMING.bac;
export function resultAt(type, rd, squeeze) {
  const T = TIMING[type];
  if (type === 'dt') return T.resultMin;
  if (type === 'ab') { const gap = Math.min(420, 11500 / Math.max(1, rd.n)); return Math.max(T.resultMin, T.deal[1] + (rd.n - 1) * gap + 1200); }
  if (type === 'sicbo' || type === 'lsicbo') return T.playAt + T.diceMs + 400;
  if (type === 'wheel') return T.spinAt + rd.spins.length * T.spinMs + (rd.spins.length - 1) * T.gap + 600;
  if (type === 'dice') return T.playAt + 500 + rd.boosts.length * 840 + 450 + 9300 + 650 + (rd.sum - 1) * 340 + 680;
  const t = rd.order.map((s, i) => i < 4 ? T.deal[i] : (s === 'P3' ? T.p3 : (rd.order.includes('P3') ? T.b3 : T.p3)));
  return Math.max(T.resultMin, Math.max(...t) + 1100) + (squeeze ? 1900 : 0);
}
