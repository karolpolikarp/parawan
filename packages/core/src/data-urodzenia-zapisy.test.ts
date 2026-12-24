// Data urodzenia w rzadszych zapisach: półpauza, odstępy po kropkach, miesiąc rzymski z kropkami, zapis
// od roku z kropką, ukośnikiem i odstępami, kropka przed nazwą miesiąca. Zakryta w całości za kotwicą urodzenia, w tabeli i pod kluczem XML/JSON.
// Bez kotwicy, przy niepoprawnym dniu lub miesiącu, w progu z przepisu i w zakresie lat zostaje jawna.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';

const M = '[DATA-URODZENIA]';
const red = (s: string): string => redactPII(s).redacted;

const ZAPISY = [
  '1982–11–17',
  '17–11–1982',
  '17–11–82',
  '17 – 11 – 1982',
  '17—11—1982',
  '17−11−1982',
  '12. 03. 1980',
  '12.03. 1980',
  '5. 3. 1980',
  '1982.11.17',
  '1982.3.7',
  '1982. 11. 17',
  '1982/11/17',
  '1982-3-7',
  '5.XI.1980',
  '5. XI. 1980',
  '05.xii.1980',
  '5-XI-1980',
  '5/IV/1980',
  '1982-XI-17',
  '1982 11 17',
  '1982 - 11 - 17',
  '1982 – 11 – 17',
  '12. marca 1980',
  '1. lipca 1980',
  '1 lipca 1980',
  '17 listopada 1980',
  '17 LISTOPADA 1980',
  '3 lutego 1980',
  'October 5, 1980',
];

describe.each(ZAPISY)('zapis %s', (d) => {
  test.each([
    ['ur.', `Strona ur. ${d} r.`, `Strona ur. ${M} r.`],
    ['urodzony', `Strona, urodzony ${d} r.`, `Strona, urodzony ${M} r.`],
    ['urodzona dnia', `Strona, urodzona dnia ${d}.`, `Strona, urodzona dnia ${M}.`],
    ['etykieta', `Data urodzenia: ${d}`, `Data urodzenia: ${M}`],
    ['następny wiersz', `Data urodzenia\n${d} (wg aktu)`, `Data urodzenia\n${M} (wg aktu)`],
    [
      'XML',
      `<dataUrodzenia>${d}</dataUrodzenia><dataWpisu>${d}</dataWpisu>`,
      `<dataUrodzenia>${M}</dataUrodzenia><dataWpisu>${d}</dataWpisu>`,
    ],
    ['atrybut XML', `<o dataUrodzenia="${d}" lp="1"/>`, `<o dataUrodzenia="${M}" lp="1"/>`],
    [
      'JSON',
      `{"birthDate": "${d}", "createdAt": "${d}"}`,
      `{"birthDate": "${M}", "createdAt": "${d}"}`,
    ],
    [
      'CSV',
      `Lp.;Data urodzenia;Data wpisu\n1;${d};${d}\n2;${d};${d}`,
      `Lp.;Data urodzenia;Data wpisu\n1;${M};${d}\n2;${M};${d}`,
    ],
    [
      'Markdown',
      `| Data urodzenia | Data wpisu |\n|---|---|\n| ${d} | ${d} |`,
      `| Data urodzenia | Data wpisu |\n|---|---|\n| ${M} | ${d} |`,
    ],
  ])('%s', (_n, input, want) => {
    const out = red(input);
    expect(out).toBe(want);
    expect(red(out)).toBe(out);
  });
});

test.each([
  ['Data i miejsce urodzenia: Kielce, 17–11–1982', `Data i miejsce urodzenia: [MIEJSCOWOŚĆ], ${M}`],
  ['pacjent ur 5.XI.1980', `pacjent ur ${M}`],
  [
    'W związku z urodzeniem syna w dniu 12. 03. 2026 r. wnoszę o urlop.',
    `W związku z urodzeniem syna w dniu ${M} r. wnoszę o urlop.`,
  ],
  ['Data urodzenia (dd–mm–rrrr): 17–11–1982', `Data urodzenia (dd–mm–rrrr): ${M}`],
  // data w kolumnie urodzenia potwierdza osobę spoza słownika w tym samym wierszu
  [
    'Imię i nazwisko;Data urodzenia\nZych Natan;1982–11–17',
    `Imię i nazwisko;Data urodzenia\n[IMIĘ I NAZWISKO];${M}`,
  ],
])('inna kotwica: %j', (input, want) => {
  expect(red(input)).toBe(want);
  expect(red(want)).toBe(want);
});

test.each([
  // bez kotwicy urodzenia
  'Umowa z 1982.11.17 obowiązuje.',
  'Decyzja z dnia 12. 03. 1980 r.',
  'Pismo z 5.XI.1980 r.',
  'Protokół z 17–11–2019.',
  'Dyżur 5.XI.2024 w godz. 8–16',
  'Dyżur. 12. 03. 2024 bez zmian',
  'Dyżur 5.11.2024 w godz. 8–16',
  'Dyżur. 5.11.2024 bez zmian',
  'Dyżur 12 marca 2024 r.',
  // wiersz statystyki, nie data
  'Rok ur. 1982 11 23',
  'Dzieci ur. 2019 11 12',
  'Grupa ur. 2019 11 12 14',
  'Grupa ur. 2019 - 11 - 12 osób',
  'Zebranie 12. marca 1980 r.',
  // progi w przepisach
  'Ubezpieczonym urodzonym 1.01.1953 r. lub później przysługuje emerytura.',
  'Ubezpieczonym urodzonym 1. 01. 1953 r. lub później przysługuje emerytura.',
  'Kobiecie urodzonej 1953.01.01 r. lub później przysługuje emerytura.',
  'Kobiecie urodzonej 1.I.1953 r. i później przysługuje emerytura.',
  'Osobom urodzonym 1949–01–01 przysługuje dodatek.',
  // zakresy lat i liczby
  'Dzieci ur. 2010–2015 zapisuje się od marca.',
  'Data urodzenia: 2010–2015',
  'Kategoria: ur. 2010/11',
  'Dzieci ur. 2019 – 11 – 12 osób',
  // numery spraw i wersje
  'Sprawa nr 1982/11/17',
  'Wersja 2024.11.17',
  'Data urodzenia: 1982.11.17.3',
  // niepoprawny dzień albo miesiąc
  'Data urodzenia: 1982–13–17',
  'Data urodzenia: 32–11–1982',
  'Data urodzenia: 12. 13. 1980',
  'Data urodzenia: 1982/11/32',
  'Data urodzenia: 1982.00.10',
  'Data urodzenia: 5.XIII.1980',
  'Data urodzenia: 5.IIX.1980',
  // rzecz, nie osoba
  'Firma urodziła się 12. 03. 1980 r.',
])('zostaje jawne: %j', (input) => {
  expect(red(input)).toBe(input);
});
