// Plan publikacji paczek npm i jego wykonanie: najpierw `anonimizator` (packages/core), potem
// `parawan` (packages/parawan), który od niego zależy. Uruchamia go .github/workflows/npm.yml:
// przy tagu v* publikuje, a w próbie (pull request, ręczne uruchomienie) i lokalnie niczego
// nie wysyła.
//
//   node scripts/release/npm-wersje.mjs              plan: co wyjdzie, a co już jest w rejestrze
//   node scripts/release/npm-wersje.mjs --json       ten sam plan jako JSON
//   node scripts/release/npm-wersje.mjs --proba      plan i `npm publish --dry-run`
//   node scripts/release/npm-wersje.mjs --publikuj   plan i `npm publish` (tylko GitHub Actions, tag v*)
//   node scripts/release/npm-wersje.mjs --narzedzia  czy npm i Node wystarczą zaufanemu wydawcy
//   [--rejestr <adres>]  inny rejestr dla samego planu (testy na lokalnym serwerze)
//
// Plan: nazwa i wersja z obu package.json i osobne pytanie do rejestru o każdą wersję. HTTP 200
// z opisem tej wersji daje „pomiń”, HTTP 404 daje „publikuj”. Każda inna odpowiedź, a także błąd
// sieci i 5xx po kilku próbach, kończy skrypt kodem 1: wydanie staje, zamiast zgadywać.
// Kolejność jest stała, a wykonanie staje na pierwszym błędzie, więc `parawan` nie wyjdzie bez
// rdzenia. Ponowne uruchomienie publikuje tylko to, czego w rejestrze brakuje.
// O publikacji decyduje wyłącznie rejestr, a nie nazwa tagu ani to, czy tag zmienia wersję
// rdzenia: dopóki rejestr jest w tyle za repozytorium, publikuje także tag samej aplikacji.
// Wersja z myślnikiem (np. 0.34.0-rc.1) wychodzi z `--tag next` i nie przejmuje `latest`.
// Powód nieudanej wymiany tokenu OIDC npm zapisuje tylko w swoim dzienniku (poziom verbose),
// a nie na ekranie. Przy publikacji każda paczka dostaje więc własny katalog dziennika npm
// (`npm_config_logs_dir`), a po błędzie skrypt wypisuje z niego wpisy o OIDC i dopisuje do
// komunikatu błędu, czy npm dostał token.
// `npm publish` biegnie z `--ignore-scripts`: build i testy robi bramka w npm.yml, a do rejestru
// idzie dokładnie to, co ją przeszło. Dlatego przed wysyłką skrypt sprawdza, czy pliki wskazane
// w manifeście (main, types, bin, exports) istnieją.
// W GitHub Actions dopisuje plan do podsumowania przebiegu i ustawia wynik kroku
// `publikuj=true|false`. Kody wyjścia: 0 dobrze, 1 błąd, 2 złe wywołanie.
// Bez zależności (fetch z Node 20).
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Katalogi paczek w kolejności publikacji: rdzeń, potem paczka marki. */
export const PACKAGE_DIRS = ['packages/core', 'packages/parawan'];
export const REGISTRY = 'https://registry.npmjs.org';
/** Wymagania zaufanego wydawcy npm: https://docs.npmjs.com/trusted-publishers */
export const MIN_NPM = '11.5.1';
export const MIN_NODE = '22.14.0';

const RE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const RE_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const USAGE =
  'użycie: npm-wersje.mjs [--json | --proba | --publikuj | --narzedzia] [--rejestr <adres>]';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * Nazwa i wersja paczek z ich package.json, w kolejności publikacji.
 * @returns {Array<{ nazwa: string, wersja: string, katalog: string }>}
 */
export function readPackages(root = ROOT, dirs = PACKAGE_DIRS) {
  return dirs.map((katalog) => {
    const pkg = readJson(path.join(root, katalog, 'package.json'));
    const { name: nazwa, version: wersja } = pkg;
    if (typeof nazwa !== 'string' || !RE_NAME.test(nazwa)) {
      throw new Error(`${katalog}/package.json: nazwa „${nazwa}” nie nadaje się do publikacji`);
    }
    if (typeof wersja !== 'string' || !RE_VERSION.test(wersja)) {
      throw new Error(
        `${katalog}/package.json: wersja „${wersja}” nie ma postaci X.Y.Z ani X.Y.Z-etykieta`,
      );
    }
    if (pkg.private) throw new Error(`${katalog}/package.json: paczka prywatna, nie do publikacji`);
    return { nazwa, wersja, katalog };
  });
}

/**
 * Pyta rejestr o jedną wersję jednej paczki.
 * @returns {Promise<boolean>} true: wersja jest w rejestrze; false: rejestr odpowiedział 404.
 * Błąd sieci, 429 i 5xx są ponawiane `tries` razy; potem, tak jak przy każdej innej odpowiedzi,
 * leci wyjątek. Przekierowanie nie jest śledzone, żeby cudza strona nie udawała rejestru.
 */
export async function versionInRegistry(
  nazwa,
  wersja,
  { registry = REGISTRY, fetchImpl = fetch, tries = 3, delayMs = 1500, timeoutMs = 15_000 } = {},
) {
  const url = `${registry.replace(/\/+$/, '')}/${nazwa.replace('/', '%2F')}/${wersja}`;
  let last = '';
  for (let i = 1; i <= tries; i++) {
    if (i > 1) await new Promise((res) => setTimeout(res, delayMs));
    let res;
    let body;
    try {
      res = await fetchImpl(url, {
        headers: { accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await res.text();
    } catch (e) {
      last = `błąd sieci (${e?.cause?.code ?? e?.name ?? 'nieznany'}: ${e?.cause?.message ?? e?.message ?? e})`;
      continue;
    }
    if (res.status === 404) return false;
    if (res.status === 200) {
      let doc = null;
      try {
        doc = JSON.parse(body);
      } catch {
        // treść inna niż JSON: obsłużona niżej jako odpowiedź, która nie jest opisem wersji
      }
      if (doc?.name === nazwa && doc?.version === wersja) return true;
      throw new Error(`${url}: HTTP 200, ale odpowiedź nie jest opisem ${nazwa}@${wersja}`);
    }
    last = `HTTP ${res.status}`;
    // inne kody (przekierowanie, 401, 403) nie miną po ponowieniu
    if (res.status !== 429 && res.status < 500) break;
  }
  throw new Error(`${url}: ${last}; nie wiadomo, czy ${nazwa}@${wersja} jest w rejestrze`);
}

/**
 * Plan publikacji: osobne pytanie do rejestru o każdą paczkę, w kolejności z `packages`.
 * @returns {Promise<Array<{ nazwa: string, wersja: string, akcja: 'publikuj' | 'pomiń' }>>}
 */
export async function planPublish(packages, opts = {}) {
  const plan = [];
  for (const { nazwa, wersja } of packages) {
    const present = await versionInRegistry(nazwa, wersja, opts);
    plan.push({ nazwa, wersja, akcja: present ? 'pomiń' : 'publikuj' });
  }
  return plan;
}

/** Znacznik dla wersji z myślnikiem; zwykła wersja zostaje przy domyślnym `latest`. */
export const distTag = (wersja) => (wersja.includes('-') ? 'next' : '');

/**
 * Argumenty `npm` dla jednej pozycji planu. Zwykła wersja idzie bez `--tag`: npm sam nadaje
 * `latest` i sam odmawia, gdy w rejestrze jest już wyższa wersja. Bez `--provenance`: przy
 * zaufanym wydawcy npm dołącza pochodzenie sam.
 */
export function npmArgs({ nazwa, wersja }, { trial = false } = {}) {
  const args = ['publish', '-w', nazwa, '--ignore-scripts'];
  const tag = distTag(wersja);
  if (tag) args.push('--tag', tag);
  if (trial) args.push('--dry-run');
  return args;
}

// Wiersz dziennika npm: „<numer> <poziom> <tytuł> <treść>”.
const RE_NPM_LOG_LINE = /^\d+ ([a-z]+) (\S+) (.*)$/;
const OIDC_EXCHANGE_PATH = '/-/npm/v1/oidc/token/exchange/';

/**
 * Wpisy o wymianie tokenu OIDC z dzienników npm w katalogu `dir` (pliki `*.log`, które npm
 * zapisuje pod `logs-dir` ze wszystkimi poziomami, także verbose i silly). Bierze wiersze
 * z tytułem `oidc` i wiersze HTTP z adresem wymiany; samo „oidc” w ścieżce pliku nie wystarcza.
 * @returns {string[]} „poziom tytuł treść” bez numeru wiersza; pusta tablica, gdy nic nie ma
 */
export function oidcLogLines(dir) {
  let files;
  try {
    files = readdirSync(dir)
      .filter((f) => f.endsWith('.log'))
      .sort();
  } catch {
    return [];
  }
  const lines = [];
  for (const file of files) {
    for (const line of readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)) {
      const m = RE_NPM_LOG_LINE.exec(line);
      if (!m) continue;
      const [, level, title, text] = m;
      if (title === 'oidc' || (level === 'http' && text.includes(OIDC_EXCHANGE_PATH))) {
        lines.push(`${level} ${title} ${text}`);
      }
    }
  }
  return lines;
}

/**
 * Jedno zdanie do komunikatu błędu: czy npm dostał token z wymiany OIDC (wpisy z `oidcLogLines`).
 * Bez tokenu npm kończy się ENEEDAUTH przed wysyłką paczki; z tokenem odmowa przyszła przy
 * samej wysyłce (PUT).
 */
export function oidcVerdict(lines) {
  if (lines.some((l) => /^[a-z]+ oidc Successfully retrieved and set token/.test(l))) {
    return 'token wymieniony, rejestr odrzucił samą wysyłkę paczki';
  }
  const last = lines.filter((l) => /^[a-z]+ oidc /.test(l)).at(-1);
  if (last) return `token niewymieniony (${last.replace(/^[a-z]+ oidc /, '')})`;
  return 'brak wpisów o OIDC w dzienniku npm (npm nie doszedł do wymiany tokenu)';
}

/**
 * Wykonuje plan po kolei przez `run(args, { logsDir })` (kod wyjścia npm). Pierwszy kod różny
 * od 0 przerywa: kolejne paczki nie startują, a wyjątek niesie w `done` to, co zdążyło się
 * udać. Z `logsRoot` każda paczka dostaje w nim własny katalog dziennika npm, a po błędzie
 * wpisy o OIDC z tego dziennika trafiają do `log` i do komunikatu błędu.
 * @returns {Promise<string[]>} paczki, dla których `npm publish` się udał
 */
export async function runPlan(plan, { trial = false, run, log = () => {}, logsRoot = '' } = {}) {
  const done = [];
  for (const item of plan) {
    const id = `${item.nazwa}@${item.wersja}`;
    if (item.akcja !== 'publikuj') {
      log(`${id}: już w rejestrze, bez npm publish`);
      continue;
    }
    const args = npmArgs(item, { trial });
    log(`> npm ${args.join(' ')}`);
    const logsDir = logsRoot ? path.join(logsRoot, item.nazwa.replace(/[^\w.@-]/g, '_')) : '';
    if (logsDir) mkdirSync(logsDir, { recursive: true });
    const code = await run(args, { logsDir });
    if (code !== 0) {
      let oidc = '';
      if (logsDir) {
        const lines = oidcLogLines(logsDir);
        log('dziennik npm, wpisy o OIDC (npm nie pokazuje ich na ekranie):');
        for (const l of lines.length ? lines : ['(brak)']) log(`  ${l}`);
        oidc = `; OIDC: ${oidcVerdict(lines)}`;
      }
      throw Object.assign(
        new Error(
          `npm ${args.join(' ')} zakończył się kodem ${code}; kolejne paczki nie startują${oidc}`,
        ),
        { done },
      );
    }
    done.push(id);
  }
  return done;
}

/** Czy wersja X.Y.Z jest co najmniej równa `minimum` (porównanie liczbowe trzech członów). */
export function atLeast(version, minimum) {
  const parts = (v) => {
    const m = String(v)
      .trim()
      .match(/^v?(\d+)\.(\d+)\.(\d+)/);
    if (!m) throw new Error(`nie da się odczytać wersji „${v}”`);
    return m.slice(1).map(Number);
  };
  const a = parts(version);
  const b = parts(minimum);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

/** Braki narzędzi wobec wymagań zaufanego wydawcy; pusta tablica, gdy wszystko wystarcza. */
export function toolProblems({ npm, node }) {
  const problems = [];
  if (!atLeast(npm, MIN_NPM)) {
    problems.push(`npm ${npm} jest za stary: zaufany wydawca wymaga co najmniej ${MIN_NPM}`);
  }
  if (!atLeast(node, MIN_NODE)) {
    problems.push(`Node ${node} jest za stary: zaufany wydawca wymaga co najmniej ${MIN_NODE}`);
  }
  return problems;
}

/**
 * Prawdziwa publikacja tylko w GitHub Actions przy pushu tagu v*. Drugi zamek obok warunku
 * joba w npm.yml: lokalne `--publikuj` na zalogowanym komputerze niczego nie wyśle.
 * @returns {string} powód odmowy albo pusty napis
 */
export function publishRefusal(env) {
  if (env.GITHUB_ACTIONS !== 'true') {
    return 'publikacja działa tylko w GitHub Actions; lokalnie jest --proba';
  }
  if (env.GITHUB_EVENT_NAME !== 'push' || !/^refs\/tags\/v/.test(env.GITHUB_REF ?? '')) {
    return `publikacja tylko przy pushu tagu v*, a to ${env.GITHUB_EVENT_NAME} na ${env.GITHUB_REF}`;
  }
  return '';
}

/** Pliki wskazane w manifeście paczki (main, types, bin, exports), których nie ma na dysku. */
export function missingFiles(root, katalog) {
  const dir = path.join(root, katalog);
  const pkg = readJson(path.join(dir, 'package.json'));
  const files = new Set();
  const collect = (v) => {
    if (typeof v === 'string') {
      if (!v.includes('*')) files.add(v);
    } else if (v && typeof v === 'object') {
      for (const w of Object.values(v)) collect(w);
    }
  };
  for (const key of ['main', 'types', 'bin', 'exports']) collect(pkg[key]);
  return [...files].filter((f) => !existsSync(path.join(dir, f)));
}

// npm na Windows to npm.cmd, którego Node nie uruchomi bez powłoki, a powłoka dostaje jeden
// wiersz polecenia. Każdy argument przechodzi więc przez ten wzorzec (nazwa paczki i wersja są
// już sprawdzone w readPackages), zanim trafi do wiersza.
const RE_SAFE_ARG = /^[\w@.\/=-]+$/;
const WINDOWS = process.platform === 'win32';

/**
 * Środowisko dla `npm`: `base` i, gdy podany, katalog dziennika npm. Idzie zmienną, a nie
 * argumentem `--logs-dir`, bo ścieżka z Windows nie przeszłaby przez RE_SAFE_ARG.
 */
export const npmEnv = (logsDir, base = process.env) =>
  logsDir ? { ...base, npm_config_logs_dir: logsDir } : base;

/**
 * Uruchamia `npm` w katalogu `cwd` ze środowiskiem `env` i zwraca kod wyjścia. `quiet` wycisza
 * wyjście npm (test na lokalnym rejestrze sprawdza dziennik, nie ekran).
 */
export function runNpm(args, { cwd = ROOT, env = process.env, quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    const bad = args.find((a) => !RE_SAFE_ARG.test(a));
    if (bad !== undefined) {
      reject(new Error(`argument npm „${bad}” ma niedozwolone znaki`));
      return;
    }
    const opts = { cwd, env, stdio: quiet ? 'ignore' : ['ignore', 'inherit', 'inherit'] };
    const child = WINDOWS
      ? spawn(`npm ${args.join(' ')}`, { ...opts, shell: true })
      : spawn('npm', args, opts);
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

function readNpmVersion() {
  const r = WINDOWS
    ? spawnSync('npm --version', { shell: true, encoding: 'utf8' })
    : spawnSync('npm', ['--version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`npm --version nie działa: ${r.error?.message ?? r.stderr}`);
  }
  return r.stdout.trim();
}

function parseArgs(argv) {
  const opts = { trial: false, publish: false, tools: false, json: false, registry: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--proba') opts.trial = true;
    else if (a === '--publikuj') opts.publish = true;
    else if (a === '--narzedzia') opts.tools = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--rejestr') {
      opts.registry = argv[++i] ?? '';
      if (!/^https?:\/\/\S+$/.test(opts.registry)) {
        throw new Error('--rejestr wymaga adresu http(s)');
      }
    } else throw new Error(`nieznany argument: ${a}`);
  }
  if ([opts.trial, opts.publish, opts.tools, opts.json].filter(Boolean).length > 1) {
    throw new Error('--json, --proba, --publikuj i --narzedzia wykluczają się');
  }
  // npm publish (także --dry-run) pyta domyślny rejestr, więc inny adres ma sens tylko w planie
  if (opts.registry && (opts.trial || opts.publish || opts.tools)) {
    throw new Error('--rejestr działa tylko z samym planem (bez trybu albo z --json)');
  }
  return opts;
}

const MODE_LABEL = { plan: 'plan', trial: 'próba', publish: 'publikacja' };

function summaryTable(plan, mode, done) {
  const rows = plan.map((p) => `| ${p.nazwa} | ${p.wersja} | ${p.akcja} |`);
  const lines = [
    `### npm: ${MODE_LABEL[mode]}`,
    '',
    '| paczka | wersja | akcja |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ];
  if (mode === 'trial') lines.push('Próba: `npm publish --dry-run`, nic nie trafia do rejestru.');
  if (mode === 'publish') lines.push(`Opublikowane: ${done.length ? done.join(', ') : 'nic'}.`);
  return `${lines.join('\n')}\n\n`;
}

/**
 * Wejście skryptu. Zależności (`env`, `fetchImpl`, `run`, `npmVersion`, `log`…) podmieniają
 * testy, żeby nie dotykać rejestru ani npm.
 * @returns {Promise<number>} kod wyjścia
 */
export async function main(argv, deps = {}) {
  const {
    env = process.env,
    root = ROOT,
    dirs = PACKAGE_DIRS,
    fetchImpl = fetch,
    run = (args, { logsDir = '' } = {}) => runNpm(args, { cwd: root, env: npmEnv(logsDir) }),
    // katalog na dzienniki npm przy publikacji; w GitHub Actions w RUNNER_TEMP
    makeLogsRoot = () => mkdtempSync(path.join(env.RUNNER_TEMP || tmpdir(), 'npm-logi-')),
    npmVersion = readNpmVersion,
    nodeVersion = process.versions.node,
    log = (s) => console.log(s),
    delayMs,
  } = deps;
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    log(`${e.message}\n${USAGE}`);
    return 2;
  }
  try {
    const tools = () => {
      const versions = { npm: npmVersion(), node: nodeVersion };
      log(`npm ${versions.npm}, Node ${versions.node}`);
      return toolProblems(versions);
    };
    if (opts.tools) {
      const problems = tools();
      for (const p of problems) log(`::error::${p}`);
      return problems.length ? 1 : 0;
    }
    if (opts.publish) {
      const refusal = publishRefusal(env);
      if (refusal) {
        log(`::error::${refusal}`);
        return 2;
      }
    }
    const mode = opts.publish ? 'publish' : opts.trial ? 'trial' : 'plan';
    const packages = readPackages(root, dirs);
    const plan = await planPublish(packages, {
      registry: opts.registry || REGISTRY,
      fetchImpl,
      delayMs,
    });
    if (opts.json) {
      log(JSON.stringify(plan, null, 2));
      return 0;
    }

    const lines = plan.map((p) => `${p.nazwa} ${p.wersja} ${p.akcja}`);
    log(`npm, ${MODE_LABEL[mode]} (rejestr ${opts.registry || REGISTRY}):`);
    for (const l of lines) log(`  ${l}`);
    const todo = plan.filter((p) => p.akcja === 'publikuj');
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `publikuj=${todo.length > 0}\n`);
    if (env.GITHUB_ACTIONS === 'true') {
      log(`::notice title=npm (${MODE_LABEL[mode]})::${lines.join(', ')}`);
    }
    const summary = (done) => {
      if (env.GITHUB_STEP_SUMMARY) {
        appendFileSync(env.GITHUB_STEP_SUMMARY, summaryTable(plan, mode, done));
      }
    };
    if (mode === 'plan') {
      summary([]);
      return 0;
    }
    if (todo.length === 0) {
      log('wszystkie wersje są już w rejestrze, npm publish nie startuje');
      summary([]);
      return 0;
    }

    // --ignore-scripts wyłącza prepublishOnly (build i testy), więc niezbudowana paczka
    // wyszłaby pusta. Pliki z manifestu muszą być na miejscu, zanim ruszy npm.
    for (const { nazwa, katalog } of packages) {
      if (!todo.some((p) => p.nazwa === nazwa)) continue;
      const missing = missingFiles(root, katalog);
      if (missing.length) {
        throw new Error(
          `${katalog}: brak plików z manifestu (${missing.join(', ')}); najpierw build paczki`,
        );
      }
    }
    if (mode === 'publish') {
      const problems = tools();
      if (problems.length) throw new Error(problems.join('; '));
    } else {
      log('PRÓBA: npm publish --dry-run, nic nie trafia do rejestru');
    }
    let done;
    try {
      done = await runPlan(plan, {
        trial: mode === 'trial',
        run,
        log,
        // w próbie OIDC nie biegnie (job bez id-token), więc dziennik tylko przy publikacji
        logsRoot: mode === 'publish' ? makeLogsRoot() : '',
      });
    } catch (e) {
      // podsumowanie przebiegu pokazuje, co wyszło przed błędem (np. sam rdzeń)
      summary(e?.done ?? []);
      throw e;
    }
    summary(done);
    log(
      mode === 'trial'
        ? `próba zakończona, nic nie wysłano: ${done.join(', ')}`
        : `opublikowane: ${done.join(', ')}`,
    );
    return 0;
  } catch (e) {
    log(`::error::${e?.message ?? e}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // exitCode zamiast process.exit(): wyjście przy otwartym połączeniu fetch kończy się na
  // Windows awarią procesu zamiast kodu wyjścia
  process.exitCode = await main(process.argv.slice(2));
}
