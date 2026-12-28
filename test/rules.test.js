import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, affectionDelta, reviewBonus, stageOf, nextRating } from '../src/rules.js';

// 유저(백)의 승률 기록을 만든다. [수 번호, 승률]을 주면 다음 지정까지 그대로 유지한다.
function wins(plies, points) {
  const out = [];
  let w = 50;
  for (let p = 0; p <= plies; p++) {
    const hit = points.find(([at]) => at === p);
    if (hit) w = hit[1];
    out.push(w);
  }
  return out;
}
const loss = (w, gap = 0, extra = {}) => classify({ wins: w, color: 'w', result: 'loss', gap, ...extra });

// 백의 블런더는 홀수 번째 값에서 떨어지고, 흑의 실수로 짝수 번째 값에서 일부 돌아온다.
const FOUR = [[11, 34], [14, 38], [15, 22], [18, 36], [19, 20], [22, 30], [23, 12], [40, 0]];
const FIVE = [[11, 34], [14, 38], [15, 22], [18, 36], [19, 20], [22, 30], [23, 12], [26, 30], [27, 11], [40, 0]];

test('블런더 4회에 회복 없이 끝나면 대패', () => {
  assert.deepEqual(loss(wins(40, FOUR)), { type: 'rout', blunders: 4 });
});

test('레이팅 차이 201~400이면 블런더 5회부터 대패', () => {
  assert.equal(loss(wins(40, FOUR), 300).type, 'loss');
  assert.equal(loss(wins(40, FIVE), 300).type, 'rout');
});

test('대형 블런더가 있으면 3회부터 대패', () => {
  const w = wins(40, [[11, 34], [14, 39], [15, 8], [18, 30], [19, 12], [40, 0]]);
  assert.deepEqual(loss(w), { type: 'rout', blunders: 3 });
});

test('승률 10% 이하에서 나온 블런더는 세지 않는다', () => {
  assert.equal(loss(wins(40, [[11, 30], [15, 10], [40, 0]])).blunders, 2);
});

test('마지막 블런더 뒤 40%를 회복했으면 대패가 아니다', () => {
  assert.equal(loss(wins(50, [...FOUR.slice(0, -1), [30, 42], [33, 30], [41, 20], [50, 0]])).type, 'loss');
});

test('접전 패배: 후반 대등, 우세 구간, 장기 저항', () => {
  assert.equal(loss(wins(70, [[63, 38], [67, 25], [70, 0]])).type, 'closeLoss');
  assert.equal(loss(wins(40, [[21, 62], [25, 48], [31, 34], [35, 20], [40, 0]])).type, 'closeLoss');
  assert.equal(loss(wins(92, [[21, 38], [41, 26], [92, 0]])).type, 'closeLoss');
});

test('초반에 무너지고 오래 버틴 판은 접전이 아니다', () => {
  assert.equal(loss(wins(92, [[11, 30], [15, 14], [92, 0]])).type, 'loss');
});

test('레이팅 차이가 크면 접전 기준이 낮아진다', () => {
  const w = wins(66, [[21, 36], [64, 20], [66, 0]]);
  assert.equal(loss(w, 0).type, 'loss');
  assert.equal(loss(w, 300).type, 'closeLoss');
  assert.equal(loss(wins(70, [[21, 20], [70, 0]]), 500).type, 'closeLoss');
});

test('승리 종류', () => {
  const win = (w) => classify({ wins: w, color: 'w', result: 'win', gap: 0 }).type;
  assert.equal(win(wins(41, [[10, 70], [20, 90], [41, 100]])), 'crushWin');
  assert.equal(win(wins(41, [[10, 85], [11, 65], [20, 90], [41, 100]])), 'win');
  assert.equal(win(wins(41, [[11, 30], [20, 80], [41, 100]])), 'closeWin');
});

test('흑으로 둔 판도 유저 수만 센다', () => {
  const w = [50, 50, 30, 30, 30, 50, 50, 0];
  assert.equal(classify({ wins: w, color: 'b', result: 'loss', gap: 0 }).blunders, 1);
});

test('바로 기권한 판은 무효', () => {
  assert.equal(loss(wins(4, []), 0, { resigned: true }).type, 'void');
  assert.equal(affectionDelta('void', 0), 0);
});

test('호감도 표', () => {
  const d = (type, gap = 0) => affectionDelta(type, gap);
  assert.deepEqual(
    ['win', 'closeWin', 'crushWin', 'draw', 'closeLoss', 'loss', 'rout'].map((t) => d(t)),
    [6, 10, 8, 1, 4, 1, -1],
  );
  assert.deepEqual([200, 201, 400, 401].map((g) => d('win', g)), [6, 7, 7, 10]);
  assert.deepEqual([-201, -401].flatMap((g) => ['win', 'closeWin', 'crushWin'].map((t) => d(t, g))), [6, 10, 8, 6, 10, 8]);
  assert.equal(d('rout', 401), 0);
  assert.equal(affectionDelta('rout', 0, 1), 0);
});

test('같은 캐릭터와 하루에 여러 판 두면 줄어든다: 수정안의 표', () => {
  const row = (type, gap = 0) => [1, 2, 3, 4].map((nth) => affectionDelta(type, gap, Infinity, nth));
  assert.deepEqual(row('win', -500), [6, 3, 1, 1]);
  assert.deepEqual(row('closeWin', -300), [10, 5, 1, 1]);
  assert.deepEqual(row('crushWin', -300), [8, 4, 1, 1]);
  assert.deepEqual(row('win'), [6, 3, 1, 1]);
  assert.deepEqual(row('win', 300), [7, 3, 1, 1]);
  assert.deepEqual(row('win', 500), [10, 5, 1, 1]);
  assert.deepEqual(row('closeLoss'), [4, 2, 1, 1]);
  assert.deepEqual(row('loss'), [1, 1, 1, 1]);
  assert.deepEqual(row('rout'), [-1, -1, -1, -1]);
  assert.deepEqual(row('draw'), [1, 1, 1, 1]);
});

test('복기 보너스는 40수 이상, 캐릭터별 하루 3회, 대국마다 한 번', () => {
  const b = (plies, paidToday = 0, reviewed = false) => reviewBonus({ plies, paidToday, reviewed });
  assert.deepEqual(b(40), { amount: 2, blocked: null });
  assert.deepEqual(b(39), { amount: 0, blocked: 'short' });
  assert.equal(b(60, 2).amount, 2);
  assert.deepEqual(b(60, 3), { amount: 0, blocked: 'cap' });
  assert.deepEqual(b(60, 0, true), { amount: 0, blocked: 'done' });
});

test('호감도 단계 경계', () => {
  assert.deepEqual([0, 19, 20, 64, 65, 109, 110, 154, 155, 200].map(stageOf), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
});

test('레이팅은 이기면 오르고 지면 내려간다', () => {
  assert.ok(nextRating(800, 1320, 1, 0) > 850);
  assert.ok(nextRating(800, 500, 0, 20) < 800);
});
