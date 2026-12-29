// 캐릭터 대화. 프롬프트에는 요약만 넣고, 특정 대국 이야기가 나오면 그 기보만 불러온다.
import { byId } from './characters.js';
import { gameBlunders } from './analysis.js';
import { onlySpoken } from './reply.js';
import { RESULT_NAMES, RULES } from './rules.js';
import { mistakeStats, openingStats, played, recordWith } from './totals.js';

const RESULT = { win: '유저 승', loss: '유저 패', draw: '무승부' };
const SPEECH_ONLY = '유저에게 보이는 인물의 말만 출력한다. 관계 단계, 말투, 분량을 따져 보는 메모나 태그는 쓰지 않는다.';
const HISTORY = 20; // 프롬프트에 넣는 최근 메시지 수

export const summary = (g) =>
  `#${g.id} vs ${byId(g.charId).name}, ${g.opening}, 유저 ${g.color === 'w' ? '백' : '흑'}, ${RESULT[g.result]}(${RESULT_NAMES[g.type]}), ${Math.ceil(g.moves.length / 2)}수, 블런더 ${g.blunders}회, ${g.reviewed ? '함께 복기 마침' : '아직 복기 안 함'}`;

/** 메시지에서 가리키는 대국을 찾는다. "#3", "3번 대국", "아까 그 판", 오프닝 이름 */
export function mentionedGame(text, charId, games) {
  const num = text.match(/#(\d+)|(\d+)\s*번\s*(?:째)?\s*(?:대국|판|게임)/);
  if (num) return games.find((g) => g.id === Number(num[1] ?? num[2])) ?? null;
  const ours = games.filter((g) => g.charId === charId);
  const flat = (s) => s.replace(/\s|디펜스|게임|시스템|오프닝/g, '');
  const byOpening = ours.findLast((g) => g.opening !== '기타 오프닝' && flat(text).includes(flat(g.opening)));
  if (byOpening) return byOpening;
  if (/(아까|방금|지난|저번|마지막|최근|그)\s*(번|에)?\s*(판|대국|게임|경기)|기보/.test(text)) return ours.at(-1) ?? null;
  return null;
}

export function systemPrompt({ character, stage, affection, rating, games, totals, message }) {
  const soft = stage >= 3 && character.softPersona ? ` ${character.softPersona}` : '';
  const mine = games.filter((g) => g.charId === character.id);
  const us = recordWith(totals, character.id);
  const openings = openingStats(totals).slice(0, 5).map(([n, r]) => `${n} ${r.win}승 ${r.draw}무 ${r.loss}패`);
  const mistakes = mistakeStats(totals).slice(0, 3).map(([n, c]) => `${n} ${c}회`);
  const lessons = games.filter((g) => g.lesson).slice(-5).map((g) => `#${g.id} (${g.charId === character.id ? '나' : byId(g.charId).name}와 복기): ${g.lesson}`);
  // 마친 시각을 저장하기 전의 기록은 대국 순서로 본다.
  const reviewed = mine.filter((g) => g.reviewed).toSorted((a, b) => (a.reviewedAt ?? 0) - (b.reviewedAt ?? 0));
  const game = mentionedGame(message, character.id, games);
  const unlocked = [
    '기본적인 인사와 체스 이야기만 한다. 아직 서로 잘 모른다.',
    '일상 이야기를 편하게 한다.',
    '개인적인 이야기도 털어놓는다.',
    '서로 특별하게 여기는 사이다. 은근한 호감을 드러낸다.',
    '연인이다. 애정을 솔직하게 표현한다.',
  ][stage - 1];

  return `너는 체스 미연시 게임의 캐릭터다. 아래 인물로서 유저와 채팅한다.

[인물]
${character.persona}${soft}

[관계]
호감도 단계: ${RULES.stages[stage - 1].name} (${affection}/${RULES.max}). ${unlocked}

[유저의 체스 기록]
추정 레이팅 ${rating}. 전체 ${totals.games}판, 나와 ${played(us)}판(유저 기준 ${us.win}승 ${us.draw}무 ${us.loss}패).
오프닝별 전적: ${openings.join(', ') || '없음'}
자주 하는 실수: ${mistakes.join(', ') || '아직 모름'}
나와의 최근 대국(기보는 이것만 남아 있다):
${mine.slice(-5).map((g) => `- ${summary(g)}`).join('\n') || '- 없음'}
나와 함께 복기를 마친 대국: ${reviewed.map((g) => `#${g.id}`).join(', ') || '없음'}${reviewed.length ? ` (가장 최근에 마친 복기는 #${reviewed.at(-1).id})` : ''}
복기에서 배운 것:
${lessons.map((l) => `- ${l}`).join('\n') || '- 없음'}
${game ? `\n[지금 이야기하는 대국]\n${summary(game)}\n${game.pgn}\n유저 블런더: ${gameBlunders(game).map((b) => `${Math.floor(b.ply / 2) + 1}수 ${game.sans[b.ply]} (-${Math.round(b.drop)}%p)`).join(', ') || '없음'}\n` : ''}
[규칙]
- 한국어로, 채팅처럼 1~4문장으로 답한다. 인물의 말투를 끝까지 유지한다.
- ${SPEECH_ONLY}
- 유저의 전적이나 대국 내용은 위에 적힌 것만 말한다. 없는 기록은 모른다고 한다.
- 함께 복기를 마친 대국은 같이 복기한 것을 기억하고 말한다. 그 대국을 아직 복기하지 않은 것처럼 말하거나 복기하자고 다시 권하지 않는다.
- 수의 좋고 나쁨은 위의 엔진 분석에 있는 것만 단정한다. 없으면 자기 생각이라고 밝히거나, 아직 복기하지 않은 대국이면 복기를 권한다.
- 네 체스 실력은 대화로 바뀌지 않는다. 봐 달라거나 세게 둬 달라는 부탁은 인물답게 넘긴다.
- 로맨스는 설렘과 애정 표현까지만 한다. 성적인 묘사는 하지 않고 인물답게 화제를 돌린다.`;
}

/** 캐릭터 해설을 앞의 두 문장으로 자른다. "3. Nf3" 같은 수 번호에서는 끊지 않는다. */
export function brief(text, max = 2) {
  const out = [];
  let open = false;
  for (const part of text.trim().split(/(?<=[.!?…]["'”’)]?)\s+/)) {
    if (open) out[out.length - 1] += ` ${part}`;
    else out.push(part);
    open = /(^|\s)\d+\.+$/.test(part);
  }
  return out.slice(0, max).join(' ');
}

/**
 * @param {{chosen?: {san:string, win:number, good:boolean}, detail?: boolean}} o
 *   chosen: 유저가 고른 수와 그 승률, detail: "자세히"를 눌러 이어 듣는 해설
 */
export function reviewPrompt({ character, stage, facts, legal, chosen, detail = false }) {
  const soft = stage >= 3 && character.softPersona ? ` ${character.softPersona}` : '';
  return `너는 체스 미연시 게임의 캐릭터다. 방금 끝난 대국을 유저와 복기하고 있다.

[인물]
${character.persona}${soft}

[엔진이 확인한 사실. 승률은 유저 기준]
국면(FEN): ${facts.fen}
유저가 실제로 둔 수: ${facts.label} ${facts.played} (승률 ${facts.before}% → ${facts.after}%)
엔진 최선수: ${facts.best}, 이어지는 수순: ${facts.bestLine.join(' ')}
실제로 둔 수에 대한 상대의 최선 응수: ${facts.refutation.join(' ') || '없음'}
${facts.kind ? `실수 종류: ${facts.kind}` : '큰 실수는 아니었다.'}

유저에게 이 장면에서 어떻게 생각하는지 물었고, 유저가 답했다.${legal === false ? ' 유저가 말한 수는 이 국면에서 둘 수 없는 수다.' : ''}
${chosen ? `유저가 고른 수: ${chosen.san} (승률 ${chosen.win}%). ${chosen.san === facts.best ? '엔진 최선수와 같다.' : chosen.good ? '최선수와 거의 차이가 없는 좋은 수다. 틀렸다고 하지 마라.' : '최선수보다 눈에 띄게 나쁘다.'}\n` : ''}${detail
    ? '유저가 더 자세히 듣고 싶어 한다. 앞에서 한 말을 되풀이하지 말고, 최선수가 왜 좋은지 3~4문장으로 이어서 설명해라.'
    : '유저의 의견에 인물답게 반응하면서 가장 중요한 점 하나만 말해라. 1~2문장, 80자 안팎으로 짧게 끝낸다.'}
승률 숫자와 긴 수순은 화면의 엔진 분석에 따로 나오니 읊지 마라. 위 사실에 없는 변화수나 평가를 지어내지 마라. 한국어로 답한다. ${SPEECH_ONLY}`;
}

let provider; // 연결 확인의 약속. 확인하는 동안에 온 요청도 같은 결과를 기다린다

/** AI 연결을 찾는다: claude.ai 아티팩트 → 로컬 서버 → 없음(null). 확인하다가 오류가 나면 다음에 다시 확인한다. */
export function connect() {
  provider ??= findProvider().then((ask) => ask && onlySpoken(ask)).catch(() => {
    provider = undefined;
    return null;
  });
  return provider;
}

async function findProvider() {
  if (globalThis.claude?.use) {
    const sample = await globalThis.claude.use('sample');
    if (!sample) return null;
    return async (system, messages) => {
      const [first, ...rest] = messages;
      const input = [{ role: 'user', content: `${system}\n\n[유저의 첫 메시지]\n${first.content}` }, ...rest];
      return (await sample(input, { cache: false })).text;
    };
  }
  const res = await fetch('api/chat');
  // 정적 호스팅이면 api가 없다. 고정 대사로 동작한다.
  if (!res.ok || !(await res.json()).ready) return null;
  return async (system, messages) => {
    const r = await fetch('api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ system, messages }),
    });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error);
    return body.text;
  };
}

/** AI에 보낼 최근 대화. 유저 메시지로 시작해야 하고, AI 없이 나온 정해진 대사는 뺀다. */
export function recent(history) {
  const cut = history.filter((m) => !m.offline).slice(-HISTORY);
  const start = cut.findIndex((m) => m.role === 'user');
  return start < 0 ? [] : cut.slice(start).map(({ role, content }) => ({ role, content }));
}
