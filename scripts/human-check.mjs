// 하루의 실수 분포를 사람 통계와 비교한다. 두 하루가 서로 두게 하고 더 깊은 분석으로 손실을 잰다.
// 비교 기준(chess.com 3+0 블리츠, 800~899): 평균 손실 85.6cp, 100cp 이상 실수 24.6%
// https://www.chess.com/blog/Jordi641/hunting-for-context-in-336-million-blitz-moves
// 사용법: node scripts/human-check.mjs [대국 수=12]
import { Chess } from '../vendor/chess.js/chess.js';
import { chooseMove, HARU_ERRORS } from '../src/bot.js';
import { byId } from '../src/characters.js';
import { nodeEngine } from './node-engine.mjs';

const games = Number(process.argv[2] ?? 12);
const errors = process.env.ERRORS ? JSON.parse(process.env.ERRORS) : HARU_ERRORS;
const who = byId(process.env.WHO ?? 'haru');
const cap = (cp) => Math.max(-1000, Math.min(1000, cp));

async function run() {
  const engine = nodeEngine();
  const losses = [];
  for (let g = 0; g < Math.ceil(games / 4); g++) {
    const chess = new Chess();
    const moves = [];
    let before = 0;
    while (!chess.isGameOver() && moves.length < 100) {
      const uci = await chooseMove(engine, who, chess, moves, { errors });
      const booked = moves.length < 8;
      chess.move(uci);
      moves.push(uci);
      if (chess.isGameOver()) break;
      const after = -cap((await engine.search({ moves, depth: 10 })).lines[0].cp);
      // 이미 승부가 난 국면은 손실이 의미가 없어서 뺀다.
      if (!booked && Math.abs(before) < 600) losses.push(Math.max(0, before - after));
      before = -after;
    }
  }
  engine.close();
  return losses;
}

const all = (await Promise.all([run(), run(), run(), run()])).flat();
const mean = all.reduce((a, b) => a + b, 0) / all.length;
console.log(`${who.name}: 수 ${all.length}개, 평균 손실 ${mean.toFixed(0)}cp, 100cp 이상 실수 ${((100 * all.filter((l) => l >= 100).length) / all.length).toFixed(1)}%`);
