// AI 답장에서 캐릭터의 말만 남긴다. 모델이 속으로 정리한 글과 태그가 답장에 섞여 나올 때가 있다.
const THOUGHT = '(?:antml:)?(?:think|reason|analysis|reflect|scratchpad|effort)[\\w-]*';
const PAIR = new RegExp(`<(${THOUGHT})\\b[^<>]*>[\\s\\S]*?</\\1\\s*>`, 'gi');
const OPEN = new RegExp(`<${THOUGHT}\\b[^<>]*>`, 'i');
const CLOSE = new RegExp(`^[\\s\\S]*</${THOUGHT}\\s*>`, 'i');
const TAG = /<\/?[a-z]+(?:[_:-][a-z]+)*(?:\s[^<>]*)?\/?>/gi; // "<3"이나 "<e4>"는 태그로 보지 않는다

/** 남는 말이 없으면 빈 문자열 */
export function cleanReply(text) {
  let out = text.replace(PAIR, '');
  out = out.replace(CLOSE, ''); // 여는 태그 없이 닫는 태그만 나오면 그 앞이 모두 속으로 정리한 글이다
  const open = out.search(OPEN); // 닫히지 않았으면 그 뒤가 모두 속으로 정리한 글이다
  if (open >= 0) out = out.slice(0, open);
  return out.replace(TAG, '').trim();
}

/** 답장을 받아 정리한다. 말이 하나도 없으면 한 번만 다시 묻는다. */
export const onlySpoken = (ask) => async (system, messages) => {
  for (let i = 0; i < 2; i++) {
    const text = cleanReply(await ask(system, messages));
    if (text) return text;
  }
  throw new Error('답장이 비어 있어. 다시 보내 줘.');
};
