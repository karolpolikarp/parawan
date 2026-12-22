// Wynik redactPII zależy tylko od tekstu i opcji, a nie od tego, co ten sam proces redagował wcześniej.
// Rdzeń trzyma na poziomie modułów stan, który mógłby przejść do kolejnego wywołania: wyrażenia z flagą g
// (lastIndex), cechy całego pisma zapamiętane dla ostatniego tekstu (passes/health.ts, passes/sensitive.ts,
// guards/institution-contact.ts) i słowniki budowane przy pierwszym użyciu. Aplikacja i CLI w trybie --jsonl
// wołają redactPII wiele razy w jednym procesie, więc przeciek takiego stanu zostawiłby w drugim piśmie
// jawną daną, a testy z jednym pismem na raz by tego nie pokazały.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import { redactPII, type PiiType, type RedactionResult, type RedactOptions } from './index.js';
import { LIMIT_TESTU_CZASU } from './pomiar-czasu.js';

// Pary pism z tym samym zdaniem, w których o zakryciu rozstrzyga cecha całego pisma (pole osoby, PESEL,
// nazwa gminy). Cecha zapamiętana z poprzedniego pisma dałaby w drugim odwrotny wynik. Oczekiwania są
// wpisane wprost, więc łapią też pamięć, która nigdy się nie odświeża.
const mail = (sender: string, address: string): string =>
  `${sender}\n\nInformacja dla mieszkańców\nOdpady zmieszane odbiera się w środy.\n` +
  `Pojemniki wystawia się przed posesję.\nHarmonogram wisi na tablicy.\nKontakt: ${address}`;

const PAIRS: ReadonlyArray<
  readonly [name: string, ...docs: ReadonlyArray<readonly [text: string, redacted: string]>]
> = [
  [
    'miejscowość urzędu a domena skrzynki',
    [
      mail('WÓJT GMINY FIRLEJ\nul. Rynek 1, 21-136 Firlej', 'podatki@firlej.example.pl'),
      mail('WÓJT GMINY FIRLEJ\nul. Rynek 1, 21-136 Firlej', 'podatki@firlej.example.pl'),
    ],
    [
      mail('ZARZĄD SPÓŁDZIELNI', 'podatki@firlej.example.pl'),
      mail('ZARZĄD SPÓŁDZIELNI', '[EMAIL]'),
    ],
  ],
  [
    'karta pacjenta',
    [
      'Pacjent: Jan Kowalski\n\nZgłasza duszność.',
      'Pacjent: [IMIĘ I NAZWISKO]\n\nZgłasza [DANE O ZDROWIU].',
    ],
    [
      'Adresat: Jan Kowalski\n\nZgłasza duszność.',
      'Adresat: [IMIĘ I NAZWISKO]\n\nZgłasza duszność.',
    ],
  ],
  [
    'pole objawów w druku osoby',
    ['PESEL: 44051401359\n\nObjawy: duszność', 'PESEL: [PESEL]\n\nObjawy: [DANE O ZDROWIU]'],
    ['Wzór\n\nObjawy: duszność', 'Wzór\n\nObjawy: duszność'],
  ],
  [
    'stan zdrowia w druku osoby',
    [
      'PESEL: 44051401359\n\nStan zdrowia: duszność',
      'PESEL: [PESEL]\n\nStan zdrowia: [DANE O ZDROWIU]',
    ],
    ['Wzór\n\nStan zdrowia: duszność', 'Wzór\n\nStan zdrowia: duszność'],
  ],
  [
    'zalecenia w opinii o osobie i w pustym druku',
    [
      'Imię i nazwisko ucznia: Szymon Kaczor\n\nZalecenia dla rodzica\nKontynuacja leczenia psychiatrycznego.',
      'Imię i nazwisko ucznia: [IMIĘ I NAZWISKO]\n\nZalecenia dla rodzica\nKontynuacja [DANE O ZDROWIU].',
    ],
    [
      'Imię i nazwisko ucznia: ______\n\nZalecenia dla rodzica\nKontynuacja leczenia psychiatrycznego.',
      'Imię i nazwisko ucznia: ______\n\nZalecenia dla rodzica\nKontynuacja leczenia psychiatrycznego.',
    ],
  ],
  [
    'punkt orzeczenia',
    [
      'PESEL: 44051401359\n\nZespół orzeka, że:\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności',
      'PESEL: [PESEL]\n\nZespół orzeka, że:\n1. jest zaliczona do [DANE O ZDROWIU]',
    ],
    [
      'Wzór\n\nZespół orzeka, że:\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności',
      'Wzór\n\nZespół orzeka, że:\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności',
    ],
  ],
  [
    'środek karny',
    [
      'PESEL: 44051401359\n\nŚrodki karne: zakaz prowadzenia pojazdów',
      'PESEL: [PESEL]\n\nŚrodki karne: [DANE SZCZEGÓLNE]',
    ],
    [
      'Wzór\n\nŚrodki karne: zakaz prowadzenia pojazdów',
      'Wzór\n\nŚrodki karne: zakaz prowadzenia pojazdów',
    ],
  ],
  [
    'inicjał osoby nazwanej w piśmie',
    [
      'Wnioskodawczyni: Irena Kowalczyk. Dzwoniła p. K. w sprawie syna.',
      'Wnioskodawczyni: [IMIĘ I NAZWISKO]. Dzwoniła p. [IMIĘ I NAZWISKO] w sprawie syna.',
    ],
    [
      'Wnioskodawczyni: Irena Nowak. Dzwoniła p. K. w sprawie syna.',
      'Wnioskodawczyni: [IMIĘ I NAZWISKO]. Dzwoniła p. K. w sprawie syna.',
    ],
  ],
  [
    // Trafienie dalej w pierwszym tekście niż w drugim: szukanie, które nie zaczyna od zera, drugie pominie.
    'twarda spacja i koniec wiersza z Windows',
    [
      'Zażalenie na postanowienie z 3 maja.\r\nPani Anna Nowak wnosi o zmianę.',
      'Zażalenie na postanowienie z 3 maja.\r\nPani [IMIĘ I NAZWISKO] wnosi o zmianę.',
    ],
    ['Pani Anna\u00a0Nowak wnosi o zmianę.', 'Pani [IMIĘ I NAZWISKO] wnosi o zmianę.'],
  ],
];

test.each(PAIRS)('cecha pisma nie przechodzi na następne: %s', (_name, ...docs) => {
  for (const [text, redacted] of [...docs, ...docs])
    expect(redactPII(text).redacted).toBe(redacted);
});

const TEST_DATA = join(dirname(fileURLToPath(import.meta.url)), '../../../test-data');
type Doc = readonly [name: string, text: string];
const load = (path: string): Doc => [path, readFileSync(join(TEST_DATA, path), 'utf8')];

// Pisma z różnych serii, tylko części robocze.
const DOCS: Doc[] = [
  'anonimizator-testy/txt/09_pelnomocnictwo.txt',
  'seria-2/robocza/txt/s2_email_03.txt',
  'seria-2/robocza/txt/s2_email_04.txt',
  'seria-2/robocza/txt/s2_formularz_05.txt',
  'seria-2/robocza/txt/s2_nieformalne_01.txt',
  'seria-2/robocza/txt/s2_ocr_04.txt',
  'seria-2/robocza/txt/s2_tabele_03.txt',
  'seria-3/robocza/txt/s3_budownictwo_01.txt',
  'seria-3/robocza/txt/s3_zamowienia-umowy_04.txt',
  'seria-4/robocza/txt/s4_praca-z-ai_02.txt',
  'seria-4/robocza/txt/s4_sad-opieka_05.txt',
  'seria-5/robocza/txt/s5_mieszkania_01.txt',
  'seria-5/robocza/txt/s5_prawa-pacjenta_05.txt',
].map(load);

type Redact = (input: string, options?: RedactOptions) => RedactionResult;

/** Rdzeń wczytany od nowa: moduły z pustą pamięcią, jak w nowym procesie. */
async function freshRedact(): Promise<Redact> {
  vi.resetModules();
  const fresh = (await import('./index.js')).redactPII;
  expect(fresh).not.toBe(redactPII);
  return fresh;
}

test(
  'kolejność pism i powtórzenie wywołania nie zmieniają wyniku',
  async () => {
    const run = (redact: Redact, docs: Doc[]) =>
      Object.fromEntries(docs.map(([name, text]) => [name, redact(text)]));
    const redact = await freshRedact();
    const forward = run(redact, DOCS);

    // Porównanie ma sens tylko wtedy, gdy przebiegi ze stanem coś w tych pismach zakrywają.
    const types = new Set(Object.values(forward).flatMap((r) => r.found.map((f) => f.type)));
    const stateful: PiiType[] = ['ADRES', 'DANE-SZCZEGOLNE', 'EMAIL', 'IMIE', 'LOGIN', 'ZDROWIE'];
    expect([...types]).toEqual(expect.arrayContaining(stateful));

    expect(run(redact, DOCS)).toEqual(forward);
    expect(run(await freshRedact(), [...DOCS].reverse())).toEqual(forward);
  },
  LIMIT_TESTU_CZASU,
);

// Aplikacja redaguje to samo pismo od nowa po każdej zmianie ustawień, a pamięć kluczowana samym tekstem
// nie odróżnia takich wywołań. Wariant bez osób stoi na początku, żeby raz biegł przed pozostałymi, a raz
// po nich: w środku pamięć z wariantu z osobami dałaby w obu kierunkach ten sam zły wynik.
const VARIANTS: ReadonlyArray<readonly [name: string, options: RedactOptions | undefined]> = [
  ['bez osób', { types: ['EMAIL', 'TELEFON', 'ADRES', 'ZDROWIE'] }],
  ['domyślnie', undefined],
  ['etykiety osób', { pseudonyms: true }],
  ['własne maski', { masks: { IMIE: '<osoba>', ZDROWIE: '<zdrowie>' } }],
];

test(
  'opcje poprzedniego wywołania nie zmieniają wyniku tego samego pisma',
  async () => {
    const docs: Doc[] = [
      // O skrzynce komórki urzędu rozstrzyga osoba przed nią, a tę widać tylko z włączonym typem IMIE.
      ['skrzynka', 'Wydział Finansowy, Krystyna Gibas, biuro@remex.example.pl'],
      load('seria-2/robocza/txt/s2_email_03.txt'),
      load('seria-4/robocza/txt/s4_praca-z-ai_02.txt'),
      load('seria-5/robocza/txt/s5_mieszkania_01.txt'),
    ];
    const run = (redact: Redact, variants: typeof VARIANTS) =>
      docs.map(([, text]) =>
        Object.fromEntries(variants.map(([name, options]) => [name, redact(text, options)])),
      );
    const there = run(await freshRedact(), VARIANTS);
    const back = run(await freshRedact(), [...VARIANTS].reverse());
    expect(back).toEqual(there);
    for (const results of there) {
      const texts = Object.values(results).map((r) => r.redacted);
      expect(new Set(texts).size).toBe(VARIANTS.length);
    }
  },
  LIMIT_TESTU_CZASU,
);
