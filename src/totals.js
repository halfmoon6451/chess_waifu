// 누적 전적. 대국 원본은 캐릭터마다 최근 몇 판만 남기므로, 전체 기록은 여기 숫자로 쌓는다.
import { mistakeKind } from './analysis.js';
import { blundersOf, RULES } from './rules.js';

export const emptyTotals = () => ({
  games: 0, // 전체 판 수. 다음 대국 번호도 여기서 나온다
  chars: {}, // id → { win, draw, loss }
  openings: {}, // 이름 → { win, draw, loss }
  mistakes: {}, // 실수 종류 → 횟수
});

const none = () => ({ win: 0, draw: 0, loss: 0 });
export const played = (r) => r.win + r.draw + r.loss;

/** 이 캐릭터와의 전적 */
export const recordWith = (totals, id) => totals.chars[id] ?? none();

/** 끝난 대국 하나를 더한다. 실수 종류는 기보를 다시 돌려야 알 수 있어서 이때 한 번만 센다. */
export function addToTotals(totals, game) {
  totals.games++;
  (totals.chars[game.charId] ??= none())[game.result]++;
  (totals.openings[game.opening] ??= none())[game.result]++;
  const wins = game.evals.map((e) => (game.color === 'w' ? e.win : 100 - e.win));
  for (const b of blundersOf(wins, game.color)) {
    const kind = mistakeKind(game, b.ply);
    totals.mistakes[kind] = (totals.mistakes[kind] ?? 0) + 1;
  }
}

/** 캐릭터마다 최근 대국만 남긴다. 순서는 그대로다. */
export function keepRecent(games, max = RULES.keepGames) {
  const left = {};
  return games
    .toReversed()
    .filter((g) => (left[g.charId] = (left[g.charId] ?? 0) + 1) <= max)
    .toReversed();
}

/** 많이 둔 순서 */
export const openingStats = (totals) => Object.entries(totals.openings).sort((a, b) => played(b[1]) - played(a[1]));

/** 유저가 자주 하는 실수. 많은 순서 */
export const mistakeStats = (totals) => Object.entries(totals.mistakes).sort((a, b) => b[1] - a[1]);
