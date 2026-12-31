import { request } from 'node:http';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

function post(host, port, body) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: host, port, path: '/api/lab-control', method: 'POST',
      signal: AbortSignal.timeout(15000), agent: false,
      headers: {
        'Content-Length': Buffer.byteLength(body), 'Content-Type': 'application/json', 'X-Lab-Client': 'cli',
      },
    }, res => {
      const chunks = [];
      let size = 0;
      res.on('error', reject);
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 256 * 1024) res.destroy(new Error('Unexpected response size'));
        else chunks.push(chunk);
      });
      res.on('end', () => {
        try {
          if (!res.headers['content-type']?.startsWith('application/json')) throw Error();
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (res.statusCode !== 200 || value?.ok !== true) {
            reject(new Error(value?.error || 'Lab control unavailable'));
          } else resolve(value);
        } catch {
          reject(new Error('Expected a local Lab View development server'));
        }
      });
    });
    req.once('error', reject);
    req.end(body);
  });
}

export async function runLab(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { tab: { type: 'string' }, port: { type: 'string', default: '1420' } },
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  if (!positionals.length) throw new Error('Use state, view, focus, open, back, follow, marks, dynamics, agents, pillar, timeline, moment, commit, zoom, carpet compact, lens context|decisions|tasks|intake|conflicts|week [PROJECT_ID], lens impact PROJECT_ID, lens off, metacode entity|role|status|relation|evidence [VALUE], metacode off, evidence RECORD_ID or depth context|architecture|files|code');
  const body = JSON.stringify({ tab: values.tab, args: positionals });
  try {
    return await post('::1', port, body);
  } catch (error) {
    // Never replay after a timeout or after a request might have been accepted.
    if (!['ECONNREFUSED', 'EAFNOSUPPORT', 'ENETUNREACH', 'EADDRNOTAVAIL'].includes(error.code)) throw error;
    return post('127.0.0.1', port, body);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await runLab(process.argv.slice(2))));
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error.message }));
    process.exitCode = 1;
  }
}
