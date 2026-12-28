# 외부 코드

| 폴더 | 버전 | 라이선스 | 원본 |
| --- | --- | --- | --- |
| `stockfish/` | Stockfish.js 19.0.2 (lite, single-threaded) | GPL-3.0 (`Copying.txt`) | https://github.com/nmrugg/stockfish.js/tree/v19.0.2 |
| `chess.js/` | 1.4.0 | BSD-2-Clause (`LICENSE`) | https://github.com/jhlywa/chess.js |
| `pieces/` | Cburnett 기물 세트 | BSD (`LICENSE`) | https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces |

Stockfish 파일은 npm 패키지의 배포본을 수정 없이 그대로 넣었다. 게임 코드는 Web Worker 안의 엔진과 UCI 텍스트 메시지로만 통신한다.
chess.js는 소스맵 주석 한 줄만 지웠다.
