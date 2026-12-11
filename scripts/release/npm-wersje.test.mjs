// Testy planu publikacji npm (npm-wersje.mjs). Rejestr udaje lokalny serwer HTTP, a `npm`
// podmieniona funkcja, więc test niczego nie wysyła i nie pyta registry.npmjs.org. Tryb
// --publikuj jest sprawdzany wyłącznie w procesie testu, z podstawionym `run`: skrypt nigdy nie
// jest tu uruchamiany jako osobny proces z --publikuj. Jeden test („prawdziwy npm…”) uruchamia
// prawdziwe `npm publish`, ale tylko na lokalny serwer: rejestr podany w zmiennej i w
// publishConfig, pusty .npmrc, bez żadnego tokenu, więc nawet pomyłka adresu nic nie wyśle.
// Biegnie w npm.yml (job próby), bez zależności i przed `npm ci`:
//   node --test scripts/release/npm-wersje.test.mjs
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  atLeast,
  distTag,
  MIN_NODE,
  MIN_NPM,
  main,
  missingFiles,
  npmArgs,
  npmEnv,
  oidcLogLines,
  oidcVerdict,
  PACKAGE_DIRS,
  planPublish,
  publishRefusal,
  REGISTRY,
  ROOT,
  readPackages,
  runNpm,
  runPlan,
  toolProblems,
  versionInRegistry,
} from './npm-wersje.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'npm-wersje.mjs');
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** Opis wersji, jaki rejestr zwraca pod /<nazwa>/<wersja>. */
const versionDoc = (name, version) => JSON.stringify({ name, version, dist: { fileCount: 1 } });
/** Tak rejestr npm odpowiada na wersję, której nie ma (sprawdzone 2026-12-10). */
const NOT_FOUND = [404, '"version not found"'];

/** Odpowiedzi serwera: ścieżka → kolejne [status, treść, nagłówki]; ostatnia się powtarza. */
let routes = {};
let hits = [];
let base = '';
const server = createServer((req, res) => {
  const answers = routes[req.url] ?? [NOT_FOUND];
  const seen = hits.filter((u) => u === req.url).length;
  hits.push(req.url);
  const [status, body, headers = {}] = answers[Math.min(seen, answers.length - 1)];
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(body);
});
const tmpDirs = [];
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const serve = (r = {}) => {
  routes = r;
  hits = [];
};
const present = (name, version) => ({
  [`/${name}/${version}`]: [[200, versionDoc(name, version)]],
});
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'npm-wersje-'));
  tmpDirs.push(d);
  return d;
};

/** Katalog z dwiema paczkami jak w repozytorium; `built: false` pomija dist rdzenia. */
function fixture({ core = '0.33.0', parawan = core, built = true, corePkg = {} } = {}) {
  const root = tmp();
  const write = (rel, text) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  write(
    'packages/core/package.json',
    JSON.stringify({
      name: 'anonimizator',
      version: core,
      main: './dist/index.js',
      types: './dist/index.d.ts',
      exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      bin: { anonimizator: 'bin/anonimizator.js' },
      ...corePkg,
    }),
  );
  write('packages/core/bin/anonimizator.js', '');
  if (built) {
    write('packages/core/dist/index.js', '');
    write('packages/core/dist/index.d.ts', '');
  }
  write(
    'packages/parawan/package.json',
    JSON.stringify({
      name: 'parawan',
      version: parawan,
      main: './index.js',
      dependencies: { anonimizator: core },
    }),
  );
  write('packages/parawan/index.js', '');
  return root;
}

/** Push tagu w GitHub Actions: jedyne środowisko, w którym --publikuj rusza. */
const TAG_ENV = {
  GITHUB_ACTIONS: 'true',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/tags/v0.52.0',
};

/**
 * `main` w procesie testu: rejestr to lokalny serwer, a `npm` to tablica `calls`
 * (`exitCodes[i]` to kod wyjścia i-tego wywołania, domyślnie 0). `logsDirs[i]` to katalog
 * dziennika npm, który dostało i-te wywołanie (pusty napis: bez dziennika).
 */
async function runMain(argv, { root = fixture(), env = {}, exitCodes = [], ...deps } = {}) {
  const out = [];
  const calls = [];
  const logsDirs = [];
  const code = await main(argv, {
    env,
    root,
    fetchImpl: (url, init) => fetch(String(url).replace(REGISTRY, base), init),
    run: async (args, { logsDir } = {}) => {
      calls.push(args);
      logsDirs.push(logsDir);
      return exitCodes[calls.length - 1] ?? 0;
    },
    makeLogsRoot: tmp,
    npmVersion: () => '11.16.0',
    nodeVersion: '24.18.0',
    log: (s) => out.push(s),
    delayMs: 0,
    ...deps,
  });
  return { code, out: out.join('\n'), calls, logsDirs };
}

/** Skrypt jako osobny proces, bez zmiennych GitHub Actions (test sam biegnie w Actions). */
const runCli = (...args) =>
  new Promise((resolve) => {
    const env = { ...process.env, GITHUB_ACTIONS: 'false' };
    for (const k of ['GITHUB_OUTPUT', 'GITHUB_STEP_SUMMARY', 'GITHUB_EVENT_NAME', 'GITHUB_REF']) {
      delete env[k];
    }
    execFile(process.execPath, [SCRIPT, ...args], { env }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code : 0, out: stdout + stderr }),
    );
  });

// ---------------------------------------------------------------------------------------------
// Manifesty w repozytorium
// ---------------------------------------------------------------------------------------------

test('paczki z repozytorium: najpierw rdzeń, potem parawan, nazwa i wersja z package.json', () => {
  assert.deepEqual(PACKAGE_DIRS, ['packages/core', 'packages/parawan']);
  const core = json(path.join(ROOT, 'packages/core/package.json'));
  const parawan = json(path.join(ROOT, 'packages/parawan/package.json'));
  assert.deepEqual(readPackages(), [
    { nazwa: 'anonimizator', wersja: core.version, katalog: 'packages/core' },
    { nazwa: 'parawan', wersja: parawan.version, katalog: 'packages/parawan' },
  ]);
});

test('repository.url obu paczek to repozytorium projektu (wymóg zaufanego wydawcy)', () => {
  // npm porównuje to pole z repozytorium, z którego przychodzi token OIDC, co do znaku
  for (const dir of PACKAGE_DIRS) {
    assert.equal(
      json(path.join(ROOT, dir, 'package.json')).repository?.url,
      'git+https://github.com/karolpolikarp/parawan.git',
      dir,
    );
  }
});

test('manifest nie do publikacji: zła nazwa, zła wersja, paczka prywatna', () => {
  assert.throws(() => readPackages(fixture({ corePkg: { name: 'Zła Nazwa' } })), /nazwa/);
  assert.throws(() => readPackages(fixture({ core: '1.2' })), /wersja „1\.2”/);
  assert.throws(() => readPackages(fixture({ core: '1.2.3+build' })), /wersja/);
  assert.throws(() => readPackages(fixture({ corePkg: { private: true } })), /prywatna/);
  assert.deepEqual(
    readPackages(fixture({ core: '0.34.0-rc.1' })).map((p) => p.wersja),
    ['0.34.0-rc.1', '0.34.0-rc.1'],
  );
});

// ---------------------------------------------------------------------------------------------
// Pytanie do rejestru
// ---------------------------------------------------------------------------------------------

test('rejestr: 200 z opisem wersji = jest, 404 = nie ma', async () => {
  serve(present('anonimizator', '0.29.13'));
  const opts = { registry: base, delayMs: 0 };
  assert.equal(await versionInRegistry('anonimizator', '0.29.13', opts), true);
  assert.equal(await versionInRegistry('anonimizator', '0.33.0', opts), false);
  assert.deepEqual(hits, ['/anonimizator/0.29.13', '/anonimizator/0.33.0']);
});

test('rejestr: 5xx i 429 to błąd po trzech próbach, nigdy „nie ma”', async () => {
  for (const status of [500, 502, 503, 429]) {
    serve({ '/anonimizator/0.33.0': [[status, 'chwilowa awaria']] });
    await assert.rejects(
      versionInRegistry('anonimizator', '0.33.0', { registry: base, delayMs: 0 }),
      new RegExp(`HTTP ${status}; nie wiadomo, czy anonimizator@0\\.33\\.0 jest w rejestrze`),
    );
    assert.equal(hits.length, 3, `HTTP ${status}: trzy próby`);
  }
});

test('rejestr: chwilowe 503 mija, kolejna próba daje odpowiedź', async () => {
  serve({
    '/parawan/0.33.0': [
      [503, ''],
      [503, ''],
      [200, versionDoc('parawan', '0.33.0')],
    ],
  });
  assert.equal(await versionInRegistry('parawan', '0.33.0', { registry: base, delayMs: 0 }), true);
  serve({ '/parawan/0.33.0': [[503, ''], NOT_FOUND] });
  assert.equal(await versionInRegistry('parawan', '0.33.0', { registry: base, delayMs: 0 }), false);
});

test('rejestr: błąd sieci to błąd po trzech próbach, nigdy „nie ma”', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  };
  await assert.rejects(
    versionInRegistry('anonimizator', '0.33.0', { fetchImpl, delayMs: 0 }),
    /błąd sieci \(ECONNREFUSED/,
  );
  assert.equal(calls, 3);
  // prawdziwe połączenie z portem, na którym nikt nie słucha
  const closed = createServer();
  await new Promise((r) => closed.listen(0, '127.0.0.1', r));
  const dead = `http://127.0.0.1:${closed.address().port}`;
  await new Promise((r) => closed.close(r));
  await assert.rejects(
    versionInRegistry('anonimizator', '0.33.0', { registry: dead, delayMs: 0 }),
    /błąd sieci/,
  );
});

test('rejestr: 401, 403 i przekierowanie to błąd od razu, bez ponawiania', async () => {
  const answers = [
    [401, '{}'],
    [403, '{}'],
    [302, '', { location: `${base}/anonimizator/0.29.13` }],
  ];
  for (const answer of answers) {
    serve({
      '/anonimizator/0.33.0': [answer],
      ...present('anonimizator', '0.29.13'),
    });
    await assert.rejects(
      versionInRegistry('anonimizator', '0.33.0', { registry: base, delayMs: 0 }),
      new RegExp(`HTTP ${answer[0]}`),
    );
    assert.deepEqual(hits, ['/anonimizator/0.33.0'], `HTTP ${answer[0]}: jedna próba`);
  }
});

test('rejestr: 200 z inną treścią (strona HTML, inna wersja, inna paczka) to błąd', async () => {
  const bodies = [
    '<!doctype html><title>Logowanie do sieci</title>',
    versionDoc('anonimizator', '0.29.13'),
    versionDoc('parawan', '0.33.0'),
    'null',
  ];
  for (const body of bodies) {
    serve({ '/anonimizator/0.33.0': [[200, body]] });
    await assert.rejects(
      versionInRegistry('anonimizator', '0.33.0', { registry: base, delayMs: 0 }),
      /HTTP 200, ale odpowiedź nie jest opisem anonimizator@0\.33\.0/,
    );
  }
});

test('rejestr: nazwa z zakresem i adres z ukośnikiem na końcu', async () => {
  serve({ '/@urzad%2Fparawan/1.0.0': [[200, versionDoc('@urzad/parawan', '1.0.0')]] });
  assert.equal(
    await versionInRegistry('@urzad/parawan', '1.0.0', { registry: `${base}/`, delayMs: 0 }),
    true,
  );
});

// ---------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------

const PACKAGES = [
  { nazwa: 'anonimizator', wersja: '0.33.0', katalog: 'packages/core' },
  { nazwa: 'parawan', wersja: '0.33.0', katalog: 'packages/parawan' },
];

test('plan: obu wersji nie ma w rejestrze, osobne pytanie o każdą paczkę', async () => {
  serve({ ...present('anonimizator', '0.29.13'), ...present('parawan', '0.29.13') });
  assert.deepEqual(await planPublish(PACKAGES, { registry: base, delayMs: 0 }), [
    { nazwa: 'anonimizator', wersja: '0.33.0', akcja: 'publikuj' },
    { nazwa: 'parawan', wersja: '0.33.0', akcja: 'publikuj' },
  ]);
  assert.deepEqual(hits, ['/anonimizator/0.33.0', '/parawan/0.33.0']);
});

test('plan: tag aplikacji bez nowej wersji rdzenia, obie akcje „pomiń”', async () => {
  serve({ ...present('anonimizator', '0.33.0'), ...present('parawan', '0.33.0') });
  assert.deepEqual(await planPublish(PACKAGES, { registry: base, delayMs: 0 }), [
    { nazwa: 'anonimizator', wersja: '0.33.0', akcja: 'pomiń' },
    { nazwa: 'parawan', wersja: '0.33.0', akcja: 'pomiń' },
  ]);
});

test('plan: po przerwanej publikacji brakuje tylko paczki parawan', async () => {
  serve(present('anonimizator', '0.33.0'));
  assert.deepEqual(await planPublish(PACKAGES, { registry: base, delayMs: 0 }), [
    { nazwa: 'anonimizator', wersja: '0.33.0', akcja: 'pomiń' },
    { nazwa: 'parawan', wersja: '0.33.0', akcja: 'publikuj' },
  ]);
});

test('plan: zaślepka 0.0.0-stage w rejestrze niczego nie zmienia', async () => {
  serve({ ...present('anonimizator', '0.0.0-stage'), ...present('parawan', '0.0.0-stage') });
  const plan = await planPublish(PACKAGES, { registry: base, delayMs: 0 });
  assert.deepEqual(
    plan.map((p) => p.akcja),
    ['publikuj', 'publikuj'],
  );
});

test('plan: błąd rejestru przy drugiej paczce wywraca cały plan', async () => {
  serve({ ...present('anonimizator', '0.33.0'), '/parawan/0.33.0': [[503, '']] });
  await assert.rejects(planPublish(PACKAGES, { registry: base, delayMs: 0 }), /HTTP 503/);
});

// ---------------------------------------------------------------------------------------------
// Argumenty npm i wykonanie planu
// ---------------------------------------------------------------------------------------------

test('npm publish: zwykła wersja bez --tag, wersja z myślnikiem z --tag next', () => {
  assert.deepEqual(npmArgs({ nazwa: 'anonimizator', wersja: '0.34.0' }), [
    'publish',
    '-w',
    'anonimizator',
    '--ignore-scripts',
  ]);
  assert.deepEqual(npmArgs({ nazwa: 'parawan', wersja: '0.34.0-rc.1' }), [
    'publish',
    '-w',
    'parawan',
    '--ignore-scripts',
    '--tag',
    'next',
  ]);
  assert.deepEqual(npmArgs({ nazwa: 'parawan', wersja: '0.34.0-rc.1' }, { trial: true }), [
    'publish',
    '-w',
    'parawan',
    '--ignore-scripts',
    '--tag',
    'next',
    '--dry-run',
  ]);
  assert.equal(distTag('0.34.0'), '');
  assert.equal(distTag('1.0.0-beta'), 'next');
  // pochodzenie paczki npm dołącza przy zaufanym wydawcy sam
  for (const wersja of ['0.34.0', '0.34.0-rc.1']) {
    assert.ok(!npmArgs({ nazwa: 'anonimizator', wersja }).includes('--provenance'));
  }
});

const plan = (core, parawan) => [
  { nazwa: 'anonimizator', wersja: '0.34.0', akcja: core },
  { nazwa: 'parawan', wersja: '0.34.0', akcja: parawan },
];
/** Podstawiony `npm`: zapisuje wywołania i zwraca kolejne kody wyjścia. */
const fakeNpm = (...codes) => {
  const calls = [];
  const run = async (args) => {
    calls.push(args.join(' '));
    return codes[calls.length - 1] ?? 0;
  };
  return { calls, run };
};

test('wykonanie: rdzeń przed paczką parawan', async () => {
  const npm = fakeNpm();
  const done = await runPlan(plan('publikuj', 'publikuj'), { run: npm.run });
  assert.deepEqual(npm.calls, [
    'publish -w anonimizator --ignore-scripts',
    'publish -w parawan --ignore-scripts',
  ]);
  assert.deepEqual(done, ['anonimizator@0.34.0', 'parawan@0.34.0']);
});

test('wykonanie: rdzeń się nie opublikował, parawan nie startuje', async () => {
  const npm = fakeNpm(1);
  await assert.rejects(runPlan(plan('publikuj', 'publikuj'), { run: npm.run }), (e) => {
    assert.match(e.message, /kodem 1; kolejne paczki nie startują/);
    assert.deepEqual(e.done, []);
    return true;
  });
  assert.deepEqual(npm.calls, ['publish -w anonimizator --ignore-scripts']);
});

test('wykonanie: błąd paczki parawan zostawia w wyniku opublikowany rdzeń', async () => {
  const npm = fakeNpm(0, 1);
  await assert.rejects(runPlan(plan('publikuj', 'publikuj'), { run: npm.run }), (e) => {
    assert.deepEqual(e.done, ['anonimizator@0.34.0']);
    return true;
  });
});

test('wykonanie: ponowne uruchomienie wysyła tylko brakującą paczkę', async () => {
  const npm = fakeNpm();
  const done = await runPlan(plan('pomiń', 'publikuj'), { run: npm.run });
  assert.deepEqual(npm.calls, ['publish -w parawan --ignore-scripts']);
  assert.deepEqual(done, ['parawan@0.34.0']);
});

test('wykonanie: obie akcje „pomiń”, npm nie startuje', async () => {
  const npm = fakeNpm();
  assert.deepEqual(await runPlan(plan('pomiń', 'pomiń'), { run: npm.run }), []);
  assert.deepEqual(npm.calls, []);
});

test('wykonanie: próba dodaje --dry-run do każdego wywołania', async () => {
  const npm = fakeNpm();
  await runPlan(plan('publikuj', 'publikuj'), { trial: true, run: npm.run });
  assert.deepEqual(npm.calls, [
    'publish -w anonimizator --ignore-scripts --dry-run',
    'publish -w parawan --ignore-scripts --dry-run',
  ]);
});

// ---------------------------------------------------------------------------------------------
// Wymagania narzędzi i zamek publikacji
// ---------------------------------------------------------------------------------------------

test('narzędzia: npm co najmniej 11.5.1, Node co najmniej 22.14.0', () => {
  assert.equal(MIN_NPM, '11.5.1');
  assert.equal(MIN_NODE, '22.14.0');
  for (const v of ['11.5.1', '11.5.2', '11.6.0', '11.16.0', '12.0.0', 'v11.5.1', '11.5.1\n']) {
    assert.equal(atLeast(v, MIN_NPM), true, v);
  }
  for (const v of ['11.5.0', '11.4.9', '10.9.9', '9.99.99', '11.3.0']) {
    assert.equal(atLeast(v, MIN_NPM), false, v);
  }
  assert.throws(() => atLeast('nie wersja', MIN_NPM), /nie da się odczytać wersji/);
  assert.deepEqual(toolProblems({ npm: '11.16.0', node: '24.18.0' }), []);
  assert.match(
    toolProblems({ npm: '11.3.0', node: '24.0.0' }).join(),
    /npm 11\.3\.0 jest za stary/,
  );
  assert.match(toolProblems({ npm: '11.16.0', node: '20.19.0' }).join(), /Node 20\.19\.0/);
});

test('--narzedzia: za stary npm kończy kodem 1, wystarczający kodem 0', async () => {
  serve();
  const ok = await runMain(['--narzedzia']);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /npm 11\.16\.0, Node 24\.18\.0/);
  const old = await runMain(['--narzedzia'], { npmVersion: () => '11.3.0' });
  assert.equal(old.code, 1, old.out);
  assert.match(old.out, /::error::npm 11\.3\.0 jest za stary/);
  assert.deepEqual(hits.length, 0, '--narzedzia nie pyta rejestru');
});

test('zamek publikacji: tylko GitHub Actions i push tagu v*', () => {
  assert.equal(publishRefusal(TAG_ENV), '');
  const refused = [
    {},
    { ...TAG_ENV, GITHUB_ACTIONS: undefined },
    { ...TAG_ENV, GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { ...TAG_ENV, GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    { ...TAG_ENV, GITHUB_REF: 'refs/heads/main' },
    { ...TAG_ENV, GITHUB_REF: 'refs/tags/proba' },
  ];
  for (const env of refused) assert.notEqual(publishRefusal(env), '', JSON.stringify(env));
});

test('pliki z manifestu: niezbudowany rdzeń ma braki, zbudowany nie', () => {
  assert.deepEqual(missingFiles(fixture(), 'packages/core'), []);
  assert.deepEqual(missingFiles(fixture({ built: false }), 'packages/core').sort(), [
    './dist/index.d.ts',
    './dist/index.js',
  ]);
});

// ---------------------------------------------------------------------------------------------
// main: tryby skryptu
// ---------------------------------------------------------------------------------------------

test('--proba: plan, potem npm publish --dry-run w kolejności, kod 0', async () => {
  serve();
  const { code, out, calls } = await runMain(['--proba']);
  assert.equal(code, 0, out);
  assert.match(out, /anonimizator 0\.33\.0 publikuj\n {2}parawan 0\.33\.0 publikuj/);
  assert.deepEqual(calls, [
    ['publish', '-w', 'anonimizator', '--ignore-scripts', '--dry-run'],
    ['publish', '-w', 'parawan', '--ignore-scripts', '--dry-run'],
  ]);
  assert.match(out, /nic nie wysłano/);
});

test('sam plan: npm nie startuje, a w GitHub Actions powstaje wynik kroku i podsumowanie', async () => {
  serve(present('anonimizator', '0.33.0'));
  const dir = tmp();
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_OUTPUT: path.join(dir, 'output'),
    GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
  };
  const { code, out, calls } = await runMain([], { env });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, []);
  assert.equal(readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'publikuj=true\n');
  assert.match(
    readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'),
    /\| parawan \| 0\.33\.0 \| publikuj \|/,
  );
  assert.match(
    out,
    /::notice title=npm \(plan\)::anonimizator 0\.33\.0 pomiń, parawan 0\.33\.0 publikuj/,
  );
});

test('--json: sam plan o polach nazwa, wersja, akcja', async () => {
  serve(present('parawan', '0.33.0'));
  const { code, out } = await runMain(['--json']);
  assert.equal(code, 0, out);
  assert.deepEqual(JSON.parse(out), [
    { nazwa: 'anonimizator', wersja: '0.33.0', akcja: 'publikuj' },
    { nazwa: 'parawan', wersja: '0.33.0', akcja: 'pomiń' },
  ]);
});

test('--publikuj przy tagu: rdzeń, potem parawan, bez --dry-run', async () => {
  serve();
  const dir = tmp();
  const env = { ...TAG_ENV, GITHUB_STEP_SUMMARY: path.join(dir, 'summary') };
  const { code, out, calls } = await runMain(['--publikuj'], { env });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, [
    ['publish', '-w', 'anonimizator', '--ignore-scripts'],
    ['publish', '-w', 'parawan', '--ignore-scripts'],
  ]);
  assert.match(
    readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'),
    /Opublikowane: anonimizator@0\.33\.0, parawan@0\.33\.0\./,
  );
});

test('--publikuj poza tagiem albo poza GitHub Actions: kod 2, bez rejestru i bez npm', async () => {
  const envs = [
    {},
    { ...TAG_ENV, GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { ...TAG_ENV, GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    { ...TAG_ENV, GITHUB_REF: 'refs/heads/main' },
  ];
  for (const env of envs) {
    serve();
    const { code, out, calls } = await runMain(['--publikuj'], { env });
    assert.equal(code, 2, out);
    assert.match(out, /::error::publikacja/);
    assert.deepEqual(calls, []);
    assert.deepEqual(hits, []);
  }
});

test('--publikuj: tag aplikacji bez nowej wersji rdzenia, kod 0 i bez npm publish', async () => {
  serve({ ...present('anonimizator', '0.33.0'), ...present('parawan', '0.33.0') });
  const dir = tmp();
  const env = { ...TAG_ENV, GITHUB_OUTPUT: path.join(dir, 'output') };
  const { code, out, calls } = await runMain(['--publikuj'], {
    env,
    npmVersion: () => assert.fail('bez publikacji wersja npm nie jest potrzebna'),
  });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, []);
  assert.match(out, /anonimizator 0\.33\.0 pomiń\n {2}parawan 0\.33\.0 pomiń/);
  assert.equal(readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'publikuj=false\n');
});

test('--publikuj: rdzeń się nie opublikował, kod 1 i parawan nie startuje', async () => {
  serve();
  const dir = tmp();
  const env = { ...TAG_ENV, GITHUB_STEP_SUMMARY: path.join(dir, 'summary') };
  const { code, out, calls } = await runMain(['--publikuj'], { env, exitCodes: [1] });
  assert.equal(code, 1, out);
  assert.deepEqual(calls, [['publish', '-w', 'anonimizator', '--ignore-scripts']]);
  assert.match(out, /::error::npm publish -w anonimizator .* kodem 1; kolejne paczki nie startują/);
  assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'), /Opublikowane: nic\./);
});

test('--publikuj: ponowne uruchomienie po błędzie wysyła samą paczkę parawan', async () => {
  serve(present('anonimizator', '0.33.0'));
  const { code, out, calls } = await runMain(['--publikuj'], { env: TAG_ENV });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, [['publish', '-w', 'parawan', '--ignore-scripts']]);
});

test('--publikuj: wersja z myślnikiem wychodzi z --tag next', async () => {
  serve();
  const root = fixture({ core: '0.34.0-rc.1' });
  const { code, out, calls } = await runMain(['--publikuj'], { root, env: TAG_ENV });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, [
    ['publish', '-w', 'anonimizator', '--ignore-scripts', '--tag', 'next'],
    ['publish', '-w', 'parawan', '--ignore-scripts', '--tag', 'next'],
  ]);
});

test('--publikuj: za stary npm albo niezbudowany rdzeń zatrzymują przed npm publish', async () => {
  serve();
  const old = await runMain(['--publikuj'], { env: TAG_ENV, npmVersion: () => '11.3.0' });
  assert.equal(old.code, 1, old.out);
  assert.match(old.out, /::error::npm 11\.3\.0 jest za stary/);
  assert.deepEqual(old.calls, []);
  for (const mode of ['--publikuj', '--proba']) {
    const unbuilt = await runMain([mode], { root: fixture({ built: false }), env: TAG_ENV });
    assert.equal(unbuilt.code, 1, unbuilt.out);
    assert.match(
      unbuilt.out,
      /::error::packages\/core: brak plików z manifestu \(.*dist\/index\.js/,
    );
    assert.deepEqual(unbuilt.calls, []);
  }
});

test('błąd rejestru (5xx, sieć): kod 1 i żadnego npm publish, w każdym trybie', async () => {
  for (const mode of [[], ['--json'], ['--proba'], ['--publikuj']]) {
    serve({ '/anonimizator/0.33.0': [[503, '']] });
    const http = await runMain(mode, { env: TAG_ENV });
    assert.equal(http.code, 1, `${mode}: ${http.out}`);
    assert.match(http.out, /::error::.*HTTP 503; nie wiadomo, czy anonimizator@0\.33\.0/);
    assert.deepEqual(http.calls, []);
    assert.doesNotMatch(http.out, /anonimizator 0\.33\.0 (publikuj|pomiń)/);

    const net = await runMain(mode, {
      env: TAG_ENV,
      fetchImpl: async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
      },
    });
    assert.equal(net.code, 1, `${mode}: ${net.out}`);
    assert.match(net.out, /::error::.*błąd sieci \(ENOTFOUND/);
    assert.deepEqual(net.calls, []);
  }
});

test('złe wywołanie: kod 2 z instrukcją użycia', async () => {
  const wrong = [
    ['--nieznane'],
    ['--proba', '--publikuj'],
    ['--json', '--proba'],
    ['--rejestr'],
    ['--rejestr', 'registry.npmjs.org'],
    ['--publikuj', '--rejestr', 'http://127.0.0.1:1'],
    ['--proba', '--rejestr', 'http://127.0.0.1:1'],
  ];
  for (const argv of wrong) {
    const { code, out, calls } = await runMain(argv, { env: TAG_ENV });
    assert.equal(code, 2, `${argv.join(' ')}: ${out}`);
    assert.match(out, /użycie: npm-wersje\.mjs/);
    assert.deepEqual(calls, []);
  }
});

// ---------------------------------------------------------------------------------------------
// Skrypt jako proces (sam plan, lokalny rejestr)
// ---------------------------------------------------------------------------------------------

test('proces: plan z manifestów repozytorium, kod 0', async () => {
  const [core, parawan] = readPackages();
  serve(present(core.nazwa, core.wersja));
  const { code, out } = await runCli('--rejestr', base);
  assert.equal(code, 0, out);
  assert.ok(out.includes(`  ${core.nazwa} ${core.wersja} pomiń\n`), out);
  assert.ok(out.includes(`  ${parawan.nazwa} ${parawan.wersja} publikuj\n`), out);
  const asJson = await runCli('--json', '--rejestr', base);
  assert.equal(asJson.code, 0, asJson.out);
  assert.deepEqual(JSON.parse(asJson.out), [
    { nazwa: core.nazwa, wersja: core.wersja, akcja: 'pomiń' },
    { nazwa: parawan.nazwa, wersja: parawan.wersja, akcja: 'publikuj' },
  ]);
});

test('proces: 503 z rejestru kończy kodem 1, a nie planem', async () => {
  const [core] = readPackages();
  serve({ [`/${core.nazwa}/${core.wersja}`]: [[503, '']] });
  const { code, out } = await runCli('--rejestr', base);
  assert.equal(code, 1, out);
  assert.match(out, /::error::.*HTTP 503/);
  assert.doesNotMatch(out, /publikuj|pomiń/);
  assert.equal(hits.length, 3, 'trzy próby');
});

test('proces: złe wywołanie kończy kodem 2', async () => {
  const { code, out } = await runCli('--nieznane');
  assert.equal(code, 2, out);
  assert.match(out, /użycie/);
});

// ---------------------------------------------------------------------------------------------
// npm.yml: to, czego nie widać w przebiegu próby
// ---------------------------------------------------------------------------------------------

test('npm.yml: token OIDC tylko w jobie publikacji, publikacja tylko z tagu, bez sekretów', () => {
  const yml = readFileSync(path.join(ROOT, '.github/workflows/npm.yml'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
  const count = (text, needle) => text.split(needle).length - 1;
  const [head, jobs] = yml.split(/^jobs:$/m);
  const [trial, publish] = jobs.split(/^ {2}publikacja:$/m);
  assert.match(trial, /^ {2}proba:$/m);

  // zdarzenia: tag v*, pull request z filtrem ścieżek, ręczne uruchomienie
  assert.match(head, /^ {2}push:\n {4}tags: \['v\*'\]$/m);
  assert.match(head, /^ {2}pull_request:\n {4}paths:\n/m);
  assert.match(head, /^ {2}workflow_dispatch:$/m);
  assert.match(head, /^permissions:\n {2}contents: read$/m);

  // id-token: write raz w całym pliku i tylko w jobie publikacji
  assert.equal(count(yml, 'id-token'), 1);
  assert.match(publish, /^ {4}permissions:\n {6}contents: read\n {6}id-token: write$/m);

  // publikacja tylko przy pushu tagu v*; próba przy każdym innym zdarzeniu
  assert.match(
    publish,
    /github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/v'\)/,
  );
  assert.match(trial, /^ {4}if: github\.event_name != 'push'$/m);
  assert.equal(count(yml, '--publikuj'), 1);
  assert.equal(count(publish, '--publikuj'), 1);
  assert.equal(count(trial, 'npm-wersje.mjs --proba'), 1);
  assert.equal(count(trial, 'node --test scripts/release/npm-wersje.test.mjs'), 1);

  // bez sekretów, bez tokenu npm, bez --provenance, bez pamięci podręcznej npm
  for (const banned of ['secrets.', 'NODE_AUTH_TOKEN', 'NPM_TOKEN', '--provenance', 'cache: npm']) {
    assert.equal(count(yml, banned), 0, banned);
  }

  for (const [name, job] of [
    ['proba', trial],
    ['publikacja', publish],
  ]) {
    assert.equal(count(job, 'node-version: 24'), 1, name);
    assert.equal(count(job, 'package-manager-cache: false'), 1, name);
    // wersja npm sprawdzana w pierwszym kroku z poleceniem, przed instalacją
    const first = job.indexOf('run:');
    assert.ok(
      job.slice(first).startsWith('run: node scripts/release/npm-wersje.mjs --narzedzia'),
      name,
    );
    // bramka: instalacja, build i testy rdzenia przed npm publish (także na próbę)
    const gate = job.indexOf(
      'npm ci --ignore-scripts\n          npm run build -w anonimizator\n          npm run test -w anonimizator\n',
    );
    assert.ok(gate > 0, `${name}: bramka`);
    assert.ok(gate < job.search(/npm-wersje\.mjs --(proba|publikuj)/), `${name}: bramka przed npm`);
  }
  // polecenie `npm publish` jest tylko w skrypcie, gdzie pilnuje go zamek publikacji
  assert.doesNotMatch(yml, /^\s*(?:run: )?npm (?:stage )?publish/m);
});

// ---------------------------------------------------------------------------------------------
// O publikacji decyduje rejestr, nie rodzaj tagu
// ---------------------------------------------------------------------------------------------

/** Rejestr z dnia scalenia: 0.29.13 i zaślepka 0.0.0-stage obu paczek. */
const registryBehind = (core = 'anonimizator', brand = 'parawan') => ({
  ...present(core, '0.29.13'),
  ...present(brand, '0.29.13'),
  ...present(core, '0.0.0-stage'),
  ...present(brand, '0.0.0-stage'),
});

test('--publikuj: tag samej aplikacji publikuje, gdy rejestr jest w tyle; decyduje rejestr, nie tag', async () => {
  const caughtUp = { ...present('anonimizator', '0.33.0'), ...present('parawan', '0.33.0') };
  // v0.51.1: tag samej aplikacji (rdzeń bez zmian), v0.52.0: tag z nową wersją rdzenia
  for (const ref of ['refs/tags/v0.51.1', 'refs/tags/v0.52.0']) {
    const env = { ...TAG_ENV, GITHUB_REF: ref };
    serve(registryBehind());
    const sent = await runMain(['--publikuj'], { env });
    assert.equal(sent.code, 0, sent.out);
    assert.deepEqual(
      sent.calls,
      [
        ['publish', '-w', 'anonimizator', '--ignore-scripts'],
        ['publish', '-w', 'parawan', '--ignore-scripts'],
      ],
      ref,
    );
    // ten sam tag po dogonieniu rejestru niczego nie wysyła
    serve(caughtUp);
    const skipped = await runMain(['--publikuj'], { env });
    assert.equal(skipped.code, 0, skipped.out);
    assert.deepEqual(skipped.calls, [], ref);
  }
});

test('proces: rejestr z dnia scalenia (0.29.13, 0.0.0-stage) daje „publikuj” dla wersji z repozytorium', async () => {
  const [core, parawan] = readPackages();
  serve(registryBehind(core.nazwa, parawan.nazwa));
  const { code, out } = await runCli('--json', '--rejestr', base);
  assert.equal(code, 0, out);
  assert.deepEqual(JSON.parse(out), [
    { nazwa: core.nazwa, wersja: core.wersja, akcja: 'publikuj' },
    { nazwa: parawan.nazwa, wersja: parawan.wersja, akcja: 'publikuj' },
  ]);
});

test('WYDANIE.md: konfigurację zaufanego wydawcy wiąże z wynikiem planu, a nie z rodzajem tagu', () => {
  const doc = readFileSync(path.join(ROOT, 'docs/WYDANIE.md'), 'utf8').replace(/\s+/g, ' ');
  const start = doc.indexOf('**Reguła 2 dni.**');
  assert.ok(start > 0, 'akapit „Reguła 2 dni”');
  const rule = doc.slice(start, doc.indexOf('Kroki, raz dla', start));
  assert.match(
    rule,
    /`node scripts\/release\/npm-wersje\.mjs` na commicie tagu\) pokazuje „publikuj”/,
  );
  assert.match(rule, /także tag samej aplikacji/);
});

// ---------------------------------------------------------------------------------------------
// Porażka wymiany tokenu OIDC: ENEEDAUTH bez wysyłki i powód z dziennika npm
// ---------------------------------------------------------------------------------------------

/** Plik dziennika npm w katalogu `dir` (format „<numer> <poziom> <tytuł> <treść>”). */
const writeNpmLog = (dir, lines, name = '2026-12-11T10_00_00_000Z-debug-0.log') =>
  writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);

/** npm.yml bez wierszy komentarza. */
const workflowWithoutComments = () =>
  readFileSync(path.join(ROOT, '.github/workflows/npm.yml'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');

test('npm.yml: setup-node bez registry-url, więc w .npmrc nie ma zaślepki tokenu', () => {
  const yml = workflowWithoutComments();
  const count = (needle) => yml.split(needle).length - 1;
  assert.equal(count('uses: actions/setup-node@'), 2, 'setup-node w obu jobach');
  // registry-url zapisuje `_authToken=${NODE_AUTH_TOKEN}`: porażka OIDC dałaby PUT z zaślepką
  for (const banned of ['registry-url', '_authToken', 'always-auth', 'NPM_CONFIG_USERCONFIG']) {
    assert.equal(count(banned), 0, banned);
  }
});

test('dziennik npm: wpisy o OIDC to tytuł „oidc” i HTTP wymiany tokenu, bez numerów wierszy', () => {
  const dir = tmp();
  writeNpmLog(dir, [
    '0 verbose cli /usr/local/bin/node /usr/local/lib/node_modules/npm/bin/npm-cli.js',
    '4 silly config load:file:/home/runner/work/_temp/oidc/.npmrc',
    '9 verbose logfile /home/runner/work/_temp/npm-logi-oidc/anonimizator/debug-0.log',
    '12 http fetch GET 200 https://pipelines.actions.githubusercontent.com/x/idtoken?api-version=2.0&audience=npm%3Aregistry.npmjs.org 80ms',
    '13 http fetch POST 200 https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/anonimizator 90ms',
    '14 verbose oidc Successfully retrieved and set token',
    'verbose oidc wiersz bez numeru to nie wpis dziennika',
    '16 http fetch PUT 403 https://registry.npmjs.org/anonimizator 300ms',
  ]);
  // drugi plik tego samego przebiegu (npm dzieli duży dziennik), wiersze z CRLF
  writeFileSync(
    path.join(dir, '2026-12-11T10_00_00_000Z-debug-1.log'),
    '20 silly oidc Skipped because no id_token available\r\n21 verbose exit 1\r\n',
  );
  writeFileSync(path.join(dir, 'notatka.txt'), '1 verbose oidc nie z pliku dziennika\n');
  assert.deepEqual(oidcLogLines(dir), [
    'http fetch POST 200 https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/anonimizator 90ms',
    'verbose oidc Successfully retrieved and set token',
    'silly oidc Skipped because no id_token available',
  ]);
  assert.deepEqual(oidcLogLines(path.join(dir, 'nie-ma')), []);
  assert.deepEqual(oidcLogLines(tmp()), []);
});

test('wynik wymiany OIDC: wymieniony, niewymieniony z ostatnim wpisem npm, brak wpisów', () => {
  assert.equal(
    oidcVerdict([
      'verbose oidc Successfully retrieved and set token',
      'verbose oidc Failed to set provenance with message: brak',
    ]),
    'token wymieniony, rejestr odrzucił samą wysyłkę paczki',
  );
  assert.equal(
    oidcVerdict([
      'http fetch POST 404 https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/parawan 9ms',
      'verbose oidc Failed token exchange request with body message: nie ma konfiguracji',
    ]),
    'token niewymieniony (Failed token exchange request with body message: nie ma konfiguracji)',
  );
  assert.equal(
    oidcVerdict([
      'silly oidc Skipped because incorrect permissions for id-token within GitHub workflow',
    ]),
    'token niewymieniony (Skipped because incorrect permissions for id-token within GitHub workflow)',
  );
  assert.equal(
    oidcVerdict([]),
    'brak wpisów o OIDC w dzienniku npm (npm nie doszedł do wymiany tokenu)',
  );
});

test('wykonanie z dziennikiem: błąd npm pokazuje wpisy o OIDC tylko z dziennika tej paczki', async () => {
  const logsRoot = tmp();
  const dirs = [];
  const out = [];
  const run = async (args, { logsDir }) => {
    dirs.push(logsDir);
    if (args.includes('anonimizator')) {
      writeNpmLog(logsDir, ['20 verbose oidc Successfully retrieved and set token']);
      return 0;
    }
    writeNpmLog(logsDir, [
      '4 silly config load:file:/home/runner/work/_temp/oidc/.npmrc',
      '28 http fetch GET 200 https://registry.npmjs.org/parawan 50ms (cache skip)',
      '29 http fetch POST 404 https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/parawan 120ms',
      '30 verbose oidc Failed token exchange request with body message: nie ma konfiguracji',
      '40 verbose stack Error: This command requires you to be logged in to https://registry.npmjs.org/',
      '41 error code ENEEDAUTH',
    ]);
    return 1;
  };
  await assert.rejects(
    runPlan(plan('publikuj', 'publikuj'), { run, log: (s) => out.push(s), logsRoot }),
    (e) => {
      assert.deepEqual(e.done, ['anonimizator@0.34.0']);
      assert.equal(
        e.message,
        'npm publish -w parawan --ignore-scripts zakończył się kodem 1; kolejne paczki nie ' +
          'startują; OIDC: token niewymieniony (Failed token exchange request with body ' +
          'message: nie ma konfiguracji)',
      );
      return true;
    },
  );
  assert.deepEqual(dirs, [path.join(logsRoot, 'anonimizator'), path.join(logsRoot, 'parawan')]);
  // udany rdzeń nie wypisuje dziennika, a jego „Successfully…” nie miesza się z paczką parawan
  assert.deepEqual(out.slice(out.indexOf('> npm publish -w parawan --ignore-scripts') + 1), [
    'dziennik npm, wpisy o OIDC (npm nie pokazuje ich na ekranie):',
    '  http fetch POST 404 https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/parawan 120ms',
    '  verbose oidc Failed token exchange request with body message: nie ma konfiguracji',
  ]);
});

test('wykonanie z dziennikiem: pusty dziennik daje „(brak)”, nazwa z zakresem to jeden katalog', async () => {
  const logsRoot = tmp();
  const out = [];
  let seen = '';
  const run = async (_args, { logsDir }) => {
    seen = logsDir;
    return 1;
  };
  const scoped = [{ nazwa: '@urzad/parawan', wersja: '1.0.0', akcja: 'publikuj' }];
  await assert.rejects(runPlan(scoped, { run, log: (s) => out.push(s), logsRoot }), (e) => {
    assert.match(
      e.message,
      /; OIDC: brak wpisów o OIDC w dzienniku npm \(npm nie doszedł do wymiany tokenu\)$/,
    );
    return true;
  });
  assert.equal(path.dirname(seen), logsRoot);
  assert.equal(path.basename(seen), '@urzad_parawan');
  assert.deepEqual(out.slice(-2), [
    'dziennik npm, wpisy o OIDC (npm nie pokazuje ich na ekranie):',
    '  (brak)',
  ]);
});

test('wykonanie bez dziennika (próba): run dostaje pusty katalog, błąd bez części o OIDC', async () => {
  const dirs = [];
  const run = async (_args, { logsDir }) => {
    dirs.push(logsDir);
    return 1;
  };
  await assert.rejects(runPlan(plan('publikuj', 'publikuj'), { trial: true, run }), (e) => {
    assert.equal(
      e.message,
      'npm publish -w anonimizator --ignore-scripts --dry-run zakończył się kodem 1; kolejne ' +
        'paczki nie startują',
    );
    return true;
  });
  assert.deepEqual(dirs, ['']);
});

test('--publikuj: osobny katalog dziennika npm dla każdej paczki, --proba bez dziennika', async () => {
  serve();
  const pub = await runMain(['--publikuj'], { env: TAG_ENV });
  assert.equal(pub.code, 0, pub.out);
  assert.equal(pub.logsDirs.length, 2);
  assert.notEqual(pub.logsDirs[0], pub.logsDirs[1]);
  assert.equal(path.dirname(pub.logsDirs[0]), path.dirname(pub.logsDirs[1]));
  assert.doesNotMatch(pub.out, /dziennik npm/);
  serve();
  const trial = await runMain(['--proba']);
  assert.equal(trial.code, 0, trial.out);
  assert.deepEqual(trial.logsDirs, ['', '']);
});

test('--publikuj: dzienniki npm w RUNNER_TEMP, katalog przekazany npm zmienną środowiska', async () => {
  serve();
  const runnerTemp = tmp();
  const { code, out, logsDirs } = await runMain(['--publikuj'], {
    env: { ...TAG_ENV, RUNNER_TEMP: runnerTemp },
    makeLogsRoot: undefined, // domyślny katalog skryptu
  });
  assert.equal(code, 0, out);
  for (const dir of logsDirs) assert.ok(dir.startsWith(path.join(runnerTemp, 'npm-logi-')), dir);
  // środowisko npm: to samo co bazowe, z katalogiem dziennika albo bez zmian
  const baseEnv = { PATH: '/bin', NPM_CONFIG_PROVENANCE: 'false' };
  assert.deepEqual(npmEnv(logsDirs[0], baseEnv), { ...baseEnv, npm_config_logs_dir: logsDirs[0] });
  assert.equal(npmEnv('', baseEnv), baseEnv);
});

test('--publikuj: porażka npm publish dopisuje do błędu wynik wymiany OIDC z dziennika', async () => {
  serve();
  const run = async (_args, { logsDir }) => {
    writeNpmLog(logsDir, [
      '30 verbose oidc Failed token exchange request with body message: nie ma konfiguracji',
    ]);
    return 1;
  };
  const { code, out } = await runMain(['--publikuj'], { env: TAG_ENV, run });
  assert.equal(code, 1, out);
  assert.match(
    out,
    /dziennik npm, wpisy o OIDC \(npm nie pokazuje ich na ekranie\):\n {2}verbose oidc Failed token exchange request with body message: nie ma konfiguracji\n/,
  );
  assert.match(
    out,
    /^::error::npm publish -w anonimizator --ignore-scripts zakończył się kodem 1; kolejne paczki nie startują; OIDC: token niewymieniony \(Failed token exchange request with body message: nie ma konfiguracji\)$/m,
  );
});

test('prawdziwy npm: nieudana wymiana OIDC bez tokenu w .npmrc to ENEEDAUTH bez wysyłki, powód w dzienniku', {
  timeout: 120_000,
}, async () => {
  // lokalny rejestr: token GitHuba wydaje, wymiany odmawia, na resztę odpowiada 404
  const seen = [];
  const registry = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      seen.push(`${req.method} ${req.url.split('?')[0]}`);
      res.setHeader('content-type', 'application/json');
      if (req.url.startsWith('/token')) {
        res.end(JSON.stringify({ value: 'naglowek.e30.podpis' }));
        return;
      }
      res.statusCode = 404;
      const exchange = req.url.startsWith('/-/npm/v1/oidc/token/exchange/');
      res.end(
        JSON.stringify(
          exchange ? { message: 'brak zaufanego wydawcy (test)' } : { error: 'Not found' },
        ),
      );
    });
  });
  await new Promise((r) => registry.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${registry.address().port}/`;
  try {
    const root = fixture({ corePkg: { publishConfig: { registry: url } } });
    writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ name: 'proba-oidc', private: true, workspaces: ['packages/*'] }),
    );
    const work = tmp();
    // pusty .npmrc użytkownika, czyli stan po setup-node bez registry-url
    writeFileSync(path.join(work, 'npmrc'), '');
    // bez zmiennych npm, tokenów i kontekstu testu z otoczenia (np. z setup-node w Actions)
    const clean = Object.fromEntries(
      Object.entries(process.env).filter(
        ([k]) =>
          !/^(npm_config_|node_auth_token$|npm_id_token$|actions_id_token_|node_test_)/i.test(k),
      ),
    );
    const logsDir = path.join(work, 'logi');
    const env = npmEnv(logsDir, {
      ...clean,
      GITHUB_ACTIONS: 'true',
      ACTIONS_ID_TOKEN_REQUEST_URL: `${url}token?api-version=2.0`,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'token-zadania-testowy',
      npm_config_userconfig: path.join(work, 'npmrc'),
      npm_config_globalconfig: path.join(work, 'brak-npmrc'),
      npm_config_registry: url,
      npm_config_cache: path.join(work, 'cache'),
      npm_config_update_notifier: 'false',
    });
    const code = await runNpm(npmArgs({ nazwa: 'anonimizator', wersja: '0.33.0' }), {
      cwd: root,
      env,
      quiet: true,
    });
    assert.notEqual(code, 0);
    assert.ok(seen.includes('GET /token'), seen.join(', '));
    assert.ok(
      seen.includes('POST /-/npm/v1/oidc/token/exchange/package/anonimizator'),
      seen.join(', '),
    );
    assert.ok(!seen.some((s) => s.startsWith('PUT')), `bez tokenu bez wysyłki: ${seen}`);
    const text = readdirSync(logsDir)
      .map((f) => readFileSync(path.join(logsDir, f), 'utf8'))
      .join('\n');
    assert.match(text, /^\d+ error code ENEEDAUTH$/m);
    const lines = oidcLogLines(logsDir);
    assert.ok(
      lines.includes(
        'verbose oidc Failed token exchange request with body message: brak zaufanego wydawcy (test)',
      ),
      lines.join('\n'),
    );
    assert.ok(
      lines.some((l) =>
        /^http fetch POST 404 http:\/\/127\.0\.0\.1:\d+\/-\/npm\/v1\/oidc\/token\/exchange\/package\/anonimizator /.test(
          l,
        ),
      ),
      lines.join('\n'),
    );
    assert.equal(
      oidcVerdict(lines),
      'token niewymieniony (Failed token exchange request with body message: brak zaufanego wydawcy (test))',
    );
  } finally {
    registry.close();
  }
});
