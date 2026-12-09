#!/usr/bin/env node
// Sonda odstępów: szuka wyrażeń rdzenia, których czas rośnie szybciej niż liniowo na długich
// ciągach odstępów i znaków przestankowych (np. dwa kwantyfikatory odstępu wokół opcjonalnego
// znaku, `\s*,?\s*`, albo odstęp bez ograniczenia w lookbehindzie). Backlog 10.
//
// Wymaga zbudowanego rdzenia: npm run build -w anonimizator
// Użycie: node scripts/perf/sonda-odstepow.mjs [--tylko-wyrazenia | --tylko-redact] [--json]
//
// Dwie części:
// 1. Wyrażenia. Każde wyrażenie, które redactPII wykonuje na pismach z test-data (części robocze)
//    i na zbiorze benchmarku, zbierane przez podmianę RegExp.prototype.exec (łapie literały
//    i wyrażenia składane w kodzie). Każde przeszukuje wypełniacze ' '.repeat(k)+'x', '\t'.repeat(k),
//    ' ,'.repeat(k), '.'.repeat(k), 'a '.repeat(k) i kilka dodatkowych, same i z napisem gwarancji
//    wyrażenia (regex-literals) przed i po wypełniaczu, dla k = 500, 2000, 8000. Pełne przeszukanie
//    z flagą g (y zamienione na g). Wynik: wyrażenia, przy których 4 razy dłuższe wejście daje
//    ponad 10 razy dłuższy czas (kod liniowy ok. 4, kwadratowy ok. 16).
// 2. redactPII na tych samych wypełniaczach osadzonych w kontekście („PESEL:”, „ul.”, „tel.”,
//    wiersz tabeli „| … |”, „Pan”), ten sam próg.
// Kod wyjścia 1, gdy coś przekroczyło próg. Pomiar zegarem ściennym, minimum z kilku prób; na
// obciążonej maszynie pojedyncze fałszywe alarmy są możliwe, więc trafienie sprawdza się
// powtórnym uruchomieniem.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { classHits } from './klasa-odstepow.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = join(ROOT, 'packages/core/dist');
const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json');
const SKIP_RE = args.includes('--tylko-redact');
const SKIP_REDACT = args.includes('--tylko-wyrazenia');

const SIZES = [500, 2000, 8000];
const PROG = 10;
/** Poniżej tego czasu (ms) przy większym wejściu stosunek to szum. */
const PODLOGA_MS = 2;
/** Po przekroczeniu tego czasu (ms) większych rozmiarów się nie mierzy. */
const SUFIT_MS = 1500;

const FILLERS = {
  'spacje+x': (k) => `${' '.repeat(k)}x`,
  tab: (k) => '\t'.repeat(k),
  'spacja-przecinek': (k) => ' ,'.repeat(k),
  kropki: (k) => '.'.repeat(k),
  'a-spacja': (k) => 'a '.repeat(k),
  // dodatkowe
  'nowe-wiersze': (k) => '\n'.repeat(k),
  'spacja-kropka': (k) => ' .'.repeat(k),
  'spacja-myslnik': (k) => ' -'.repeat(k),
  'cyfra-spacja': (k) => '1 '.repeat(k),
  'Ab-spacja': (k) => 'Ab '.repeat(k),
  'kreska-spacja': (k) => '| '.repeat(k),
};

// ── 1. Zbieranie wyrażeń ──────────────────────────────────────────────────────────────────────
const origExec = RegExp.prototype.exec;
const seen = new Map();
// Bez wyrażeń w środku (podmienione exec wołałoby samo siebie).
const keyOf = (re) =>
  `${re.source}\u0000${[...re.flags].filter((c) => c !== 'g' && c !== 'y').join('')}`;
RegExp.prototype.exec = function exec(s) {
  const k = keyOf(this);
  if (!seen.has(k)) seen.set(k, this);
  return origExec.call(this, s);
};

const { redactPII } = await import(pathToFileURL(join(DIST, 'index.js')).href);
const { requiredLiterals } = await import(pathToFileURL(join(DIST, 'regex-literals.js')).href);

const corpus = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (f === 'wyniki' || f === 'odlozona') continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.txt') && p.split('\\').join('/').includes('/txt/'))
      corpus.push(readFileSync(p, 'utf8'));
  }
};
try {
  walk(join(ROOT, 'test-data'));
} catch {
  // brak test-data: zostaje benchmark
}
const { buildDataset } = await import(
  pathToFileURL(join(ROOT, 'scripts/benchmark/dataset.mjs')).href
);
for (const c of buildDataset().cases) corpus.push(c.text);

const CONTEXTS = {
  sam: (f) => f,
  'PESEL:': (f) => `PESEL:${f}`,
  'ul.': (f) => `Adres: ul.${f}`,
  'tel.': (f) => `tel.${f}`,
  tabela: (f) => `| Imię i nazwisko | PESEL |\n|${f}|`,
  Pan: (f) => `Pan${f}`,
};
for (const t of corpus) redactPII(t);
for (const ctx of Object.values(CONTEXTS))
  for (const fill of Object.values(FILLERS)) redactPII(ctx(fill(40)));
RegExp.prototype.exec = origExec;

// Miejsce w źródłach: plik dist, w którym stoi literał (wyrażenia składane w kodzie: brak).
const distFiles = [];
const walkDist = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walkDist(p);
    else if (p.endsWith('.js'))
      distFiles.push([
        relative(DIST, p).split('\\').join('/').replace(/\.js$/, '.ts'),
        readFileSync(p, 'utf8'),
      ]);
  }
};
walkDist(DIST);
const whereIs = (re) => {
  const lit = `/${re.source}/`;
  const hits = distFiles.filter(([, txt]) => txt.includes(lit)).map(([f]) => f);
  return hits.length ? hits.join(', ') : '(składane)';
};

if (args.includes('--klasa')) {
  const rows = [];
  for (const re of seen.values())
    for (const h of classHits(re)) rows.push([whereIs(re), h, re.source]);
  rows.sort((a, b) => a[0].localeCompare(b[0]));
  for (const [plik, h, src] of rows) console.log(`${plik}  ${h}  /${src.slice(0, 140)}/`);
  console.log(
    `Klasa „odstęp, opcjonalny znak, odstęp”: ${rows.length} miejsc w ${new Set(rows.map((r) => r[2])).size} wyrażeniach`,
  );
  process.exit(rows.length > 0 ? 1 : 0);
}

// ── Pomiar ────────────────────────────────────────────────────────────────────────────────────
const now = () => performance.now();
function timeIt(fn) {
  let best = Number.POSITIVE_INFINITY;
  let total = 0;
  for (let i = 0; i < 7 && (i < 2 || total < 40); i++) {
    const t0 = now();
    fn();
    const dt = now() - t0;
    total += dt;
    if (dt < best) best = dt;
    if (dt > SUFIT_MS) break;
  }
  return best;
}
/** Czasy dla kolejnych rozmiarów; zwraca najgorszy stosunek kolejnych par ponad podłogą. */
function series(make, run) {
  const times = [];
  let worst = 0;
  for (const k of SIZES) {
    const s = make(k);
    const t = timeIt(() => run(s));
    times.push(t);
    const n = times.length;
    if (n >= 2 && t >= PODLOGA_MS) worst = Math.max(worst, t / Math.max(times[n - 2], 0.05));
    if (t > SUFIT_MS) {
      // dalej nie mierzymy; jeśli to pierwszy pomiar, wyrażenie i tak jest podejrzane
      if (n === 1) worst = Number.POSITIVE_INFINITY;
      break;
    }
  }
  return { times, worst };
}

function scan(re, s) {
  re.lastIndex = 0;
  let n = 0;
  for (;;) {
    const m = origExec.call(re, s);
    if (m === null) break;
    if (m[0] === '') re.lastIndex++;
    if (++n > 200000) break;
  }
}

const results = { wyrazenia: [], redact: [] };

if (!SKIP_RE) {
  const all = [...seen.values()];
  let i = 0;
  for (const re0 of all) {
    i++;
    if (!JSON_OUT && i % 200 === 0) process.stderr.write(`wyrażenia ${i}/${all.length}\n`);
    const re = new RegExp(re0.source, `${re0.flags.replace(/[gy]/g, '')}g`);
    let lits = null;
    try {
      lits = requiredLiterals(new RegExp(re0.source, re0.flags.replace(/y/g, '')));
    } catch {
      lits = null;
    }
    const prefixes = [''];
    if (lits) for (const l of lits.slice(0, 3)) prefixes.push(l);
    let worst = null;
    for (const [fname, fill] of Object.entries(FILLERS)) {
      for (const p of prefixes) {
        const variants = p
          ? [
              [`${p}+`, (k) => p + fill(k)],
              [`+${p}`, (k) => fill(k) + p],
            ]
          : [['', fill]];
        for (const [vname, make] of variants) {
          // Szybkie sito: po jednym przebiegu dla dwóch mniejszych rozmiarów. Dokładny pomiar
          // (trzy rozmiary, minimum z prób) tylko dla podejrzanych.
          const t0 = now();
          scan(re, make(SIZES[0]));
          const t1 = now();
          scan(re, make(SIZES[1]));
          const ta = t1 - t0;
          const tb = now() - t1;
          if (!(tb > 20 || (tb > 0.3 && tb / Math.max(ta, 0.02) > 6))) continue;
          const r = series(make, (s) => scan(re, s));
          if (!worst || r.worst > worst.worst) worst = { ...r, wejscie: `${vname}${fname}` };
        }
      }
    }
    if (worst && worst.worst > PROG) {
      results.wyrazenia.push({
        zrodlo: re0.source,
        flagi: re0.flags,
        plik: whereIs(re0),
        wejscie: worst.wejscie,
        czasyMs: worst.times.map((t) => +t.toFixed(2)),
        stosunek: +worst.worst.toFixed(1),
      });
    }
  }
}

if (!SKIP_REDACT) {
  for (const [cname, ctx] of Object.entries(CONTEXTS)) {
    for (const [fname, fill] of Object.entries(FILLERS)) {
      const r = series(
        (k) => ctx(fill(k)),
        (s) => redactPII(s),
      );
      const row = {
        kontekst: cname,
        wypelniacz: fname,
        czasyMs: r.times.map((t) => +t.toFixed(1)),
        stosunek: +r.worst.toFixed(1),
      };
      results.redact.push(row);
    }
  }
}

const bad = results.wyrazenia.length + results.redact.filter((r) => r.stosunek > PROG).length;
if (JSON_OUT) {
  console.log(JSON.stringify(results, null, 1));
} else {
  if (!SKIP_RE) {
    console.log(
      `Wyrażenia: ${seen.size} zebranych, ${results.wyrazenia.length} ponad progiem ×${PROG} (rozmiary ${SIZES.join('/')})`,
    );
    for (const w of results.wyrazenia.sort((a, b) => b.stosunek - a.stosunek)) {
      console.log(
        `  ×${w.stosunek}  ${w.czasyMs.join(' / ')} ms  ${w.wejscie}  [${w.plik}]  /${w.zrodlo.slice(0, 160)}/${w.flagi}`,
      );
    }
  }
  if (!SKIP_REDACT) {
    console.log(`redactPII (rozmiary ${SIZES.join('/')}, ms):`);
    for (const r of results.redact.sort((a, b) => b.stosunek - a.stosunek)) {
      const mark = r.stosunek > PROG ? '!!' : '  ';
      console.log(
        `${mark} ×${r.stosunek}  ${r.czasyMs.join(' / ')}  ${r.kontekst} + ${r.wypelniacz}`,
      );
    }
  }
}
process.exitCode = bad > 0 ? 1 : 0;
