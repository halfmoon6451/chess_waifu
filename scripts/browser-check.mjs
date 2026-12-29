// 화면이 필요한 버그를 브라우저에서 다시 재현해 본다. Playwright와 Chromium이 따로 있어야 한다.
// 사용법: node scripts/browser-check.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = Number(process.env.PORT ?? 3210);
const KEY = 'chess-waifu/v1';
const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await once(server.stdout, 'data');
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = (o = {}) => ({ rating: 1000, settings: { scenes: 3 }, chars: {}, games: [], chats: {}, current: null, ...o });

/** AI 응답은 모의다. */
async function open(state, { ready = true, checkDelay = 0, replyDelay = 0, status = 200 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const ai = { posts: [], status };
  await ctx.route('**/api/chat', async (r) => {
    const post = r.request().method() === 'POST';
    if (post) ai.posts.push(r.request().postDataJSON());
    await sleep(post ? replyDelay : checkDelay);
    await r.fulfill(post ? { status: ai.status, json: ai.status === 200 ? { text: '모의 답장' } : { error: '모의 오류' } } : { json: { ready } }).catch(() => {});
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
const nav = (p, name) => p.locator('#nav button', { hasText: name }).click();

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
    await p.click('#dialog button');
    assert.equal((await saved(p)).current.color, 'w');
    return errors;
  },
};

let failed = 0;
await Promise.all(Object.entries(checks).map(async ([name, check]) => {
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
