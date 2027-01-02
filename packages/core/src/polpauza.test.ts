// Numer zapisany z półpauzą (U+2013) zamiast łącznika dostaje tę samą maskę co z łącznikiem, a zakresy
// i zwykłe liczby z półpauzą zostają bez zmian. Dane fikcyjne.
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const red = (s: string): string => redactPII(s).redacted;

test.each([
  // telefon
  ['tel. 600-700-800', 'tel. [TELEFON]'],
  ['Proszę dzwonić: 600-700-800.', 'Proszę dzwonić: [TELEFON].'],
  ['600-700-800', '[TELEFON]'],
  ['tel. 600 - 700 - 800', 'tel. [TELEFON]'],
  ['tel. (22) 843-21-09, 22 843-21-10', 'tel. [TELEFON], [TELEFON]'],
  ['Telefon: 600700-800', 'Telefon: [TELEFON]'],
  ['kontakt telefoniczny pod numerem 647-271-263', 'kontakt telefoniczny pod numerem [TELEFON]'],
  ['+48 600-700-800', '[TELEFON]'],
  ['+44 20-7946-0958', '[TELEFON]'],
  // NIP
  ['NIP 526-000-12-46', 'NIP [NIP]'],
  ['526-000-12-46', '[NIP]'],
  ['526-00-01-246', '[NIP]'],
  ['NIP: PL-526-000-12-46', 'NIP: [NIP]'],
  ['NIP 526-000-12-47', 'NIP [NIP]'], // zła suma, silna etykieta
  ['NIP: 5260-0012-46', 'NIP: [NIP]'],
  // kod pocztowy
  ['00-950 Warszawa', '[KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ['ul. Lipowa 5, 31-120 Kraków', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ['ul. Leśna 5\n32-051 Wielkie Drogi', '[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ['Golemki 58, 39-215 Czarna', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ['kod pocztowy: 31-120', 'kod pocztowy: [KOD-POCZTOWY]'],
  // PESEL
  ['PESEL 440514-01359', 'PESEL [PESEL]'],
  ['PESEL: 44-05-14-01359', 'PESEL: [PESEL]'],
  ['PESEL 440514 - 01359', 'PESEL [PESEL]'],
  // REGON
  ['REGON 123-456-785', 'REGON [REGON]'],
  ['REGON: 12345678-5', 'REGON: [REGON]'],
  // konto
  ['konto 61-1090-1014-0000-0712-1981-2874', 'konto [NR-KONTA]'],
  ['PL61-1090-1014-0000-0712-1981-2874', '[NR-KONTA]'],
  ['DE89-3704-0044-0532-0130-00', '[NR-KONTA]'],
  // dowód osobisty
  ['dowód osobisty ABS-123456', 'dowód osobisty [NR-DOWODU]'],
  ['dowodem osobistym nr ABA-300000', 'dowodem osobistym nr [NR-DOWODU]'],
])('półpauza jak łącznik: %j', (hyphen, want) => {
  expect(red(hyphen)).toBe(want);
  const dash = red(hyphen.replaceAll('-', '–'));
  expect(dash).toBe(want);
  expect(red(dash)).toBe(want);
});

test.each([
  'w latach 2010–2015',
  'lata 2010–2015–2020',
  'kwota 100–200 zł',
  'kwota 120 000–150 000 zł',
  'telefon kosztuje 120 300–400 zł',
  's. 120–135',
  'strony 12–120',
  'art. 10–12 ustawy',
  'godz. 8–16',
  'tel. czynny w godz. 8–16, 8:00–15:00',
  'budynki nr 7–9',
  'od 10–120 Osób',
  '12–150 Uczestników',
  'uczniów 10–120 Szkoła',
  'Tabela 5, 10–120 Uczestnicy',
  'Poziom 2\n31–100 Dobry',
  'wartości 100–200–300',
  'wymiary 600–700–800 mm',
  'progi 200–300–400 zł',
  '10–120\t15–200\t20–300',
  '| 12–150 | 60–100 | 100–200 |',
  'Zmiana +600 000–700 000',
  '+10–15 °C',
  'data 2024–05–12',
  'ISBN 978–83–01–00000–1',
  'zamówienie FV–600–700–800',
  'PESEL w latach 2010–2015',
  '440514–01358', // układ PESEL ze złą sumą i bez etykiety
])('zakres i zwykła liczba bez zmian: %j', (input) => {
  expect(redactPII(input)).toEqual({ redacted: input, found: [] });
});

test('poza maskami zostają półpauzy z oryginału, także przy innych nietypowych znakach', () => {
  const want =
    'Pani [IMIĘ I NAZWISKO] – [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ] – tel. [TELEFON] – lata 2010–2015 😀 s. 8–16';
  const input =
    'Pani Anna Nowak – ul. Lipowa 7–9, 00–950 Warszawa – tel. 600–700–800 – lata 2010–2015 😀 s. 8–16';
  expect(red(input)).toBe(want);
  expect(red(want)).toBe(want);
  expect(red(`${input}\u00A0–\u00AD koniec`)).toBe(`${want}\u00A0–\u00AD koniec`);
});

test('półpauza w numerze obok liter zapisanych kodem JSON', () => {
  const S = String.raw;
  for (const [input, want] of [
    [
      S`{"opis": "Zg\u0142osi\u0142 Jan Kwa\u015Bniewski, tel. 600–700–800, lata 2010–2015"}`,
      S`{"opis": "Zg\u0142osi\u0142 [IMIĘ I NAZWISKO], tel. [TELEFON], lata 2010–2015"}`,
    ],
    [
      S`{"nazwisko": "G\u017ceg\u017c\u00f3\u0142ka", "pesel": "440514–01359"}`,
      '{"nazwisko": "[IMIĘ I NAZWISKO]", "pesel": "[PESEL]"}',
    ],
  ]) {
    expect(red(input)).toBe(want);
    expect(red(want)).toBe(want);
  }
});

test('numer, którego przebiegi nie zakryły, wraca z półpauzą', () => {
  // Sam układ dowodu ze złą sumą i NIP ze złą sumą bez etykiety zostają jawne, jak z łącznikiem.
  for (const s of ['kod ABA–300000', 'pozycja 526–000–12–47']) expect(red(s)).toBe(s);
});

test.each([
  ['zakresy', '2010–2015, 10–120 i 8–16, '],
  ['etykiety i numery', 'tel. 600 700–800, NIP 526–000–12–46, ul. Lipowa 5, 12–150 x '],
  ['długi ciąg cyfr po etykiecie', 'tel. 1 2–3 4 5–6 7 8 9 '],
])(
  'czas rośnie liniowo z liczbą półpauz: %s',
  (_n, part) => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    const [t1, t4] = bestTimes(time, part.repeat(300), part.repeat(1200), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);
