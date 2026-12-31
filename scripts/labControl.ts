import { metacodes, type MetaDimension } from '../src/shared/metacodes.ts';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { LabCommand, LabControlState, LabDepth, LabLens } from '../src/shared/labControl';

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const safeId = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= 256 && !/[\x00-\x1f\x7f/\\?#]/.test(value);
const relative = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 1024 && value.split('/').every(part =>
    safeId(part) && part !== '.' && part !== '..' && !/[:%]/.test(part));

const lenses = new Set<LabLens>(['context', 'decisions', 'tasks', 'intake', 'conflicts', 'week', 'impact', 'off']);
const depths = new Set<LabDepth>(['context', 'architecture', 'files', 'code']);
const projectId = (value: unknown): value is string =>
  safeId(value) && /^project:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(value);
const recordId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_:.-]{0,127}$/.test(value);

const isDimension = (key: unknown): key is MetaDimension =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(metacodes, key);
const validValue = (dimension: MetaDimension, value: unknown): value is string =>
  metacodes[dimension].some(candidate => candidate === value);

function metacodeState({ lens, dimension, value, counts }: Partial<LabControlState>): Partial<LabControlState> {
  if (dimension === 'off' && value === null) return { dimension, value };
  if (!lens || !lenses.has(lens) || lens === 'off' || !isDimension(dimension)) return {};
  if (value !== null && !validValue(dimension, value)) return {};
  const state: Partial<LabControlState> = { dimension, value };
  if (counts && typeof counts === 'object' && !Array.isArray(counts)) {
    state.counts = Object.fromEntries(Object.entries(counts).filter(([key, count]) =>
      validValue(dimension, key) && Number.isSafeInteger(count) && count >= 0));
  }
  return state;
}

function commandFrom(args: unknown): LabCommand | null {
  if (!Array.isArray(args)) return null;
  const [type, value, path] = args;
  if (type === 'metacode') {
    if (args.length === 2 && (value === 'off' || isDimension(value))) return { type, dimension: value };
    if (args.length === 3 && isDimension(value) && validValue(value, path))
      return { type, dimension: value, value: path };
  }
  if (type === 'lens' && lenses.has(value)) {
    if (args.length === 2 && value !== 'impact') return { type, lens: value };
    if (args.length === 3 && value !== 'off' && projectId(path)) return { type, lens: value, project: path };
  }
  if (type === 'back' && args.length === 1) return { type };
  if (type === 'open' && safeId(value) && (args.length === 2 || (args.length === 3 && relative(path)))) {
    return { type, project: value, path };
  }
  if (args.length === 2) {
    if (type === 'depth' && depths.has(value)) return { type, depth: value };
    if (type === 'evidence' && recordId(value)) return { type, record: value };
    if (type === 'carpet' && value === 'compact') return { type: 'compact' };
    if (type === 'focus' && safeId(value)) return { type, id: value };
    if (type === 'follow' && safeId(value)) return { type, project: value };
    if (type === 'view' && (value === 'iso' || value === 'carpet')) return { type, view: value };
    if ((type === 'marks' || type === 'dynamics' || type === 'agents' || type === 'timeline')
        && (value === 'on' || value === 'off')) return { type, enabled: value === 'on' };
    if (type === 'pillar') {
      if (value === 'off') return { type, pillar: null };
      if (value === '1' || value === '2' || value === '3') return { type, pillar: Number(value) as 1 | 2 | 3 };
    }
    if ((type === 'moment' || type === 'commit') && typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))) {
      return type === 'moment' ? { type, moment: Number(value) } : { type, commit: Number(value) };
    }
    if (type === 'zoom' && (value === 'in' || value === 'out')) return { type, direction: value };
  }
  return null;
}

// Only the active project's immediate neighbours. Never send repository contents.
function peers(ids: unknown) {
  return Array.isArray(ids) ? ids.filter(id => safeId(id) && id.startsWith('project:')).slice(0, 24) : []
}
function validPosition(value: unknown, count: unknown, timeline?: boolean) {
  return value === null || (timeline === true && typeof value === 'number' && Number.isSafeInteger(value)
    && typeof count === 'number' && Number.isSafeInteger(count) && value > 0 && value <= count);
}
function sanitize(input: Partial<LabControlState>): LabControlState | null {
  if (!['carpet', 'iso'].includes(input?.view ?? '') || typeof input.marks !== 'boolean') return null;
  return {
    view: input.view!, marks: input.marks,
    ...metacodeState(input),
    ...(input.lens && lenses.has(input.lens) && { lens: input.lens }),
    ...((input.lensProject === null || projectId(input.lensProject)) && { lensProject: input.lensProject }),
    ...((input.evidence === null || recordId(input.evidence)) && { evidence: input.evidence }),
    ...(input.depth && depths.has(input.depth) && { depth: input.depth }),
    ...(Array.isArray(input.matches) && { matches: [...new Set(input.matches.filter(projectId))].slice(0, 100) }),
    ...(Array.isArray(input.records) && { records: [...new Set(input.records.filter(recordId))].slice(0, 100) }),
    ...(['ready', 'partial', 'loading', 'unavailable'].includes(input.coverage ?? '') && { coverage: input.coverage }),
    ...(typeof input.carpetRevision === 'number' && Number.isSafeInteger(input.carpetRevision)
      && input.carpetRevision >= 0 && { carpetRevision: input.carpetRevision }),
    ...(typeof input.carpetSaved === 'boolean' && { carpetSaved: input.carpetSaved }),
    ...(typeof input.dynamics === 'boolean' && { dynamics: input.dynamics }),
    ...(typeof input.agents === 'boolean' && { agents: input.agents }),
    ...(typeof input.timeline === 'boolean' && { timeline: input.timeline }),
    ...((input.pillar === null || input.pillar === 1 || input.pillar === 2 || input.pillar === 3)
      && { pillar: input.pillar }),
    ...(typeof input.moments === 'number' && Number.isSafeInteger(input.moments) && input.moments >= 0 && { moments: input.moments }),
    ...(validPosition(input.moment, input.moments, input.timeline) && { moment: input.moment }),
    ...(typeof input.commits === 'number' && Number.isSafeInteger(input.commits) && input.commits >= 0 && { commits: input.commits }),
    ...(validPosition(input.commit, input.commits, input.timeline) && { commit: input.commit }),
    ...(typeof input.scale === 'number' && Number.isFinite(input.scale) && input.scale > 0 && { scale: input.scale }),
    focus: safeId(input.focus) ? input.focus : null,
    project: safeId(input.project) ? input.project : null,
    path: relative(input.path) ? input.path : null,
    ...(input.dependencies && { dependencies: peers(input.dependencies) }),
    ...(input.consumers && { consumers: peers(input.consumers) }),
  };
}

// A command receipt alone cannot establish that a view changed. Check
// rendered state against the snapshot at delivery, including for zoom.
function confirmed(command: LabCommand, before: LabControlState, after: LabControlState) {
  switch (command.type) {
    case 'metacode':
      return after.dimension === command.dimension && after.value === (command.value ?? null)
        && (command.dimension === 'off' || (before.lens === after.lens && before.lensProject === after.lensProject));
    case 'lens':
      return after.lens === command.lens && after.lensProject === (command.project ?? null);
    case 'evidence':
      return after.evidence === command.record;
    case 'depth':
      return after.depth === command.depth && (command.depth !== 'code' || (!!before.path && after.path === before.path));
    case 'marks':
    case 'dynamics':
    case 'agents':
    case 'timeline':
      return after[command.type] === command.enabled;
    case 'pillar':
      return after.pillar === command.pillar;
    case 'moment':
      return after.timeline === true && after.moment === command.moment;
    case 'commit':
      return after.timeline === true && after.commit === command.commit;
    case 'zoom':
      return before.scale !== undefined && after.scale !== undefined
        && (command.direction === 'in' ? after.scale > before.scale : after.scale < before.scale);
    case 'view':
      return after.view === command.view;
    case 'compact':
      return before.view === 'carpet' && after.view === 'carpet' && after.carpetSaved === true
        && before.carpetRevision !== undefined && after.carpetRevision === before.carpetRevision + 1;
    case 'focus':
      return after.focus === command.id;
    case 'follow':
      return after.project === command.project && after.focus === command.project;
    case 'open':
      return after.project === command.project && !!after.path && (!command.path || command.path === after.path);
    case 'back':
      return true;
  }
}

interface Tab {
  state: LabControlState;
  seen: number;
  pending?: {
    id: string;
    command: LabCommand;
    delivered?: LabControlState;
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
        if (ack.ok !== true) job.finish(422, 'Command rejected by the tab');
        else if (!confirmed(job.command, job.delivered, state)) job.finish(422, 'State did not confirm the command. Check state before retrying');
        else job.finish(200);
      } else if (job && (!job.delivered || message.resume === true)) {
        // A response may be lost before a sequential client sees it. Resend
        // the *same* ID to clients with deduplication, preserving the baseline.
        job.delivered ??= state;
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
    if (command.type === 'depth' && (!entry.state.project && !entry.state.focus))
      return send(409, { error: 'Select a node first' });
    if (command.type === 'depth' && command.depth === 'code' && !entry.state.path)
      return send(409, { error: 'Open a file first' });
    if (command.type === 'metacode' && command.dimension !== 'off' && (!entry.state.lens || entry.state.lens === 'off'))
      return send(409, { error: 'Activate a lens first' });
    if (command.type === 'compact' && (entry.state.view !== 'carpet' || !entry.state.carpetSaved
        || entry.state.carpetRevision === undefined || entry.state.timeline || entry.state.path))
      return send(409, { error: 'Open a saved carpet overview first' });
    const timer = setTimeout(() => finish(504, 'No acknowledgement. Check state before retrying'), 12000);
    function finish(code: number, error?: string) {
      clearTimeout(timer);
      delete entry.pending;
      if (!res.destroyed) send(code, error ? { error } : { ok: true, tab: id, state: entry.state });
    }
    entry.pending = { id: randomUUID(), command, finish };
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
