// 저장소. 프로토타입은 브라우저 localStorage를 DB로 쓴다. 바꿀 때는 이 파일만 고치면 된다.
import { RULES, stageOf } from './rules.js';
import { addToTotals, emptyTotals, keepRecent } from './totals.js';

const KEY = 'chess-waifu/v1';

const fresh = () => ({
  rating: null, // 첫 화면에서 고른다
  settings: { scenes: 3 },
  chars: {}, // id → { affection, day, dayLoss, dayChat, dayGames, dayReviews, seen: [] }
  games: [], // 캐릭터마다 최근 RULES.keepGames판만
  totals: emptyTotals(), // 지운 대국까지 포함한 누적 전적
  chats: {}, // id → [{ role, content }]
  current: null, // 진행 중인 대국 { charId, color, moves, resigned }
});

export let state = load();

function load() {
  try {
    const saved = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    // 누적 전적이 생기기 전에 저장된 기록은 남아 있는 대국으로 한 번 계산한다.
    if (saved.games.length && !saved.totals.games) for (const g of saved.games) addToTotals(saved.totals, g);
    saved.games = keepRecent(saved.games);
    return saved;
  } catch {
    return fresh();
  }
}

/** 저장에 실패하면 false */
export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function reset() {
  state = fresh();
  save();
}

/** 끝난 대국을 전적에 더하고, 오래된 원본을 지운다. */
export function addGame(record) {
  addToTotals(state.totals, record);
  state.games = keepRecent([...state.games, record]);
}

const today = () => new Date().toLocaleDateString('sv');

export function charState(id, day = today()) {
  const c = (state.chars[id] ??= { affection: 0, seen: [] });
  if (c.day !== day) Object.assign(c, { day, dayLoss: 0, dayChat: 0, dayGames: 0, dayReviews: 0 });
  // 이 항목들이 생기기 전에 저장된 기록
  c.dayGames ??= 0;
  c.dayReviews ??= 0;
  return c;
}

export const stage = (id) => stageOf(charState(id).affection);

/**
 * 호감도를 바꾸고 실제로 바뀐 양을 돌려준다.
 * @param {'loss'|'chat'|null} capped 하루 상한이 있는 종류
 */
export function addAffection(id, amount, capped = null) {
  const c = charState(id);
  let n = amount;
  if (capped && n > 0) {
    const [used, cap] = capped === 'loss' ? ['dayLoss', RULES.lossCapPerDay] : ['dayChat', RULES.chatCapPerDay];
    n = Math.max(0, Math.min(n, cap - c[used]));
    c[used] += n;
  }
  const before = c.affection;
  c.affection = Math.max(0, Math.min(RULES.max, before + n));
  return c.affection - before;
}

/** 새로 열린 이벤트의 키. 한 번 돌려준 이벤트는 다시 열리지 않는다. */
export function newEvents(id, firstWin = false) {
  const c = charState(id);
  const keys = firstWin ? ['firstWin'] : [];
  for (let s = 2; s <= stageOf(c.affection); s++) keys.push(String(s));
  const out = keys.filter((k) => !c.seen.includes(k));
  c.seen.push(...out);
  return out;
}
