#!/usr/bin/env node
// Bilans zakrywania między dwiema wersjami rdzenia: te same teksty przechodzą przez oba rdzenie,
// a raport mówi, w ilu wierszach oryginału zakryte jest to samo, więcej, mniej, to samo pod innym
// znacznikiem albo jedno i drugie. To raport do przeczytania przed wydaniem, nie bramka: kod
// wyjścia jest zerem także przy zmianach, inny tylko przy błędzie technicznym.
//
//   node scripts/bilans/bilans.mjs --od v0.50.0 --do v0.51.0
//   node scripts/bilans/bilans.mjs --od v0.51.0 --do robocze [--przyklady 20] [--zapisz]
//
// --od, --do     tag, gałąź albo commit; „robocze” to bieżące pliki packages/core/src
// --przyklady N  ile wierszy pokazać w każdej kategorii (domyślnie 5; „wszystkie” bez limitu)
// --zapisz       zapisuje raport także do test-data/wyniki/bilans/ (katalog poza repozytorium)
//
// Rdzeń każdej wersji powstaje tym samym potokiem: esbuild skleja packages/core/src/index.ts,
// a pliki źródłowe podaje wtyczka, dla wersji z gita przez `git show <commit>:<plik>`, dla
// „robocze” z dysku. Bez `git checkout`, bez `git stash` i bez packages/core/dist. Sklejone rdzenie
// trafiają do scripts/bilans/dist/ (ignorowane przez gita).
//
// Teksty: pisma z test-data/**/txt/*.txt i zdania benchmarku (buildDataset z
// scripts/benchmark/dataset.mjs, który potrzebuje zbudowanego rdzenia: npm run build -w anonimizator).
// Oba rdzenie dostają ten sam tekst, ustawienia domyślne (wszystkie typy, bez pseudonimów).
// Opis kategorii i ograniczeń: README.md obok.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { BladDopasowania, porownaj, zlozRaport } from './porownanie.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = join(ROOT, 'scripts/bilans/dist');
const WYNIKI = join(ROOT, 'test-data/wyniki/bilans');
const RDZEN = 'packages/core/src';
const WEJSCIE = `${RDZEN}/index.ts`;
const ROBOCZE = 'robocze';

const execFileP = promisify(execFile);

/** Błąd wywołania (zły argument, nieznana wersja): komunikat bez śladu stosu. */
class BladUzycia extends Error {}

const UZYCIE = `Użycie: node scripts/bilans/bilans.mjs --od <wersja> --do <wersja> [--przyklady N|wszystkie] [--zapisz]
  <wersja>: tag, gałąź albo commit; „${ROBOCZE}” to bieżące pliki ${RDZEN}`;

function argumenty(argv) {
  const opcje = { od: undefined, do: undefined, przyklady: 5, zapisz: false, pomoc: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const wartosc = () => {
      const w = argv[++i];
      if (w === undefined) throw new BladUzycia(`Opcja ${a} wymaga wartości.`);
      return w;
    };
    if (a === '--od') opcje.od = wartosc();
    else if (a === '--do') opcje.do = wartosc();
    else if (a === '--zapisz') opcje.zapisz = true;
    else if (a === '--pomoc' || a === '--help' || a === '-h') opcje.pomoc = true;
    else if (a === '--przyklady') {
      const w = wartosc();
      opcje.przyklady = w === 'wszystkie' ? Number.POSITIVE_INFINITY : Number(w);
      if (!(Number.isInteger(opcje.przyklady) || w === 'wszystkie') || opcje.przyklady < 0) {
        throw new BladUzycia(
          `--przyklady: oczekiwana liczba całkowita od 0 albo „wszystkie”, jest „${w}”.`,
        );
      }
    } else throw new BladUzycia(`Nieznana opcja: ${a}`);
  }
  if (!opcje.pomoc && (!opcje.od || !opcje.do)) throw new BladUzycia('Brak --od albo --do.');
  return opcje;
}

async function git(...args) {
  const { stdout } = await execFileP('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return stdout;
}

/**
 * Skąd esbuild bierze pliki rdzenia danej wersji: `{ opis, istnieje(ścieżka), czytaj(ścieżka) }`,
 * ścieżki względem katalogu repozytorium, z ukośnikami.
 */
async function zrodla(wersja) {
  if (wersja === ROBOCZE) {
    const glowa = (await git('rev-parse', '--short', 'HEAD')).trim();
    const zmiany = (await git('status', '--porcelain', '--', RDZEN)).trim();
    return {
      opis: `${ROBOCZE} (pliki z dysku, HEAD ${glowa}${zmiany ? ' i zmiany bez commita' : ''})`,
      istnieje: (p) => statSync(join(ROOT, p), { throwIfNoEntry: false })?.isFile() ?? false,
      czytaj: (p) => readFile(join(ROOT, p), 'utf8'),
    };
  }
  if (!/^[\w.][\w./@^~-]*$/.test(wersja))
    throw new BladUzycia(`Niepoprawna nazwa wersji: ${wersja}`);
  let commit;
  try {
    commit = (await git('rev-parse', '--verify', '--quiet', `${wersja}^{commit}`)).trim();
  } catch {
    throw new BladUzycia(`Git nie zna wersji „${wersja}” (tag, gałąź albo commit).`);
  }
  const lista = new Set(
    (await git('ls-tree', '-r', '-z', '--name-only', commit, '--', RDZEN)).split('\0'),
  );
  if (!lista.has(WEJSCIE)) throw new BladUzycia(`Wersja „${wersja}” nie ma pliku ${WEJSCIE}.`);
  return {
    opis: `${wersja} (${commit.slice(0, 7)})`,
    istnieje: (p) => lista.has(p),
    czytaj: (p) => git('show', `${commit}:${p}`),
  };
}

/** Wtyczka esbuilda: moduły rdzenia rozwiązuje i czyta ze źródła wersji, nie z dysku. */
function wtyczkaZrodel(zrodlo) {
  return {
    name: 'bilans-zrodla',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === 'entry-point') return { path: a.path, namespace: 'rdzen' };
        // Rdzeń nie ma zależności; cokolwiek spoza niego zostaje importem do rozwiązania przez Node.
        if (!a.path.startsWith('.')) return { external: true };
        const baza = posix.join(posix.dirname(a.importer), a.path);
        const kandydaci = [baza, baza.replace(/\.js$/, '.ts'), `${baza}.ts`, `${baza}/index.ts`];
        const plik = kandydaci.find((k) => zrodlo.istnieje(k));
        if (plik) return { path: plik, namespace: 'rdzen' };
        return { errors: [{ text: `brak modułu ${a.path} importowanego z ${a.importer}` }] };
      });
      b.onLoad({ filter: /.*/, namespace: 'rdzen' }, async (a) => ({
        contents: await zrodlo.czytaj(a.path),
        loader: a.path.endsWith('.json') ? 'json' : 'ts',
      }));
    },
  };
}

/** Buduje rdzeń wersji do scripts/bilans/dist/<rola>-<wersja>.mjs i zwraca `{ opis, redactPII }`. */
async function zbudujRdzen(esbuild, wersja, rola) {
  const zrodlo = await zrodla(wersja);
  const outfile = join(DIST, `${rola}-${wersja.replace(/[^\w.-]/g, '_')}.mjs`);
  await esbuild.build({
    entryPoints: [WEJSCIE],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    outfile,
    logLevel: 'warning',
    plugins: [wtyczkaZrodel(zrodlo)],
  });
  const modul = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  if (typeof modul.redactPII !== 'function') {
    throw new BladUzycia(`Rdzeń wersji „${wersja}” nie eksportuje redactPII.`);
  }
  return { opis: zrodlo.opis, redactPII: modul.redactPII };
}

/** Pisma: każdy katalog `txt` pod test-data to zbiór nazwany ścieżką katalogu nad nim. */
function pisma() {
  const baza = join(ROOT, 'test-data');
  const teksty = [];
  const dekoder = new TextDecoder('utf-8', { fatal: true });
  const przejdz = (katalog) => {
    const wpisy = readdirSync(katalog, { withFileTypes: true })
      .filter((w) => w.isDirectory() && w.name !== 'wyniki')
      .sort((x, y) => (x.name < y.name ? -1 : 1));
    for (const w of wpisy) {
      const sciezka = join(katalog, w.name);
      if (w.name !== 'txt') {
        przejdz(sciezka);
        continue;
      }
      const zbior = relative(baza, katalog).split('\\').join('/');
      for (const plik of readdirSync(sciezka)
        .filter((n) => n.endsWith('.txt'))
        .sort()) {
        teksty.push({
          zbior,
          nazwa: `test-data/${zbior}/txt/${plik}`,
          tekst: dekoder.decode(readFileSync(join(sciezka, plik))),
        });
      }
    }
  };
  if (existsSync(baza)) przejdz(baza);
  return teksty;
}

/** Zdania benchmarku. Generator sprawdza sumy kontrolne funkcjami ze zbudowanego rdzenia. */
async function zdania() {
  let buildDataset;
  try {
    ({ buildDataset } = await import('../benchmark/dataset.mjs'));
  } catch (e) {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    throw new BladUzycia(
      'Zdania benchmarku wymagają zbudowanego rdzenia (packages/core/dist). Najpierw: npm run build -w anonimizator',
    );
  }
  return buildDataset().cases.map((c) => ({
    zbior: 'benchmark',
    nazwa: `benchmark/${c.id}`,
    tekst: c.text,
  }));
}

async function main(argv) {
  const opcje = argumenty(argv);
  if (opcje.pomoc) {
    console.log(UZYCIE);
    return 0;
  }
  const start = performance.now();
  const postep = (s) => process.stderr.write(`bilans: ${s}\n`);

  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch {
    throw new BladUzycia('Brak esbuilda w node_modules. Najpierw: npm ci');
  }
  mkdirSync(DIST, { recursive: true });
  const stary = await zbudujRdzen(esbuild, opcje.od, 'od');
  const nowy = await zbudujRdzen(esbuild, opcje.do, 'do');
  postep(`rdzenie zbudowane: ${stary.opis} i ${nowy.opis}`);

  const listy = [pisma(), await zdania()];
  const teksty = listy.flat();
  const wyniki = [];
  const bledy = [];
  for (const { zbior, nazwa, tekst } of teksty) {
    const wynikStary = stary.redactPII(tekst).redacted;
    const wynikNowy = nowy.redactPII(tekst).redacted;
    try {
      wyniki.push({ zbior, nazwa, porownanie: porownaj(tekst, wynikStary, wynikNowy) });
    } catch (e) {
      if (!(e instanceof BladDopasowania)) throw e;
      bledy.push({ zbior, nazwa, komunikat: e.message });
    }
  }
  const sekundy = ((performance.now() - start) / 1000).toFixed(1);
  postep(`${teksty.length} tekstów przez oba rdzenie w ${sekundy} s`);

  const raport = zlozRaport({
    naglowek: [
      `Bilans zakrywania: ${stary.opis} → ${nowy.opis}`,
      `Teksty: ${listy[0].length} pism z test-data i ${listy[1].length} zdań benchmarku.`,
    ],
    wyniki,
    bledy,
    przyklady: opcje.przyklady,
  });
  console.log(raport);
  if (opcje.zapisz) {
    mkdirSync(WYNIKI, { recursive: true });
    const nazwa = `${opcje.od}--${opcje.do}`.replace(/[^\w.-]/g, '_');
    const plik = join(WYNIKI, `${nazwa}.txt`);
    writeFileSync(plik, `${raport}\n`, 'utf8');
    postep(`raport zapisany: ${relative(ROOT, plik).split('\\').join('/')}`);
  }
  for (const b of bledy) postep(`BŁĄD dopasowania: ${b.nazwa}: ${b.komunikat}`);
  return bledy.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof BladUzycia)) throw e;
    process.stderr.write(`bilans: ${e.message}\n${UZYCIE}\n`);
    process.exitCode = 2;
  }
}
