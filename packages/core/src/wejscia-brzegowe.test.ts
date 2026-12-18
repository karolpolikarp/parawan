// Publiczne API na wejściach brzegowych: brak tekstu, same odstępy, końce wierszy i twarde spacje,
// skrajne opcje. Wejście innego typu niż napis (liczba, tablica) celowo bez testu: wynik ma wtedy zły
// typ i czeka na decyzję o API (docs/audyt/testy.md, TEST-07).
import { expect, test } from 'vitest';
import {
  describeFindings,
  hasPII,
  redactPII,
  type PiiFinding,
  type RedactOptions,
} from './index.js';

const BOTH: PiiFinding[] = [
  { type: 'EMAIL', count: 1 },
  { type: 'PESEL', count: 1 },
];

test('describeFindings: brak trafień daje pustą listę', () => {
  expect(describeFindings([])).toEqual([]);
});

test('describeFindings: wspólna etykieta kilku typów występuje raz', () => {
  expect(
    describeFindings([
      { type: 'IBAN', count: 1 },
      { type: 'NR-KONTA', count: 2 },
      { type: 'PESEL', count: 1 },
    ]),
  ).toEqual(['numer konta', 'PESEL']);
});

test('describeFindings: kolejność jak na wejściu, liczba wystąpień bez znaczenia', () => {
  expect(
    describeFindings([
      { type: 'IMIE', count: 1 },
      { type: 'DATA-UR', count: 2 },
      { type: 'EMAIL', count: 1 },
    ]),
  ).toEqual(['imię i nazwisko', 'datę urodzenia', 'adres e-mail']);
});

test('describeFindings: przyjmuje listę found z redactPII', () => {
  expect(describeFindings(redactPII('Pan Jan Nowak, PESEL 44051401359').found)).toEqual([
    'PESEL',
    'imię i nazwisko',
  ]);
  expect(describeFindings(redactPII('Wniosek rozpatrzono.').found)).toEqual([]);
});

test.each([
  ['pusty napis', ''],
  ['null', null],
  ['undefined', undefined],
])('brak tekstu (%s): pusty wynik bez trafień, także z opcjami', (_name, input) => {
  // Z JavaScriptu wejście bywa puste mimo typu string (np. textContent elementu bez tekstu).
  const text = input as string;
  const empty = { redacted: '', found: [] };
  expect(redactPII(text)).toEqual(empty);
  expect(redactPII(text, { types: ['PESEL'], masks: { PESEL: '<p>' }, pseudonyms: true })).toEqual(
    empty,
  );
  expect(hasPII(text)).toBe(false);
});

test.each([
  ' ',
  '\t',
  '\n',
  '\r',
  '\r\n',
  '\u00A0',
  '\uFEFF',
  '   \n\n\n   ',
  ' \u00A0\t\r\n \u202F\u2007\n\r',
])('same białe znaki %j wracają bez zmian', (input) => {
  expect(redactPII(input)).toEqual({ redacted: input, found: [] });
  expect(redactPII(input, { pseudonyms: true, masks: { IMIE: '' } }).redacted).toBe(input);
  expect(hasPII(input)).toBe(false);
});

test.each([
  [
    'CRLF i twarda spacja',
    'PESEL\u00A044051401359\r\nmail x@y.pl\r\n',
    'PESEL\u00A0[PESEL]\r\nmail [EMAIL]\r\n',
  ],
  [
    'CRLF i LF w jednym pliku',
    'PESEL 44051401359\r\nmail x@y.pl\nKoniec\r\n',
    'PESEL [PESEL]\r\nmail [EMAIL]\nKoniec\r\n',
  ],
  [
    'puste wiersze na brzegach',
    '\r\n\r\n44051401359\r\nx@y.pl\r\n\r\n',
    '\r\n\r\n[PESEL]\r\n[EMAIL]\r\n\r\n',
  ],
  ['samo CR', 'PESEL 44051401359\rmail x@y.pl\r', 'PESEL [PESEL]\rmail [EMAIL]\r'],
  [
    'znacznik BOM na początku pliku',
    '\uFEFFx@y.pl, PESEL 44051401359',
    '\uFEFF[EMAIL], PESEL [PESEL]',
  ],
  // Nawias kwadratowy z wejścia nie może zostać wzięty za maskę przy przywracaniu odstępów.
  [
    'nawiasy kwadratowe i twarde spacje',
    'a\u00A0[ PESEL\u00A044051401359 [b\u00A0c] mail\u00A0x@y.pl\u00A0]',
    'a\u00A0[ PESEL\u00A0[PESEL] [b\u00A0c] mail\u00A0[EMAIL]\u00A0]',
  ],
])('znaki odstępu poza maskami zostają: %s', (_name, input, want) => {
  expect(redactPII(input)).toEqual({ redacted: want, found: BOTH });
});

// Podpis złamany między imieniem a nazwiskiem: z „\r” przed „\n” bez normalizacji imię zostałoby jawne.
const LETTER =
  'Jan Kowalski\nul. Długa 5/3\n00-950 Warszawa\nPESEL: 44051401359\ntel. 601 234 567\n\n' +
  'Urząd Gminy Łosice\n\nWniosek z dnia 3 marca 2024 r. o wydanie zaświadczenia.\n\nSporządził Adam\nNowak\n';
const LETTER_MASKED =
  '[IMIĘ I NAZWISKO]\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\nPESEL: [PESEL]\ntel. [TELEFON]\n\n' +
  'Urząd Gminy Łosice\n\nWniosek z dnia 3 marca 2024 r. o wydanie zaświadczenia.\n\nSporządził [IMIĘ I NAZWISKO]\n';
const toCrlf = (s: string): string => s.replaceAll('\n', '\r\n');

test('CRLF: pismo z Windows daje ten sam wynik co z LF, każdy koniec wiersza wraca jako CRLF', () => {
  const lf = redactPII(LETTER);
  const crlf = redactPII(toCrlf(LETTER));
  expect(lf.redacted).toBe(LETTER_MASKED);
  expect(crlf.redacted).toBe(toCrlf(LETTER_MASKED));
  expect(crlf.found).toEqual(lf.found);
});

test('twarda spacja: wykrywanie nie zależy od poprzednich wywołań', () => {
  // Globalny wzorzec odstępów pamięta położenie trafienia; bez zerowania drugie wywołanie pominęłoby
  // twarde spacje bliżej początku tekstu.
  const early = 'zam. w\u00A0Krakowie';
  const late = `${'Wniosek rozpatrzono. '.repeat(10)}\u00A0`;
  expect(redactPII(late).redacted).toBe(late);
  expect(redactPII(early).redacted).toBe('zam. w\u00A0[MIEJSCOWOŚĆ]');
  expect(redactPII(early).redacted).toBe('zam. w\u00A0[MIEJSCOWOŚĆ]');
});

test('types: [] oddaje tekst z CRLF, twardymi spacjami i nawiasami bajt w bajt', () => {
  const input = `[uwaga\u00A01]\r\n${toCrlf(LETTER)}[ x@y.pl\u00A0\r\n`;
  expect(redactPII(input, { types: [] })).toEqual({ redacted: input, found: [] });
});

const TWO = 'PESEL 44051401359, mail x@y.pl';
test.each<[string, RedactOptions['masks'], string]>([
  ['pusta maska', { PESEL: '', EMAIL: '<m>' }, 'PESEL , mail <m>'],
  ['maska undefined to maska domyślna', { PESEL: undefined }, 'PESEL [PESEL], mail [EMAIL]'],
  ['brak masek w obiekcie', {}, 'PESEL [PESEL], mail [EMAIL]'],
  // Podmiana w jednym przejściu: wstawiona maska nie może zostać podmieniona drugi raz.
  [
    'maski dwóch typów zamienione miejscami',
    { PESEL: '[EMAIL]', EMAIL: '[PESEL]' },
    'PESEL [EMAIL], mail [PESEL]',
  ],
])('własne maski, %s: zmienia się tylko tekst maski, found bez zmian', (_name, masks, want) => {
  expect(redactPII(TWO, { masks })).toEqual({ redacted: want, found: BOTH });
});

test('pusta maska: tekst złożony z samych danych daje pusty napis, a found mówi, co zniknęło', () => {
  const r = redactPII('44051401359', { masks: { PESEL: '' } });
  expect(r).toEqual({ redacted: '', found: [{ type: 'PESEL', count: 1 }] });
});

test('własne maski z końcem wiersza i pusta maska nie psują CRLF tekstu', () => {
  const masks = { PESEL: '', EMAIL: '<a\nb>' };
  expect(redactPII('PESEL 44051401359\r\nmail x@y.pl\r\nKoniec\r\n', { masks }).redacted).toBe(
    'PESEL \r\nmail <a\nb>\r\nKoniec\r\n',
  );
});

test('maska typu spoza types nic nie zmienia', () => {
  expect(redactPII(TWO, { types: ['EMAIL'], masks: { PESEL: '<p>' } })).toEqual({
    redacted: 'PESEL 44051401359, mail [EMAIL]',
    found: [{ type: 'EMAIL', count: 1 }],
  });
});

test('powtórzony typ w types liczy się raz, a pola opcji równe undefined to brak opcji', () => {
  expect(redactPII(TWO, { types: ['PESEL', 'PESEL'] })).toEqual({
    redacted: 'PESEL [PESEL], mail x@y.pl',
    found: [{ type: 'PESEL', count: 1 }],
  });
  expect(redactPII(TWO, { types: undefined, masks: undefined, pseudonyms: undefined })).toEqual({
    redacted: 'PESEL [PESEL], mail [EMAIL]',
    found: BOTH,
  });
});
