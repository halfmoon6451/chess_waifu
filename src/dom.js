/** 요소를 만든다. 문자열은 항상 텍스트로 들어가므로 AI 답변도 안전하다. */
export function h(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...[children].flat().filter((c) => c != null));
  return el;
}

let turn = Promise.resolve(); // 창은 하나뿐이라 앞의 창이 닫힌 다음에 연다
let round = 0;

/**
 * 버튼 목록을 띄우고 고른 값을 돌려준다. 닫으면 null.
 * @param {{until?: Promise, look?: 'big'|'event'}} o until: 이 약속이 끝나면 창을 저절로 닫는다, look: big은 글자와 버튼을 크게, event는 이벤트 장면
 */
export function ask(title, options, body = [], { until, look = '' } = {}) {
  const mine = round;
  const answer = turn.then(() => (mine === round ? show(title, options, body, until, look) : null));
  turn = answer;
  return answer;
}

/** 열린 창을 닫고, 기다리던 창은 열지 않는다. */
export function closeDialogs() {
  round++;
  document.getElementById('dialog').close();
}

function show(title, options, body, until, look) {
  const d = document.getElementById('dialog');
  d.className = look;
  return new Promise((resolve) => {
    let value = null;
    let open = true;
    d.replaceChildren(
      h('h2', {}, title),
      ...body,
      options.length ? h('div', { class: 'row' }, options.map(([label, v]) => h('button', { onclick: () => { value = v; d.close(); } }, label))) : '',
    );
    d.addEventListener('close', () => { open = false; resolve(value); }, { once: true });
    d.showModal();
    until?.then(() => { if (open) d.close(); });
  });
}
