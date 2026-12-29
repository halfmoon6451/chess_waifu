// 2026-12-30 버그 테스트에서 찾은 문제가 다시 생기지 않는지 확인한다. 화면이 필요한 것은 scripts/browser-check.mjs에 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { explain, gameBlunders, isGood, knownWin, pickScenes, sceneFacts } from '../src/analysis.js';
import { cleanReply, onlySpoken } from '../src/reply.js';
import { classify } from '../src/rules.js';
import { findMove } from '../src/spoken.js';

test('두 탭: 나중에 연 탭만 저장하고, 앞 탭은 이어받을 때 최신 기록을 읽는다', async () => {
  const db = new Map();
  globalThis.localStorage = { getItem: (k) => db.get(k) ?? null, setItem: (k, v) => db.set(k, String(v)) };
  const a = await import('../src/store.js?tab=a');
  a.addAffection('haru', 5);
  a.save();
  const b = await import('../src/store.js?tab=b');
  assert.ok(a.isTaken() && !b.isTaken());
  assert.equal(b.state.chars.haru.affection, 5);
  b.addAffection('yuna', 7);
  b.save();
  a.addAffection('haru', 1);
  a.save();
  assert.equal(JSON.parse(db.get('chess-waifu/v1')).chars.yuna.affection, 7);
  a.takeOver();
  assert.ok(!a.isTaken() && b.isTaken());
  assert.equal(a.state.chars.yuna.affection, 7);
  delete globalThis.localStorage;
});

test('AI 연결을 확인하는 동안 온 요청도 같은 결과를 받고, 오류가 나면 다시 확인한다', async () => {
  const real = globalThis.fetch;
  try {
    const { connect } = await import('../src/chat.js?connect');
    globalThis.fetch = async () => { throw new Error('끊김'); };
    assert.equal(await connect(), null);
    let calls = 0;
    globalThis.fetch = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return Response.json({ ready: true }); };
    const [x, y] = await Promise.all([connect(), connect()]);
    assert.ok(typeof x === 'function' && x === y);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = real;
  }
});

test('말로 적은 수를 알아듣는다', () => {
  const fen = 'r3kb1r/pp1n1p2/1qp1p1pp/5b2/2BPpB2/2P1P1N1/P1R2PPP/3Q1RK1 w kq - 0 14';
  const find = (text, at = fen) => {
    const r = findMove(at, text);
    return r.move?.san ?? r.many?.map((m) => m.san) ?? (r.illegal ? '불가' : '모름');
  };
  for (const t of ['Nxf5', 'Nxf5가 좋아 보여', 'nxf5', 'Nf5', '나이트를 f5로', 'f5에 나이트', 'g3 나이트를 f5로', '나이트로 f5에 있는 비숍을 잡을래', 'f3 말고 나이트를 f5로']) assert.equal(find(t), 'Nxf5', t);
  assert.equal(find('f3'), 'f3');
  assert.equal(find('룩을 e1로'), 'Re1');
  for (const t of ['Nh8', '나이트를 a8로', 'a8']) assert.equal(find(t), '불가', t);
  for (const t of ['모르겠어', '나이트를 전개하고 싶어', 'f5에 있는 비숍이 무서워', 'Nxf5보다 좋은 수가 있을까']) assert.equal(find(t), '모름', t);
  const castle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  assert.deepEqual(find('캐슬링', castle), ['O-O', 'O-O-O']);
  for (const t of ['0-0', 'o-o', 'O-O', '킹사이드 캐슬링']) assert.equal(find(t, castle), 'O-O', t);
  assert.equal(find('0-0-0', castle), 'O-O-O');
  assert.equal(find('캐슬링할래'), '불가');
  const two = '4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1';
  assert.deepEqual(find('나이트를 d2로', two).toSorted(), ['Nbd2', 'Nfd2']);
  assert.equal(find('f3 나이트를 d2로', two), 'Nfd2');
  const pawn = '4k3/P7/8/8/8/1p6/B1P5/4K3 w - - 0 1';
  assert.equal(find('a8', pawn), 'a8=Q+');
  assert.equal(find('a8=N', pawn), 'a8=N');
  assert.equal(find('cxb3', pawn), 'cxb3');
  assert.equal(find('Bxb3', pawn), 'Bxb3');
});

const line = (win, move) => ({ win, mate: null, pv: [move] });
const ev = (win, ...lines) => ({ win, lines });

test('엔진 최선수를 뒀으면 승률이 떨어져도 블런더가 아니다', () => {
  const g = {
    charId: 'haru', color: 'w', result: 'draw', moves: ['e2e4', 'e7e5'], sans: ['e4', 'e5'], opening: '오픈 게임',
    evals: [ev(60, line(60, 'e2e4'), line(59, 'd2d4')), ev(40, line(40, 'e7e5')), ev(40, line(40, 'g1f3'))],
  };
  assert.equal(gameBlunders(g).length, 0);
  assert.ok(!pickScenes(g, 7).some((s) => s.kind === 'blunder'));
  assert.deepEqual([sceneFacts(g, 0).drop, sceneFacts(g, 0).kind], [0, null]);
  g.evals[0] = ev(60, line(60, 'd2d4'), line(55, 'g1f3'));
  assert.equal(gameBlunders(g).length, 1);
  const wins = [60, 40, 40];
  assert.equal(classify({ wins, color: 'w', result: 'draw', gap: 0 }).blunders, 1);
  assert.equal(classify({ wins, color: 'w', result: 'draw', gap: 0, best: [true, false] }).blunders, 0);
});

test('실전 수가 엔진 2순위여도 반응과 엔진 분석이 같은 승률을 쓴다', () => {
  const f = { fen: '', label: '8.', played: 'g4', best: 'Bxd7+', second: 'g4', bestLine: ['Bxd7+'], refutation: [], before: 90, after: 86, secondWin: 80, drop: 4, kind: null };
  assert.equal(knownWin(f, 'g4'), 86);
  assert.ok(isGood(f, 'g4', knownWin(f, 'g4')));
  assert.match(explain(f), /거의 차이가 없어/);
});

test('서버는 잘못된 주소에도 꺼지지 않고, 긴 한글을 깨뜨리지 않는다', async () => {
  let got;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    got = JSON.parse(Buffer.concat(chunks));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: '응' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }));
  }).listen(0, '127.0.0.1');
  await once(api, 'listening');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(port), ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`, NO_PROXY: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  try {
    await once(server.stdout, 'data');
    const at = `http://127.0.0.1:${port}`;
    assert.equal((await fetch(`${at}//`)).status, 400);
    assert.equal((await fetch(at)).status, 200);
    for (let i = 0; i < 6; i++) {
      const content = 'x'.repeat(i % 3) + '가'.repeat(60000);
      const res = await fetch(`${at}/api/chat`, { method: 'POST', body: JSON.stringify({ system: '시스템', messages: [{ role: 'user', content }] }) });
      assert.equal(res.status, 200);
      assert.ok(got.messages[0].content === content, '한글이 그대로 전달된다');
    }
  } finally {
    server.kill();
    api.close();
  }
});

// 2026-12-30 유나와의 대화에서 실제로 나온 답장
const LEAK = '유나는 낯섦 단계(3/200)이니 다정하지만 선을 지키는 위로. 1~4문장, 존댓말.\n</reasoning_effort>\n\n오늘 많이 힘드셨군요. 편하게 쉬다 가셔도 돼요.';
const SPOKEN = '오늘 많이 힘드셨군요. 편하게 쉬다 가셔도 돼요.';

test('AI가 속으로 정리한 글과 태그는 답장에서 뺀다', () => {
  assert.equal(cleanReply(LEAK), SPOKEN);
  assert.equal(cleanReply(`<thinking>메모</thinking>\n${SPOKEN}`), SPOKEN);
  assert.equal(cleanReply(`<thinking>메모</thinking>메모\n</reasoning_effort>${SPOKEN}`), SPOKEN);
  assert.equal(cleanReply(`${SPOKEN}\n<reasoning effort="low">메모`), SPOKEN);
  assert.equal(cleanReply(`<reply>${SPOKEN}</reply>`), SPOKEN);
  assert.equal(cleanReply('메모</thinking>'), '');
  for (const t of [SPOKEN, '너 좋아 <3 진짜로 >_<', '1. e4 e5 2. Nf3 <e4> 칸!', '승률 30% < 50% 야.\n\n다음 줄']) assert.equal(cleanReply(t), t);
});

test('말이 없는 답장은 한 번만 다시 묻는다', async () => {
  let calls = 0;
  assert.equal(await onlySpoken(async () => (calls++ ? LEAK : '메모</thinking>'))('', []), SPOKEN);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(onlySpoken(async () => { calls++; return ''; })('', []), /비어/);
  assert.equal(calls, 2);
});
