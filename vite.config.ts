import { labControlPlugin } from './scripts/labControl';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { statSync, readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readArtifacts, readArtifactsWithDecisions, appendDecision } from './src/mcp/artifactInbox';
import { BodyTooLargeError, readBodyCapped } from './src/mcp/httpBody';
import { handleVibeRequest, VIBE_BODY_LIMIT_BYTES } from './src/mcp/vibeCheck';
import { handleVibeRefsRequest } from './src/mcp/vibeRefs';
import { resolveContained } from './src/mcp/pathContainment';
import { resolveBoardPaths, DEFAULT_BOARD_PATH } from './src/mcp/boardSources';
import { readBoardIndex } from './src/mcp/boardIndex';
import { configureGatewayProxy } from './src/ai/gatewayProxy';

function sendBodyError(
  req: { destroy(): void },
  res: { statusCode: number; setHeader(k: string, v: string): void; end(s: string): void },
  e: unknown,
): void {
  res.statusCode = e instanceof BodyTooLargeError ? 413 : 400;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) }));
  req.destroy();
}

const { paths: BOARD_PATHS, note: BOARD_NOTE } = resolveBoardPaths();
if (BOARD_NOTE) console.warn(`[SOVRN] ${BOARD_NOTE}`);

const EXPORT_ROOT = resolve('.sovern', 'exports');
const TOKENS_CSS_PATH = resolve('src', 'theme', 'tokens.css');
const serveBoard = (): Plugin => ({
  name: 'sovern-serve-board',
  configureServer(server) {
    server.middlewares.use('/api/boards', (_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      // A first run has no file mirror until an MCP client creates one.
      const paths = BOARD_PATHS.filter(path => path !== DEFAULT_BOARD_PATH || existsSync(path));
      const boards = readBoardIndex(paths).map(({ id, name, error, mtime, size }) => ({
        id, name, mtime, size, writable: false,
        ...(error ? { error: 'Board unavailable' } : {}),
      }));
      res.end(JSON.stringify(boards));
    });

    server.middlewares.use('/board.canvas', (_req, res) => {
      const first = BOARD_PATHS[0];
      if (!first) {
        res.statusCode = 404;
        res.end('живых бордов нет: список пуст');
        return;
      }
      if (!existsSync(first)) {
        res.statusCode = 404;
        res.end('Board unavailable');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(first, 'utf8'));
    });

    server.middlewares.use('/board/', (req, res) => {
      const id = String(req.url ?? '').replace(/^\//, '').replace(/\.canvas$/, '').split('?')[0];
      if (!id) {
        res.statusCode = 404;
        res.end('id борда не указан: ожидался /board/<id>.canvas');
        return;
      }
      const found = readBoardIndex(BOARD_PATHS).find((b) => b.id === id);
      if (!found) {
        res.statusCode = 404;
        res.end(`борд с id ${id} не значится среди живых`);
        return;
      }
      if (!existsSync(found.path)) {
        res.statusCode = 404;
        res.end('Board unavailable');
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(found.path, 'utf8'));
    });
  },
});
const HTML_TO_IMAGE_PATH = fileURLToPath(new URL('./node_modules/html-to-image/dist/html-to-image.js', import.meta.url));
const DECISIONS = ['approved', 'rejected', 'deleted'];

function kebab(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const FILENAME_RE = /^[a-z0-9-_]{1,64}$/;
const DOTDOT_RE = /(^|[\\/])\.\.($|[\\/])/;

const serveArtifacts = (): Plugin => ({
  name: 'sovern-serve-artifacts',
  configureServer(server) {
    server.middlewares.use('/api/artifacts', (req, res, next) => {
      const url = (req.url ?? '').split('?')[0];

      if (url === '' || url === '/') {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end('GET only');
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        try {
          res.end(JSON.stringify({ artifacts: readArtifactsWithDecisions() }));
        } catch (e: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url === '/decision') {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        readBodyCapped(req).then((body) => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const { artifactId, decision, name, variant_group, reason } = JSON.parse(body);
            if (typeof artifactId !== 'string' || !artifactId || !DECISIONS.includes(decision)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'invalid artifactId or decision' }));
              return;
            }
            if (reason !== undefined && reason !== null && typeof reason !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'invalid reason' }));
              return;
            }
            if (!readArtifacts().some((a) => a.id === artifactId)) {
              res.statusCode = 404;
              res.end(JSON.stringify({ ok: false, error: `unknown artifactId: ${artifactId}` }));
              return;
            }
            const normalizedReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : undefined;
            appendDecision({
              artifactId,
              decision,
              name,
              variant_group,
              ...(normalizedReason ? { reason: normalizedReason } : {}),
            });
            res.end(JSON.stringify({ ok: true }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: String(e) }));
          }
        }, (e) => sendBodyError(req, res, e));
        return;
      }

      if (url === '/vibe-refs') {
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end('GET only');
          return;
        }
        const r = handleVibeRefsRequest();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.statusCode = r.status;
        res.end(JSON.stringify(r.body));
        return;
      }

      if (url === '/vibe') {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        readBodyCapped(req, VIBE_BODY_LIMIT_BYTES).then(async (body) => {
          const r = await handleVibeRequest(body);
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = r.status;
          res.end(JSON.stringify(r.body));
        }, (e) => sendBodyError(req, res, e));
        return;
      }

      if (url === '/export') {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }
        readBodyCapped(req).then((body) => {
          res.setHeader('Content-Type', 'application/json');
          try {
            const { artifactId, projectDir, name } = JSON.parse(body);
            if (
              typeof artifactId !== 'string' ||
              !artifactId ||
              typeof projectDir !== 'string' ||
              !projectDir ||
              typeof name !== 'string' ||
              !name
            ) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'missing artifactId, projectDir, or name' }));
              return;
            }

            if (DOTDOT_RE.test(projectDir)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'projectDir must not contain ".." segments' }));
              return;
            }

            const projectContained = resolveContained(projectDir, EXPORT_ROOT);
            if (!projectContained.ok) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'Choose a folder under .sovern/exports/' }));
              return;
            }
            const resolvedProjectDir = projectContained.path;

            const safeName = kebab(name);
            if (!FILENAME_RE.test(safeName)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'invalid name' }));
              return;
            }

            const artifact = readArtifacts().find((a) => a.id === artifactId);
            if (!artifact) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'unknown artifactId' }));
              return;
            }

            const draftsDir = resolve(resolvedProjectDir, 'design', 'drafts');
            mkdirSync(draftsDir, { recursive: true });

            const draftsContained = resolveContained(draftsDir, EXPORT_ROOT);
            if (!draftsContained.ok) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'Drafts must stay under .sovern/exports/' }));
              return;
            }
            const fileContained = resolveContained(
              resolve(draftsContained.path, `${safeName}.tsx`),
              draftsContained.path,
            );
            if (!fileContained.ok) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'resolved path escapes design/drafts' }));
              return;
            }
            const finalPath = fileContained.path;

            writeFileSync(finalPath, artifact.code, 'utf8');
            appendDecision({
              artifactId,
              decision: 'approved',
              name,
              variant_group: artifact.variant_group,
              exportedTo: finalPath,
            });

            res.end(JSON.stringify({ ok: true, path: finalPath }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: String(e) }));
          }
        }, (e) => sendBodyError(req, res, e));
        return;
      }

      next();
    });

    server.middlewares.use('/desops/tokens.css', (_req, res) => {
      if (!existsSync(TOKENS_CSS_PATH)) {
        res.statusCode = 404;
        res.end('tokens.css not found at ' + TOKENS_CSS_PATH);
        return;
      }
      res.setHeader('Content-Type', 'text/css');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(TOKENS_CSS_PATH, 'utf8'));
    });

    server.middlewares.use('/vendor/html-to-image.js', (_req, res) => {
      if (!existsSync(HTML_TO_IMAGE_PATH)) {
        res.statusCode = 404;
        res.end('html-to-image is not installed (run npm install)');
        return;
      }
      res.setHeader('Content-Type', 'text/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.end(readFileSync(HTML_TO_IMAGE_PATH));
    });
  },
});

// Only the loopback development server can load an explicitly enabled provider.
// Neither preview nor a production build reads the local module.
async function localLab(command: string, mode: string): Promise<Plugin[]> {
  if (command !== 'serve' || mode !== 'development') return [];
  const root = process.cwd();
  if (loadEnv(mode, root, 'SOVERN_LOCAL_LAB').SOVERN_LOCAL_LAB !== '1') return [];
  const url = pathToFileURL(resolve(root, 'lab-provider.local.mjs'));
  // A Vite config restart reuses the Node process and its module cache.
  url.searchParams.set('mtime', String(statSync(url).mtimeMs));
  const provider = (await import(url.href)).default;
  if (typeof provider !== 'function') throw new Error('Missing local Lab View provider');
  return [labControlPlugin(), provider(root)];
}

import { agentBoardPlugin } from './scripts/agentBoard';
const agentPath = process.env.SOVRN_AGENT_BOARD;

export default defineConfig(async ({ command, mode, isPreview }): Promise<import('vite').UserConfig> => ({
  cacheDir: agentPath ? 'node_modules/.vite-agent' : 'node_modules/.vite',
  define: { 'import.meta.env.AGENT_BOARD': !!agentPath && !isPreview && command === 'serve' && mode !== 'demo' },
  plugins: [...(isPreview ? [] : await localLab(command, mode)), react(), tailwindcss(),
    ...(agentPath && !isPreview && command === 'serve' && mode !== 'demo'
      ? [agentBoardPlugin(agentPath)] : [serveBoard(), serveArtifacts()])],
  server: {
    port: 1420,
    strictPort: true,
    host: 'localhost',
    fs: {
      deny: ['**/*.canvas', '**/*.canvas.*', '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.sovern/**', resolve('logs').replaceAll('\\', '/') + '/**', '**/*.local.mjs'],
    },
    watch: { ignored: ['**/src-tauri/target/**', '**/logs/**'] },
    proxy: {
      '/llm': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        timeout: 60000,
        proxyTimeout: 60000,
        rewrite: (p) => p.replace(/^\/llm/, ''),
        configure: (proxy) => configureGatewayProxy(proxy, process.env.LITELLM_KEY),
      },
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: 'es2020',
    minify: !process.env.TAURI_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_DEBUG,
  },
}));
