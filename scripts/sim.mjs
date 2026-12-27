// 봇끼리의 실력 차이 검증. 옆 단계끼리 붙이고 1320을 기준점으로 더한다.
// 엔진끼리의 척도라 사람 레이팅과는 다르다. 사람과의 비교는 human-check.mjs를 본다.
// 사용법: node scripts/sim.mjs [대국 수=60]
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Chess } from '../vendor/chess.js/chess.js';
import { chooseMove, HARU_ERRORS } from '../src/bot.js';
import { nodeEngine } from './node-engine.mjs';

const GAMES = Number(process.argv[2] ?? 60);
const sf = (elo) => ({ name: `SF${elo}`, id: 'yuna', uciElo: elo });
const errors = process.env.ERRORS ? JSON.parse(process.env.ERRORS) : HARU_ERRORS;
const haru = { name: '하루', id: 'haru', errors };
const LADDER = process.env.HARU_ONLY ? [sf(1320), haru] : [sf(1800), sf(1560), sf(1320), haru];

async function play(engine, white, black) {
  const chess = new Chess();
  const moves = [];
  await engine.newGame();
  // 북 대신 무작위 첫 4수로 다양하게 시작한다.
  for (let i = 0; i < 4; i++) {
    const ms = chess.moves({ verbose: true });
    moves.push(chess.move(ms[Math.floor(Math.random() * ms.length)].lan).lan);
  }
  while (!chess.isGameOver() && moves.length < 240) {
    const p = chess.turn() === 'w' ? white : black;
    const uci = await chooseMove(engine, p, chess, moves, { useBook: false, errors: p.errors });
    chess.move(uci);
    moves.push(uci);
  }
  if (chess.isCheckmate()) return chess.turn() === 'w' ? 0 : 1;
  return 0.5;
}

// 작업 프로세스: "단계 번호, 색" 목록을 받아 한 판씩 결과를 출력한다.
if (process.argv[2] === '--worker') {
  const engine = nodeEngine();
  for (const [i, g] of JSON.parse(process.argv[3])) {
    const [a, b] = [LADDER[i], LADDER[i + 1]];
    console.log(JSON.stringify([i, g % 2 ? 1 - (await play(engine, b, a)) : await play(engine, a, b)]));
  }
  engine.close();
  process.exit(0);
}

const cores = Math.min(8, availableParallelism());
const batches = Array.from({ length: cores }, () => []);
const pairs = LADDER.length - 1;
for (let n = 0; n < pairs * GAMES; n++) batches[n % cores].push([n % pairs, Math.floor(n / pairs)]);
const score = LADDER.map(() => []);
await Promise.all(
  batches.map(
    (batch) =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker', JSON.stringify(batch)], {
          stdio: ['ignore', 'pipe', 'inherit'],
        });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.on('close', (code) => {
          if (code) return reject(new Error(`작업 프로세스가 코드 ${code}로 끝났어`));
          for (const line of out.trim().split('\n')) {
            const [i, r] = JSON.parse(line);
            score[i].push(r);
          }
          resolve();
        });
      }),
  ),
);

const elo = (s) => 400 * Math.log10(s / (1 - s));
const gaps = score.slice(0, -1).map((rs) => {
  const n = rs.length;
  // 전승이어도 무한대가 되지 않게 반 판씩 더한다.
  const s = (rs.reduce((a, b) => a + b, 0) + 0.5) / (n + 1);
  const se = Math.sqrt((s * (1 - s)) / n);
  return { s, gap: elo(s), err: (1.96 * se * 400) / (Math.LN10 * s * (1 - s)) };
});
gaps.forEach((g, i) => {
  console.log(`${LADDER[i].name} vs ${LADDER[i + 1].name}: ${(g.s * 100).toFixed(0)}% → ${g.gap.toFixed(0)}점 차 (±${g.err.toFixed(0)})`);
});
const base = LADDER.findIndex((p) => p.name === 'SF1320');
LADDER.forEach((p, i) => {
  const part = i < base ? gaps.slice(i, base) : gaps.slice(base, i);
  const d = part.reduce((a, g) => a + g.gap, 0) * (i < base ? 1 : -1);
  const e = Math.hypot(...part.map((g) => g.err));
  console.log(`${p.name}: ${(1320 + d).toFixed(0)}${part.length ? ` ±${e.toFixed(0)}` : ' (기준)'}`);
});
