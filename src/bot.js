// 캐릭터가 둘 수를 고른다.
import { Chess } from '../vendor/chess.js/chess.js';
import { cpToWin } from './engine.js';
import { bookMove } from './openings.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/**
 * 하루(500)의 실수 분포. 한 수마다 "이번엔 얼마나 놓칠지"를 먼저 뽑고,
 * 그만큼 손해인 후보수 중에서 사람 눈에 그럴듯한 수를 고른다. [손실 상한(%p), 확률]
 * 확률은 자기 대국의 큰 실수(150cp 이상 손실) 비율이 chess.com 500대(22~26%)와 비슷해지도록 맞췄다.
 * https://chessstats.gg/stats/rating-500
 */
export const HARU_ERRORS = [
  [1.5, 0.34],
  [3.7, 0.1],
  [6.5, 0.16],
  [12, 0.28],
  [25, 0.08],
  [45, 0.04],
];

/** 하루가 한 수 메이트를 알아볼 확률. chess.com 500대가 유일한 좋은 수를 찾는 비율(63~66%)에 맞췄다. */
export const HARU_MATE_IN_1 = 0.65;

/** 승률 손실. 이미 이기거나 진 국면에서도 기물을 막 던지지 않도록 기물 손실도 같이 본다. */
export function moveLoss(best, line) {
  const clamp = (cp) => Math.max(-1500, Math.min(1500, cp));
  const material = ((clamp(best.cp) - clamp(line.cp)) / 100) * 6;
  return Math.max(cpToWin(best.cp) - cpToWin(line.cp), Math.min(material, 60));
}

/** 이 수를 두면 퀸이 공짜로(또는 더 싼 기물에) 잡히는가 */
export function hangsQueen(chess, uci) {
  const me = chess.turn();
  const foe = me === 'w' ? 'b' : 'w';
  const takesQueen = chess.get(uci.slice(2, 4))?.type === 'q';
  if (takesQueen) return false;
  const next = new Chess(chess.fen());
  next.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return next.findPiece({ type: 'q', color: me }).some((sq) => {
    const attackers = next.attackers(sq, foe);
    if (!attackers.length) return false;
    return attackers.some((a) => next.get(a).type !== 'q') || !next.attackers(sq, me).length;
  });
}

// 공격적인 입문자의 눈에 먼저 들어오는 수: 체크, 잡는 수, 전진, 전개
function appeal(m) {
  let w = 1;
  if (/[+#]/.test(m.san)) w *= 1.8;
  if (m.captured) w *= 1.4 + VALUE[m.captured] * 0.1;
  const forward = (Number(m.to[1]) - Number(m.from[1])) * (m.color === 'w' ? 1 : -1);
  if (forward > 0) w *= 1.3;
  if (forward < 0) w *= 0.6;
  if ('nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8')) w *= 1.4;
  if (m.isKingsideCastle() || m.isQueensideCastle()) w *= 2;
  else if (m.piece === 'k') w *= 0.5;
  return w;
}

function weighted(items, weight, rng) {
  const ws = items.map(weight);
  let r = rng() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((r -= ws[i]) <= 0) return items[i];
  return items.at(-1);
}

export function pickHumanlike(chess, lines, errors = HARU_ERRORS, rng = Math.random) {
  let pool = lines.map((l) => ({ uci: l.pv[0], loss: moveLoss(lines[0], l), mate: l.mate }));
  // 비인간적인 수 제한: 퀸 헌납과 바로 다음 수에 메이트당하는 수는 다른 수가 있으면 두지 않는다.
  for (const bad of [(m) => m.mate === -1, (m) => hangsQueen(chess, m.uci)]) {
    const ok = pool.filter((m) => !bad(m));
    if (ok.length) pool = ok;
  }
  // 한 수 메이트는 cp만 보면 크게 이기는 다른 수와 구별되지 않아서 따로 찾게 한다.
  if (lines[0].mate === 1 && rng() < HARU_MATE_IN_1) return lines[0].pv[0];
  const legal = new Map(chess.moves({ verbose: true }).map((m) => [m.lan, m]));
  let r = rng();
  let bucket = errors.findIndex(([, p]) => (r -= p) <= 0);
  if (bucket < 0) bucket = errors.length - 1;
  for (; bucket >= 0; bucket--) {
    const low = bucket ? errors[bucket - 1][0] : -Infinity;
    const found = pool.filter((m) => m.loss > low && m.loss <= errors[bucket][0]);
    if (found.length) return weighted(found, (m) => appeal(legal.get(m.uci)), rng).uci;
  }
  return pool.reduce((a, b) => (b.loss < a.loss ? b : a)).uci;
}

/**
 * @param moves 지금까지 둔 UCI 수. 반복 무승부를 엔진이 알 수 있게 FEN 대신 수순을 넘긴다.
 * @returns {Promise<string>} UCI 수
 */
export async function chooseMove(engine, character, chess, moves, { rng = Math.random, useBook = true, errors } = {}) {
  if (useBook) {
    const san = bookMove(character.id, chess, rng);
    if (san) return new Chess(chess.fen()).move(san).lan;
  }
  if (character.uciElo) return (await engine.search({ moves, depth: 6, elo: character.uciElo })).best;
  const { lines } = await engine.search({ moves, depth: 5, multipv: 40 });
  return pickHumanlike(chess, lines, errors, rng);
}
