import { arrowOf, labelSpots, material } from '../src/board.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js/chess.js';
import { bookMove, openingName, REPERTOIRE } from '../src/openings.js';
import { chooseMove, hangsQueen, moveLoss, pickHumanlike } from '../src/bot.js';
import { byId, CHARACTERS, EVENTS, line } from '../src/characters.js';
import { cpToWin } from '../src/engine.js';
import { analysePosition, isGood, knownWin, lessonOf, mistakeKind, pickScenes, sceneFacts } from '../src/analysis.js';
import { brief, mentionedGame, recent, reviewPrompt, systemPrompt } from '../src/chat.js';
import { addToTotals, emptyTotals, keepRecent, mistakeStats, openingStats, recordWith } from '../src/totals.js';
import { nodeEngine } from '../scripts/node-engine.mjs';

const after = (sans) => {
  const c = new Chess();
  for (const s of sans.split(' ').filter(Boolean)) c.move(s);
  return c;
};

test('승률 공식', () => {
  assert.equal(cpToWin(0), 50);
  assert.ok(Math.abs(cpToWin(100) - 59.1) < 0.1);
  assert.equal(cpToWin(9998), 100);
  assert.equal(cpToWin(-9998), 0);
});

test('오프닝 북의 모든 수순이 규칙에 맞고 기획한 오프닝이 나온다', () => {
  for (const rep of Object.values(REPERTOIRE)) for (const lines of Object.values(rep)) lines.forEach(after);
  const first = () => 0;
  assert.equal(bookMove('haru', after('e4 e5 Nf3 Nc6'), first), 'Bc4');
  assert.equal(bookMove('haru', after('e4'), first), 'd5');
  assert.equal(bookMove('yuna', after('d4 d5'), first), 'Bf4');
  assert.equal(bookMove('yuna', after('e4'), first), 'c6');
  assert.equal(bookMove('bobby', after('e4 e5 Nf3 Nc6'), first), 'Bb5');
  assert.equal(bookMove('bobby', after('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'), first), 'a6');
  assert.equal(bookMove('haru', after('a3 h5 a4'), first), null);
  assert.equal(openingName('e4 e5 Nf3 Nc6 Bb5 a6'.split(' ')), '루이 로페즈');
});

test('퀸 헌납을 알아본다', () => {
  assert.equal(hangsQueen(after('e4 e5'), 'd1h5'), false);
  assert.equal(hangsQueen(after('e4 g6'), 'd1h5'), true);
  assert.equal(hangsQueen(after('e4 d5 exd5 Qxd5 Nc3'), 'a7a6'), true);
});

test('하루는 실수를 뽑아도 퀸을 그냥 주거나 한 수 메이트를 허용하지 않는다', () => {
  const chess = after('e4 g6');
  const lines = [
    { cp: 40, mate: null, pv: ['d2d4'] },
    { cp: -700, mate: null, pv: ['d1h5'] },
    { cp: -9999, mate: -1, pv: ['g2g4'] },
  ];
  for (let i = 0; i < 20; i++) assert.equal(pickHumanlike(chess, lines, [[60, 1]], () => i / 20), 'd2d4');
  assert.ok(moveLoss({ cp: 1000 }, { cp: 500 }) >= 30, '이긴 국면에서도 기물 손실은 큰 실수로 센다');
});

test('세 캐릭터 모두 북 없이 규칙에 맞는 수를 둔다', async () => {
  const engine = nodeEngine();
  const chess = after('e4 e5 Nf3 Nc6 Bc4');
  const moves = chess.history({ verbose: true }).map((m) => m.lan);
  for (const id of ['haru', 'yuna', 'bobby']) {
    const uci = await chooseMove(engine, byId(id), chess, moves, { useBook: false });
    assert.ok(chess.moves({ verbose: true }).some((m) => m.lan === uci), `${id}: ${uci}`);
  }
  engine.close();
});

test('학자의 메이트: 분석, 실수 종류, 복기 장면, 대화 프롬프트', async () => {
  const engine = nodeEngine();
  const chess = after('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#');
  const moves = chess.history({ verbose: true }).map((m) => m.lan);
  const evals = [];
  for (let i = 0; i <= moves.length; i++) evals.push(await analysePosition(engine, moves.slice(0, i)));
  engine.close();
  assert.equal(evals.at(-1).win, 100);
  const game = {
    id: 1, charId: 'haru', color: 'b', result: 'loss', type: 'loss', blunders: 1, opening: '오픈 게임',
    moves, sans: chess.history(), evals, pgn: chess.pgn(), lesson: null,
  };
  assert.equal(mistakeKind(game, 5), '메이트 허용');
  const scenes = pickScenes(game, 3);
  assert.deepEqual(scenes, [{ ply: 5, kind: 'turning' }]);
  const f = sceneFacts(game, 5);
  assert.equal(f.played, 'Nf6');
  assert.equal(f.after, 0);
  assert.notEqual(f.best, 'Nf6');
  assert.match(lessonOf(game, scenes), /^3\.\.\. Nf6 대신 /);

  const other = { ...game, id: 2, charId: 'bobby', opening: '루이 로페즈' };
  const games = [game, other];
  assert.equal(mentionedGame('#2 어땠어?', 'haru', games), other);
  assert.equal(mentionedGame('1번 대국 얘기하자', 'haru', games), game);
  assert.equal(mentionedGame('아까 그 판 말이야', 'haru', games), game);
  assert.equal(mentionedGame('루이로페즈 어려워', 'bobby', games), other);
  assert.equal(mentionedGame('오늘 날씨 좋다', 'haru', games), null);
  const totals = emptyTotals();
  for (const g of games) addToTotals(totals, g);
  assert.equal(totals.games, 2);
  assert.deepEqual(recordWith(totals, 'haru'), { win: 0, draw: 0, loss: 1 });
  assert.deepEqual(recordWith(totals, 'yuna'), { win: 0, draw: 0, loss: 0 });
  assert.equal(openingStats(totals).length, 2);
  assert.equal(mistakeStats(totals)[0][0], '메이트 허용');
  const ask = (message) => systemPrompt({ character: byId('haru'), stage: 1, affection: 0, rating: 800, games, totals, message });
  assert.ok(!ask('안녕').includes('Qxf7#'), '평소에는 기보를 넣지 않는다');
  assert.ok(ask('아까 그 판 어땠어?').includes('Qxf7#'));
});

test('복기 해설은 두 문장까지만 보여주고, 수 번호에서는 자르지 않는다', () => {
  assert.equal(brief('좋아! 나이트가 살아나. 그리고 더 있어. 또 있어.'), '좋아! 나이트가 살아나.');
  assert.equal(brief('여기는 3. Nf3 두는 게 좋아. 중앙을 잡거든! 끝.'), '여기는 3. Nf3 두는 게 좋아. 중앙을 잡거든!');
  assert.equal(brief('정확해.'), '정확해.');
  const facts = { fen: '', label: '3.', played: 'a3', best: 'Nf3', bestLine: ['Nf3'], refutation: [], before: 50, after: 40, kind: null };
  const ask = (detail) => reviewPrompt({ character: byId('haru'), stage: 1, facts, detail });
  assert.match(ask(false), /80자/);
  assert.doesNotMatch(ask(true), /80자/);
});

test('표시 레이팅과 엔진 설정은 따로다', () => {
  assert.deepEqual([byId('yuna').rating, byId('yuna').uciElo], [1320, 1500]);
  assert.deepEqual([byId('bobby').rating, byId('bobby').uciElo], [1800, 1800]);
});

test('대화 기록은 유저 메시지부터 시작한다', () => {
  const long = Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }));
  assert.equal(recent(long)[0].role, 'user');
  assert.equal(recent(long).at(-1).content, '24');
  assert.equal(recent([{ role: 'user', content: 'a', offline: true }, { role: 'assistant', content: 'b', offline: true }, { role: 'user', content: 'c' }]).length, 1);
});

test('화살표는 보드 방향에 맞춰 칸 중심을 잇는다', () => {
  assert.deepEqual(arrowOf('e2e4', 'w'), { x1: 4.5, y1: 6.5, x2: 4.5, y2: 4.5, length: 2 });
  assert.deepEqual(arrowOf('e2e4', 'b'), { x1: 3.5, y1: 1.5, x2: 3.5, y2: 3.5, length: 2 });
  assert.deepEqual(arrowOf('a7a8q', 'w'), { x1: 0.5, y1: 1.5, x2: 0.5, y2: 0.5, length: 1 });
});

test('캐릭터마다 최근 5판만 남기고 순서를 지킨다', () => {
  const games = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, charId: i % 7 === 6 ? 'yuna' : i % 2 ? 'haru' : 'bobby' }));
  const kept = keepRecent(games);
  for (const id of ['haru', 'bobby']) assert.equal(kept.filter((g) => g.charId === id).length, 5);
  assert.deepEqual(kept.filter((g) => g.charId === 'yuna').map((g) => g.id), [7, 14]);
  assert.deepEqual(kept.map((g) => g.id), kept.map((g) => g.id).toSorted((a, b) => a - b));
  assert.equal(kept.at(-1).id, 14);
});

test('최선수와 5%p 미만으로 차이 나는 수도 좋은 수다', () => {
  const f = { fen: '', label: '16...', played: 'Nb4', best: 'Qc7', second: 'b5', bestLine: ['Qc7'], refutation: [], before: 36, after: 14, secondWin: 32, kind: null };
  assert.deepEqual(['Qc7', 'b5', 'Nb4', 'a6'].map((m) => knownWin(f, m)), [36, 32, 14, undefined]);
  assert.ok(isGood(f, 'Qc7', 36) && isGood(f, 'b5', 32));
  assert.ok(!isGood(f, 'a6', 31) && !isGood(f, 'Nb4', 14));
  const ask = (chosen) => reviewPrompt({ character: byId('bobby'), stage: 1, facts: f, chosen });
  assert.match(ask({ san: 'b5', win: 32, good: true }), /b5 \(승률 32%\).*틀렸다고 하지 마라/);
  assert.match(ask({ san: 'a6', win: 20, good: false }), /눈에 띄게 나쁘다/);
});

test('세 캐릭터 모두 가까워지면 대사가 달라지고, 연인은 첫인사가 따로 있다', () => {
  for (const c of CHARACTERS) {
    for (const key of Object.keys(c.lines)) assert.ok(line(c, key, 1) && line(c, key, 3), `${c.id} ${key}`);
    for (const key of ['hello', 'win', 'closeLoss', 'loss', 'rout', 'reviewStart', 'reviewAlso', 'reviewBad']) assert.notEqual(line(c, key, 1), line(c, key, 3), `${c.id} ${key}`);
    assert.notEqual(line(c, 'hello', 5), line(c, 'hello', 4));
    assert.ok(c.softPersona);
  }
});

test('화살표가 엇갈려도 번호끼리 겹치지 않는다', () => {
  for (const ucis of [['f6d7', 'e7e6', 'h7h5'], ['e4c5', 'e4d6', 'c3d5'], ['a1a4', 'a1a7', 'a1a3']]) {
    const spots = labelSpots(ucis.map((u) => arrowOf(u, 'b')));
    spots.forEach(([x, y], i) => spots.slice(0, i).forEach(([a, b]) => assert.ok(Math.hypot(a - x, b - y) >= 0.4, ucis.join(' '))));
  }
});

test('함께 복기를 마친 대국을 캐릭터가 안다', () => {
  const chess = after('e4 e5 Nf3 Nc6');
  const moves = chess.history({ verbose: true }).map((m) => m.lan);
  const game = (id, charId, more = {}) => ({
    id, charId, color: 'w', result: 'win', type: 'win', blunders: 0, opening: '오픈 게임', moves, sans: chess.history(),
    evals: Array(5).fill({ win: 50, lines: [] }), pgn: chess.pgn(), reviewed: false, lesson: null, ...more,
  });
  const ask = (id, games) => systemPrompt({ character: byId(id), stage: 1, affection: 0, rating: 800, games, totals: emptyTotals(), message: '안녕' });
  const none = ask('haru', [game(1, 'haru')]);
  assert.match(none, /나와 함께 복기를 마친 대국: 없음\n/);
  assert.match(none, /- #1 .*아직 복기 안 함/);
  // #2를 #3보다 나중에 복기했다. #4는 다른 캐릭터와의 대국이다.
  const games = [game(1, 'haru'), game(2, 'haru', { reviewed: true, reviewedAt: 200, lesson: '가' }), game(3, 'haru', { reviewed: true, reviewedAt: 100, lesson: '나' }), game(4, 'yuna', { reviewed: true, reviewedAt: 300, lesson: '다' })];
  const haru = ask('haru', games);
  assert.match(haru, /함께 복기를 마친 대국: #3, #2 \(가장 최근에 마친 복기는 #2\)/);
  assert.match(haru, /- #2 .*함께 복기 마침/);
  assert.match(haru, /#2 \(나와 복기\): 가/);
  assert.match(haru, /#4 \(유나와 복기\): 다/);
  // 마친 시각이 없는 예전 기록
  assert.match(ask('haru', [game(1, 'haru', { reviewed: true })]), /함께 복기를 마친 대국: #1 /);
});

test('잡은 기물과 점수 차이', () => {
  assert.deepEqual(material(after('')), { w: { taken: [], lead: 0 }, b: { taken: [], lead: 0 } });
  // 백이 폰과 퀸을, 흑이 폰을 잡았다
  assert.deepEqual(material(after('e4 d5 exd5 Qxd5 Nc3 a6 Nxd5')), { w: { taken: ['q', 'p'], lead: 9 }, b: { taken: ['p'], lead: 0 } });
  assert.deepEqual(material(after('e4 d5 exd5 Qxd5')), { w: { taken: ['p'], lead: 0 }, b: { taken: ['p'], lead: 0 } });
  // 앙파상
  assert.deepEqual(material(after('e4 a6 e5 d5 exd6')).w, { taken: ['p'], lead: 1 });
  // 승격: 잡은 기물 10점에, 폰이 퀸이 되어 8점을 더한다
  assert.deepEqual(material(after('a4 b5 axb5 a6 bxa6 Bb7 axb7 h6 bxa8=Q')).w, { taken: ['r', 'b', 'p', 'p'], lead: 18 });
});

test('진엔딩은 호감도 200에 처음 도달했을 때 한 번만 열린다', async () => {
  const { addAffection, newEvents } = await import('../src/store.js?ending');
  for (const { id } of CHARACTERS) {
    assert.equal(EVENTS[id].ending.length, 3);
    addAffection(id, 199);
    assert.deepEqual(newEvents(id), ['2', '3', '4', '5']);
    addAffection(id, 1);
    assert.deepEqual(newEvents(id), ['ending']);
    addAffection(id, -1);
    addAffection(id, 6);
    assert.deepEqual(newEvents(id), []);
  }
});
