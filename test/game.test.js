import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js/chess.js';
import { bookMove, openingName, REPERTOIRE } from '../src/openings.js';
import { chooseMove, hangsQueen, moveLoss, pickHumanlike } from '../src/bot.js';
import { byId } from '../src/characters.js';
import { cpToWin } from '../src/engine.js';
import { analysePosition, lessonOf, mistakeKind, pickScenes, sceneFacts } from '../src/analysis.js';
import { brief, mentionedGame, recent, reviewPrompt, systemPrompt } from '../src/chat.js';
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
  const ask = (message) => systemPrompt({ character: byId('haru'), stage: 1, affection: 0, rating: 800, games, message });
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
