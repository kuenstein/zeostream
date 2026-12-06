import type { IncomingMessage, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

function reply(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
function equal(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const key = process.env.ZEOSTREAM_AUTOMATION_API_KEY;
  if (!key || key.length < 32 || !equal(req.headers.authorization || '', 'Bearer ' + key))
    return reply(res, 401, { error: 'unauthorized' });
  const action = new URL(req.url || '/', 'https://localhost').pathname.split('/').pop();
  const enabled = process.env.AUTOMATION_ENABLED === 'true';
  const worker = process.env.VIDEO_PROCESSOR_URL;
  const workerKey = process.env.VIDEO_PROCESSOR_API_KEY;
  if (action === 'status' && req.method === 'GET')
    return reply(res, 200, { enabled, workerConfigured: Boolean(worker && workerKey) });
  if (!enabled || !worker || !workerKey)
    return reply(res, 503, { error: 'automation_unavailable' });
  const methods: Record<string, string> = { 'next-drama': 'POST', export: 'POST', jobs: 'POST', published: 'POST', failed: 'POST' };
  if (!action || !Object.hasOwn(methods, action)) return reply(res, 404, { error: 'not_found' });
  if (req.method !== methods[action]) return reply(res, 405, { error: 'method_not_allowed' });
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    const parsed = (req as IncomingMessage & { body?: unknown }).body;
    let body: unknown;
    if (parsed !== undefined) {
      body = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
    } else {
      for await (const chunk of req) {
        const buffer = Buffer.from(chunk);
        size += buffer.length;
        if (size > 16384) return reply(res, 413, { error: 'payload_too_large' });
        chunks.push(buffer);
      }
      body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return reply(res, 400, { error: 'invalid_body' });
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 16384) return reply(res, 413, { error: 'payload_too_large' });
    const target = new URL(worker);
    if (target.protocol !== 'https:' || target.username || target.password)
      return reply(res, 503, { error: 'invalid_worker_configuration' });
    target.pathname = target.pathname.replace(/\/$/, '') + '/' + action;
    target.search = '';
    const upstream = await fetch(target, {
      method: 'POST', redirect: 'error',
      headers: { Authorization: 'Bearer ' + workerKey, 'Content-Type': 'application/json' },
      body: payload, signal: AbortSignal.timeout(15000)
    });
    if (!upstream.ok) return reply(res, 502, { error: 'worker_request_failed', workerStatus: upstream.status });
    return reply(res, 200, await upstream.json());
  } catch {
    return reply(res, 502, { error: 'automation_request_failed' });
  }
}
