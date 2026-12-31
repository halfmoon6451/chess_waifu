// 화면이 필요한 버그를 브라우저에서 다시 재현해 본다. Playwright와 Chromium이 따로 있어야 한다.
// 사용법: node scripts/browser-check.mjs [이름에 들어간 말]
// SHOTS=폴더 를 주면 화면을 찍어 둔다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { analysePosition } from '../src/analysis.js';
import { Chess } from '../vendor/chess.js/chess.js';
import { nodeEngine } from './node-engine.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = Number(process.env.PORT ?? 3210);
const KEY = 'chess-waifu/v1';
const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await once(server.stdout, 'data');
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = (o = {}) => ({ rating: 1000, settings: { scenes: 3 }, chars: {}, games: [], chats: {}, current: null, ...o });

/** AI 응답은 모의다. */
async function open(state, { ready = true, checkDelay = 0, replyDelay = 0, status = 200, text = '모의 답장' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const ai = { posts: [], status };
  await ctx.route('**/api/chat', async (r) => {
    const post = r.request().method() === 'POST';
    if (post) ai.posts.push(r.request().postDataJSON());
    await sleep(post ? replyDelay : checkDelay);
    await r.fulfill(post ? { status: ai.status, json: ai.status === 200 ? { text } : { error: '모의 오류' } } : { json: { ready } }).catch(() => {});
  });
  const tab = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:${PORT}/`);
    return p;
  };
  const seed = await ctx.newPage();
  await seed.goto(`http://localhost:${PORT}/style.css`);
  await seed.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, JSON.stringify(state)]);
  await seed.close();
  return { ctx, tab, p: await tab(), errors, ai };
}
const saved = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const talk = (p, id) => p.click(`.pick.${id}`);
const say = async (p, text) => { await p.fill('#message', text); await p.press('#message', 'Enter'); };
/** 이벤트 장면을 끝까지 넘기고, 나온 줄을 돌려준다 */
const playEvent = async (p) => {
  const lines = [];
  for (let more = true; more;) {
    lines.push(await p.locator('.bubble p').innerText());
    more = (await p.locator('.scene button').innerText()) === '다음';
    await p.click('.scene button');
  }
  await p.locator('.scene').waitFor({ state: 'hidden' });
  return lines;
};
const nav = (p, name) => p.locator('#nav button', { hasText: name }).click();

/** 복기할 수 있는 끝난 대국. 유저(백)가 20수에서 기권했다 */
async function finishedGame() {
  const chess = new Chess();
  for (const m of 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 Nxe4 O-O Bxc3 d5 Bf6 Re1 Ne7 Rxe4 d6 Bg5 Bxg5 Nxg5 h6 Qh5 O-O Rae1 Re8 Nxf7 Nxd5 Qg6 Rxe4 Rxe4 Qf6 Nxh6+ Kf8 Bxd5 Qxg6'.split(' ')) chess.move(m);
  const moves = chess.history({ verbose: true }).map((m) => m.lan);
  const engine = nodeEngine();
  const evals = [];
  for (let i = 0; i <= moves.length; i++) evals.push(await analysePosition(engine, moves.slice(0, i)));
  engine.close();
  return {
    id: 1, date: Date.now(), charId: 'haru', color: 'w', result: 'loss', type: 'loss', reason: '기권', blunders: 1, delta: 1, gap: -500,
    ratingBefore: 1000, ratingAfter: 990, opening: '이탈리안 게임', moves, sans: chess.history(), evals, pgn: chess.pgn(), reviewed: false, lesson: null,
  };
}
const played = await finishedGame();
const side = (p, sel = '.side') => p.locator(sel).evaluate((el) => el.scrollTop);
const shot = (p, name) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);
const position = (p) => p.locator('.side > p', { hasText: '백 승률' }).innerText();

const checks = {
  async '1. 두 탭의 기록이 모두 남는다'() {
    const { p, tab, errors } = await open(base());
    await talk(p, 'haru');
    await say(p, '탭1');
    await p.getByText('모의 답장').waitFor();
    const q = await tab();
    await p.getByText('다른 탭에서 플레이 중이야').waitFor();
    await talk(q, 'yuna');
    await say(q, '탭2');
    await q.getByText('모의 답장').waitFor();
    await p.click('text=여기서 이어하기');
    await q.getByText('다른 탭에서 플레이 중이야').waitFor();
    await talk(p, 'yuna');
    await p.getByText('탭2').waitFor();
    assert.deepEqual(Object.keys((await saved(p)).chats).sort(), ['haru', 'yuna']);
    return errors;
  },
  async '1. 두던 대국을 다른 탭에서 이어받는다'() {
    const { p, tab, errors } = await open(base({ current: { charId: 'haru', color: 'w', moves: ['e2e4'] } }));
    await nav(p, '대국');
    const q = await tab(); // 앞 탭의 봇이 생각하는 중
    await nav(q, '대국');
    await q.getByText('네 차례야').waitFor();
    await sleep(1500);
    assert.equal((await saved(q)).current.moves.length, 2);
    assert.ok(await p.getByText('다른 탭에서 플레이 중이야').isVisible());
    return errors;
  },
  async '2. AI 연결을 확인하는 동안 말을 걸어도 AI가 답한다'() {
    const { p, errors, ai } = await open(base(), { checkDelay: 1500 });
    await talk(p, 'haru');
    await p.click('[aria-label="캐릭터 선택으로"]');
    await talk(p, 'yuna');
    await say(p, '안녕');
    await p.getByText('모의 답장').waitFor();
    await p.getByText('AI 연결됨').waitFor();
    assert.equal(ai.posts.length, 1);
    return errors;
  },
  async '3. 엔진을 못 받으면 알리고, 다시 시도하면 이어진다'() {
    const { p, ctx } = await open(base({ current: { charId: 'haru', color: 'w', moves: ['a2a3', 'a7a6', 'h2h4'] } }));
    await ctx.route('**/*.wasm', (r) => r.abort());
    await nav(p, '대국');
    await p.getByText('체스 엔진을 불러오지 못했어').waitFor({ timeout: 20000 });
    await ctx.unroute('**/*.wasm');
    await p.click('text=다시 시도');
    await p.getByText('네 차례야').waitFor({ timeout: 15000 });
    assert.equal((await saved(p)).current.moves.length, 4);
    return []; // 끊은 요청의 오류는 당연히 나온다
  },
  async '3. 늦게라도 준비되면 안내가 저절로 닫힌다'() {
    const { p, ctx, errors } = await open(base({ current: { charId: 'haru', color: 'w', moves: ['a2a3', 'a7a6', 'h2h4'] } }));
    await ctx.route('**/*.wasm', async (r) => { await sleep(17500); await r.continue(); });
    await nav(p, '대국');
    await p.getByText('체스 엔진을 불러오지 못했어').waitFor({ timeout: 20000 });
    await p.getByText('네 차례야').waitFor({ timeout: 15000 });
    assert.equal(await p.locator('#dialog').evaluate((d) => d.open), false);
    return errors;
  },
  async '5. 답을 기다리며 쓴 글과 포커스가 남는다'() {
    const { p, errors } = await open(base(), { replyDelay: 800 });
    await talk(p, 'haru');
    await say(p, '첫 번째');
    await p.keyboard.type('next');
    await p.getByText('모의 답장').waitFor();
    await p.keyboard.type(' one');
    assert.equal(await p.inputValue('#message'), 'next one');
    await nav(p, '설정');
    await nav(p, '캐릭터');
    await talk(p, 'haru');
    assert.equal(await p.inputValue('#message'), 'next one');
    return errors;
  },
  async '5. 답장을 못 받으면 보낸 글이 쓰던 글 앞에 돌아온다'() {
    const { p, errors } = await open(base(), { replyDelay: 600, status: 502 });
    await talk(p, 'haru');
    await say(p, 'first');
    await p.keyboard.type('second');
    await p.getByText('답장을 받지 못했어').waitFor();
    await p.click('#dialog button');
    assert.equal(await p.inputValue('#message'), 'first second');
    assert.equal(await p.locator('.log .me').count(), 0);
    return errors;
  },
  async '6. 답장 전에 모두 지우면 되살아나지 않는다'() {
    const { p, errors } = await open(base(), { replyDelay: 1500 });
    await talk(p, 'haru');
    await say(p, '비밀');
    await nav(p, '설정');
    await p.click('text=처음부터 다시 하기');
    await p.click('text=모두 지우기');
    await sleep(2000);
    const s = await saved(p);
    assert.deepEqual([s.chats, s.chars, s.rating], [{}, {}, null]);
    return errors;
  },
  async '7. 이벤트는 열려 있던 창이 닫힌 다음에 나온다'() {
    const { p, errors } = await open(base({ chars: { haru: { affection: 19, seen: [] } } }), { replyDelay: 600 });
    await talk(p, 'haru');
    await say(p, '안녕');
    await p.click('.primary');
    await sleep(1200);
    assert.equal(await p.locator('#dialog h2').innerText(), '어느 쪽으로 둘래?');
    await p.click('#dialog button:has-text("백")');
    await p.getByText('하루: 친해짐 단계').waitFor();
    await playEvent(p);
    assert.equal((await saved(p)).current.color, 'w');
    return errors;
  },
  async '진엔딩: 호감도 200에 한 번 열리고, 지난 이벤트에서 다시 볼 수 있다'() {
    const all = [];
    for (const [id, name, text] of [['haru', '하루', '우리 셋이서 두는 날'], ['yuna', '유나', '이제 이 카페'], ['bobby', '바비', '기보 노트 맨 앞에']]) {
      const { p, errors } = await open(base({ chars: { [id]: { affection: 199, seen: ['firstWin', '2', '3', '4', '5'] } } }));
      await talk(p, id);
      await say(p, '안녕');
      await p.getByText(`${name}: 진엔딩`).waitFor();
      await shot(p, `ending-${id}`);
      const lines = await playEvent(p);
      assert.equal(lines.length, 3);
      assert.ok(lines.some((l) => l.includes(text)));
      await say(p, '또 안녕');
      await p.waitForFunction(() => document.querySelectorAll('.log .me').length === 2);
      await sleep(500);
      assert.equal(await p.locator('#dialog').isVisible(), false, '다시 열리지 않는다');
      await p.click('button:has-text("지난 이벤트")');
      await p.click('#dialog button:has-text("진엔딩")');
      assert.deepEqual(await playEvent(p), lines);
      all.push(...errors);
    }
    return all;
  },
  async '이벤트 장면: 그림이 있으면 나오고 없으면 캐릭터가 나오며, 말풍선이 한 줄씩 넘어간다'() {
    const { p, ctx, errors } = await open(base({ chars: { yuna: { affection: 199, seen: ['firstWin', '2', '3', '4', '5'] } } }));
    await ctx.route('**/assets/events/yuna-155.webp', (r) => r.fulfill({ path: fileURLToPath(new URL('../assets/backgrounds/cafe-sunset.webp', import.meta.url)) }));
    await talk(p, 'yuna');
    await ctx.route(/yuna-(first-win|20|65|110)\.webp/, (r) => r.fulfill({ status: 404 })); // 그림이 없는 상황
    const past = async (name) => { await p.click('button:has-text("지난 이벤트")'); await p.click(`#dialog button:has-text("${name}")`); await p.locator('.scene').waitFor(); };
    await past('연인 단계');
    await p.locator('.event-image').waitFor();
    assert.equal(await p.locator('.bubble.told b').count(), 0, '상황 설명에는 이름이 없다');
    await shot(p, 'event-with-image');
    const box = (sel) => p.locator(sel).boundingBox();
    assert.deepEqual(await box('.event-image'), { x: 0, y: 0, width: 1280, height: 720 }, '그림이 화면을 가득 채운다');
    const [b, n] = [await box('.bubble'), await box('.bubble button')];
    assert.ok(b.y > 360 && b.y + b.height < 720, '말풍선은 그림 위 아래쪽에 있다');
    assert.ok(n.x > b.x && n.y > b.y && n.x + n.width < b.x + b.width && n.y + n.height < b.y + b.height, '버튼이 말풍선 안에 있다');
    await p.mouse.click(640, 200); // 그림 위쪽
    assert.equal(await p.locator('.bubble.spoken b').innerText(), '유나');
    await shot(p, 'event-spoken');
    await p.keyboard.press('Enter');
    assert.equal(await p.locator('.scene button').innerText(), '닫기');
    await p.keyboard.press('Enter');
    await p.locator('.scene').waitFor({ state: 'hidden' });
    for (const name of ['첫 승리', '친해짐 단계', '가까움 단계', '특별함 단계']) {
      await past(name);
      await sleep(200);
      assert.equal(await p.locator('.event-image').isVisible(), false);
      assert.ok(await p.locator('.event-cast').isVisible());
      const fits = await p.locator('.bubble').evaluate((b) => b.scrollHeight <= b.clientHeight);
      assert.ok(fits, `${name} 대사가 말풍선에 들어간다`);
      await playEvent(p);
    }
    await p.click('.primary');
    assert.ok(await p.locator('#dialog.big').isVisible(), '다른 창의 모양은 그대로다');
    return errors;
  },
  async '복기: 수를 넘겨도 스크롤과 포커스가 그대로고, 방향키로도 넘어간다'() {
    const { p, errors } = await open(base({ games: [played] }), { ready: false });
    await nav(p, '기록');
    await p.click('text=복기하기');
    const fen = () => p.locator('.board').innerHTML();
    const start = await fen();
    await p.keyboard.press('ArrowRight');
    assert.equal(await fen(), start, '답하기 전에는 넘어가지 않는다');
    await p.fill('#opinion', 'abc');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.type('X');
    assert.equal(await p.inputValue('#opinion'), 'abXc', '글을 쓸 때는 커서가 움직인다');
    await p.locator('.choices button').first().click();
    await p.locator('.more:not([disabled])').waitFor();
    const max = await p.locator('.side').evaluate((el) => { el.scrollTop = 1e6; return el.scrollTop; });
    assert.ok(max > 50, `스크롤할 내용이 있어야 한다 (${max})`);
    const log = await p.locator('.side .log').evaluate((el) => { el.scrollTop = 0; return el.scrollTop; });
    const from = await position(p);
    await p.click('#prev');
    assert.notEqual(await position(p), from);
    assert.equal(await side(p), max);
    assert.equal(await side(p, '.side .log'), log);
    await p.click('#next');
    assert.equal(await position(p), from);
    assert.equal(await side(p), max);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'next');
    await p.keyboard.press('ArrowLeft');
    assert.notEqual(await position(p), from);
    await p.keyboard.press('ArrowRight');
    assert.equal(await position(p), from);
    for (let i = 0; i < 60; i++) await p.keyboard.press('ArrowRight');
    assert.match(await position(p), /Qxg6/, '마지막 수에서 멈춘다');
    const visible = () => p.locator('.moves').evaluate((el) => { const [a, b] = [el, el.querySelector('.on')].map((x) => x.getBoundingClientRect()); return b.top >= a.top && b.bottom <= a.bottom; });
    assert.ok(await visible(), '기보에서 지금 수가 보인다');
    assert.equal(await side(p), max);
    await shot(p, 'review');
    for (let i = 0; i < 60; i++) await p.keyboard.press('ArrowLeft');
    assert.match(await position(p), /시작 국면/);
    assert.equal(await side(p), max);
    return errors;
  },
  async '복기를 마치면 기록에 표시되고 캐릭터가 안다'() {
    const { p, errors, ai } = await open(base({ games: [played] }));
    await nav(p, '기록');
    await p.locator('td', { hasText: '아직' }).waitFor();
    await p.click('text=복기하기');
    while (true) {
      await p.locator('.choices button').first().click();
      const next = p.locator('.side button', { hasText: /^(다음 장면|복기 마치기)$/ });
      const last = (await next.innerText()) === '복기 마치기';
      await next.click();
      if (last) break;
    }
    await p.getByText('오늘 배운 것').waitFor();
    await sleep(500);
    if (await p.locator('#dialog').evaluate((d) => d.open)) await p.click('#dialog button');
    assert.ok((await saved(p)).games[0].reviewedAt > 0);
    await nav(p, '기록');
    await p.locator('td', { hasText: '✓ 완료' }).waitFor();
    await shot(p, 'records');
    ai.posts.length = 0;
    await nav(p, '캐릭터');
    await talk(p, 'haru');
    await say(p, '안녕');
    await p.getByText('모의 답장').waitFor();
    assert.match(ai.posts.at(-1).system, /함께 복기를 마친 대국: #1 /);
    return errors;
  },
  async '대국창에 잡은 기물과 점수 차이가 나온다'() {
    // 백이 폰과 퀸을, 흑이 폰을 잡았고 유저(백) 차례다
    const moves = ['e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3', 'a7a6', 'c3d5', 'a6a5'];
    for (const color of ['w', 'b']) {
      const { p, errors } = await open(base({ current: { charId: 'haru', color, moves: color === 'w' ? moves : moves.slice(0, 7) } }));
      await nav(p, '대국');
      const rows = p.locator('.captured');
      const labels = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const [white, black] = ['잡은 기물 퀸 1개, 폰 1개, 9점 앞섬', '잡은 기물 폰 1개'];
      assert.deepEqual(labels, color === 'w' ? [`하루: ${black}`, `나: ${white}`] : [`하루: ${white}`, `나: ${black}`]);
      await shot(p, `play-${color}`);
      if (color === 'w') {
        await p.click('[data-sq="d5"]');
        await p.click('[data-sq="c7"]');
        await p.locator('[aria-label^="나: 잡은 기물 퀸 1개, 폰 2개, 10점"]').waitFor();
      }
      assert.deepEqual(errors, []);
    }
    return [];
  },
  async '메모: 세 캐릭터의 대화와 복기에서 AI의 메모가 보이지 않는다'() {
    const leak = '낯섦 단계이니 다정하게. 1~4문장.\n</reasoning_effort>\n\n모의 답장';
    const old = [{ role: 'user', content: '</reasoning_effort>가 뭐야?' }, { role: 'assistant', content: leak.replace('모의 답장', '예전 답장') }];
    const { p, errors, ai } = await open(base({ games: [played], chats: { yuna: old } }), { text: leak });
    for (const id of ['haru', 'yuna', 'bobby']) {
      await talk(p, id);
      await say(p, '안녕');
      await p.getByText('모의 답장').waitFor();
      const shown = await p.locator('.log .say:not(.me)').allInnerTexts();
      assert.ok(!shown.join().match(/단계이니|reasoning/), id);
      if (id === 'yuna') assert.ok(shown.some((t) => t.includes('예전 답장')));
      await p.click('[aria-label="캐릭터 선택으로"]');
    }
    const sent = ai.posts.flatMap((b) => b.messages);
    assert.ok(!sent.some((m) => m.role === 'assistant' && /reasoning/.test(m.content)));
    assert.equal((await saved(p)).chats.yuna[0].content, old[0].content, '유저가 쓴 글은 그대로 둔다');
    await nav(p, '기록');
    await p.click('text=복기하기');
    await p.locator('.choices button').first().click();
    await p.click('.more:not([disabled])');
    await p.locator('.more').waitFor({ state: 'detached' });
    const log = await p.locator('.side .log').innerText();
    assert.equal(log.match(/모의 답장/g).length, 2);
    assert.ok(!/단계이니|reasoning/.test(log));
    return errors;
  },
};

let failed = 0;
await Promise.all(Object.entries(checks).filter(([name]) => name.includes(process.argv[2] ?? '')).map(async ([name, check]) => {
  try {
    assert.deepEqual(await check(), []);
    console.log(`통과  ${name}`);
  } catch (e) {
    failed++;
    console.log(`실패  ${name}\n${e.message}`);
  }
}));
await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
