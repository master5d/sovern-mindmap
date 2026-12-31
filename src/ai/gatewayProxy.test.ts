// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { SOVERN_AGENT } from './gatewayProxy';

const VITE_CONFIG = '../../vite.config.ts';
const configure = (await import(/* @vite-ignore */ VITE_CONFIG)).default;
const viteConfig: unknown = await configure({ command: 'serve', mode: 'test' });

it('keeps local lab providers out of builds and previews even when opted in', async () => {
  vi.stubEnv('SOVERN_LOCAL_LAB', '1');
  try {
    for (const env of [
      { command: 'build', mode: 'development' },
      { command: 'build', mode: 'demo' },
      { command: 'serve', mode: 'development', isPreview: true },
    ]) {
      const config = await configure(env);
      expect(config.plugins).toHaveLength((viteConfig as { plugins: unknown[] }).plugins.length);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

type Listener = (proxyReq: { setHeader(name: string, value: string): void }) => void;

function runProxy(key: string | undefined): Record<string, string> {
  const proxyCfg = (viteConfig as { server?: { proxy?: Record<string, unknown> } }).server?.proxy?.['/llm'] as {
    configure: (proxy: { on(event: string, l: Listener): void }) => void;
  };
  expect(proxyCfg).toMatchObject({ target: 'http://localhost:4000', proxyTimeout: 60000 });
  const listeners: Listener[] = [];
  const prev = process.env.LITELLM_KEY;
  if (key === undefined) delete process.env.LITELLM_KEY;
  else process.env.LITELLM_KEY = key;
  try {
    proxyCfg.configure({ on: (event, l) => { if (event === 'proxyReq') listeners.push(l); } });
  } finally {
    if (prev === undefined) delete process.env.LITELLM_KEY;
    else process.env.LITELLM_KEY = prev;
  }
  const set: Record<string, string> = {};
  for (const l of listeners) l({ setHeader: (n, v) => { set[n.toLowerCase()] = v; } });
  return set;
}

describe('прокси /llm dev-сервера → гейтвей', () => {
  it('вызов подписан x-sovern-agent — иначе строка учёта гейтвея ложится unattributed', () => {
    const set = runProxy('k');
    expect(SOVERN_AGENT).toBe('mindmapping-diagram');
    expect(set['x-sovern-agent']).toBe('mindmapping-diagram');
    expect(set.authorization).toBe('Bearer k');
  });

  it('без ключа подпись всё равно ставится, Authorization — нет', () => {
    const set = runProxy(undefined);
    expect(set['x-sovern-agent']).toBe('mindmapping-diagram');
    expect(set.authorization).toBeUndefined();
  });
});
