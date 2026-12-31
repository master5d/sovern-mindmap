import type { Plugin } from 'vite';
import { realpathSync } from 'node:fs';
import { readBoard, readView, RevisionConflict, saveBoard } from '../src/mcp/cliBoard.js';
import { BodyTooLargeError, readBodyCapped } from '../src/mcp/httpBody.js';

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// One explicitly configured board per dev server. Clients never select a path.
export function agentBoardPlugin(path: string): Plugin {
  return {
    name: 'agent-board',
    apply: 'serve',
    configureServer(server) {
      const board = realpathSync(path);
      server.middlewares.use('/api/agent-board', async (req, res) => {
        res.removeHeader('Access-Control-Allow-Origin');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        const send = (code: number, value: unknown) => {
          res.statusCode = code;
          res.end(JSON.stringify(value));
        };
        const { host, origin } = req.headers;
        const protocol = server.config.server.https ? 'https' : 'http';
        if (!loopback.has(req.socket.remoteAddress ?? '')
            || !host || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
            || ((origin !== undefined || req.method === 'POST') && origin !== protocol + '://' + host)) {
          return send(403, { error: 'Local same-origin requests only' });
        }
        if (req.url !== '/') return send(404, { error: 'Unknown board endpoint' });
        try {
          if (req.method === 'GET') return send(200, { ...readBoard(board), view: readView(board) });
          if (req.method !== 'POST') return send(405, { error: 'Expected GET or POST' });
          if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
            return send(415, { error: 'Expected application/json' });
          }
          const body = JSON.parse(await readBodyCapped(req, 8 * 1024 * 1024));
          if (typeof body?.revision !== 'string' || !body.revision
              || !Array.isArray(body.canvas?.nodes) || !Array.isArray(body.canvas?.edges)
              || Object.keys(body).some(key => key !== 'canvas' && key !== 'revision')) {
            return send(400, { error: 'Expected revision and canvas' });
          }
          const { revision } = saveBoard(board, body.revision, body.canvas);
          return send(200, { revision });
        } catch (error) {
          if (error instanceof RevisionConflict) return send(409, { error: error.message, revision: error.revision });
          if (error instanceof BodyTooLargeError) {
            send(413, { error: 'Board too large' });
            req.destroy();
            return;
          }
          if (error instanceof SyntaxError || error instanceof TypeError) return send(400, { error: 'Invalid board JSON' });
          return send(500, { error: 'Board unavailable' });
        }
      });
    },
  };
}
