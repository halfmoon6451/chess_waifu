// 캐릭터 대화. 프롬프트에는 요약만 넣고, 특정 대국 이야기가 나오면 그 기보만 불러온다.
import { byId } from './characters.js';
import { blundersOf, RESULT_NAMES, RULES } from './rules.js';
import { mistakeKind } from './analysis.js';

const RESULT = { win: '유저 승', loss: '유저 패', draw: '무승부' };
const HISTORY = 20; // 프롬프트에 넣는 최근 메시지 수

const userWins = (g) => g.evals.map((e) => (g.color === 'w' ? e.win : 100 - e.win));

/** 유저가 자주 하는 실수. 많은 순서. */
export function mistakeStats(games) {
  const count = {};
  for (const g of games) for (const b of blundersOf(userWins(g), g.color)) {
    const k = mistakeKind(g, b.ply);
    count[k] = (count[k] ?? 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]);
}

export function openingStats(games) {
  const by = {};
  for (const g of games) {
    const o = (by[g.opening] ??= { win: 0, draw: 0, loss: 0 });
    o[g.result]++;
  }
  return Object.entries(by).sort((a, b) => b[1].win + b[1].draw + b[1].loss - (a[1].win + a[1].draw + a[1].loss));
}

export const summary = (g) =>
  `#${g.id} vs ${byId(g.charId).name}, ${g.opening}, 유저 ${g.color === 'w' ? '백' : '흑'}, ${RESULT[g.result]}(${RESULT_NAMES[g.type]}), ${Math.ceil(g.moves.length / 2)}수, 블런더 ${g.blunders}회`;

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

export function systemPrompt({ character, stage, affection, rating, games, message }) {
  const soft = stage >= 3 && character.softPersona ? ` ${character.softPersona}` : '';
  const mine = games.filter((g) => g.charId === character.id);
  const openings = openingStats(games).slice(0, 5).map(([n, r]) => `${n} ${r.win}승 ${r.draw}무 ${r.loss}패`);
  const mistakes = mistakeStats(games).slice(0, 3).map(([n, c]) => `${n} ${c}회`);
  const lessons = games.filter((g) => g.lesson).slice(-5).map((g) => `#${g.id}: ${g.lesson}`);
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
추정 레이팅 ${rating}. 전체 ${games.length}판, 나와 ${mine.length}판.
오프닝별 전적: ${openings.join(', ') || '없음'}
자주 하는 실수: ${mistakes.join(', ') || '아직 모름'}
나와의 최근 대국:
${mine.slice(-5).map((g) => `- ${summary(g)}`).join('\n') || '- 없음'}
복기에서 배운 것:
${lessons.map((l) => `- ${l}`).join('\n') || '- 없음'}
${game ? `\n[지금 이야기하는 대국]\n${summary(game)}\n${game.pgn}\n유저 블런더: ${blundersOf(userWins(game), game.color).map((b) => `${Math.floor(b.ply / 2) + 1}수 ${game.sans[b.ply]} (-${Math.round(b.drop)}%p)`).join(', ') || '없음'}\n` : ''}
[규칙]
- 한국어로, 채팅처럼 1~4문장으로 답한다. 인물의 말투를 끝까지 유지한다.
- 유저의 전적이나 대국 내용은 위에 적힌 것만 말한다. 없는 기록은 모른다고 한다.
- 수의 좋고 나쁨은 위의 엔진 분석에 있는 것만 단정한다. 없으면 자기 생각이라고 밝히거나 복기를 권한다.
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

/** @param {{detail?: boolean}} o detail: "자세히"를 눌러 이어 듣는 해설 */
export function reviewPrompt({ character, stage, facts, legal, detail = false }) {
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
${detail
    ? '유저가 더 자세히 듣고 싶어 한다. 앞에서 한 말을 되풀이하지 말고, 최선수가 왜 좋은지 3~4문장으로 이어서 설명해라.'
    : '유저의 의견에 인물답게 반응하면서 가장 중요한 점 하나만 말해라. 1~2문장, 80자 안팎으로 짧게 끝낸다.'}
승률 숫자와 긴 수순은 화면의 엔진 분석에 따로 나오니 읊지 마라. 위 사실에 없는 변화수나 평가를 지어내지 마라. 한국어로 답한다.`;
}

let provider; // 한 번 정해지면 계속 쓴다

/** AI 연결을 찾는다: claude.ai 아티팩트 → 로컬 서버 → 없음(null) */
export async function connect() {
  if (provider !== undefined) return provider;
  provider = null;
  if (globalThis.claude?.use) {
    const sample = await globalThis.claude.use('sample');
    if (sample) {
      provider = async (system, messages) => {
        const [first, ...rest] = messages;
        const input = [{ role: 'user', content: `${system}\n\n[유저의 첫 메시지]\n${first.content}` }, ...rest];
        return (await sample(input, { cache: false })).text;
      };
    }
    return provider;
  }
  try {
    const res = await fetch('api/chat');
    if (res.ok && (await res.json()).ready) {
      provider = async (system, messages) => {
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
  } catch {
    // 정적 호스팅이면 api가 없다. 고정 대사로 동작한다.
  }
  return provider;
}

/** AI에 보낼 최근 대화. 유저 메시지로 시작해야 하고, AI 없이 나온 정해진 대사는 뺀다. */
export function recent(history) {
  const cut = history.filter((m) => !m.offline).slice(-HISTORY);
  const start = cut.findIndex((m) => m.role === 'user');
  return start < 0 ? [] : cut.slice(start).map(({ role, content }) => ({ role, content }));
}
