// 엔진 설정(UCI_Elo) 후보를 비교한다. 자기 대국으로 평균 손실과 100cp 이상 실수율을 재고(human-check.mjs와 같은 방식),
// 바비·하루와 붙여 승률을 잰다. 오프닝 북은 실제 게임과 똑같이 쓴다.
// 사용법: node scripts/tune.mjs 1320,1450,1600,1750 [대국 수=20] [캐릭터=yuna]
import { availableParallelism } from 'node:os';
import { Chess } from '../vendor/chess.js/chess.js';
import { chooseMove } from '../src/bot.js';
import { byId } from '../src/characters.js';
import { nodeEngine } from './node-engine.mjs';

const elos = (process.argv[2] ?? '1320,1450,1600,1750').split(',').map(Number);
const GAMES = Number(process.argv[3] ?? 20);
const base = byId(process.argv[4] ?? 'yuna');
const cap = (cp) => Math.max(-1000, Math.min(1000, cp));
const BOOK = 8; // 이만큼은 북일 수 있어서 손실에서 뺀다

async function selfPlay(engine, who) {
  const chess = new Chess();
  const moves = [];
  const losses = [];
  let before = 0;
  await engine.newGame();
  while (!chess.isGameOver() && moves.length < 100) {
    const uci = await chooseMove(engine, who, chess, moves);
    const booked = moves.length < BOOK;
    chess.move(uci);
    moves.push(uci);
    if (chess.isGameOver()) break;
    const after = -cap((await engine.search({ moves, depth: 10 })).lines[0].cp);
    // 이미 승부가 난 국면은 손실이 의미가 없어서 뺀다.
    if (!booked && Math.abs(before) < 600) losses.push(Math.max(0, before - after));
    before = -after;
  }
  return losses;
}

/** who의 점수(1, 0.5, 0) */
async function match(engine, who, foe, white) {
  const chess = new Chess();
  const moves = [];
  await engine.newGame();
  while (!chess.isGameOver() && moves.length < 300) {
    const mine = (chess.turn() === 'w') === white;
    const uci = await chooseMove(engine, mine ? who : foe, chess, moves);
    chess.move(uci);
    moves.push(uci);
  }
  if (!chess.isCheckmate()) return 0.5;
  return (chess.turn() === 'b') === white ? 1 : 0;
}

const jobs = [];
const out = new Map(elos.map((e) => [e, { games: [], bobby: [], haru: [] }]));
for (const e of elos) {
  const who = { ...base, uciElo: e };
  for (let g = 0; g < GAMES; g++) {
    jobs.push(async (en) => out.get(e).games.push(await selfPlay(en, who)));
    for (const id of ['bobby', 'haru']) jobs.push(async (en) => out.get(e)[id].push(await match(en, who, byId(id), g % 2 === 0)));
  }
}
await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
  const engine = nodeEngine();
  while (jobs.length) await jobs.shift()(engine);
  engine.close();
}));

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const acpl = (games) => mean(games.flat());
/** 판 단위로 다시 뽑은 95% 구간 */
function interval(games) {
  const vs = Array.from({ length: 1000 }, () => acpl(games.map(() => games[Math.floor(Math.random() * games.length)]))).sort((a, b) => a - b);
  return `${vs[25].toFixed(0)}~${vs[974].toFixed(0)}`;
}
console.log('UCI_Elo | 평균 손실 (95%) | 100cp 이상 실수 | 바비 상대 | 하루 상대 | 수');
for (const [e, r] of out) {
  const all = r.games.flat();
  console.log(`${e} | ${acpl(r.games).toFixed(1)}cp (${interval(r.games)}) | ${((100 * all.filter((l) => l >= 100).length) / all.length).toFixed(1)}% | ${(100 * mean(r.bobby)).toFixed(0)}% | ${(100 * mean(r.haru)).toFixed(0)}% | ${all.length}`);
}
