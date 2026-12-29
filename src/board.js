// 클릭으로 두는 체스판
import { Chess } from '../vendor/chess.js/chess.js';
import { h, ask } from './dom.js';

const NAME = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' };

const VALUE = { q: 9, r: 5, b: 3, n: 3, p: 1 };

/**
 * 양쪽이 잡은 기물과 점수 차이. 점수는 보드에 남은 기물로 세므로 승격도 반영된다.
 * @returns {{w: {taken: string[], lead: number}, b: {taken: string[], lead: number}}} taken: 비싼 기물부터
 */
export function material(chess) {
  const side = () => ({ taken: [], lead: 0 });
  const out = { w: side(), b: side() };
  for (const m of chess.history({ verbose: true })) if (m.captured) out[m.color].taken.push(m.captured);
  for (const p of chess.board().flat()) if (p) out[p.color].lead += VALUE[p.type] ?? 0;
  const diff = out.w.lead - out.b.lead;
  out.w.lead = Math.max(0, diff);
  out.b.lead = Math.max(0, -diff);
  const order = Object.keys(VALUE).join('');
  for (const s of [out.w, out.b]) s.taken.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return out;
}

/** 잡은 기물과 점수 차이를 보여주는 한 줄. color: 이 사람의 색 */
export function capturedRow(name, color, { taken, lead }) {
  const enemy = color === 'w' ? 'b' : 'w';
  const counts = [...new Set(taken)].map((t) => `${NAME[t]} ${taken.filter((x) => x === t).length}개`);
  const label = `${name}: 잡은 기물 ${counts.join(', ') || '없음'}${lead ? `, ${lead}점 앞섬` : ''}`;
  return h('div', { class: 'captured', role: 'img', 'aria-label': label }, [
    h('b', {}, name),
    h('span', { class: 'tray' }, taken.map((t) => h('span', { class: `piece ${enemy}${t}` }))),
    lead ? h('span', { class: 'lead' }, `+${lead}`) : null,
  ]);
}

const SVG = 'http://www.w3.org/2000/svg';

/** 수의 출발 칸과 도착 칸 중심. 보드 한 변이 8인 좌표이고 왼쪽 위가 (0, 0)이다. */
export function arrowOf(uci, color = 'w') {
  const at = (sq) => {
    const x = sq.charCodeAt(0) - 97;
    const y = 8 - Number(sq[1]);
    return color === 'w' ? [x + 0.5, y + 0.5] : [7.5 - x, 7.5 - y];
  };
  const [x1, y1] = at(uci.slice(0, 2));
  const [x2, y2] = at(uci.slice(2, 4));
  return { x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1) };
}

/**
 * 화살표마다 번호를 놓을 자리. 가운데가 기본이고, 다른 번호와 겹치면 선을 따라 옮긴다.
 * 옮길 자리가 적은 짧은 화살표부터 정한다.
 */
export function labelSpots(arrows) {
  const spots = new Map();
  for (const a of arrows.toSorted((p, q) => p.length - q.length)) {
    const options = [0.5, 0.35, 0.65, 0.22].map((t) => [a.x1 + (a.x2 - a.x1) * t, a.y1 + (a.y2 - a.y1) * t]);
    const room = ([x, y]) => Math.min(...[...spots.values()].map(([u, v]) => Math.hypot(u - x, v - y)));
    spots.set(a, options.find((o) => room(o) >= 0.42) ?? options.reduce((p, q) => (room(q) > room(p) ? q : p)));
  }
  return arrows.map((a) => spots.get(a));
}

/** 화살표 층. 번호는 배열 순서이고, 색은 CSS의 .pick-1, .pick-2, .pick-3이 정한다. */
function arrowLayer(ucis, color) {
  const make = (tag, attrs, children = []) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  const arrows = ucis
    .map((uci, i) => ({ ...arrowOf(uci, color), n: i + 1 }))
    // 같은 줄에서 겹치면 짧은 화살표가 위에 오게 한다.
    .sort((a, b) => b.length - a.length);
  const spots = labelSpots(arrows);
  const paths = arrows.map(({ x1, y1, x2, y2, length, n }) => {
    const neck = length - 0.36;
    const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    const d = `M0,-0.09 H${neck} V-0.25 L${length},0 L${neck},0.25 V0.09 H0 Z`;
    return make('path', { class: `arrow pick-${n}`, d, transform: `translate(${x1} ${y1}) rotate(${angle})` });
  });
  // 번호는 모든 화살표보다 위에 그려야 가려지지 않는다.
  const labels = arrows.map(({ n }, i) => {
    const [x, y] = spots[i];
    return make('g', { class: `label pick-${n}` }, [make('circle', { cx: x, cy: y, r: 0.2 }), make('text', { x, y }, [String(n)])]);
  });
  return make('svg', { class: 'arrows', viewBox: '0 0 8 8', 'aria-hidden': 'true' }, [...paths, ...labels]);
}

export class Board {
  /** @param {{onMove?: (uci:string)=>void}} o */
  constructor({ onMove } = {}) {
    this.el = h('div', { class: 'board', role: 'group', 'aria-label': '체스판' });
    this.onMove = onMove;
    this.picked = null;
  }

  /** movable: 유저가 지금 둘 수 있는지, arrows: 화살표로 보여줄 수(UCI) */
  show({ fen, color = 'w', last = null, movable = false, arrows = [] }) {
    if (fen !== this.fen) this.picked = null;
    Object.assign(this, { fen, color, last, movable, arrows });
    this.#draw();
  }

  #draw() {
    const chess = new Chess(this.fen);
    const files = this.color === 'w' ? 'abcdefgh' : 'hgfedcba';
    const ranks = this.color === 'w' ? '87654321' : '12345678';
    const targets = this.picked ? chess.moves({ square: this.picked, verbose: true }) : [];
    const cells = [];
    for (const r of ranks) for (const f of files) {
      const sq = f + r;
      const p = chess.get(sq);
      const target = targets.some((m) => m.to === sq);
      const cls = [chess.squareColor(sq)];
      if (this.last && [this.last.slice(0, 2), this.last.slice(2, 4)].includes(sq)) cls.push('last');
      if (p?.type === 'k' && p.color === chess.turn() && chess.inCheck()) cls.push('check');
      if (sq === this.picked) cls.push('picked');
      if (target) cls.push('target', ...(p ? ['taken'] : []));
      const who = p ? ` ${p.color === 'w' ? '백' : '흑'} ${NAME[p.type]}` : '';
      cells.push(
        h('button', { class: cls.join(' '), 'data-sq': sq, 'aria-label': sq + who, onclick: () => this.#click(sq) }, [
          p ? h('span', { class: `piece ${p.color}${p.type}` }) : '',
          f === files[0] || r === ranks[7] ? h('span', { class: 'coord' }, sq) : '',
        ]),
      );
    }
    if (this.arrows.length) cells.push(arrowLayer(this.arrows, this.color));
    this.el.replaceChildren(...cells);
  }

  async #click(sq) {
    if (!this.movable) return;
    const chess = new Chess(this.fen);
    const options = this.picked ? chess.moves({ square: this.picked, verbose: true }).filter((m) => m.to === sq) : [];
    if (options.length) {
      let move = options[0];
      if (options.length > 1) {
        const pick = await ask('승격할 기물', ['q', 'r', 'b', 'n'].map((t) => [NAME[t], t]));
        if (!pick) return;
        move = options.find((m) => m.promotion === pick);
      }
      this.picked = null;
      this.onMove?.(move.lan);
      return;
    }
    this.picked = chess.get(sq)?.color === chess.turn() && sq !== this.picked ? sq : null;
    this.#draw();
    this.el.querySelector(`[data-sq="${sq}"]`)?.focus();
  }
}
