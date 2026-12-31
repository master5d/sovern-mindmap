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
