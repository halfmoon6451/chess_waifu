// 대국 분석과 복기 장면 고르기
import { Chess } from '../vendor/chess.js/chess.js';
import { cpToWin } from './engine.js';
import { blundersOf, drops, RULES } from './rules.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const DEPTH = 12;

/** 한 국면의 분석. 값은 모두 백 기준 승률이다. */
export async function analysePosition(engine, moves) {
  const chess = new Chess();
  for (const m of moves) chess.move(m);
  if (chess.isGameOver()) {
    return { win: chess.isCheckmate() ? (chess.turn() === 'w' ? 0 : 100) : 50, lines: [] };
  }
  const { lines } = await engine.search({ moves, depth: DEPTH, multipv: 2 });
  const white = (w) => (chess.turn() === 'w' ? w : 100 - w);
  const out = lines.map((l) => ({ win: white(cpToWin(l.cp)), mate: l.mate, pv: l.pv.slice(0, 5) }));
  return { win: out[0].win, lines: out };
}

/** 대국 중에 국면이 생길 때마다 뒤에서 분석해 둔다. 결과는 대국이 끝난 뒤에만 쓴다. */
export class Analyst {
  constructor(engine) {
    this.engine = engine;
    this.jobs = [];
  }

  /** 지금까지의 수순 중 아직 분석하지 않은 국면을 모두 넣는다. */
  sync(moves) {
    for (let i = this.jobs.length; i <= moves.length; i++) {
      this.jobs.push(analysePosition(this.engine, moves.slice(0, i)));
    }
  }

  async finish(moves, onProgress = () => {}) {
    this.sync(moves);
    const out = [];
    for (const job of this.jobs) {
      out.push(await job);
      onProgress(out.length, this.jobs.length);
    }
    return out;
  }
}

/** UCI 수순을 fen 국면에서 SAN으로 바꾼다. */
export function toSan(fen, ucis) {
  const chess = new Chess(fen);
  const out = [];
  for (const u of ucis) {
    try {
      out.push(chess.move(u).san);
    } catch {
      break;
    }
  }
  return out;
}

export const fenAt = (moves, ply) => {
  const chess = new Chess();
  for (const m of moves.slice(0, ply)) chess.move(m);
  return chess.fen();
};

export const moveLabel = (ply) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}`;

/** 수마다 엔진 최선수를 뒀는지 */
export const bestPlayed = (moves, evals) => moves.map((m, i) => evals[i].lines[0]?.pv[0] === m);

/** 이 대국에서 나온 유저의 블런더 */
export const gameBlunders = (g) =>
  blundersOf(g.evals.map((e) => (g.color === 'w' ? e.win : 100 - e.win)), g.color, bestPlayed(g.moves, g.evals));

/** 유저 실수의 종류. 엔진의 응수만 보고 판단한다. */
export function mistakeKind(game, ply) {
  const mine = (w) => (game.color === 'w' ? w : 100 - w);
  const before = game.evals[ply];
  const after = game.evals[ply + 1];
  const reply = after.lines[0];
  // mate는 둘 차례 기준이라, 내 수 다음의 양수는 상대가 메이트를 가졌다는 뜻이다.
  if (after.lines.length ? reply.mate > 0 : mine(after.win) === 0) return '메이트 허용';
  if (before.lines[0]?.mate > 0) return '메이트 놓침';
  const chess = new Chess(fenAt(game.moves, ply + 1));
  const capture = reply && chess.moves({ verbose: true }).find((m) => m.lan === reply.pv[0])?.captured;
  if (capture && VALUE[capture] >= 3) return '기물 헌납';
  if (mine(before.win) >= 65) return '우세 놓침';
  return '전술·포지션 판단';
}

/**
 * 복기 장면. 전환점 → 유저 블런더 → 유저의 좋은 수 순으로 고르고, 화면에는 둔 순서대로 보여준다.
 * 장면은 항상 유저가 둘 차례인 국면(ply)이다.
 */
export function pickScenes(game, wanted) {
  const total = game.moves.length;
  const wins = game.evals.map((e) => (game.color === 'w' ? e.win : 100 - e.win));
  const limit = Math.min(wanted, total < 30 ? 1 : total < 50 ? 2 : Infinity);
  const first = game.color === 'w' ? 0 : 1;
  const scenes = [];
  const add = (ply, kind) => {
    if (scenes.length < limit && ply < total && !scenes.some((s) => s.ply === ply)) scenes.push({ ply, kind });
  };

  // 전환점: 결과 쪽으로 가장 크게 움직인 수. 상대의 실수였다면 바로 다음 내 차례를 본다.
  const sign = game.result === 'win' ? 1 : game.result === 'loss' ? -1 : 0;
  let turn = -1;
  let swing = 0;
  for (let p = 0; p < total; p++) {
    const d = wins[p + 1] - wins[p];
    const size = sign ? d * sign : Math.abs(d);
    if (size > swing) [turn, swing] = [p, size];
  }
  if (swing >= 5) add(turn % 2 === first ? turn : turn + 1, 'turning');

  const best = bestPlayed(game.moves, game.evals);
  drops(wins, game.color)
    .filter((d) => d.drop >= RULES.blunder && !best[d.ply])
    .sort((a, b) => b.drop - a.drop)
    .forEach((d) => add(d.ply, 'blunder'));

  // 좋은 수: 엔진 최선수를 뒀고, 두 번째 후보와 차이가 큰 경우. 바로 되잡는 수는 뺀다.
  const good = [];
  for (let p = first; p < total; p += 2) {
    const [a, b] = game.evals[p].lines;
    if (!a || !b || a.pv[0] !== game.moves[p]) continue;
    const recapture = p > 0 && game.moves[p - 1].slice(2, 4) === game.moves[p].slice(2, 4);
    const gap = Math.abs(a.win - b.win);
    if (!recapture && gap >= 10) good.push({ p, gap });
  }
  good.sort((a, b) => b.gap - a.gap).forEach((g) => add(g.p, 'good'));

  return scenes.sort((a, b) => a.ply - b.ply);
}

/** 장면 하나에 대해 엔진이 확인한 사실. 고정 해설과 AI 해설 모두 이것만 근거로 쓴다. */
export function sceneFacts(game, ply) {
  const fen = fenAt(game.moves, ply);
  const mine = (w) => Math.round(game.color === 'w' ? w : 100 - w);
  const { lines } = game.evals[ply];
  const next = game.evals[ply + 1];
  // 최선수를 뒀으면 다시 분석한 승률이 낮아졌어도 실수가 아니다.
  const drop = lines[0].pv[0] === game.moves[ply] ? 0 : Math.max(0, mine(game.evals[ply].win) - mine(next.win));
  return {
    fen,
    label: moveLabel(ply),
    played: game.sans[ply],
    best: toSan(fen, lines[0].pv.slice(0, 1))[0],
    bestLine: toSan(fen, lines[0].pv),
    second: lines[1] ? toSan(fen, lines[1].pv.slice(0, 1))[0] : null,
    secondWin: lines[1] ? mine(lines[1].win) : null,
    refutation: next.lines[0] ? toSan(fenAt(game.moves, ply + 1), next.lines[0].pv) : [],
    before: mine(game.evals[ply].win),
    after: mine(next.win),
    drop,
    kind: drop >= RULES.blunder ? mistakeKind(game, ply) : null,
  };
}

/** 이 수가 최선수이거나 최선수와 거의 같은가. win은 이 수를 둔 뒤의 유저 승률이다. */
export const isGood = (f, san, win) => san === f.best || f.before - win < RULES.goodEnough;

/** 장면에서 이미 계산해 둔 수의 승률. 모르는 수면 undefined. 실전에서 둔 수는 항상 둔 뒤의 분석값을 쓴다. */
export const knownWin = (f, san) => ({ [f.second]: f.secondWin, [f.best]: f.before, [f.played]: f.after })[san];

export function explain(f) {
  const best = `엔진 최선수는 ${f.best} (승률 ${f.before}%). 이어지는 수순: ${f.bestLine.join(' ')}`;
  if (f.played === f.best) return `실전에서 둔 ${f.played}, 바로 그 수가 엔진 최선수야. 승률 ${f.after}%.`;
  if (f.drop < RULES.goodEnough) return `${best}\n실전의 ${f.played}도 승률 ${f.after}%로 거의 차이가 없어.`;
  const answer = f.refutation.length ? ` 상대의 최선 응수는 ${f.refutation.slice(0, 3).join(' ')}.` : '';
  return `${best}\n실전의 ${f.played} 뒤에는 승률이 ${f.after}%로 ${f.drop}%p 떨어졌어.${f.kind ? ` (${f.kind})` : ''}${answer}`;
}

/** 복기를 마칠 때 남기는 한 줄 */
export function lessonOf(game, scenes) {
  const worst = scenes.map((s) => sceneFacts(game, s.ply)).sort((a, b) => b.drop - a.drop)[0];
  if (!worst || worst.drop < RULES.goodEnough) return `${game.opening}에서 큰 실수 없이 뒀다.`;
  return `${worst.label} ${worst.played} 대신 ${worst.best}${worst.kind ? ` (${worst.kind})` : ''}.`;
}
