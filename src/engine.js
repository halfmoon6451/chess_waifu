// Stockfish와 UCI로 통신한다. transport만 바꾸면 브라우저(Worker)와 Node(자식 프로세스)에서 똑같이 동작한다.

export const MATE_CP = 10000;

/** 엔진 평가치(cp, 둘 차례 기준)를 승률(0~100)로 바꾼다. Lichess 공식. */
export function cpToWin(cp) {
  if (cp >= MATE_CP - 500) return 100;
  if (cp <= -MATE_CP + 500) return 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function parseInfo(line) {
  const m = line.match(/ multipv (\d+) score (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?.* pv (.+)$/);
  if (!m || m[4]) return null;
  const n = Number(m[3]);
  const mate = m[2] === 'mate' ? n : null;
  const cp = mate === null ? n : mate > 0 ? MATE_CP - mate : -MATE_CP - mate;
  return { rank: Number(m[1]), cp, mate, pv: m[5].trim().split(' ') };
}

export class Engine {
  /** @param {{post:(s:string)=>void, onLine:(f:(s:string)=>void)=>void, close:()=>void}} transport */
  constructor(transport) {
    this.t = transport;
    this.queue = Promise.resolve();
    this.handler = null;
    transport.onLine((line) => this.handler?.(line));
    this.ready = this.#ask('uci', (l) => l === 'uciok');
    this.queue = this.ready;
  }

  #ask(command, done, onLine = () => {}) {
    return new Promise((resolve) => {
      this.handler = (line) => {
        onLine(line);
        if (done(line)) {
          this.handler = null;
          resolve(line);
        }
      };
      this.t.post(command);
    });
  }

  /**
   * @param {{moves?:string[], fen?:string, depth?:number, multipv?:number, elo?:number|null}} o
   * @returns {Promise<{best:string|null, lines:{cp:number,mate:number|null,pv:string[]}[]}>}
   */
  search({ moves = [], fen, depth = 12, multipv = 1, elo = null }) {
    const run = async () => {
      this.t.post(`setoption name UCI_LimitStrength value ${elo ? 'true' : 'false'}`);
      if (elo) this.t.post(`setoption name UCI_Elo value ${elo}`);
      this.t.post(`setoption name MultiPV value ${multipv}`);
      const root = fen ? `fen ${fen}` : 'startpos';
      this.t.post(`position ${root}${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
      const lines = [];
      const last = await this.#ask(`go depth ${depth}`, (l) => l.startsWith('bestmove'), (l) => {
        const info = parseInfo(l);
        if (info) lines[info.rank - 1] = { cp: info.cp, mate: info.mate, pv: info.pv };
      });
      const best = last.split(' ')[1];
      return { best: best === '(none)' ? null : best, lines: lines.filter(Boolean) };
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }

  newGame() {
    this.queue = this.queue.then(() => {
      this.t.post('ucinewgame');
      return this.#ask('isready', (l) => l === 'readyok');
    });
    return this.queue;
  }

  close() {
    this.t.close();
  }
}

export function workerEngine(url = 'vendor/stockfish/stockfish-19-lite-single.js') {
  const worker = new Worker(url);
  const engine = new Engine({
    post: (s) => worker.postMessage(s),
    onLine: (f) => {
      worker.onmessage = (e) => String(e.data).split('\n').forEach((l) => f(l.trim()));
    },
    close: () => worker.terminate(),
  });
  engine.failed = new Promise((_, reject) => {
    worker.onerror = (e) => reject(new Error(`체스 엔진을 불러오지 못했어: ${e.message || url}`));
  });
  return engine;
}
