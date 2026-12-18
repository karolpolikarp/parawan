// Wzorce „odstęp, opcjonalny znak, odstęp” (Backlog 10). Dwa kwantyfikatory bez górnej granicy nad
// odstępem, a między nimi tylko elementy opcjonalne („[ \t]*,?[ \t]*”), dzielą długi ciąg spacji na
// k sposobów: każde nieudane dopasowanie kosztuje k² kroków już od jednej pozycji startu, a wzorzec
// z trzema takimi kwantyfikatorami k³. redactPII przykłada większość z nich do krótkich okien, więc
// całość zostawała liniowa, ale wzorzec użyty kiedyś na całym tekście zawiesiłby kartę.
// Zapis bez tej wady: „[ \t]*(?:,[ \t]*)?” (ten sam język, ta sama kolejność prób).
// Sonda całych wyrażeń i redactPII: scripts/perf/sonda-odstepow.mjs.
import { expect, test } from 'vitest';
// @ts-expect-error — brak pliku deklaracji dla modułu .mjs (skrypt benchmarku)
import { buildDataset } from '../../../scripts/benchmark/dataset.mjs';
import { classHits } from '../../../scripts/perf/klasa-odstepow.mjs';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

/** Wyrażenia, które redactPII wykonuje na tekstach (literały i składane w kodzie). */
function executedPatterns(texts: string[]): RegExp[] {
  const seen = new Map<string, RegExp>();
  const orig = RegExp.prototype.exec;
  RegExp.prototype.exec = function exec(this: RegExp, s: string) {
    // klucz bez wyrażeń (podmienione exec wołałoby samo siebie)
    const k = `${this.source}\u0000${[...this.flags].filter((c) => c !== 'g' && c !== 'y').join('')}`;
    if (!seen.has(k)) seen.set(k, this);
    return orig.call(this, s);
  };
  try {
    for (const t of texts) redactPII(t);
  } finally {
    RegExp.prototype.exec = orig;
  }
  return [...seen.values()];
}

const FILL = ['   ', ' , ', ' : ', '\t\t', ' \n ', ' r. , ', ' - '];
const CONTEXTS = [
  'PESEL:',
  'ul.',
  'tel.',
  '| --- |',
  'Pan',
  'gmina',
  'Zalecenia',
  'NIP',
  'z siedzibą w Gdańsku',
  'z trudem',
];
const texts = [
  ...buildDataset().cases.map((c: { text: string }) => c.text),
  ...CONTEXTS.flatMap((ctx) =>
    FILL.map((f) => `Jan Kowalski ${ctx}${f}Anna Nowak, ${ctx}${f}12-345 Kraków\n${ctx}${f}x`),
  ),
  'Pacjent porusza się z trudem   po domu na wózku.',
  'Data i miejsce urodzenia:  12.04.1985 r. ,  Kielce',
  'Telefon 601 234 567 , 50 zł',
  'OPINIA\nImię i nazwisko ucznia: Szymon Kaczor\n\nZalecenia dla rodzica\nCodzienne czytanie, kontynuacja leczenia psychiatrycznego.',
  '| Imię | PESEL |\n| --- | --- |\n| Jan Kowalski | 85010112345 |',
];
const patterns = executedPatterns(texts);

test(
  'rdzeń nie ma wzorców „odstęp, opcjonalny znak, odstęp”',
  () => {
    expect(patterns.length).toBeGreaterThan(1500);
    const hits = patterns.flatMap((re) =>
      classHits(re).map((h: string) => `${h}  /${re.source.slice(0, 80)}/`),
    );
    expect(hits).toEqual([]);
  },
  LIMIT_TESTU_CZASU,
);

/** Wyrażenie rdzenia po fragmencie źródła (dokładnie jedno). */
function pattern(fragment: string): RegExp {
  const found = patterns.filter((re) => re.source.includes(fragment));
  expect(
    found.map((re) => re.source.slice(0, 80)),
    fragment,
  ).toHaveLength(1);
  return found[0];
}

// Najgorsze przypadki sprzed poprawki (jedna pozycja startu, wejście 4 razy dłuższe): etykieta
// jednostki administracyjnej ×57 (k³), ogon etykiety kontaktu, wiersz rozdzielający tabeli Markdown,
// kwota po numerze telefonu i czasownik po dacie urodzenia ×14–16 (k²).
const WORST: Array<[string, (n: number) => string]> = [
  ['(?:powiat\\w*|gmin[aęyą]|województw', (n) => `gmina${' '.repeat(n)}x`],
  ['(?:tel(?:efon)?|nr|numer|e-?mail|mail)\\.?[ \\t:.-]*)+$', (n) => `${' '.repeat(n)}x`],
  ['-{3,}:?[ \\t]*\\|(?:', (n) => `${' '.repeat(n)}x`],
  ['(?:,\\d{1,2}(?!\\d)[ \\t\\u00A0\\u2009\\u202F]*)?(?:(?:PLN', (n) => `${' '.repeat(n)}x`],
  ['[ \\t,]*|,[ \\t,]*)?(?:się[ \\t]+)?\\p{Ll}{2,}(?:ł|ła', (n) => `${'\t'.repeat(n)}x`],
  ['zaleceni[ae](?:[ \\t]+[^\\n:]{0,39}', (n) => `zalecenia${' '.repeat(n)}x`],
  ['([ \\t]*[;|,][ \\t]*|[ \\t]+)$', (n) => `Jan${'\t'.repeat(n)}x`],
];

test.each(WORST)(
  'wzorzec „%s” liniowy na długim odstępie',
  (fragment, make) => {
    const re = pattern(fragment);
    const sticky = new RegExp(re.source, `${re.flags.replace(/[gy]/g, '')}y`);
    const time = (s: string): number => {
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) {
        sticky.lastIndex = 0;
        sticky.exec(s);
      }
      return performance.now() - t0;
    };
    time(make(200));
    const [t1, t4] = bestTimes(time, make(2000), make(8000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);
