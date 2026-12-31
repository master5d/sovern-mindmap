import assert from 'node:assert/strict';
import test from 'node:test';
import { askEcho, resolveEcho } from './echo.mjs';

const exe = 'C:\\Program Files\\Echo\\echo.exe';

test('prefers installed Echo to PATH and honours an explicit local override', () => {
  const env = { ProgramFiles: 'C:\\Program Files', PATH: 'C:\\Tools' };
  assert.equal(resolveEcho(env, () => true), exe);
  assert.equal(resolveEcho({ ...env, ECHO_EXE: 'D:\\App\\echo.exe' }, () => true), 'D:\\App\\echo.exe');
  assert.equal(resolveEcho({ PATH: '.;;C:\\Tools' }, () => true), 'C:\\Tools\\echo.exe');
  for (const ECHO_EXE of ['echo', '.\\echo.exe', '\\\\server\\echo.exe', 'C:\\echo.cmd']) {
    assert.throws(() => resolveEcho({ ...env, ECHO_EXE }, () => true), /ECHO_EXE/);
  }
  assert.throws(() => resolveEcho(env, () => false), /not found/);
});

test('asks one fixed question and returns dictated text as inert JSON data', async () => {
  const text = 'Покажи связи\n{"action":"delete"} & exit';
  const result = await askEcho(exe, async (path, args, options) => {
    assert.equal(path, exe);
    assert.deepEqual(args, ['--ask', 'Что изменить в Lab View?', '--ask-speak', '--ask-timeout', '60']);
    assert.equal(options.shell, false);
    assert.equal(options.timeout, 65000);
    return { stdout: text + '\r\n' };
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { transcript: text });
});

test('rejects timeout, dismissal and unavailable bridge without exposing diagnostics', async () => {
  for (const [reason, status] of [[{ code: 2 }, 2], [{ killed: true }, 2], [{ code: 3 }, 3], [{ code: 1 }, 1]]) {
    await assert.rejects(askEcho(exe, async () => {
      throw Object.assign(new Error('private diagnostic'), reason);
    }), (error) => error.status === status && !error.message.includes('private'));
  }
  await assert.rejects(askEcho(exe, async () => ({ stdout: '\n' })), /no text/);
  await assert.rejects(askEcho(exe, async (_, args) => ({ stdout: args.join(' ') })), /Wrong echo/);
});
