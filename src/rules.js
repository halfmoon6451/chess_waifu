// 기획안의 승패 판정과 호감도 규칙. 숫자는 전부 여기 모여 있다.

export const RULES = {
  blunder: 15, // 한 수로 승률이 이만큼(%p) 떨어지면 블런더
  bigBlunder: 30,
  alreadyLost: 10, // 승률이 이 이하인 국면에서 나온 블런더는 세지 않는다
  recovered: 40, // 마지막 블런더 뒤 이 승률을 회복했으면 대패가 아니다
  lowEnd: 25, // 대국이 끝날 때 승률이 이 이하라야 대패
  delta: { closeWin: 10, crushWin: 8, win: 6, draw: 1, closeLoss: 4, loss: 1, rout: -1 },
  underdogBonus: { mid: 1, far: 6 },
  favoriteWin: { mid: 2, far: 1 },
  reviewBonus: 2,
  max: 200,
  stages: [
    { from: 0, name: '낯섦' },
    { from: 20, name: '친해짐' },
    { from: 65, name: '가까움' },
    { from: 110, name: '특별함' },
    { from: 155, name: '연인' },
  ],
  // 기획안에 숫자가 없어서 임시로 정한 값
  graceGames: 3, // 처음 이만큼은 대패해도 호감도가 떨어지지 않는다
  lossCapPerDay: 8, // 패배로 얻는 호감도의 캐릭터별 하루 상한
  chatGain: 1,
  chatCapPerDay: 3,
  minPlies: 10, // 이보다 짧게 끝난 기권은 무효 대국
};

export const RESULT_NAMES = {
  closeWin: '접전 승리·역전승',
  crushWin: '압도적 승리',
  win: '일반 승리',
  draw: '무승부',
  closeLoss: '접전 패배',
  loss: '일반 패배',
  rout: '대패',
  void: '무효 대국',
};

/** 유저가 둔 수마다 승률이 얼마나 떨어졌는지. wins[i]는 i수까지 둔 뒤의 유저 승률. */
export function drops(wins, color) {
  const out = [];
  for (let ply = color === 'w' ? 0 : 1; ply + 1 < wins.length; ply += 2) {
    out.push({ ply, before: wins[ply], after: wins[ply + 1], drop: wins[ply] - wins[ply + 1] });
  }
  return out;
}

export const blundersOf = (wins, color) =>
  drops(wins, color).filter((d) => d.drop >= RULES.blunder && d.before > RULES.alreadyLost);

const moveNo = (ply) => Math.floor(ply / 2) + 1; // ply번째 수가 놓이는 수 번호

// 한쪽 입장에서 본 "접전" 조건. 진 쪽의 승률 기록을 넣는다.
function wasClose(wins, blunders, gap) {
  // wins[p]는 p수를 둔 뒤이므로 마지막으로 둔 수의 번호로 센다.
  const late = wins.filter((_, p) => p > 0 && moveNo(p - 1) >= 30);
  const length = moveNo(Math.max(0, wins.length - 2));
  const need = gap > 400 ? 30 : gap > 200 ? 35 : 45;
  return (
    late.some((w) => w >= need) ||
    wins.some((w) => w >= 60) ||
    (length >= 45 && blunders <= 1) ||
    (gap > 400 && length >= 35)
  );
}

/**
 * @param {{wins:number[], color:'w'|'b', result:'win'|'loss'|'draw', gap:number, resigned?:boolean}} g
 *   wins: 유저 승률 기록(시작 국면 포함), gap: 상대 레이팅 - 유저 레이팅
 */
export function classify({ wins, color, result, gap, resigned = false }) {
  const mine = blundersOf(wins, color);
  if (resigned && wins.length - 1 < RULES.minPlies) return { type: 'void', blunders: mine.length };
  if (result === 'draw') return { type: 'draw', blunders: mine.length };

  if (result === 'win') {
    const foe = wins.map((w) => 100 - w);
    const foeBlunders = blundersOf(foe, color === 'w' ? 'b' : 'w').length;
    // 접전 승리는 상대가 접전 패배 조건을 채운 판이다. 레이팅 차이에 따른 완화는 유저용이라 쓰지 않는다.
    if (wasClose(foe, foeBlunders, 0)) return { type: 'closeWin', blunders: mine.length };
    return { type: mine.length ? 'win' : 'crushWin', blunders: mine.length };
  }

  const big = mine.some((b) => b.drop >= RULES.bigBlunder);
  const limit = (gap > 200 ? 5 : 4) - (big ? 1 : 0);
  const end = wins.at(-1);
  if (mine.length >= limit && end <= RULES.lowEnd) {
    const after = wins.slice(mine.at(-1).ply + 1);
    if (!after.some((w) => w >= RULES.recovered)) return { type: 'rout', blunders: mine.length };
  }
  return { type: wasClose(wins, mine.length, gap) ? 'closeLoss' : 'loss', blunders: mine.length };
}

/** 하루 상한을 빼고, 이 결과로 바뀌는 호감도 */
export function affectionDelta(type, gap, gamesPlayed = Infinity) {
  if (type === 'void') return 0;
  if (type.endsWith('in')) {
    if (gap < -400) return RULES.favoriteWin.far;
    if (gap < -200) return RULES.favoriteWin.mid;
    return RULES.delta[type] + (gap > 400 ? RULES.underdogBonus.far : gap > 200 ? RULES.underdogBonus.mid : 0);
  }
  if (type === 'rout' && (gap > 400 || gamesPlayed < RULES.graceGames)) return 0;
  return RULES.delta[type];
}

export function stageOf(affection) {
  return RULES.stages.findLastIndex((s) => affection >= s.from) + 1;
}

/** 엘로 갱신. 처음 10판은 빨리 맞춰지도록 크게 움직인다. */
export function nextRating(rating, opponent, score, gamesPlayed) {
  const expected = 1 / (1 + 10 ** ((opponent - rating) / 400));
  return Math.max(100, Math.round(rating + (gamesPlayed < 10 ? 64 : 24) * (score - expected)));
}
