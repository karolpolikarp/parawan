import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import * as core from './index';
import * as llm from './llm-client.js';
import * as ner from './ner-client.js';
import * as nerPostprocess from './ner-postprocess.js';

const SRC = dirname(fileURLToPath(import.meta.url));

test('publiczne API rdzenia: stały zbiór eksportów', () => {
  expect(Object.keys(core).sort()).toEqual([
    'LEGAL_ENTITY_WORDS',
    'NON_PERSON_CONTEXT',
    'describeFindings',
    'hasPII',
    'isValidCard',
    'isValidDowod',
    'isValidIban',
    'isValidKw',
    'isValidNip',
    'isValidNpwz',
    'isValidPesel',
    'isValidRegon14',
    'isValidRegon9',
    'redactPII',
  ]);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__snapshots__' ? [] : sourceFiles(p);
    // plik deklaracji (node-test.d.ts) nie daje kodu: opisuje tylko moduły Node dla testów
    return p.endsWith('.ts') && !/\.(?:test|d)\.ts$/.test(p) ? [p] : [];
  });
}

const graph = new Map<string, string[]>();
for (const file of sourceFiles(SRC)) {
  const deps = [...readFileSync(file, 'utf8').matchAll(/from '(\.{1,2}\/[^']+)\.js'/g)].map((m) =>
    resolve(dirname(file), `${m[1]}.ts`),
  );
  graph.set(file, deps);
}

// Osobne punkty wejścia paczki (`anonimizator/ner`, `/llm`) korzystają z redactPII przez index.
const ENTRYPOINTS = ['index.ts', 'ner-client.ts', 'llm-client.ts'].map((f) => join(SRC, f));

test('moduły wewnętrzne nie importują punktu wejścia', () => {
  const entry = join(SRC, 'index.ts');
  const offenders = [...graph]
    .filter(([f, deps]) => !ENTRYPOINTS.includes(f) && deps.includes(entry))
    .map(([f]) => relative(SRC, f));
  expect(offenders).toEqual([]);
});

test('graf importów rdzenia bez cykli', () => {
  const state = new Map<string, 'w toku' | 'gotowe'>();
  const cycles: string[] = [];
  const visit = (f: string, path: string[]) => {
    if (state.get(f) === 'gotowe') return;
    if (state.get(f) === 'w toku') {
      cycles.push([...path.slice(path.indexOf(f)), f].map((p) => relative(SRC, p)).join(' → '));
      return;
    }
    state.set(f, 'w toku');
    for (const d of graph.get(f) ?? []) visit(d, [...path, f]);
    state.set(f, 'gotowe');
  };
  for (const f of graph.keys()) visit(f, []);
  expect(cycles).toEqual([]);
});

// ── Podścieżki paczki: szew, w który wpina się osobne repo z warstwą AI ──
// Zmiana nazwy albo usunięcie eksportu psuje tamto repo, a nie to, więc zbiory są zamrożone tak jak
// publiczne API. Typy czytane ze źródła, bo w uruchomionym module ich nie ma.

const SUBPATHS = {
  './ner': {
    file: 'ner-client',
    module: ner,
    values: ['mergeFindings', 'nerHealthCheck', 'nerRedact', 'redactPIIFull', 'resetNerBreakers'],
    types: ['NerConfig'],
  },
  './ner-postprocess': {
    file: 'ner-postprocess',
    module: nerPostprocess,
    values: ['applyNerPersons', 'defaultIsHomograph', 'defaultIsPersonLabel', 'defaultIsStopword'],
    types: ['NerPostprocessOptions', 'NerPostprocessResult', 'NerToken'],
  },
  './llm': {
    file: 'llm-client',
    module: llm,
    values: ['llmRedact', 'redactPIIUltra', 'resetLlmBreakers'],
    types: ['LlmConfig'],
  },
};

test.each(Object.entries(SUBPATHS))('podścieżka %s: stały zbiór eksportów', (_path, subpath) => {
  expect(Object.keys(subpath.module).sort()).toEqual(subpath.values);
  const source = readFileSync(join(SRC, `${subpath.file}.ts`), 'utf8');
  const types = [...source.matchAll(/^export (?:interface|type) (\w+)/gm)].map((m) => m[1]);
  expect(types.sort()).toEqual(subpath.types);
});

test('package.json: każda podścieżka wskazuje plik, który build tworzy ze źródła', () => {
  const pkg = JSON.parse(readFileSync(join(SRC, '../package.json'), 'utf8'));
  const files = { '.': 'index', ...mapValues(SUBPATHS, (s) => s.file) };
  expect(pkg.exports).toEqual(
    mapValues(files, (f) => ({ types: `./dist/${f}.d.ts`, import: `./dist/${f}.js` })),
  );
  // TypeScript bierze pierwszy pasujący warunek, więc „types” musi stać przed „import”.
  for (const target of Object.values(pkg.exports)) {
    expect(Object.keys(target as object)).toEqual(['types', 'import']);
  }
  expect([pkg.main, pkg.types]).toEqual([pkg.exports['.'].import, pkg.exports['.'].types]);

  // Build ma jawną listę wejść: plik spoza niej trafia do dist tylko wtedy, gdy coś go importuje.
  const build = readFileSync(join(SRC, '../tsconfig.build.json'), 'utf8');
  const include = JSON.parse(/"include": (\[[^\]]*\])/.exec(build)?.[1] ?? '[]');
  expect(include.sort()).toEqual(
    Object.values(files)
      .map((f) => `src/${f}.ts`)
      .sort(),
  );
  for (const path of include) expect(graph.has(join(SRC, '..', path)), path).toBe(true);
});

function mapValues<T, U>(object: Record<string, T>, fn: (value: T) => U): Record<string, U> {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, fn(value)]));
}

// ── Kierunek zależności ──

interface Import {
  from: string;
  specifier: string;
  typeOnly: boolean;
}

// Szerzej niż `graph`: także cudzysłów podwójny, brak rozszerzenia, import dla efektu ubocznego
// i import(), czyli zapisy, których `graph` nie widzi.
const imports: Import[] = [...graph.keys()].flatMap((from) => {
  const source = readFileSync(from, 'utf8');
  const statements = source.matchAll(
    /^(?:import|export)\b(\s+type\b)?(?:[^'"`;]*?\bfrom)?\s*(['"])([^'"\n]+)\2/gm,
  );
  const dynamic = source.matchAll(/\bimport\(\s*(['"`])([^'"`\n]+)\1/g);
  return [
    ...[...statements].map((m) => ({ from, specifier: m[3], typeOnly: m[1] !== undefined })),
    ...[...dynamic].map((m) => ({ from, specifier: m[2], typeOnly: false })),
  ];
});
const target = (i: Import): string => resolve(dirname(i.from), i.specifier.replace(/\.js$/, '.ts'));
const short = (file: string): string => relative(SRC, file).replaceAll('\\', '/');

test('rdzeń bez zależności, importy względne z rozszerzeniem .js', () => {
  // Kompilator (moduleResolution: bundler) przyjmuje import bez rozszerzenia, a Node w dist już nie.
  // Import spoza grafu ominąłby też sprawdzenie cykli.
  const offenders = imports
    .filter((i) => !i.specifier.endsWith('.js') || !graph.get(i.from)?.includes(target(i)))
    .map((i) => `${short(i.from)}: ${i.specifier}`);
  expect(offenders).toEqual([]);
  // I odwrotnie: każda krawędź grafu jest na liście, więc sprawdzenie warstw niczego nie pomija.
  expect(imports).toHaveLength([...graph.values()].flat().length);
  expect(imports.filter((i) => !graph.has(target(i))).map((i) => i.specifier)).toEqual([]);
  const pkg = JSON.parse(readFileSync(join(SRC, '../package.json'), 'utf8'));
  expect(Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })).toEqual([]);
});

// Od najniższej. Moduł importuje tylko ze swojej warstwy i z niższych.
const LAYERS = ['wspólne', 'dict', 'guards', 'passes', 'orkiestrator', 'wejście', 'AI', 'testy'];
const FILE_LAYER: Record<string, string> = {
  'redact.ts': 'orkiestrator',
  'index.ts': 'wejście',
  'breaker.ts': 'AI',
  'http.ts': 'AI',
  'llm-client.ts': 'AI',
  'ner-client.ts': 'AI',
  'ner-postprocess.ts': 'AI',
  'pomiar-czasu.ts': 'testy',
};

function layer(file: string): number {
  const path = short(file);
  const name = path.includes('/') ? path.split('/')[0] : (FILE_LAYER[path] ?? 'wspólne');
  const rank = LAYERS.indexOf(name);
  if (rank < 0) throw new Error(`Katalog bez warstwy: ${path}`);
  return rank;
}

test('importy tylko w dół: wspólne ← dict ← guards ← passes ← redact ← index ← klienci AI', () => {
  const upward = imports
    .filter((i) => layer(target(i)) > layer(i.from))
    .map((i) => `${short(i.from)} → ${short(target(i))}${i.typeOnly ? ' (sam typ)' : ''}`);
  // Stan redakcji opisuje typ sondy osób ze strażnika; import typu znika przy kompilacji.
  expect(upward).toEqual(['context.ts → guards/institution-address.ts (sam typ)']);
});

test('z index.ts nie ma drogi do klientów AI ani do narzędzi testów', () => {
  const reachable = new Set([join(SRC, 'index.ts')]);
  for (const file of reachable) for (const dep of graph.get(file) ?? []) reachable.add(dep);
  const outside = [...graph.keys()].filter((f) => !reachable.has(f)).map(short);
  // Dokładny zbiór: moduł, którego nikt nie używa, też tu wyjdzie.
  expect(outside.sort()).toEqual([
    'breaker.ts',
    'http.ts',
    'llm-client.ts',
    'ner-client.ts',
    'ner-postprocess.ts',
    'pomiar-czasu.ts',
  ]);
});
