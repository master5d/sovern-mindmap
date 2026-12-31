import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = resolve('src');
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
assert.equal(config.error, undefined);
const { options, fileNames, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
assert.deepEqual(errors, []);

const contracts = [
  'App.tsx dynamic lab/LabView.tsx',
  'utils/pmEngine.ts indexGraph shared/rollup.ts',
  'mcp/canvasFileStore.ts indexGraph shared/rollup.ts',
];

function area(path) {
  if (path === 'utils/pmEngine.ts') return 'pm';
  const folder = path.split('/')[0];
  if (folder === 'depth') return 'lab';
  return ['types', 'shared', 'lab', 'mcp', 'tunnel'].includes(folder) ? folder : 'editor';
}

// Inspect syntax without executing any product code. TypeScript resolves .js
// specifiers in the ESM server to their actual TypeScript sources.
function imports(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const edges = [];
  function add(spec, kind) {
    if (!spec.startsWith('.')) return;
    const target = spec.endsWith('.css')
      ? resolve(file, '..', spec)
      : ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule?.resolvedFileName;
    assert.ok(target, `Unresolved local import ${spec} in ${file}`);
    const path = (f) => relative(root, f).split(sep).join('/');
    edges.push({ from: path(file), kind, to: path(target) });
  }
  function walk(node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const names = clause?.namedBindings;
      const indexGraph = !clause?.isTypeOnly && names && ts.isNamedImports(names) &&
        names.elements.some((n) => !n.isTypeOnly && (n.propertyName ?? n.name).text === 'indexGraph');
      add(node.moduleSpecifier.text, indexGraph ? 'indexGraph' : 'static');
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node.moduleSpecifier.text, 'export');
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      assert.ok(arg && ts.isStringLiteralLike(arg), `Cannot check computed import in ${file}`);
      add(arg.text, 'dynamic');
    }
    ts.forEachChild(node, walk);
  }
  walk(tree);
  return edges;
}

function verify(edges) {
  const missing = new Set(contracts);
  for (const { from, kind, to } of edges) {
    const link = `${from} ${kind} ${to}`;
    missing.delete(link);
    const a = area(from);
    const b = area(to);
    const allowed = a === b || b === 'types' || (b === 'shared' && a !== 'types') ||
      (a === 'editor' && b === 'pm') || link === contracts[0];
    assert.ok(allowed, `Unexpected dependency: ${link}`);
  }
  assert.deepEqual([...missing], [], 'Required imports missing');
}

const graph = fileNames.filter((f) => !/\.(test\.tsx?|d\.ts)$/.test(f))
  .flatMap((f) => imports(f, readFileSync(f, 'utf8')));

test('production imports respect module boundaries and required contracts', () => verify(graph));

test('a different shared import cannot substitute for the graph implementation', () => {
  for (const contract of contracts) {
    const reduced = graph.filter(({ from, kind, to }) => `${from} ${kind} ${to}` !== contract);
    assert.throws(() => verify(reduced), /Required imports missing/);
  }
});

test('the editor cannot eagerly load Lab View or re-export the MCP server', () => {
  for (const source of ["import './lab/LabView';", "export * from './mcp/canvasFileStore.js';"]) {
    const extra = imports(resolve(root, 'App.tsx'), source);
    assert.throws(() => verify([...graph, ...extra]), /Unexpected dependency/);
  }
});
