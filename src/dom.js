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

/** 버튼 목록을 띄우고 고른 값을 돌려준다. 닫으면 null. */
export function ask(title, options, body = []) {
  const d = document.getElementById('dialog');
  return new Promise((resolve) => {
    let value = null;
    d.replaceChildren(
      h('h2', {}, title),
      ...body,
      h('div', { class: 'row' }, options.map(([label, v]) => h('button', { onclick: () => { value = v; d.close(); } }, label))),
    );
    d.addEventListener('close', () => resolve(value), { once: true });
    d.showModal();
  });
}
