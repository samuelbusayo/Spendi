import { createServer } from 'node:http';
import { join } from 'node:path';
import { createHandler, MAX_BODY } from './handler';

/**
 * Run: npm run server  (reads server/.env; see server/.env.example)
 * Android emulator reaches it at http://10.0.2.2:8787, web preview at http://localhost:8787.
 */
try { process.loadEnvFile(join(__dirname, '.env')); } catch { /* environment variables may come from the host instead */ }

const apiKey = process.env.OPENAI_API_KEY?.trim();
if (!apiKey) {
  console.error('OPENAI_API_KEY is missing. Copy server/.env.example to server/.env and add your key.');
  process.exit(1);
}
const storyModel = process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
const handle = createHandler({
  apiKey,
  storyModel,
  chatModel: process.env.OPENAI_CHAT_MODEL?.trim() || 'gpt-6-luna',
  classifyModel: process.env.OPENAI_CLASSIFY_MODEL?.trim() || 'gpt-6-luna',
  reasoningEffort: process.env.OPENAI_REASONING_EFFORT?.trim() || 'low',
  appKey: process.env.SPENDI_APP_KEY?.trim() || null,
  allowedOrigins: String(process.env.ALLOWED_ORIGINS ?? 'http://localhost:8082').split(',').map((item: string) => item.trim()).filter(Boolean),
  rateLimit: { requests: Number(process.env.RATE_LIMIT_REQUESTS) || 30, windowMs: (Number(process.env.RATE_LIMIT_WINDOW_MINUTES) || 10) * 60_000 },
});

const port = Number(process.env.PORT) || 8787;
createServer((req, res) => {
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BODY) { res.writeHead(413).end(); req.destroy(); return; }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
    const ip = (process.env.TRUST_PROXY === '1' ? String(headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : '') || req.socket.remoteAddress || 'unknown';
    void handle({ method: req.method ?? 'GET', path: (req.url ?? '/').split('?')[0]!, headers, body: Buffer.concat(chunks).toString('utf8'), ip })
      .then(result => { res.writeHead(result.status, result.headers).end(result.body); })
      .catch(() => { res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"internal"}'); });
  });
}).listen(port, () => console.log(`Spendi Insights API on :${port} · story ${storyModel}`));
