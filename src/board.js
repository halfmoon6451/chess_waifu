// 클릭으로 두는 체스판
import { Chess } from '../vendor/chess.js/chess.js';
import { h, ask } from './dom.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const NAME = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' };

export class Board {
  /** @param {{onMove?: (uci:string)=>void}} o */
  constructor({ onMove } = {}) {
    this.el = h('div', { class: 'board', role: 'group', 'aria-label': '체스판' });
    this.onMove = onMove;
    this.picked = null;
  }

  /** movable: 유저가 지금 둘 수 있는지 */
  show({ fen, color = 'w', last = null, movable = false }) {
    if (fen !== this.fen) this.picked = null;
    Object.assign(this, { fen, color, last, movable });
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
      if (p) cls.push(p.color === 'w' ? 'white' : 'black');
      if (this.last && [this.last.slice(0, 2), this.last.slice(2, 4)].includes(sq)) cls.push('last');
      if (p?.type === 'k' && p.color === chess.turn() && chess.inCheck()) cls.push('check');
      if (sq === this.picked) cls.push('picked');
      if (target) cls.push('target', ...(p ? ['taken'] : []));
      const who = p ? ` ${p.color === 'w' ? '백' : '흑'} ${NAME[p.type]}` : '';
      cells.push(
        h('button', { class: cls.join(' '), 'data-sq': sq, 'aria-label': sq + who, onclick: () => this.#click(sq) }, [
          p ? `${GLYPH[p.type]}\uFE0E` : '',
          f === files[0] || r === ranks[7] ? h('span', { class: 'coord' }, sq) : '',
        ]),
      );
    }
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
