import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { labControlHandler } from './labControl.ts';
import { runLab } from './lab.mjs';

async function sandbox(t) {
  const handle = labControlHandler();
  const server = createServer((req, res) => {
    assert.equal(req.url, '/api/lab-control');
    req.url = '/';
    void handle(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const port = String(server.address().port);
  const origin = 'http://127.0.0.1:' + port;
  const state = { view: 'iso', marks: false };
  const cli = (...args) => runLab([...args, '--port', port]);
  const poll = (tab, extra = {}, headers = {}) => fetch(origin + '/api/lab-control', {
    method: 'POST', signal: AbortSignal.timeout(2500),
    headers: { 'Content-Type': 'application/json', 'X-Lab-Client': 'tab', Origin: origin, ...headers },
    body: JSON.stringify({ tab, state, ...extra }),
  });
  const receive = async tab => {
    for (let index = 0; index < 50; index++) {
      const reply = await (await poll(tab)).json();
      if (reply.command) return reply;
      await delay(20);
    }
    throw new Error('No command received');
  };
  return { cli, poll, receive, state };
}

test('only a selected tab receives a command and the caller waits for its acknowledgement', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const a = randomUUID(), b = randomUUID();
  await assert.rejects(cli('state'), /No active/);
  await poll(a);
  await poll(b);
  assert.equal((await cli('state')).tabs.length, 2);
  await assert.rejects(cli('back'), /Multiple tabs/);
  let completed = false;
  const done = cli('open', 'project:test', 'src/index.ts', '--tab', b).then(value => {
    completed = true;
    return value;
  });
  const { id, command } = await receive(b);
  assert.deepEqual(command, { type: 'open', project: 'project:test', path: 'src/index.ts' });
  assert.deepEqual(await (await poll(a, { ack: { id, ok: true } })).json(), {});
  assert.deepEqual(await (await poll(b)).json(), {});
  assert.equal(completed, false);
  await assert.rejects(cli('back', '--tab', b), /busy/);
  await poll(b, { ack: { id, ok: true }, state: { ...state, project: command.project, path: command.path } });
  assert.equal((await done).state.path, command.path);
});

test('the tab rejects an invalid action, and only supported operations are delivered', async t => {
  const { cli, poll, receive } = await sandbox(t);
  const tab = randomUUID();
  await poll(tab);
  for (const args of [['focus', 'x'], ['follow', 'foo'], ['marks', 'on'], ['back'], ['view', 'carpet']]) {
    const rejected = assert.rejects(cli(...args), /rejected by the tab/);
    const { command, id } = await receive(tab);
    assert.equal(command.type, args[0]);
    await poll(tab, { ack: { id, ok: false } });
    await rejected;
  }
  for (const path of ['/root', '../other', 'a/../b', 'C:/drive', 'a\\b', '%2e%2e/path']) {
    await assert.rejects(cli('open', 'project:demo', path), /Invalid/);
  }
  await assert.rejects(cli('unknown'), /Invalid/);
});

test('browser requests require the local origin, cannot impersonate CLI or expose extra fields', async t => {
  const { cli, poll, state } = await sandbox(t);
  const tab = randomUUID();
  for (const headers of [{ Origin: 'https://invalid.example' }, { 'X-Lab-Client': 'cli' }, { Origin: 'null' }]) {
    const res = await poll(tab, {}, headers);
    assert.equal(res.status, 403);
    assert.equal(res.headers.has('access-control-allow-origin'), false);
  }
  const response = await poll(tab, { state: { ...state, path: '/root', project: 'C:/tmp', extra: 'drop' } });
  assert.equal(response.headers.has('access-control-allow-origin'), false);
  assert.deepEqual((await cli('state')).tabs[0].state, { ...state, path: null, project: null, focus: null });
});

test('only project IDs pass through the directional neighbour lists', async t => {
  const { cli, poll, state } = await sandbox(t)
  await poll(randomUUID(), { state: { ...state, project: 'project:one',
    dependencies: ['project:two', 'file:a', '/path'], consumers: ['project:three'] } })
  const [tab] = (await cli('state')).tabs
  assert.deepEqual(tab.state.dependencies, ['project:two'])
  assert.deepEqual(tab.state.consumers, ['project:three'])
})

test('voice navigation returns only the rendered values for the requested tab', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const tab = randomUUID();
  Object.assign(state, { dynamics: false, agents: false, scale: 1, pillar: null, timeline: false });
  await poll(tab);
  const commands = [
    ['dynamics', 'on', { enabled: true }, { dynamics: true }],
    ['agents', 'on', { enabled: true }, { agents: true }],
    ['pillar', '1', { pillar: 1 }, { pillar: 1 }],
    ['pillar', '2', { pillar: 2 }, { pillar: 2 }],
    ['pillar', '3', { pillar: 3 }, { pillar: 3 }],
    ['pillar', 'off', { pillar: null }, { pillar: null }],
    ['zoom', 'in', { direction: 'in' }, { scale: 1.5 }],
    ['zoom', 'out', { direction: 'out' }, { scale: 1.2 }],
    ['timeline', 'on', { enabled: true }, { timeline: true, moments: 120, commits: 42 }],
    ['moment', '120', { moment: 120 }, { moment: 120 }],
    ['commit', '1', { commit: 1 }, { commit: 1 }],
    ['timeline', 'off', { enabled: false }, { timeline: false, moment: null, commit: null }],
    ['agents', 'off', { enabled: false }, { agents: false }],
    ['dynamics', 'off', { enabled: false }, { dynamics: false }],
  ];
  for (const [type, arg, fields, changes] of commands) {
    const result = cli(type, arg, '--tab', tab);
    const { id, command } = await receive(tab);
    assert.deepEqual(command, { type, ...fields });
    Object.assign(state, changes);
    await poll(tab, { ack: { id, ok: true } });
    const ack = await result;
    for (const [key, value] of Object.entries(changes)) assert.equal(ack.state[key], value);
  }
});

test('invalid voice commands and mismatched positive acknowledgements fail closed', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const tab = randomUUID();
  Object.assign(state, { timeline: true, moments: 3, commits: 1, scale: 1, agents: false });
  await poll(tab);
  for (const args of [['moment', '0'], ['moment', '1.5'], ['moment', '1e2'], ['commit', '01'],
    ['commit', '9007199254740992'], ['pillar', '4'], ['pillar', '0'], ['zoom', 'left'],
    ['agents', 'on', 'more'], ['dynamics', 'yes'], ['timeline', 'OFF']]) {
    await assert.rejects(cli(...args), /Invalid Lab View command/);
  }
  for (const [type, arg, fields] of [
    ['agents', 'on', { agents: 'true' }], ['pillar', 'off', { pillar: 'off' }],
    ['moment', '4', { moment: 4 }], ['commit', '2', { commit: 2 }],
    ['zoom', 'in', { scale: 0.5 }], ['zoom', 'out', { scale: 1 }],
  ]) {
    const result = assert.rejects(cli(type, arg), /State did not confirm/);
    const { id } = await receive(tab);
    await poll(tab, { ack: { id, ok: true }, state: { ...state, ...fields } });
    await result;
  }
});

test('a dropped poll can resume without changing command ID or leaving a pending job', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const tab = randomUUID();
  await poll(tab);
  const done = cli('focus', 'project:one');
  const missed = await receive(tab);
  const again = await (await poll(tab, { resume: true })).json();
  assert.deepEqual(again, missed);
  await poll(tab, { resume: true, ack: { id: again.id, ok: true }, state: { ...state, focus: 'project:one' } });
  assert.equal((await done).state.focus, 'project:one');
  assert.deepEqual(await (await poll(tab, { resume: true })).json(), {});
});

test('compaction requires an explicit command and an acknowledged new saved revision', async t => {
  const {cli,poll,receive,state} = await sandbox(t);
  const tab = randomUUID();
  await poll(tab);
  await assert.rejects(cli('carpet','compact','--tab',tab), /saved carpet/);
  Object.assign(state, {view:'carpet', carpetRevision:4, carpetSaved:true});
  await poll(tab);
  for (const args of [['compact'],['carpet','reset'],['carpet','compact','extra']])
    await assert.rejects(cli(...args), /Invalid Lab View command/);
  for (const fields of [{carpetRevision:4},{carpetRevision:5,carpetSaved:false},{carpetRevision:6}]) {
    await poll(tab);
    const rejected = assert.rejects(cli('carpet','compact','--tab',tab), /State did not confirm/);
    const {id} = await receive(tab);
    await poll(tab, {ack:{id,ok:true},state:{...state,...fields}});
    await rejected;
  }
  await poll(tab);
  const done = cli('carpet','compact','--tab',tab);
  const {id,command} = await receive(tab);
  assert.deepEqual(command,{type:'compact'});
  await poll(tab,{ack:{id,ok:true},state:{...state,carpetRevision:5}});
  assert.equal((await done).state.carpetRevision,5);
});

test('lenses, evidence and depth require matching rendered state', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const tab = randomUUID(), project = 'project:demo', record = 'task:123';
  await poll(tab);
  for (const args of [['lens', 'impact'], ['lens', 'off', project], ['lens', 'context', 'demo'],
    ['lens', 'unknown'], ['lens', 'week', project, project], ['evidence', '../unsafe'],
    ['evidence', 'raw note'], ['evidence', 'a'.repeat(129)], ['depth', 'unknown']]) {
    await assert.rejects(cli(...args), /Invalid Lab View command/);
  }
  await assert.rejects(cli('depth', 'files'), /Select a node/);
  state.focus = project;
  await poll(tab);
  await assert.rejects(cli('depth', 'code'), /Open a file/);
  Object.assign(state, { project, path: 'src/demo.ts' });
  for (const [args, expected, changes] of [
    [['lens', 'week'], { type: 'lens', lens: 'week' }, { lens: 'week', lensProject: null }],
    [['lens', 'impact', project], { type: 'lens', lens: 'impact', project }, { lens: 'impact', lensProject: project }],
    [['evidence', record], { type: 'evidence', record }, { evidence: record }],
    [['depth', 'code'], { type: 'depth', depth: 'code' }, { depth: 'code' }],
    [['lens', 'off'], { type: 'lens', lens: 'off' }, { lens: 'off', lensProject: null, evidence: null }],
  ]) {
    const done = cli(...args);
    const { id, command } = await receive(tab);
    assert.deepEqual(command, expected);
    Object.assign(state, changes);
    await poll(tab, { ack: { id, ok: true } });
    const result = await done;
    for (const [key, value] of Object.entries(changes)) assert.equal(result.state[key], value);
  }
  for (const args of [['lens', 'tasks', project], ['evidence', record], ['depth', 'files']]) {
    const rejected = assert.rejects(cli(...args), /State did not confirm/);
    const { id } = await receive(tab);
    await poll(tab, { ack: { id, ok: true }, state: { ...state, lens: 'tasks', lensProject: null } });
    await rejected;
  }
});

test('lens state exports only bounded identifiers and known coverage values', async t => {
  const { cli, poll, state } = await sandbox(t);
  const tab = randomUUID();
  const records = Array.from({ length: 103 }, (_, i) => 'task:' + i);
  const matches = records.map((_, i) => 'project:' + i);
  await poll(tab, { state: { ...state, lens: 'unknown', lensProject: 'project:raw text', depth: 'bad',
    evidence: 'some text', coverage: 'partial', records: [{ body: 'private' }, 'a/b', records[0], ...records],
    matches: ['project:', 'wrong', matches[0], ...matches] } });
  assert.deepEqual((await cli('state')).tabs[0].state, { ...state, path: null, project: null, focus: null,
    records: records.slice(0, 100), matches: matches.slice(0, 100), coverage: 'partial' });
});

test('metacodes are scoped to a lens and accept only values of the requested dimension', async t => {
  const { cli, poll, receive, state } = await sandbox(t);
  const tab = randomUUID();
  await poll(tab);
  await assert.rejects(cli('metacode', 'role'), /Activate a lens/);
  for (const args of [[], ['constructor'], ['__proto__'], ['role', 'project'], ['off', 'task'],
    ['relation', 'cites', 'extra'], ['evidence', 'raw data'], ['status', 'toString']]) {
    await assert.rejects(cli('metacode', ...args), /Invalid Lab View command/);
  }
  Object.assign(state, { lens: 'context', lensProject: 'project:demo' });
  await poll(tab);
  for (const [dimension, value] of [
    ['entity'], ['entity', 'project'], ['role', 'claim'], ['status', 'draft'],
    ['relation', 'depends_on'], ['evidence', 'documented'], ['off'],
  ]) {
    const done = value ? cli('metacode', dimension, value) : cli('metacode', dimension);
    const { id, command } = await receive(tab);
    assert.deepEqual(command, { type: 'metacode', dimension, ...(value && { value }) });
    Object.assign(state, { dimension, value: value ?? null, counts: { [value ?? 'task']: 2 } });
    await poll(tab, { ack: { id, ok: true } });
    const result = (await done).state;
    assert.equal(result.dimension, dimension);
    assert.equal(result.value, value ?? null);
    assert.deepEqual(result.counts, dimension === 'off' ? undefined : state.counts);
  }
  for (const change of [{ value: 'inferred' }, { lens: 'off' }, { lensProject: 'project:other' }]) {
    const failed = assert.rejects(cli('metacode', 'evidence', 'direct'), /State did not confirm/);
    const { id } = await receive(tab);
    await poll(tab, { ack: { id, ok: true }, state: { ...state, dimension: 'evidence', value: 'direct', ...change } });
    await failed;
  }
});

test('metacode state drops foreign keys, unsafe counts and inactive projections', async t => {
  const { cli, poll, state } = await sandbox(t);
  const tab = randomUUID();
  Object.assign(state, { lens: 'context', dimension: 'status', value: null, counts: {
    open: 3, draft: 0, specified: -1, future: 0.1, closed: '3', unknown: Number.MAX_SAFE_INTEGER + 1,
    claim: 1, 'private text': 5, constructor: 2,
  } });
  await poll(tab);
  assert.deepEqual((await cli('state')).tabs[0].state.counts, { open: 3, draft: 0 });
  for (const change of [{ dimension: '__proto__' }, { value: 'raw text' }, { lens: 'off' }]) {
    await poll(tab, { state: { ...state, ...change } });
    const result = (await cli('state')).tabs[0].state;
    for (const key of ['counts', 'value', 'dimension']) assert.equal(key in result, false);
  }
});
