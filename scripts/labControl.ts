import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { LabCommand, LabControlState } from '../src/shared/labControl';

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const safeId = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= 256 && !/[\x00-\x1f\x7f/\\?#]/.test(value);
const relative = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 1024 && value.split('/').every(part =>
    safeId(part) && part !== '.' && part !== '..' && !/[:%]/.test(part));

function commandFrom(args: unknown): LabCommand | null {
  if (!Array.isArray(args)) return null;
  const [type, value, path] = args;
  if (type === 'back' && args.length === 1) return { type };
  if (type === 'open' && safeId(value) && (args.length === 2 || (args.length === 3 && relative(path)))) {
    return { type, project: value, path };
  }
  if (args.length === 2) {
    if (type === 'focus' && safeId(value)) return { type, id: value };
    if (type === 'follow' && safeId(value)) return { type, project: value };
    if (type === 'view' && (value === 'iso' || value === 'carpet')) return { type, view: value };
    if (type === 'marks' && (value === 'on' || value === 'off')) return { type, enabled: value === 'on' };
  }
  return null;
}

// Only the active project's immediate neighbours. Never send repository contents.
function peers(ids: unknown) {
  return Array.isArray(ids) ? ids.filter(id => safeId(id) && id.startsWith('project:')).slice(0, 24) : []
}
function sanitize(input: Partial<LabControlState>): LabControlState | null {
  if (!['carpet', 'iso'].includes(input?.view ?? '') || typeof input.marks !== 'boolean') return null;
  return {
    view: input.view!, marks: input.marks,
    focus: safeId(input.focus) ? input.focus : null,
    project: safeId(input.project) ? input.project : null,
    path: relative(input.path) ? input.path : null,
    ...(input.dependencies && { dependencies: peers(input.dependencies) }),
    ...(input.consumers && { consumers: peers(input.consumers) }),
  };
}

interface Tab {
  state: LabControlState;
  seen: number;
  pending?: {
    id: string;
    command: LabCommand;
    delivered: boolean;
    finish: (status: number, error?: string) => void;
  };
}

async function readMessage(req: IncomingMessage) {
  const length = Number(req.headers['content-length']);
  if (!Number.isInteger(length) || length <= 0 || length > 65536) throw Error();
  req.setTimeout(3000, () => req.destroy());
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  req.setTimeout(0);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function labControlHandler() {
  const tabs = new Map<string, Tab>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.removeHeader('Access-Control-Allow-Origin');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status: number, data: unknown) => {
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    const { origin, host } = req.headers;
    const browser = req.headers['x-lab-client'] === 'tab';
    const localHost = ['127.0.0.1', 'localhost', '[::1]'].some(name => host === name + ':' + req.socket.localPort);
    const protocol = 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http';
    if (!loopback.has(req.socket.remoteAddress ?? '') || !localHost
        || (browser ? origin !== protocol + '://' + host
          : req.headers['x-lab-client'] !== 'cli' || origin !== undefined || req.headers.referer !== undefined)) {
      return send(403, { error: 'Local clients only' });
    }
    if (req.url !== '/' || req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
      return send(400, { error: 'Expected JSON POST' });
    }
    let message;
    try {
      message = await readMessage(req);
    } catch {
      return send(400, { error: 'Invalid or oversized JSON' });
    }
    const now = Date.now();
    for (const [id, entry] of tabs) {
      if (!entry.pending && now - entry.seen > 4500) tabs.delete(id);
    }
    const { tab, ack, args } = message ?? {};
    if (tab !== undefined && (typeof tab !== 'string' || !uuid.test(tab))) return send(400, { error: 'Invalid tab' });
    if (browser) {
      const state = sanitize(message?.state);
      if (!tab || !state) return send(400, { error: 'Invalid state' });
      if (!tabs.has(tab) && tabs.size >= 32) return send(429, { error: 'Too many tabs' });
      const entry: Tab = tabs.get(tab) ?? { state, seen: now };
      tabs.set(tab, entry);
      entry.state = state;
      entry.seen = now;
      const job = entry.pending;
      if (job?.delivered && ack?.id === job.id) {
        if (ack.ok === true) job.finish(200);
        else job.finish(422, 'Command rejected by the tab');
      } else if (job && !job.delivered) {
        job.delivered = true;
        return send(200, { id: job.id, command: job.command });
      }
      return send(200, {});
    }

    const available = [...tabs].filter(([id]) => !tab || id === tab);
    if (!available.length) return send(404, { error: 'No active Lab View tab' });
    if (Array.isArray(args) && args.length === 1 && args[0] === 'state') {
      return send(200, { ok: true, tabs: available.map(([tab, entry]) => ({ tab, state: entry.state })) });
    }
    const command = commandFrom(args);
    if (!command) return send(400, { error: 'Invalid Lab View command' });
    if (available.length > 1) return send(409, { error: 'Multiple tabs. Run state and choose --tab UUID' });
    const [id, entry] = available[0];
    if (entry.pending) return send(409, { error: 'Tab is busy' });
    const timer = setTimeout(() => finish(504, 'No acknowledgement. Check state before retrying'), 12000);
    function finish(code: number, error?: string) {
      clearTimeout(timer);
      delete entry.pending;
      if (!res.destroyed) send(code, error ? { error } : { ok: true, tab: id, state: entry.state });
    }
    entry.pending = { id: randomUUID(), command, delivered: false, finish };
    res.once('close', () => {
      if (entry.pending?.finish === finish && !entry.pending.delivered) finish(499, 'Client disconnected');
    });
  };
}

export function labControlPlugin(): Plugin {
  return {
    name: 'lab-control',
    apply: 'serve',
    config: () => ({ define: { 'import.meta.env.LOCAL_LAB_CONTROL': 'true' } }),
    configureServer(server) {
      server.middlewares.use('/api/lab-control', labControlHandler());
    },
  };
}
