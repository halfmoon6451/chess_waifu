import { Chess } from '../vendor/chess.js/chess.js';
import { h, ask, closeDialogs } from './dom.js';
import { Board, capturedRow, material } from './board.js';
import { workerEngine } from './engine.js';
import { chooseMove } from './bot.js';
import { CHARACTERS, EVENTS, byId, line } from './characters.js';
import { openingName } from './openings.js';
import { affectionDelta, classify, nextRating, RESULT_NAMES, reviewBonus, RULES } from './rules.js';
import { Analyst, analysePosition, bestPlayed, explain, fenAt, gameBlunders, isGood, knownWin, lessonOf, moveLabel, pickScenes, sceneFacts, toSan } from './analysis.js';
import { brief, connect, recent, reviewPrompt, summary, systemPrompt } from './chat.js';
import { PIECES, findMove } from './spoken.js';
import { addAffection, addGame, charState, isTaken, newEvents, reset, save, stage, state, takeOver } from './store.js';
import { mistakeStats, openingStats, recordWith } from './totals.js';

const main = document.getElementById('main');
const TABS = [['home', '캐릭터'], ['play', '대국'], ['records', '기록'], ['settings', '설정']];
let view = 'home';
let chatWith = 'haru';
let bot; // 대국용 엔진
let judge; // 분석용 엔진. 봇이 생각하는 동안에도 따로 돈다.

const ENGINE_WAIT = 15000; // 이만큼 기다려도 엔진이 준비되지 않으면 알린다

function engines() {
  if (bot) return;
  bot = workerEngine();
  judge = workerEngine();
  watchEngines([bot, judge]);
}

/** 엔진이 준비될 때까지 지켜본다. 파일을 못 받아도 오류가 안 올 때가 있어서 시간으로도 확인한다. */
async function watchEngines(pair) {
  const ready = Promise.all(pair.map((e) => e.ready)).then(() => true);
  const failed = Promise.race(pair.map((e) => e.failed)).catch(() => false);
  let broken = false;
  while (true) {
    const wait = new Promise((r) => setTimeout(r, ENGINE_WAIT, false));
    if (await Promise.race(broken ? [ready, wait] : [ready, failed, wait])) return;
    broken = true;
    const retry = await ask('체스 엔진을 불러오지 못했어', [['다시 시도', true], ['더 기다리기', null]],
      [h('p', {}, '인터넷 연결을 확인해 줘. 두던 대국은 그대로 남아 있어.')], { until: ready });
    if (retry) return restartEngines();
  }
}

/** 엔진을 새로 만들고, 멈춰 있던 대국과 복기 장면을 이어간다. */
function restartEngines() {
  for (const e of [bot, judge]) e.close();
  bot = judge = undefined;
  engines();
  if (game && state.current) resume();
  if (rv && !rv.done) {
    rv.i--;
    nextScene();
  }
  render();
}

const alertBox = (title, text) => ask(title, [['확인', true]], [h('p', {}, text)]);
const say = (name, text, cls = '') => h('div', { class: `say ${cls}` }, [h('b', {}, name), text]);

/** 접어 둔 엔진 분석. 수순과 승률은 여기에만 나온다. */
const engineNote = (text) => h('details', { class: 'engine' }, [h('summary', {}, '엔진 분석'), h('p', {}, text)]);

// 캐릭터 그림. 다시 그릴 때 깜빡이지 않게 자리마다 한 번만 만들어 재사용한다.
const portraits = new Map();
function portrait(c, place) {
  const key = `${place}/${c.id}`;
  if (!portraits.has(key)) {
    const el = h('div', { class: `portrait ${place}`, 'aria-hidden': 'true' });
    el.append(h('img', { src: `assets/characters/${c.id}.png`, alt: '' }));
    portraits.set(key, el);
  }
  return portraits.get(key);
}

function affectionBar(c) {
  const { affection } = charState(c.id);
  const s = stage(c.id);
  return h('div', { class: 'affection' }, [
    h('span', {}, `${s}단계 ${RULES.stages[s - 1].name}`),
    h('span', {}, `${affection}/${RULES.max}`),
    h('progress', { max: RULES.max, value: affection, 'aria-label': `${c.name} 호감도` }),
  ]);
}

const pct = (w) => `${Math.round(w)}%`;
const RESULT = { win: '승', loss: '패', draw: '무' };

function persist() {
  if (isTaken()) {
    checkTaken();
    return;
  }
  if (!save()) {
    document.getElementById('nosave')?.remove();
    document.querySelector('header').append(h('span', { class: 'note', id: 'nosave' }, '이 브라우저에 저장할 수 없어서 새로고침하면 기록이 사라져.'));
  }
}

function go(next) {
  view = next;
  render();
}

function render() {
  const front = isTaken() ? takenOver : state.rating === null ? welcome : null; // 탭 메뉴 없이 보여주는 화면
  document.getElementById('stage').dataset.view = front ? 'welcome' : view;
  document.getElementById('rating').textContent = front ? '' : `내 레이팅 ${state.rating}`;
  const tabs = front ? [] : TABS.filter(([id]) => id !== 'play' || state.current || game);
  document.getElementById('nav').replaceChildren(
    ...tabs.map(([id, label]) => h('button', { 'aria-current': view === id ? 'page' : null, onclick: () => go(id) }, label)),
  );
  const page = front ? front() : { home, play, chat, records, settings, review }[view]();
  main.replaceChildren(...[page].flat());
}

// ---------- 첫 화면 ----------

/** 다른 탭이 기록을 이어받았을 때 */
function takenOver() {
  return h('section', { class: 'panel narrow' }, [
    h('h2', {}, '다른 탭에서 플레이 중이야'),
    h('p', {}, '기록이 섞이지 않게 이 탭은 멈췄어.'),
    h('button', { onclick: () => { takeOver(); start(); } }, '여기서 이어하기'),
  ]);
}

/** 다른 탭이 이어받았으면 이 탭의 대국과 창을 멈춘다. */
function checkTaken() {
  if (!isTaken()) return;
  forget();
  closeDialogs();
  render();
}

/** 화면이 들고 있던 것을 비운다. 기록이 통째로 바뀔 때 쓴다. */
function forget() {
  game = null;
  rv = null;
  waiting.clear();
  drafts.clear();
}

function welcome() {
  const levels = [['처음이야', 500], ['규칙은 알아', 900], ['꽤 둬 봤어', 1300], ['잘 둬', 1700]];
  return h('section', { class: 'panel narrow big' }, [
    h('h2', {}, '체스 실력이 어느 정도야?'),
    h('p', {}, '시작 레이팅만 정하는 거고, 대국하면서 자동으로 맞춰져.'),
    h('div', { class: 'row' }, levels.map(([t, r]) => h('button', { onclick: () => { state.rating = r; persist(); render(); } }, `${t} (${r})`))),
  ]);
}

// ---------- 캐릭터 ----------

function home() {
  return h('div', { class: 'lineup' }, CHARACTERS.map((c) =>
    h('button', { class: `pick ${c.id}`, onclick: () => openChat(c.id) }, [
      portrait(c, 'standing'),
      h('div', { class: 'card' }, [
        h('div', { class: 'who' }, [h('b', {}, c.name), h('span', { class: 'elo' }, String(c.rating))]),
        h('p', {}, c.role),
        affectionBar(c),
        h('p', { class: 'note' }, c.openings),
      ]),
    ])));
}

function openChat(id) {
  chatWith = id;
  go('chat');
}

const EVENT_TITLES = { firstWin: '첫 승리', ending: '진엔딩' };
const eventTitle = (k) => EVENT_TITLES[k] ?? `${RULES.stages[k - 1].name} 단계`;
/** 이벤트 그림. 예: haru-first-win.webp, haru-20.webp(친해짐), haru-200.webp(진엔딩) */
const eventImage = (c, k) => `assets/events/${c.id}-${{ firstWin: 'first-win', ending: RULES.max }[k] ?? RULES.stages[k - 1].from}.webp`;

/** 이벤트 장면. 그림 아래 말주머니에 대사가 한 줄씩 나온다. 그림이 아직 없으면 카페에 선 캐릭터를 보여준다. */
function showEvent(c, k) {
  const lines = EVENTS[c.id][k];
  const title = eventTitle(k);
  const picture = h('img', { class: 'event-image', src: eventImage(c, k), alt: `${c.name} ${title} 장면`, hidden: true, onload: () => { picture.hidden = false; } });
  const bubble = h('div', { class: 'bubble', 'aria-live': 'polite' });
  const next = h('button', { class: 'primary' });
  let at = 0;
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  const say = () => {
    const spoken = lines[at].startsWith('"'); // 따옴표로 시작하지 않는 줄은 상황 설명이다
    bubble.className = `bubble ${spoken ? 'spoken' : 'told'}`;
    bubble.replaceChildren(...(spoken ? [h('b', {}, c.name)] : []), h('p', {}, lines[at]));
    next.textContent = at < lines.length - 1 ? '다음' : '닫기';
    next.focus(); // 그림을 눌러 넘긴 뒤에도 Enter로 넘길 수 있게
  };
  say();
  // 장면 어디를 눌러도 넘어간다. 버튼을 누른 것도 여기로 올라온다.
  const scene = h('div', { class: `scene ${c.id}`, onclick: () => (++at < lines.length ? say() : finish()) }, [
    h('div', { class: 'event-picture' }, [h('img', { class: 'event-cast', src: `assets/characters/${c.id}.png`, alt: '' }), picture]),
    h('div', { class: 'talkbox' }, [bubble, next]),
  ]);
  return ask(`${c.name}: ${title}`, [], [scene], { until: done, look: 'event' });
}

async function openEvents(c, firstWin = false) {
  const keys = newEvents(c.id, firstWin);
  persist();
  for (const k of keys) await showEvent(c, k);
}

// ---------- 대국 ----------

let game = null; // { chess, moves, board, analyst, over, ending, progress, result }

async function pickColor(charId) {
  const color = await ask('어느 쪽으로 둘래?', [['백', 'w'], ['흑', 'b'], ['무작위', Math.random() < 0.5 ? 'w' : 'b']], [], { look: 'big' });
  if (color) startGame(charId, color);
}

/** 끝났지만 아직 분석이 안 끝나 기록되지 않은 대국인가 */
const ending = () => Boolean(state.current && (state.current.resigned || game?.over));

async function startGame(charId, color) {
  const mine = state;
  if (ending()) {
    go('play');
    await endGame();
  } else if (state.current) {
    const ok = await ask('두던 대국이 있어', [['이어서 두기', 'keep'], ['기권하고 새로 두기', 'new']]);
    if (!ok) return;
    go('play');
    if (ok === 'keep') return;
    await resign();
  }
  if (mine !== state || isTaken()) return; // 기다리는 동안 기록을 지웠거나 다른 탭이 이어받았다
  state.current = { charId, color, moves: [] };
  game = null;
  persist();
  go('play');
}

function resume() {
  engines();
  const { moves, color } = state.current;
  const chess = new Chess();
  for (const m of moves) chess.move(m);
  game = { chess, moves, color, charId: state.current.charId, analyst: new Analyst(judge) };
  game.board = new Board({ onMove: (uci) => push(uci) });
  bot.newGame();
  judge.newGame();
  game.analyst.sync(moves);
  if (chess.isGameOver() || state.current.resigned) endGame();
  else botTurn();
}

/** 기권은 분석을 기다리지 않고 바로 저장한다. 새로고침해도 되돌릴 수 없다. */
function resign() {
  if (!game) resume();
  if (!game.over) {
    state.current.resigned = true;
    persist();
  }
  return endGame();
}

const opponent = (c, note = c.role) => h('div', { class: `opponent ${c.id}` }, [portrait(c, 'bust'), h('div', {}, [h('h2', {}, `${c.name} ${c.rating}`), h('p', { class: 'note' }, note)])]);

function play() {
  if (!state.current && !game) return h('section', { class: 'panel narrow' }, [h('p', {}, '진행 중인 대국이 없어.'), h('button', { onclick: () => go('home') }, '상대 고르기')]);
  if (!game) resume();
  const g = game;
  const c = byId(g.charId);
  const mine = g.chess.turn() === g.color;
  g.board.show({ fen: g.chess.fen(), color: g.color, last: g.moves.at(-1), movable: mine && !g.over });
  const count = material(g.chess);
  const theirs = g.color === 'w' ? 'b' : 'w';
  const side = [opponent(c), h('div', {}, [capturedRow(c.name, theirs, count[theirs]), capturedRow('나', g.color, count[g.color])])];
  if (g.result) side.push(...resultPanel(g.result));
  else if (g.over) side.push(h('p', { id: 'progress' }, g.progress ?? '대국을 분석하는 중'));
  else {
    side.push(
      h('p', { 'aria-live': 'polite' }, mine ? `네 차례야 (${g.color === 'w' ? '백' : '흑'})${g.chess.inCheck() ? ', 체크!' : ''}` : `${c.name} 생각 중`),
      h('button', { onclick: async () => { if (await ask('정말 기권할래?', [['기권', true], ['계속 두기', null]])) resign(); } }, '기권'),
    );
  }
  side.push(moveList(g.chess.history()));
  return h('div', { class: 'split' }, [g.board.el, h('div', { class: 'panel side' }, side)]);
}

function moveList(sans, { on = -1, bad = [], onclick } = {}) {
  const el = h('div', { class: 'moves' }, sans.flatMap((s, i) => [
    i % 2 ? ' ' : ` ${i / 2 + 1}. `,
    onclick ? h('button', { class: `${i === on ? 'on' : ''} ${bad.includes(i) ? 'bad' : ''}`, onclick: () => onclick(i) }, s) : s,
  ]));
  if (!sans.length) el.append('아직 둔 수가 없어.');
  queueMicrotask(() => { if (!onclick) el.scrollTop = el.scrollHeight; });
  return el;
}

function push(uci) {
  const g = game;
  g.chess.move(uci);
  g.moves.push(uci);
  persist();
  g.analyst.sync(g.moves);
  if (g.chess.isGameOver()) endGame();
  else {
    if (view === 'play') render();
    botTurn();
  }
}

async function botTurn() {
  const g = game;
  if (g.chess.turn() === g.color || g.over) return;
  const [uci] = await Promise.all([
    chooseMove(bot, byId(g.charId), g.chess, g.moves),
    new Promise((r) => setTimeout(r, 500)),
  ]);
  if (g === game && !g.over) push(uci);
}

function endReason(chess, resigned) {
  if (resigned) return '기권';
  if (chess.isCheckmate()) return '체크메이트';
  if (chess.isStalemate()) return '스테일메이트';
  if (chess.isInsufficientMaterial()) return '기물 부족 무승부';
  if (chess.isThreefoldRepetition()) return '3회 반복 무승부';
  return '50수 무승부';
}

/** 대국을 마무리한다. 여러 번 불러도 한 번만 처리하고, 끝날 때까지 기다릴 수 있다. */
function endGame() {
  if (!game) resume();
  return (game.ending ??= finishGame(game));
}

async function finishGame(g) {
  g.over = true;
  if (view === 'play') render();
  const c = byId(g.charId);
  const resigned = Boolean(state.current.resigned);
  const evals = await g.analyst.finish(g.moves, (n, all) => {
    g.progress = `대국을 분석하는 중 (${n}/${all})`;
    const el = document.getElementById('progress');
    if (el) el.textContent = g.progress;
  });
  if (g !== game) return; // 분석하는 동안 기록을 모두 지웠다
  const result = resigned || (g.chess.isCheckmate() && g.chess.turn() === g.color) ? 'loss' : g.chess.isCheckmate() ? 'win' : 'draw';
  const gap = c.rating - state.rating;
  const wins = evals.map((e) => (g.color === 'w' ? e.win : 100 - e.win));
  const { type, blunders } = classify({ wins, color: g.color, result, gap, resigned, best: bestPlayed(g.moves, evals) });
  state.current = null;
  if (type === 'void') {
    g.result = { record: null, c };
    persist();
    if (view === 'play') render();
    return;
  }
  const played = state.totals.games;
  const firstWin = result === 'win' && !recordWith(state.totals, c.id).win;
  const nth = ++charState(c.id).dayGames;
  const wanted = affectionDelta(type, gap, played, nth);
  const delta = addAffection(c.id, wanted, result === 'loss' ? 'loss' : null);
  const before = state.rating;
  state.rating = nextRating(before, c.rating, { win: 1, draw: 0.5, loss: 0 }[result], played);

  const reason = endReason(g.chess, resigned);
  const score = result === 'draw' ? '1/2-1/2' : (result === 'win') === (g.color === 'w') ? '1-0' : '0-1';
  const names = g.color === 'w' ? ['Player', c.name] : [c.name, 'Player'];
  const elos = g.color === 'w' ? [before, c.rating] : [c.rating, before];
  const tags = { Event: 'Chess cafe', Site: '?', Date: new Date().toLocaleDateString('sv').replaceAll('-', '.'), Round: String(played + 1), White: names[0], Black: names[1], Result: score, WhiteElo: String(elos[0]), BlackElo: String(elos[1]) };
  for (const [k, v] of Object.entries(tags)) g.chess.setHeader(k, v);
  const sans = g.chess.history();
  const record = {
    id: played + 1, date: Date.now(), charId: c.id, color: g.color, result, type, reason, blunders, delta, gap,
    ratingBefore: before, ratingAfter: state.rating, opening: openingName(sans), moves: g.moves, sans, evals, pgn: g.chess.pgn(), reviewed: false, lesson: null,
  };
  addGame(record);
  g.result = { record, c, nth, decayed: wanted < affectionDelta(type, gap, played), capped: delta < wanted && wanted > 0 };
  persist();
  if (view === 'play') render();
  await openEvents(c, firstWin);
}

/** 복기 보너스가 없는 이유 */
const noBonus = (g) => ({
  short: `복기 보너스는 양쪽 합쳐 ${RULES.reviewMinPlies}수 이상 둔 대국에만 있어. (이번 판은 ${g.moves.length}수)`,
  cap: `${byId(g.charId).name}와의 복기 보너스는 오늘 ${RULES.reviewCapPerDay}번 다 받았어.`,
}[bonusOf(g).blocked]);
const bonusOf = (g) => reviewBonus({ plies: g.moves.length, reviewed: g.reviewed, paidToday: charState(g.charId).dayReviews });

function resultPanel({ record: r, c, nth, decayed, capped }) {
  const again = h('button', { onclick: () => openChat(c.id) }, '대화로 돌아가기');
  if (!r) return [h('p', {}, '시작하자마자 끝난 대국이라 기록하지 않았어.'), again];
  const sign = (n) => (n > 0 ? `+${n}` : String(n));
  return [
    h('p', {}, `${r.reason}, ${RESULT_NAMES[r.type]}. 블런더 ${r.blunders}회.`),
    h('p', {}, `호감도 ${sign(r.delta)}${capped ? ' (최대치나 오늘 상한에 닿음)' : ''}, 내 레이팅 ${r.ratingBefore} → ${r.ratingAfter}`),
    decayed ? h('p', { class: 'note' }, `오늘 ${c.name}와 ${nth}판째라 대국 호감도가 줄었어.`) : null,
    say(c.name, line(c, r.type, stage(c.id))),
    h('div', { class: 'row' }, [
      h('button', { onclick: () => openReview(r) }, `같이 복기하기${bonusOf(r).amount ? ` (호감도 +${bonusOf(r).amount})` : ''}`),
      h('button', { onclick: () => startGame(c.id, r.color === 'w' ? 'b' : 'w') }, '색 바꿔 한 판 더'),
      again,
    ]),
    noBonus(r) ? h('p', { class: 'note' }, noBonus(r)) : null,
  ].filter(Boolean);
}

// ---------- 복기 ----------

let rv = null; // { g, scenes, i, ply, answered, trial, log }

function openReview(g) {
  engines();
  rv = { g, scenes: pickScenes(g, state.settings.scenes), i: -1, ply: g.moves.length, board: new Board({ onMove: tryMove }) };
  nextScene();
  go('review');
}

function nextScene() {
  rv.i++;
  const c = byId(rv.g.charId);
  rv.answered = false;
  rv.trial = null;
  rv.log = [];
  const scene = rv.scenes[rv.i];
  if (!scene) return;
  rv.ply = scene.ply;
  rv.facts = sceneFacts(rv.g, scene.ply);
  const why = { turning: '승부가 갈린 장면', blunder: '승률이 크게 떨어진 장면', good: '좋은 수가 있었던 장면' }[scene.kind];
  const name = `${rv.facts.label} ${why}`;
  rv.log.push(say(c.name, `${name}.\n${line(c, 'reviewStart', stage(c.id))}`));
  // 선택지: 실전 수, 최선수, 두 번째 후보. 순서로 답이 드러나지 않게 이름순으로 둔다.
  rv.choices = [...new Set([rv.facts.played, rv.facts.best, rv.facts.second].filter(Boolean))].sort()
    .map((san) => ({ san, uci: new Chess(rv.facts.fen).move(san).lan }));
}

/** 장면에서 유저가 고른 수의 승률과 반응. 버튼, 직접 말하기, 보드에서 둬보기가 모두 같은 기준을 쓴다. */
async function judgeMove(r, ply, san, uci) {
  const f = r.facts;
  let win = knownWin(f, san);
  let reply = [];
  if (win === undefined || uci === r.trial?.last) {
    const e = await analysePosition(judge, [...r.g.moves.slice(0, ply), uci]);
    win ??= Math.round(r.g.color === 'w' ? e.win : 100 - e.win);
    reply = e.lines[0]?.pv ?? [];
  }
  const good = isGood(f, san, win);
  return { san, win, good, reply, key: san === f.best ? 'reviewGood' : good ? 'reviewAlso' : 'reviewBad' };
}

async function answer(text) {
  const r = rv;
  const c = byId(r.g.charId);
  const f = r.facts;
  const scene = r.scenes[r.i];
  const s = stage(c.id);
  const { move, many, illegal } = findMove(f.fen, text);
  if (many) {
    const which = line(c, 'moveWhich', s).replace('{piece}', PIECES[many[0].piece]).replace('{moves}', many.map((m) => m.san).join(', '));
    r.log.push(say('나', text, 'me'), say(c.name, which));
    render();
    return;
  }
  r.answered = true;
  const reply = say(c.name, move ? '생각 중' : '...');
  const engine = engineNote(explain(f));
  const more = h('button', { class: 'more', disabled: true }, '자세히');
  r.log.push(say('나', text, 'me'), reply, more, engine);
  render();
  const chosen = move && (await judgeMove(r, scene.ply, move.san, move.lan));
  const verdict = move ? line(c, chosen.key, s) : illegal ? line(c, 'moveIllegal', s) : '';
  if (verdict) reply.lastChild.textContent = verdict;
  if (move && move.san !== f.best && move.san !== f.played) {
    engine.lastChild.textContent += `\n네가 고른 ${move.san}: 승률 ${chosen.win}%${chosen.good ? '로 최선수와 거의 같아.' : '.'}`;
  }
  const ai = await connect();
  if (!ai) {
    if (!verdict && !r.trial && r.scenes[r.i] === scene && !/모르|몰라|글쎄/.test(text)) {
      // 못 알아들었으니 답을 보여주지 않고 다시 묻는다.
      reply.lastChild.textContent = line(c, 'moveUnclear', s);
      r.log = r.log.filter((el) => el !== more && el !== engine);
      r.answered = false;
      if (rv === r) render();
      return;
    }
    if (!verdict) reply.remove();
    // AI가 없으면 이어서 해 줄 말이 없으니 엔진 분석을 펼쳐 준다.
    more.addEventListener('click', () => { engine.open = true; more.remove(); reveal(engine); });
    more.disabled = false;
    return;
  }
  const legal = illegal ? false : move ? true : undefined;
  const talk = (detail, messages) => ai(reviewPrompt({ character: c, stage: s, facts: f, legal, chosen, detail }), messages);
  const asked = [{ role: 'user', content: text }];
  reply.lastChild.textContent = '생각 중';
  try {
    reply.lastChild.textContent = brief(await talk(false, asked));
  } catch (e) {
    reply.lastChild.textContent = verdict || `(AI 답변을 받지 못했어: ${e.message})`;
  }
  more.disabled = false;
  more.addEventListener('click', async () => {
    more.disabled = true;
    more.textContent = '생각 중';
    try {
      const messages = [...asked, { role: 'assistant', content: reply.lastChild.textContent }, { role: 'user', content: '더 자세히 말해 줘.' }];
      const detail = say(c.name, await talk(true, messages));
      more.replaceWith(detail);
      if (r.log.includes(more)) r.log[r.log.indexOf(more)] = detail;
      reveal(detail);
    } catch (e) {
      more.disabled = false;
      more.textContent = '자세히 (다시 시도)';
    }
  });
}

const reveal = (el) => el.scrollIntoView({ block: 'nearest' });

async function tryMove(uci) {
  const r = rv;
  const { g } = r;
  const scene = r.scenes[r.i];
  const f = r.facts;
  const moves = [...g.moves.slice(0, scene.ply), uci];
  const [san] = toSan(f.fen, [uci]);
  r.trial = { fen: fenAt(moves, moves.length), last: uci };
  const out = say(byId(g.charId).name, `${san} 보는 중`);
  const engine = engineNote('계산 중');
  r.log.push(out, engine);
  render();
  const { fen } = r.trial;
  const { win, key, reply: pv } = await judgeMove(r, scene.ply, san, uci);
  const c = byId(g.charId);
  const reply = toSan(fen, pv).slice(0, 3).join(' ');
  out.lastChild.textContent = line(c, key, stage(c.id));
  engine.lastChild.textContent = `${san}: 승률 ${win}% (최선수는 ${f.before}%)${reply ? `, 상대의 최선 응수 ${reply}` : ''}`;
}

function finishReview() {
  const { g, scenes } = rv;
  const c = byId(g.charId);
  g.lesson = lessonOf(g, scenes);
  const { amount } = bonusOf(g);
  const why = noBonus(g);
  g.reviewed = true;
  g.reviewedAt = Date.now();
  if (amount) charState(c.id).dayReviews++;
  const gained = amount && addAffection(c.id, amount);
  rv.done = [`오늘 배운 것: ${g.lesson}`, gained ? `복기 완료, 호감도 +${gained}` : why].filter(Boolean);
  persist();
  render();
  openEvents(c);
}

/** 수를 넘겨 볼 수 있는가. 장면에 답하기 전에는 이 장면의 평가와 다음 수를 숨기므로 넘길 수 없다. */
const canBrowse = () => !rv.scenes[rv.i] || rv.answered || Boolean(rv.done);

/** 복기에서 다른 수로 옮긴다. 화면을 새로 그려도 스크롤과 포커스는 그대로 둔다. */
function jump(ply) {
  const spots = ['.side', '.side .log', '.side .moves'];
  const tops = spots.map((s) => main.querySelector(s)?.scrollTop);
  const focus = main.contains(document.activeElement) && document.activeElement;
  const back = focus && (focus.id ? `#${focus.id}` : focus.closest('.moves') ? '.moves .on' : null);
  rv.trial = null;
  rv.ply = Math.max(0, Math.min(rv.g.moves.length, ply));
  render();
  // 새로 그린 대화 기록은 맨 아래로 내려가게 예약되어 있어서, 그다음에 되돌린다.
  queueMicrotask(() => {
    spots.forEach((s, i) => { const el = main.querySelector(s); if (el && tops[i] !== undefined) el.scrollTop = tops[i]; });
    if (back) main.querySelector(back)?.focus({ preventScroll: true });
    showCurrentMove();
  });
}

/** 기보 칸 안에서만 스크롤해서 지금 보는 수가 보이게 한다. */
function showCurrentMove() {
  const list = main.querySelector('.side .moves');
  const on = list?.querySelector('.on');
  if (!on) {
    if (list) list.scrollTop = 0; // 시작 국면
    return;
  }
  const [box, at] = [list.getBoundingClientRect(), on.getBoundingClientRect()];
  if (at.top < box.top) list.scrollTop -= box.top - at.top + at.height;
  else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom + at.height;
}

/** 복기 화면에서 방향키로 수를 넘긴다. 글을 쓰는 중이거나 창이 열려 있으면 넘기지 않는다. */
function onArrow(e) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || view !== 'review' || !rv || !canBrowse() || isTaken()) return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target.closest?.('input, select, textarea') || document.getElementById('dialog').open) return;
  e.preventDefault();
  jump(rv.ply + step);
}

function review() {
  if (!rv) return h('section', { class: 'panel narrow' }, '기록에서 복기할 대국을 골라 줘.');
  const { g } = rv;
  const c = byId(g.charId);
  const scene = rv.scenes[rv.i];
  const at = rv.trial ?? { fen: fenAt(g.moves, rv.ply), last: g.moves[rv.ply - 1] };
  const atScene = scene && (rv.trial || rv.ply === scene.ply);
  const win = rv.trial ? '' : `백 승률 ${pct(g.evals[rv.ply].win)}`;
  // 답하기 전에는 이 장면의 평가와 다음 수를 숨긴다.
  const hide = !canBrowse();
  rv.board.show({
    ...at,
    color: g.color,
    movable: Boolean(rv.answered && atScene && !rv.trial),
    arrows: hide ? rv.choices.map((m) => m.uci) : [],
  });
  const bad = gameBlunders(g).map((b) => b.ply);

  const side = [opponent(c, `같이 복기하는 중, ${g.opening}`)];
  if (rv.done) {
    side.push(say(c.name, line(c, 'reviewEnd', stage(c.id))), ...rv.done.map((t) => h('p', {}, t)), h('div', { class: 'row' }, [
      h('button', { onclick: () => startGame(c.id, g.color === 'w' ? 'b' : 'w') }, '한 판 더'),
      h('button', { onclick: () => openChat(c.id) }, '대화로 돌아가기'),
    ]));
  } else if (scene) {
    const log = h('div', { class: 'log' }, rv.log);
    queueMicrotask(() => { log.scrollTop = log.scrollHeight; });
    side.push(h('p', {}, `장면 ${rv.i + 1}/${rv.scenes.length}`), log);
    if (!rv.answered) {
      const input = h('input', { id: 'opinion', placeholder: '직접 말하기 (예: Nf3로 전개하고 싶어)', 'aria-label': '내 의견', autocomplete: 'off' });
      side.push(
        h('div', { class: 'choices' }, rv.choices.map((m, i) => h('button', { class: `pick-${i + 1}`, onclick: () => answer(m.san) }, [
          h('span', { class: 'num' }, String(i + 1)), m.san,
        ]))),
        h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) answer(input.value.trim()); } }, [input, h('button', {}, '말하기')]),
      );
    } else {
      side.push(h('p', { class: 'note' }, '보드에서 다른 수를 직접 둬볼 수 있어.'), h('div', { class: 'row' }, [
        h('button', { onclick: () => jump(scene.ply) }, '이 장면으로 되돌리기'),
        h('button', { onclick: () => { nextScene(); if (!rv.scenes[rv.i]) finishReview(); else render(); } }, rv.i + 1 < rv.scenes.length ? '다음 장면' : '복기 마치기'),
      ]));
    }
  } else {
    side.push(say(c.name, '크게 갈린 장면은 없었어.'), h('button', { onclick: finishReview }, '복기 마치기'));
  }
  if (!hide) {
    side.push(
      h('p', {}, `${rv.ply ? `${moveLabel(rv.ply - 1)} ${g.sans[rv.ply - 1]}` : '시작 국면'} ${win}`),
      evalGraph(g, rv.ply),
      h('div', { class: 'row' }, [
        h('button', { id: 'prev', onclick: () => jump(rv.ply - 1) }, '이전 수'),
        h('button', { id: 'next', onclick: () => jump(rv.ply + 1) }, '다음 수'),
        h('span', { class: 'note' }, '방향키 ←, →로도 넘길 수 있어.'),
      ]),
      moveList(g.sans, { on: rv.ply - 1, bad, onclick: (i) => jump(i + 1) }),
      h('button', { onclick: (e) => copy(e.target, g.pgn) }, 'PGN 복사'),
    );
  }
  return h('div', { class: 'split' }, [rv.board.el, h('div', { class: 'panel side reviewing' }, side)]);
}

async function copy(button, text) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = '복사했어';
  } catch {
    ask('PGN', [['닫기', true]], [h('pre', { class: 'scroll' }, text)]);
  }
}

/** 전 수의 백 승률 그래프 */
function evalGraph(g, ply) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const n = g.evals.length - 1;
  svg.setAttribute('viewBox', `0 0 ${n} 100`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '수마다의 백 승률 그래프');
  const add = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  };
  add('polygon', { points: `0,100 ${g.evals.map((e, i) => `${i},${100 - e.win}`).join(' ')} ${n},100`, fill: '#eee' });
  add('line', { x1: ply, x2: ply, y1: 0, y2: 100, stroke: '#e53935', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' });
  return svg;
}

// ---------- 대화 ----------

const waiting = new Set(); // 답을 기다리는 캐릭터
const drafts = new Map(); // 캐릭터마다 쓰다 만 메시지
let shownChat = null; // 열려 있는 대화창 { id, update, input }

const OFFLINE = '(AI가 연결되지 않아서 정해진 대사만 나와)';

function chat() {
  const c = byId(chatWith);
  state.chats[c.id] ??= [];
  const log = h('div', { class: 'log', 'aria-live': 'polite' });
  const bar = h('div');
  // 답장이 와도 입력칸은 그대로 두고 대화와 호감도만 바꾼다. 쓰던 글과 조합 중인 한글이 남는다.
  const update = () => {
    log.replaceChildren(...[
      say(c.name, line(c, 'hello', stage(c.id))),
      ...state.chats[c.id].map((m) => say(m.role === 'user' ? '나' : c.name, m.content, m.role === 'user' ? 'me' : '')),
      waiting.has(c.id) ? say(c.name, '입력 중') : null,
    ].filter(Boolean));
    bar.replaceChildren(affectionBar(c));
    log.scrollTop = log.scrollHeight;
  };
  update();
  const input = h('input', { id: 'message', value: drafts.get(c.id), oninput: () => drafts.set(c.id, input.value), placeholder: `${c.name}에게 말하기`, 'aria-label': '메시지', autocomplete: 'off', maxlength: 1000 });
  shownChat = { id: c.id, update, input };
  const status = h('p', { class: 'note' }, 'AI 연결 확인 중');
  connect().then((ai) => { status.textContent = ai ? 'AI 연결됨. "#3 대국"이나 "아까 그 판"처럼 말하면 그 기보를 찾아봐.' : `AI가 연결되지 않아서 정해진 대사만 나와.`; });
  queueMicrotask(() => { log.scrollTop = log.scrollHeight; input.focus({ preventScroll: true }); });
  const seen = charState(c.id).seen;
  const playing = state.current?.charId === c.id;
  return h('div', { class: `talk ${c.id}` }, [
    portrait(c, 'talking'),
    h('section', { class: 'panel window', 'aria-label': `${c.name}와의 대화` }, [
      h('div', { class: 'window-head' }, [
        h('button', { onclick: () => go('home'), 'aria-label': '캐릭터 선택으로' }, '←'),
        h('div', { class: 'grow' }, [h('h2', {}, [c.name, h('span', { class: 'elo' }, String(c.rating))]), bar]),
        seen.length ? h('button', { onclick: async () => { const k = await ask('지난 이벤트', [...seen.map((x) => [eventTitle(x), x]), ['닫기', null]]); if (k) showEvent(c, k); } }, '지난 이벤트') : null,
        h('button', { class: 'primary', onclick: () => (playing ? go('play') : pickColor(c.id)) }, playing ? '이어서 두기' : '대국하기'),
      ]),
      log,
      h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (t && !waiting.has(c.id)) { input.value = ''; drafts.delete(c.id); input.focus(); send(c, t); } } }, [input, h('button', {}, '보내기')]),
      status,
    ]),
  ]);
}

/** 이 캐릭터의 대화창이 열려 있으면 새 내용을 보여준다. */
function updateChat(id) {
  if (view === 'chat' && shownChat?.id === id) shownChat.update();
}

async function send(c, text) {
  const mine = state;
  const history = state.chats[c.id];
  history.push({ role: 'user', content: text });
  waiting.add(c.id);
  updateChat(c.id);
  let reply;
  let ok = false;
  let offline = false;
  try {
    const ai = await connect();
    if (ai) {
      const system = systemPrompt({
        character: c, stage: stage(c.id), affection: charState(c.id).affection, rating: state.rating, games: state.games, totals: state.totals, message: text,
      });
      reply = await ai(system, recent(history));
      ok = true;
    } else {
      const last = state.games.findLast((g) => g.charId === c.id);
      offline = true;
      reply = `${last ? line(c, last.type, stage(c.id)) : c.intro}\n${OFFLINE}`;
      ok = true;
    }
  } catch (e) {
    if (mine !== state || isTaken()) return;
    history.pop(); // 실패한 메시지는 기록에 남기지 않고 다시 보낼 수 있게 한다
    reply = null;
    waiting.delete(c.id);
    drafts.set(c.id, [text, drafts.get(c.id)].filter(Boolean).join(' '));
    if (shownChat?.id === c.id) shownChat.input.value = drafts.get(c.id);
    updateChat(c.id);
    await alertBox('답장을 받지 못했어', e.message ?? String(e));
  }
  if (!ok) return;
  // 기다리는 동안 기록을 지웠거나 다른 탭이 이어받았으면 이 답장은 버린다.
  if (mine !== state || isTaken()) return;
  if (offline) history.at(-1).offline = true;
  history.push({ role: 'assistant', content: reply, ...(offline && { offline }) });
  state.chats[c.id] = history.slice(-200);
  waiting.delete(c.id);
  addAffection(c.id, RULES.chatGain, 'chat');
  persist();
  updateChat(c.id);
  openEvents(c);
}

// ---------- 기록 ----------

function records() {
  const { totals } = state;
  if (!totals.games) return h('section', { class: 'panel narrow' }, '아직 끝난 대국이 없어.');
  const list = (rows) => h('ul', {}, rows.map((r) => h('li', {}, r)));
  return h('section', { class: 'panel page' }, [
    h('h2', {}, `통계 (전체 ${totals.games}판)`),
    list(CHARACTERS.map((c) => [c, recordWith(totals, c.id)]).map(([c, r]) => `${c.name}: ${r.win}승 ${r.draw}무 ${r.loss}패`)),
    h('h3', {}, '오프닝별'),
    list(openingStats(totals).map(([n, r]) => `${n}: ${r.win}승 ${r.draw}무 ${r.loss}패`)),
    h('p', {}, `자주 하는 실수: ${mistakeStats(totals).map(([n, k]) => `${n} ${k}회`).join(', ') || '없음'}`),
    h('h2', {}, '최근 대국'),
    h('p', { class: 'note' }, `기보와 복기는 캐릭터마다 최근 ${RULES.keepGames}판까지 남아.`),
    h('div', { class: 'scroll' }, h('table', {}, [
      h('thead', {}, h('tr', {}, ['번호', '상대', '결과', '오프닝', '호감도', '복기 완료', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, state.games.toReversed().map((g) => h('tr', { title: summary(g) }, [
        h('td', {}, `#${g.id}`),
        h('td', {}, byId(g.charId).name),
        h('td', {}, `${RESULT[g.result]} (${RESULT_NAMES[g.type]})`),
        h('td', {}, g.opening),
        h('td', {}, String(g.delta)),
        h('td', { class: g.reviewed ? 'done' : 'note' }, g.reviewed ? '✓ 완료' : '아직'),
        h('td', {}, h('button', { onclick: () => openReview(g) }, g.reviewed ? '다시 보기' : '복기하기')),
      ]))),
    ])),
  ]);
}

// ---------- 설정 ----------

function settings() {
  const scenes = h('select', { id: 'scenes', onchange: (e) => { state.settings.scenes = Number(e.target.value); persist(); } },
    [1, 2, 3, 4, 5, 6, 7].map((n) => h('option', { value: n, selected: n === state.settings.scenes }, String(n))));
  return h('section', { class: 'panel page' }, [
    h('p', {}, h('label', {}, ['복기 장면 수 ', scenes])),
    h('p', {}, `내 추정 레이팅 ${state.rating}`),
    h('p', {}, h('button', {
      onclick: async () => {
        if (!(await ask('기록을 모두 지울까? 되돌릴 수 없어.', [['모두 지우기', true], ['취소', null]]))) return;
        reset();
        forget();
        render();
      },
    }, '처음부터 다시 하기')),
    h('p', { class: 'note' }, [
      '체스 엔진: Stockfish.js 19 (GPL-3.0), ',
      h('a', { href: 'https://github.com/nmrugg/stockfish.js/tree/v19.0.2' }, '소스'),
      '. 규칙: chess.js (BSD-2-Clause). 기물 그림: Colin M.L. Burnett (BSD).',
    ]),
  ]);
}

/** 저장된 기록으로 시작한다. 처음 열 때와 다른 탭에서 이어받을 때 부른다. */
function start() {
  view = 'home';
  persist();
  // 끝난 대국을 분석하다가 창을 닫았으면 이어서 마무리한다.
  if (state.current) {
    const chess = new Chess();
    for (const m of state.current.moves) chess.move(m);
    if (state.current.resigned || chess.isGameOver()) view = 'play';
  }
  render();
}

document.addEventListener('keydown', onArrow);
window.addEventListener('storage', checkTaken);
window.addEventListener('pageshow', (e) => { if (e.persisted) checkTaken(); });
start();
