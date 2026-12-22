#!/usr/bin/env node
/**
 * CLI anonimizatora: czyta tekst z plików lub stdin, pisze zredagowany tekst na stdout.
 * Statystyki (co zamaskowano) idą na stderr, żeby nie mieszać ich z wynikiem w potokach.
 *
 *   anonimizator plik.txt                # wynik na stdout
 *   anonimizator plik.txt --out czysty.txt
 *   type dokument.txt | anonimizator     # wiersz polecenia cmd; w PowerShell plik podaje się
 *                                        # jako argument (dlaczego: główny README repo)
 *   cat dokument.txt | anonimizator      # (Linux/macOS)
 *   anonimizator plik.txt --cicho        # bez statystyk na stderr
 *   anonimizator --jsonl --bez-tekstu    # most dla wywołań programowych, patrz niżej
 */

import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { redactPII, describeFindings } from '../dist/index.js';
import { odczytajTekst } from './odczyt.js';

const HELP = `anonimizator: lokalna redakcja polskich danych osobowych (PII)

Użycie:
  anonimizator [plik...]           zredaguj pliki, wynik na stdout
  anonimizator --out wynik.txt     zapisz wynik do pliku zamiast stdout
  anonimizator --osoby             rozróżniaj osoby: [OSOBA-A], [OSOBA-B]…
  anonimizator --cicho             nie wypisuj statystyk na stderr
  anonimizator --jsonl             tryb mostu: stdin/stdout linia-po-linii, patrz niżej
  anonimizator --bez-tekstu        z --jsonl: nie odsyłaj zredagowanego tekstu
  anonimizator --help              ta pomoc

Bez argumentów czyta ze stdin. Nic nie jest wysyłane przez sieć,
cała redakcja odbywa się lokalnie.

Czyta zwykły tekst w UTF-8, UTF-16 albo Windows-1250, zapisuje w UTF-8.
O zgadywanym kodowaniu i uszkodzonych znakach ostrzega na stderr, także
z --cicho. Pliki .docx, .pdf i inne nietekstowe: komunikat i kod wyjścia 1.

Tryb --jsonl (dla wywołań programowych, proces trwały):
  na stdin jedna linia JSON na tekst:  {"id": 0, "text": "..."}
  na stdout jedna linia JSON na odpowiedź, w tej samej kolejności:
    {"id": 0, "found": [{"type": "PESEL", "count": 1}, ...]}
    (albo {"id": 0, "redacted": "...", "found": [...]} bez --bez-tekstu)
  Proces kończy się, gdy stdin się zamknie. Wydania bez --jsonl kończą się
  natychmiast kodem wyjścia 2 (nieznana opcja).`;

// Kopia apps/web/src/plural.ts: rdzeń nie eksportuje helperów UI.
function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10;
  const h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

const args = process.argv.slice(2);
const files = [];
let outPath = null;
let quiet = false;
let pseudonyms = false;
let jsonl = false;
let omitText = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--help' || a === '-h') {
    console.log(HELP);
    process.exit(0);
  } else if (a === '--out' || a === '-o') {
    outPath = args[++i];
    if (!outPath) {
      console.error('Błąd: --out wymaga ścieżki pliku.');
      process.exit(2);
    }
  } else if (a === '--cicho' || a === '-q' || a === '--quiet') {
    quiet = true;
  } else if (a === '--osoby' || a === '--pseudonimy') {
    pseudonyms = true;
  } else if (a === '--jsonl') {
    jsonl = true;
  } else if (a === '--bez-tekstu') {
    omitText = true;
  } else if (a.startsWith('-')) {
    // Kod 2 jest kontraktem: most rozpoznaje po nim wydanie bez --jsonl.
    console.error(`Nieznana opcja: ${a}\n`);
    console.error(HELP);
    process.exit(2);
  } else {
    files.push(a);
  }
}

// Odbiorca może zamknąć potok przed końcem wyniku (np. `| head`): to nie awaria, więc bez komunikatu.
process.stdout.on('error', (err) => {
  if (err.code !== 'EPIPE') console.error(`Błąd zapisu: ${err.message}`);
  process.exit(1);
});

if (jsonl) {
  // Proces trwały: linia JSON na wejściu = linia JSON na wyjściu, w tej samej kolejności
  // (bez kosztu startu Node przy każdym tekście).
  const answer = (line) => {
    if (!line.trim()) return;
    // Zły wiersz nie może zabić procesu: odpowiedź z "error" trzyma kolejność 1:1,
    // a id oddajemy, jeśli dało się je odczytać.
    let id = null;
    try {
      const req = parseLine(line);
      id = req?.id ?? null;
      const text = req?.text ?? '';
      if (typeof text !== 'string') throw new TypeError('pole "text" musi być napisem');
      const { redacted, found } = redactPII(text, { pseudonyms });
      const res = omitText ? { id, found } : { id, redacted, found };
      process.stdout.write(jsonLine(res));
    } catch (err) {
      process.stdout.write(jsonLine({ id, error: err.message }));
    }
  };
  // Podział własny, nie przez node:readline: readline dzieli też na U+2028 i U+2029, które są
  // dozwolone wewnątrz napisu JSON.
  let rest = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    const lines = chunk.split('\n');
    lines[0] = rest + lines[0];
    rest = lines.pop();
    lines.forEach(answer);
  });
  // Bez process.exit: proces kończy się sam po wysłaniu odpowiedzi, które czekają w buforze stdout.
  process.stdin.on('end', () => answer(rest));
} else {
  main();
}

// U+0085, U+2028 i U+2029 są w JSON dozwolone, ale node:readline i Pythonowe splitlines() dzielą na nich
// wiersze, więc u odbiorcy rozcięłyby odpowiedź. Po odczytaniu JSON-a treść jest ta sama.
function jsonLine(value) {
  const escaped = JSON.stringify(value).replace(
    /[\u0085\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `${escaped}\n`;
}

// Komunikat JSON.parse cytuje początek wiersza, czyli surowy tekst pisma.
function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    throw new SyntaxError('wiersz nie jest poprawnym JSON-em');
  }
}

function main() {
  const wczytaj = (zrodlo, nazwa) => {
    const bajty = readFileSync(zrodlo);
    let odczyt;
    try {
      odczyt = odczytajTekst(bajty);
    } catch (err) {
      throw new Error(`${nazwa}: ${err.message}`);
    }
    return { nazwa, ...odczyt };
  };

  let wejscia;
  try {
    wejscia = files.length > 0 ? files.map((f) => wczytaj(f, f)) : [wczytaj(0, 'stdin')];
  } catch (err) {
    console.error(`Błąd odczytu: ${err.message}`);
    process.exit(1);
  }
  for (const { nazwa, info, uwaga } of wejscia) {
    if (info && !quiet) console.error(`${nazwa}: ${info}`);
    if (uwaga) console.error(`Uwaga: ${nazwa}: ${uwaga}`); // także z --cicho: to nie statystyka
  }
  const input = wejscia.map((w) => w.tekst).join('\n');

  const { redacted, found } = redactPII(input, { pseudonyms });

  if (outPath) {
    try {
      writeFileSync(outPath, redacted, 'utf8');
    } catch (err) {
      console.error(`Błąd zapisu: ${err.message}`);
      process.exit(1);
    }
  } else {
    process.stdout.write(redacted);
  }

  if (!quiet) {
    if (found.length === 0) {
      console.error('Nie wykryto danych osobowych.');
    } else {
      const total = found.reduce((s, f) => s + f.count, 0);
      console.error(`Zamaskowano ${total} ${plural(total, 'wystąpienie', 'wystąpienia', 'wystąpień')}: ${describeFindings(found).join(', ')}.`);
    }
  }
}
