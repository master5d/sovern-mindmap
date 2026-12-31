import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadVibeRefs, resetVibeRefsCache, VIBE_REFS_TTL_MS } from './vibeRefsCache';

// Центры мудборда нужны каждой ноде, но читаются один раз на всех: общий кэш с TTL и общий полёт запроса.
const LIST = { ok: true, refs: [{ ref: 'c0', kind: 'cluster', label: 'A', size: 3, radius_p90: 0.5 }] };
const respond = (body: unknown, init: { ok?: boolean; status?: number } = {}) =>
  ({ ok: init.ok ?? true, status: init.status ?? 200, json: async () => body }) as Response;

describe('loadVibeRefs', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    resetVibeRefsCache();
    fetchMock = vi.fn(async () => respond(LIST));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('fetches GET /api/artifacts/vibe-refs and returns the list', async () => {
    const r = await loadVibeRefs();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/artifacts/vibe-refs');
    expect(r.refs).toEqual(LIST.refs);
  });

  it('shares one request between concurrent callers', async () => {
    const [a, b, c] = await Promise.all([loadVibeRefs(), loadVibeRefs(), loadVibeRefs()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('serves from the cache inside the TTL and refetches after it', async () => {
    await loadVibeRefs();
    vi.advanceTimersByTime(VIBE_REFS_TTL_MS - 1);
    await loadVibeRefs();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2);
    await loadVibeRefs();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failure: the next call tries again', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(loadVibeRefs()).rejects.toThrow('network down');
    await expect(loadVibeRefs()).resolves.toMatchObject({ refs: LIST.refs });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an HTTP error', respond({ ok: false }, { ok: false, status: 500 })],
    ['a body that is not an object', respond('nope')],
    ['a body without a refs array', respond({ ok: true })],
  ])('rejects on %s', async (_n, res) => {
    fetchMock.mockResolvedValueOnce(res);
    await expect(loadVibeRefs()).rejects.toThrow();
  });

  it('keeps only well-formed entries and the server reason', async () => {
    fetchMock.mockResolvedValueOnce(respond({
      ok: true,
      reason: 'mood index not found',
      refs: [{ ref: 'c0', kind: 'cluster', label: 'A', size: 3, radius_p90: 0.5 }, { ref: 5 }, null, { kind: 'cluster' }],
    }));
    const r = await loadVibeRefs();
    expect(r.refs.map((x) => x.ref)).toEqual(['c0']);
    expect(r.reason).toBe('mood index not found');
  });
});
