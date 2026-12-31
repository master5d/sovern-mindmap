import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const prompt = 'Что изменить в Lab View?';
const timeoutSeconds = 60;
const unavailable = 'Echo unavailable. Start Echo with Agent Bridge enabled and retry.';
const failure = (message, status = 1) => Object.assign(new Error(message), { status });

// Do not fall back to the shell's echo, the working directory or network shares.
export function resolveEcho(env, isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile()) {
  const local = (path) => /^[a-z]:[\\/]/i.test(path);
  if (env.ECHO_EXE) {
    const path = env.ECHO_EXE;
    if (local(path) && win32.basename(path).toLowerCase() === 'echo.exe' && isFile(path)) return path;
    throw failure('ECHO_EXE must point to a local Echo executable (echo.exe).');
  }
  const dirs = [
    env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, 'Echo'),
    env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, 'Programs', 'Echo'),
    env.ProgramFiles && win32.join(env.ProgramFiles, 'Echo'),
    ...(env.PATH || '').split(';'),
  ];
  for (const dir of dirs) {
    if (!dir || !local(dir)) continue;
    const path = win32.join(dir, 'echo.exe');
    if (isFile(path)) return path;
  }
  throw failure('Echo not found. Set ECHO_EXE to the absolute path of echo.exe.');
}

export async function askEcho(exe, run = promisify(execFile)) {
  const args = ['--ask', prompt, '--ask-speak', '--ask-timeout', String(timeoutSeconds)];
  let stdout;
  try {
    ({ stdout } = await run(exe, args, {
      shell: false,
      windowsHide: true,
      timeout: (timeoutSeconds + 5) * 1000,
      maxBuffer: 64 * 1024,
      encoding: 'utf8',
    }));
  } catch (error) {
    if (error.killed || error.code === 2) throw failure('Echo timed out.', 2);
    if (error.code === 3) throw failure('Echo question dismissed.', 3);
    // Child diagnostics can contain local paths and other private information.
    throw failure(unavailable);
  }
  const transcript = stdout.trim();
  if (!transcript) throw failure('Echo returned no text.', 3);
  if (transcript === args.join(' ')) throw failure('Wrong echo.exe on PATH. Set ECHO_EXE to Echo.');
  return { transcript };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw failure('Usage: node scripts/echo.mjs');
    if (process.platform !== 'win32') throw failure('The Echo adapter requires Windows.');
    console.log(JSON.stringify(await askEcho(resolveEcho(process.env))));
  } catch (error) {
    console.error(error.status ? error.message : unavailable);
    process.exitCode = error.status || 1;
  }
}
