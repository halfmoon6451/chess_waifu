// 유저가 말로 적은 답에서 수를 찾는다. "Nf3", "nf3", "나이트를 f3로", "킹사이드 캐슬링"
import { Chess } from '../vendor/chess.js/chess.js';

export const PIECES = { n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹', p: '폰' };
const WORDS = Object.values(PIECES).join('|');
const TOKEN = '(?:[O0o]-[O0o](?:-[O0o])?|[KQRBNkqrbn]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?)[+#]?(?![A-Za-z0-9])';

// 잡는 표시, 체크, 승격 기호를 빼서 "Nf5"와 "Nxf5+"를 같은 수로 본다.
const plain = (s) => s.replace(/[x=+#]/g, '').replace(/^[0o]-[0o]/, 'O-O').replace(/-[0o]$/, '-O');

/** 승격은 따로 말하지 않으면 퀸으로 본다. */
const queenOnly = (moves) => (moves.length > 1 && moves.every((m) => m.promotion && m.from === moves[0].from && m.to === moves[0].to) ? moves.filter((m) => m.promotion === 'q') : moves);

const result = (moves) => {
  const found = queenOnly(moves);
  return found.length === 1 ? { move: found[0] } : { many: found };
};

/**
 * @returns {{move?:object, many?:object[], illegal?:boolean}}
 *   move: 찾은 수, many: 맞는 수가 여럿, illegal: 분명히 수를 적었지만 둘 수 없음. 못 알아들었으면 빈 객체
 */
export function findMove(fen, text) {
  const legal = new Chess(fen).moves({ verbose: true });
  const board = new Chess(fen);
  // "Nf3 말고 d4"에서 앞의 것은 유저가 고른 수가 아니다.
  const said = text.replace(new RegExp(`(?:(?<![A-Za-z0-9])${TOKEN}|${WORDS})\\s*(?:대신|말고|보다|보단)`, 'g'), ' ');
  const tokens = said.match(new RegExp(`(?<![A-Za-z0-9])${TOKEN}`, 'g')) ?? [];
  const squares = tokens.filter((t) => /^[a-h][1-8]$/.test(t));
  const written = tokens.filter((t) => !squares.includes(t));

  // 1. 기보로 적은 수. 대소문자까지 맞는 수를 먼저 찾는다. (bxc3은 폰, Bxc3은 비숍)
  for (const token of written) {
    const t = plain(token);
    for (const same of [(m) => plain(m.san) === t || m.lan === t, (m) => plain(m.san).toLowerCase() === t.toLowerCase()]) {
      const hit = legal.filter(same);
      if (hit.length) return result(hit);
    }
    // "Nf3"인데 나이트 둘이 갈 수 있거나, "Ngf3"처럼 필요 없는 출발 줄을 적은 경우
    const [, piece, from, to, promotion] = t.match(/^([KQRBNkqrbn]?)([a-h]?[1-8]?)([a-h][1-8])([QRBNqrbn]?)$/) ?? [];
    const loose = to ? legal.filter((m) => m.piece === (piece || 'p').toLowerCase() && m.to === to && m.from.includes(from) && (!promotion || m.promotion === promotion.toLowerCase())) : [];
    if (loose.length) return result(loose);
  }
  if (written.length) return { illegal: true };

  // 2. 캐슬링
  if (said.includes('캐슬링')) {
    const side = /퀸\s*사이드|롱|긴/.test(said) ? 'O-O-O' : /킹\s*사이드|숏|짧은/.test(said) ? 'O-O' : null;
    const hit = legal.filter((m) => (side ? plain(m.san) === side : m.san.startsWith('O-O')));
    return hit.length ? result(hit) : { illegal: true };
  }

  const aimed = /[a-h][1-8]\s*(?:으로|로)/.test(said);
  // 3. 기물 이름과 칸. "f5에 있는 비숍"은 움직일 기물이 아니라 그 자리의 기물을 가리킨다.
  const pointed = [...said.matchAll(new RegExp(`([a-h][1-8])(?:에\\s*있는|의)\\s*(${WORDS})`, 'g'))]
    .filter(([, sq]) => board.get(sq)?.color !== board.turn())
    .map(([, , word]) => word);
  const named = Object.keys(PIECES).filter((p) => said.includes(PIECES[p]));
  const movers = named.filter((p) => !pointed.includes(PIECES[p]));
  if (movers.length && squares.length) {
    for (const p of movers) {
      const own = legal.filter((m) => m.piece === p);
      const from = squares.length > 1 && squares.find((sq) => board.get(sq)?.type === p && board.get(sq).color === board.turn());
      for (const to of squares.filter((sq) => sq !== from).toReversed()) {
        const hit = own.filter((m) => m.to === to && (!from || m.from === from));
        if (hit.length) return result(hit);
      }
    }
    return aimed ? { illegal: true } : {};
  }

  // 4. 칸만 적으면 폰의 수
  if (squares.length && !named.length) {
    for (const to of squares) {
      const hit = legal.filter((m) => m.piece === 'p' && m.to === to && !m.captured);
      if (hit.length) return result(hit);
    }
    if (aimed || said.trim() === squares[0]) return { illegal: true };
  }
  return {};
}
