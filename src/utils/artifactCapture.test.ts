import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  CAPTURE_LISTENER_JS,
  CAPTURE_REQUEST,
  CAPTURE_REPLY,
  CAPTURE_RENDER_WAIT_MS,
  CAPTURE_TIMEOUT_MS,
  requestCapture,
} from './artifactCapture';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

describe('capture listener (the script that runs inside the artifact iframe)', () => {
  let handler: (e: any) => void;
  let parentWin: { postMessage: ReturnType<typeof vi.fn> };
  let toPng: ReturnType<typeof vi.fn>;
  let root: { childElementCount: number } | null;
  let docEl: { clientWidth: number; clientHeight: number };

  function boot(opts: { h2i?: boolean } = {}) {
    parentWin = { postMessage: vi.fn() };
    toPng = vi.fn(async () => PNG);
    docEl = { clientWidth: 585, clientHeight: 400 };
    const win: any = {
      parent: parentWin,
      htmlToImage: opts.h2i === false ? undefined : { toPng },
      addEventListener: (type: string, fn: (e: any) => void) => { if (type === 'message') handler = fn; },
    };
    const doc: any = { documentElement: docEl, getElementById: (id: string) => (id === 'root' ? root : null) };
    new Function('window', 'document', CAPTURE_LISTENER_JS)(win, doc);
    return win;
  }
  const ask = (id: unknown = 'k1', extra: Record<string, unknown> = {}, source: unknown = parentWin) =>
    handler({ source, data: { type: CAPTURE_REQUEST, id, ...extra } });
  const flush = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => { vi.useFakeTimers(); root = { childElementCount: 1 }; });
  afterEach(() => { vi.useRealTimers(); });

  it('answers a request from the parent with the PNG and the same id, rendering the visible viewport without web-font embedding', async () => {
    boot();
    ask('k1');
    await flush();
    expect(toPng).toHaveBeenCalledTimes(1);
    expect(toPng).toHaveBeenCalledWith(docEl, { width: 585, height: 400, pixelRatio: 1, skipFonts: true });
    expect(parentWin.postMessage).toHaveBeenCalledWith({ type: CAPTURE_REPLY, id: 'k1', dataUrl: PNG }, '*');
  });

  it.each([
    ['a sender that is not the parent window', () => ask('k1', {}, { postMessage: vi.fn() })],
    ['a foreign message type', () => handler({ source: parentWin, data: { type: 'something-else', id: 'k1' } })],
    ['a non-string id', () => ask(42)],
    ['a message without data', () => handler({ source: parentWin, data: null })],
  ])('ignores %s', async (_n, fire) => {
    boot();
    fire();
    await flush();
    expect(toPng).not.toHaveBeenCalled();
    expect(parentWin.postMessage).not.toHaveBeenCalled();
  });

  it('waits for the artifact to render #root before it captures', async () => {
    root = { childElementCount: 0 };
    boot();
    ask('k2');
    await vi.advanceTimersByTimeAsync(250);
    expect(toPng).not.toHaveBeenCalled();
    root = { childElementCount: 1 };
    await vi.advanceTimersByTimeAsync(300);
    expect(toPng).toHaveBeenCalledTimes(1);
    expect(parentWin.postMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'k2', dataUrl: PNG }), '*');
  });

  it('reports an error, not silence, when the artifact never renders', async () => {
    root = { childElementCount: 0 };
    boot();
    ask('k3');
    await vi.advanceTimersByTimeAsync(CAPTURE_RENDER_WAIT_MS + 500);
    expect(toPng).not.toHaveBeenCalled();
    expect(parentWin.postMessage).toHaveBeenCalledWith({ type: CAPTURE_REPLY, id: 'k3', error: expect.stringContaining('did not render') }, '*');
  });

  it('reports the library error instead of throwing', async () => {
    boot();
    toPng.mockRejectedValueOnce(new Error('canvas tainted'));
    ask('k4');
    await flush();
    expect(parentWin.postMessage).toHaveBeenCalledWith({ type: CAPTURE_REPLY, id: 'k4', error: 'canvas tainted' }, '*');
  });

  it('says so when html-to-image failed to load', async () => {
    boot({ h2i: false });
    ask('k5');
    await flush();
    expect(parentWin.postMessage).toHaveBeenCalledWith({ type: CAPTURE_REPLY, id: 'k5', error: expect.stringContaining('html-to-image') }, '*');
  });

  it('answers overlapping requests each with its own id', async () => {
    boot();
    ask('a');
    ask('b');
    await flush();
    const ids = parentWin.postMessage.mock.calls.map((c) => (c[0] as any).id).sort();
    expect(ids).toEqual(['a', 'b']);
  });

  it('is safe to embed in an inline <script> of srcDoc', () => {
    expect(CAPTURE_LISTENER_JS).not.toMatch(/<\/script/i);
    expect(CAPTURE_LISTENER_JS).not.toContain('${');
  });
});

describe('requestCapture (the parent side)', () => {
  let iframe: HTMLIFrameElement;
  let post: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    post = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
  });
  afterEach(() => { iframe.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  const sentId = () => (post.mock.calls[0][0] as any).id as string;
  const reply = (data: unknown, source: unknown = iframe.contentWindow) =>
    window.dispatchEvent(new MessageEvent('message', { data, source: source as MessageEventSource }));

  it('asks the iframe window and resolves with the PNG from the matching reply', async () => {
    const p = requestCapture(iframe);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toEqual({ type: CAPTURE_REQUEST, id: expect.stringMatching(/^.{8,}$/) });
    expect(post.mock.calls[0][1]).toBe('*'); // у sandbox-iframe origin = null
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: PNG });
    await expect(p).resolves.toBe(PNG);
  });

  it('does not accept a reply from another window or for another request', async () => {
    const other = document.createElement('iframe');
    document.body.appendChild(other);
    const p = requestCapture(iframe);
    let settled = false;
    p.then(() => { settled = true; }, () => { settled = true; });
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: PNG }, other.contentWindow);   // не тот источник
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: PNG }, window);                // родитель сам себе
    reply({ type: CAPTURE_REPLY, id: 'someone-else', dataUrl: PNG });                  // не тот запрос
    reply({ type: 'unrelated', id: sentId(), dataUrl: PNG });                          // не тот тип
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: PNG });
    await expect(p).resolves.toBe(PNG);
    other.remove();
  });

  it('rejects with the iframe error text', async () => {
    const p = requestCapture(iframe);
    reply({ type: CAPTURE_REPLY, id: sentId(), error: 'artifact did not render (empty #root)' });
    await expect(p).rejects.toThrow('artifact did not render');
  });

  it.each([
    ['a JPEG data-URL', 'data:image/jpeg;base64,AAAA'],
    ['a non-string', { huge: true }],
    ['an empty string', ''],
    ['a bare URL', 'https://evil.example/x.png'],
  ])('rejects a reply carrying %s (the iframe code is untrusted)', async (_n, bad) => {
    const p = requestCapture(iframe);
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: bad });
    await expect(p).rejects.toThrow(/PNG/);
  });

  it('times out with a hint about the node being out of view', async () => {
    const p = requestCapture(iframe);
    const assertion = expect(p).rejects.toThrow(/in view/);
    await vi.advanceTimersByTimeAsync(CAPTURE_TIMEOUT_MS + 1);
    await assertion;
  });

  it('honours a custom timeout', async () => {
    const p = requestCapture(iframe, 500);
    const assertion = expect(p).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(501);
    await assertion;
  });

  it('rejects at once when there is no iframe window to ask', async () => {
    await expect(requestCapture(null)).rejects.toThrow(/iframe/);
    const loose = document.createElement('iframe'); // не вставлен в документ: contentWindow = null
    await expect(requestCapture(loose)).rejects.toThrow(/iframe/);
  });

  it('stops listening after it settles (no leaked handlers)', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const rem = vi.spyOn(window, 'removeEventListener');
    const p = requestCapture(iframe);
    reply({ type: CAPTURE_REPLY, id: sentId(), dataUrl: PNG });
    await p;
    const added = add.mock.calls.filter((c) => c[0] === 'message').map((c) => c[1]);
    const removed = rem.mock.calls.filter((c) => c[0] === 'message').map((c) => c[1]);
    expect(added.length).toBe(1);
    expect(removed).toEqual(added);
    // таймер тоже снят: позже ничего не происходит
    await vi.advanceTimersByTimeAsync(CAPTURE_TIMEOUT_MS * 2);
  });

  it('keeps the iframe-side render wait shorter than the parent timeout, so the iframe error wins', () => {
    expect(CAPTURE_RENDER_WAIT_MS).toBeLessThan(CAPTURE_TIMEOUT_MS);
  });
});
