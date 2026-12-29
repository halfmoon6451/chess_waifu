// 정적 파일과 캐릭터 대화 API. 키는 서버 환경 변수에만 있고 브라우저로 나가지 않는다.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const MODEL = process.env.CHAT_MODEL ?? 'claude-opus-5-6';
const PUBLIC = /^\/(index\.html|style\.css|(src|vendor|assets)\/[\w./-]+)$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

let client = null;
if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    client = new Anthropic();
  } catch (e) {
    console.error('Claude SDK를 불러오지 못했어. npm install을 먼저 실행해 줘.', e.message);
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  // 조각의 경계에서 한글이 잘릴 수 있어서 다 모은 다음 글자로 바꾼다.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > 600_000) throw new Error('요청이 너무 커');
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function chat(req, res) {
  if (!client) return json(res, 503, { error: 'AI 키가 설정되지 않았어.' });
  // 다른 사이트가 이 로컬 서버로 요청을 보내 키를 쓰지 못하게 한다.
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
    return json(res, 403, { error: '허용되지 않은 요청이야.' });
  }
  let body;
  try {
    body = await readBody(req);
  } catch {
    return json(res, 400, { error: '요청을 읽을 수 없어.' });
  }
  try {
    const reply = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: body.system,
      messages: body.messages,
    });
    const text = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (reply.stop_reason === 'refusal' || !text) return json(res, 502, { error: '이 이야기는 답할 수 없대.' });
    return json(res, 200, { text });
  } catch (e) {
    console.error(e);
    return json(res, 502, { error: `AI 응답 실패 (${e.status ?? '연결 오류'})` });
  }
}

async function handle(req, res) {
  let pathname;
  try {
    ({ pathname } = new URL(req.url, 'http://localhost'));
  } catch {
    return json(res, 400, { error: '주소를 읽을 수 없어.' });
  }
  if (pathname === '/api/chat') {
    if (req.method === 'POST') return chat(req, res);
    return json(res, 200, { ready: Boolean(client) });
  }
  const path = normalize(pathname === '/' ? '/index.html' : pathname);
  if (!PUBLIC.test(path)) return json(res, 404, { error: 'not found' });
  try {
    const data = await readFile(join(ROOT, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

// 요청 하나에서 난 오류로 서버가 꺼지지 않게 한다.
createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: '서버 오류가 났어.' });
    else res.end();
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`http://localhost:${PORT} (AI 대화: ${client ? MODEL : '꺼짐, ANTHROPIC_API_KEY를 설정하면 켜져'})`);
});
