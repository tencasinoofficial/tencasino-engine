// 테이블 규칙표 — 게임 종류·배당·한도·수수료. 엔진이 가진다(관리자·파트너가 바꾸지 못한다).
// 관리자는 테이블을 켜고 끄는 것만 한다.
const BAC_PAY = { P: 2, B: 1.95, T: 9, PP: 12, BP: 12 };
const DT_PAY = { P: 2, B: 2, T: 9, ST: 51 };
const DT_NAMES = { P: 'DRAGON', B: 'TIGER', T: 'TIE' };
// 식보 배당(이익 배수 x:1). 숫자 칸(N)은 나온 개수에 따라 npay[1~3]
const sbPay = (tot, d, tr, at, c) => { const o = { SM: 1, BG: 1, OD: 1, EV: 1 }; for (const [a, v] of Object.entries(tot)) { o['T' + a] = v; o['T' + (21 - a)] = v; }
  for (let n = 1; n <= 6; n++) { o['N' + n] = 1; o['D' + n] = d; o['TR' + n] = tr; } o.AT = at; for (let a = 1; a <= 6; a++) for (let b = a + 1; b <= 6; b++) o['C' + a + b] = c; return o; };
const SB_PAY = sbPay({ 4: 66, 5: 34, 6: 20, 7: 13, 8: 9, 9: 7, 10: 6.5 }, 12, 200, 34, 6);
const LSB_PAY = sbPay({ 4: 53, 5: 25, 6: 14.5, 7: 9.5, 8: 6.5, 9: 5.5, 10: 5 }, 9.5, 160, 34, 5);   // 번개 배수가 붙는 칸은 기본 배당을 낮춤
const t = (id, type, ko, en, o = {}) => ({ id, type, title: { ko, en }, min: 1000, max: 1000000, chips: [1000, 5000, 10000, 50000, 100000, 500000], tieRefund: 1, fee: 0, ...o });

export const TABLES = [
  t('baccarat', 'bac', '바카라', 'Baccarat', { pay: BAC_PAY }),
  t('baccarat-noir', 'bac', '바카라 누아르 · VIP', 'Baccarat Noir · VIP', { pay: BAC_PAY, min: 50000, max: 10000000, chips: [10000, 50000, 100000, 500000, 1000000, 5000000] }),
  t('baccarat-rubis', 'bac', '바카라 루비', 'Baccarat Rubis', { pay: BAC_PAY, min: 5000, max: 3000000, chips: [5000, 10000, 50000, 100000, 500000, 1000000] }),
  t('speedbaccarat', 'speed', '스피드 바카라', 'Speed Baccarat', { pay: BAC_PAY }),
  t('speedbaccarat-azure', 'speed', '스피드 바카라 아주르', 'Speed Baccarat Azure', { pay: BAC_PAY, min: 2000, max: 2000000, chips: [2000, 5000, 10000, 50000, 100000, 500000] }),
  t('lightningbaccarat', 'light', '⚡ 라이트닝 바카라', '⚡ Lightning Baccarat', { pay: { P: 2, B: 1.95, T: 6, PP: 12, BP: 12 }, fee: 0.2, bolt: 512 }),
  t('super6baccarat', 'bac', '슈퍼 6 바카라', 'Super 6 Baccarat', { pay: { P: 2, B: 2, T: 9, PP: 12, BP: 12, S6: 13 }, super6: true }),
  t('peekbaccarat', 'bac', '피크 바카라', 'Peek Baccarat', { pay: BAC_PAY, squeeze: true }),
  t('dragontiger', 'dt', '드래곤 타이거', 'Dragon Tiger', { pay: DT_PAY, names: DT_NAMES, tieRefund: 0.5 }),
  t('dragontiger-imperial', 'dt', '드래곤 타이거 임페리얼', 'Dragon Tiger Imperial', { pay: DT_PAY, names: DT_NAMES, tieRefund: 0.5, min: 20000, max: 5000000, chips: [10000, 50000, 100000, 500000, 1000000, 5000000] }),
  t('dragontiger-jade', 'dt', '드래곤 타이거 제이드', 'Dragon Tiger Jade', { pay: DT_PAY, names: DT_NAMES, tieRefund: 0.5, max: 500000, chips: [1000, 2000, 5000, 10000, 50000, 100000] }),
  t('lightningdragontiger', 'dt', '⚡ 라이트닝 드래곤 타이거', '⚡ Lightning Dragon Tiger', { pay: DT_PAY, names: DT_NAMES, tieRefund: 0.5, fee: 0.2, bolt: 64 }),
  t('casinowar', 'dt', '카지노 워', 'Casino War', { pay: { P: 2, B: 2, T: 11 }, names: { P: 'PLAYER', B: 'DEALER', T: 'TIE' }, tieRefund: 0.5 }),
  t('andarbahar', 'ab', '안다르 바하르', 'Andar Bahar', { pay: { P: 1.9, B: 2 }, names: { P: 'ANDAR', B: 'BAHAR', T: 'TIE' } }),
  t('diceboard', 'dice', '다이스 보드', 'Dice Board', { max: 200000 }),
  t('sicbo', 'sicbo', '식보', 'Sic Bo', { pay: SB_PAY, npay: [0, 1, 2, 12] }),
  t('lightningsicbo', 'lsicbo', '⚡ 라이트닝 식보', '⚡ Lightning Sic Bo', { pay: LSB_PAY, npay: [0, 1, 2, 12], cap: 1000 }),
  t('moneywheel', 'wheel', '머니 휠', 'Money Wheel', { pay: { 1: 1, 2: 2, 5: 5, 10: 10, 25: 25, 50: 50 }, chips: [1000, 2000, 5000, 10000, 50000, 100000] }),
];
export const TABLE = Object.fromEntries(TABLES.map(x => [x.id, x]));
// 슈(또는 묶음) 구성: shoe = 8덱 슈, block = 판 묶음(시드 하나). shuffle = 첫 칸은 「새 슈 만드는 중」
export const SHOE_KIND = { bac: 'bac', speed: 'bac', light: 'bac', dt: 'dt' };
export const BLOCK = { ab: 40, dice: 50, sicbo: 50, lsicbo: 50, wheel: 50 };
export const hasShuffle = type => !BLOCK[type] || type === 'ab';

// 한 칸 한도 (화면과 같은 계산)
export function limits(tb) {
  if (tb.type === 'dice') { const o = {}; for (let n = 2; n <= 12; n++) o[n] = tb.max; return o; }
  if (tb.type === 'sicbo' || tb.type === 'lsicbo') {   // 배당이 큰 칸일수록 한도를 낮춤(번개 식보는 배수까지 생각해 더 낮춤)
    const o = {}, L = tb.type === 'lsicbo';
    for (const [k, p] of Object.entries(tb.pay)) o[k] = k[0] === 'N' || p <= 2 ? tb.max : k === 'AT' ? tb.max / 20 : L ? (p >= 25 ? tb.max / 100 : tb.max / 20) : (p <= 14 ? tb.max / 5 : p <= 66 ? tb.max / 20 : tb.max / 100);
    return o;
  }
  if (tb.type === 'wheel') return { 1: tb.max, 2: tb.max, 5: tb.max / 2, 10: tb.max / 5, 25: tb.max / 10, 50: tb.max / 20 };
  const m = tb.max / 1000000;
  return { P: 1e6 * m, B: 1e6 * m, T: 2e5 * m, PP: 1e5 * m, BP: 1e5 * m, ST: 5e4 * m, S6: 1e5 * m };
}
export function betKeys(tb) {
  if (tb.type === 'dice') return ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  return Object.keys(tb.pay);
}
