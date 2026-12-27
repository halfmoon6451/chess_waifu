// 캐릭터별 오프닝 북. 수순은 SAN이고, 국면(FEN) 단위로 찾기 때문에 수순이 바뀌어도 이어진다.
import { Chess } from '../vendor/chess.js/chess.js';

export const REPERTOIRE = {
  haru: {
    w: [
      'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4',
      'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+',
      'e4 e5 Nf3 Nc6 Bc4 Be7 d4',
      'e4 e5 Nf3 d6 Bc4',
      'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4',
      'e4 c5 Nf3 Nc6 Bc4 e6 O-O',
      'e4 c5 Nf3 d6 Bc4 Nf6 d3',
      'e4 e6 d4 d5 exd5 exd5 Nf3',
      'e4 c6 d4 d5 exd5 cxd5 Bd3',
      'e4 d5 exd5 Qxd5 Nc3 Qa5 d4',
    ],
    b: [
      'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bf5',
      'e4 d5 exd5 Qxd5 Nf3 Bg4 Be2 Nc6',
      'e4 d5 exd5 Qxd5 d4 Nc6 Nf3 Bg4',
      'e4 d5 e5 Bf5 d4 e6',
      'e4 d5 Nc3 d4',
      'd4 d5 c4 e5 dxe5 d4',
      'd4 d5 Nf3 Nf6 c4 e6',
      'd4 d5 Bf4 Nf6 e3 Bf5',
      'Nf3 d5 d4 Nf6',
      'c4 e5 Nc3 Nf6',
    ],
  },
  yuna: {
    w: [
      'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3 O-O Bd3 c5 c3',
      'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3',
      'd4 d5 Bf4 c5 e3 Nc6 c3 Nf6 Nd2',
      'd4 d5 Bf4 e6 e3 Nf6 Nf3',
      'd4 d5 Bf4 Nc6 e3 Nf6 Nf3',
      'd4 d5 Bf4 Bf5 e3 e6 Nf3',
      'd4 Nf6 Bf4 g6 Nf3 Bg7 e3 O-O Be2 d6 O-O',
      'd4 Nf6 Bf4 e6 e3 c5 c3 d5 Nd2',
      'd4 Nf6 Bf4 d5 e3',
      'd4 Nf6 Bf4 c5 e3',
      'd4 e6 Bf4 d5 e3',
      'd4 f5 Bf4 Nf6 e3 e6 Nf3',
      'd4 e5 dxe5 Nc6 Nf3',
      'd4 d6 Bf4 Nf6 Nf3',
      'd4 g6 Bf4 Bg7 e3',
      'd4 c5 e3 cxd4 exd4',
    ],
    b: [
      'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6',
      'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5',
      'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6',
      'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6',
      'e4 c6 d4 d5 exd5 cxd5 Nf3 Nc6',
      'e4 c6 Nf3 d5 exd5 cxd5 d4 Nc6',
      'e4 c6 Nf3 d5 Nc3 Bg4 h3 Bxf3',
      'e4 c6 Bc4 d5 exd5 cxd5 Bb3 Nf6',
      'e4 c6 Nc3 d5',
      'e4 c6 d3 d5 Nd2 e5',
      'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6',
      'd4 d5 c4 c6 Nc3 Nf6',
      'd4 d5 Bf4 Nf6 e3 c6',
      'd4 d5 Nf3 Nf6 c4 c6',
      'Nf3 d5 g3 Nf6 Bg2 c6',
      'c4 c6 e4 d5',
    ],
  },
  bobby: {
    w: [
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
      'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 c3',
      'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5',
      'e4 e5 Nf3 Nc6 Bb5 d6 d4 Bd7 Nc3',
      'e4 e5 Nf3 Nc6 Bb5 Bc5 c3 Nf6 O-O',
      'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3',
      'e4 e5 Nf3 d6 d4 exd4 Nxd4',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2',
      'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3',
      'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3',
      'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3',
      'e4 e6 d4 d5 Nc3 Nf6 Bg5',
      'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2',
      'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3',
      'e4 d6 d4 Nf6 Nc3 g6 Nf3',
      'e4 g6 d4 Bg7 Nc3',
    ],
    b: [
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7',
      'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bc4 e6 Bb3 b5',
      'e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7 O-O Nf6',
      'e4 c5 Nf3 d6 Bc4 Nf6 d3 e6',
      'e4 c5 Nf3 d6 c3 Nf6',
      'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7',
      'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4',
      'e4 c5 d4 cxd4 c3 Nf6',
      'e4 c5 Bc4 e6 Nf3 d5',
      'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5',
      'd4 Nf6 Nf3 g6 Bf4 Bg7 e3 O-O',
      'd4 Nf6 Bf4 g6 e3 Bg7',
      'Nf3 Nf6 c4 g6 Nc3 Bg7',
      'c4 Nf6 Nc3 g6',
    ],
  },
};

// 반수·전체 수를 뺀 FEN. 수순이 달라도 같은 국면이면 같은 키다.
const key = (chess) => chess.fen().split(' ').slice(0, 4).join(' ');

const books = new Map();
function book(charId, color) {
  const id = `${charId}/${color}`;
  if (!books.has(id)) {
    const map = new Map();
    for (const line of REPERTOIRE[charId][color]) {
      const chess = new Chess();
      for (const san of line.split(' ')) {
        if (chess.turn() === color) {
          const k = key(chess);
          if (!map.has(k)) map.set(k, []);
          map.get(k).push(san);
        }
        chess.move(san);
      }
    }
    books.set(id, map);
  }
  return books.get(id);
}

/** 북에 있는 수(SAN)를 고른다. 많이 겹치는 수일수록 자주 나온다. 없으면 null. */
export function bookMove(charId, chess, rng = Math.random) {
  const options = book(charId, chess.turn()).get(key(chess));
  return options ? options[Math.floor(rng() * options.length)] : null;
}

const NAMES = [
  ['e4 e5 Nf3 Nc6 Bb5', '루이 로페즈'],
  ['e4 e5 Nf3 Nc6 Bc4', '이탈리아 게임'],
  ['e4 e5 Nf3 Nc6 d4', '스카치 게임'],
  ['e4 e5 Nf3 Nf6', '페트로프 디펜스'],
  ['e4 e5 Nf3 d6', '필리도어 디펜스'],
  ['e4 e5 f4', '킹스 갬빗'],
  ['e4 e5 Nc3', '비엔나 게임'],
  ['e4 e5', '오픈 게임'],
  ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', '시실리안 나즈도르프'],
  ['e4 c5', '시실리안 디펜스'],
  ['e4 e6', '프렌치 디펜스'],
  ['e4 c6', '카로칸 디펜스'],
  ['e4 d5', '스칸디나비아 디펜스'],
  ['e4 d6', '피르츠 디펜스'],
  ['e4 g6', '모던 디펜스'],
  ['e4 Nf6', '알레힌 디펜스'],
  ['e4', '킹스 폰 오프닝'],
  ['d4 d5 Bf4', '런던 시스템'],
  ['d4 Nf6 Bf4', '런던 시스템'],
  ['d4 d5 c4 c6', '슬라브 디펜스'],
  ['d4 d5 c4 e5', '알빈 카운터갬빗'],
  ['d4 d5 c4', '퀸즈 갬빗'],
  ['d4 Nf6 c4 g6', '킹스 인디언 계열'],
  ['d4 f5', '더치 디펜스'],
  ['d4', '퀸즈 폰 오프닝'],
  ['c4', '잉글리시 오프닝'],
  ['Nf3', '레티 오프닝'],
];

export function openingName(sans) {
  const game = `${sans.join(' ')} `;
  let best = ['', '기타 오프닝'];
  for (const n of NAMES) if (game.startsWith(`${n[0]} `) && n[0].length > best[0].length) best = n;
  return best[1];
}
