// Testy porównania zakrywania (porownanie.mjs): wyrównanie wyniku z oryginałem i kategorie
// wierszy. Bez gita, esbuilda, rdzenia i test-data, same napisy:
//   node --test scripts/bilans/porownanie.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BladDopasowania,
  KATEGORIE,
  odtworz,
  porownaj,
  wiersze,
  wyrownaj,
  zlozRaport,
} from './porownanie.mjs';

/** Zakresy jako trójki `[od, do, znacznik]`: krótszy zapis oczekiwań. */
const trojki = (zakresy) => zakresy.map((z) => [z.od, z.do, z.znacznik]);

/** Liczby kategorii z zerami tam, gdzie nic nie podano. */
const liczby = (podane) => ({ ...Object.fromEntries(KATEGORIE.map((k) => [k, 0])), ...podane });

test('wyrównanie: maska na początku tekstu', () => {
  const we = 'Jan Kowalski mieszka w Gdańsku.';
  const wy = '[IMIĘ I NAZWISKO] mieszka w Gdańsku.';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [[0, 12, '[IMIĘ I NAZWISKO]']]);
});

test('wyrównanie: maska na końcu tekstu', () => {
  const we = 'Telefon: 600 100 200';
  assert.deepEqual(trojki(wyrownaj(we, 'Telefon: [TELEFON]')), [[9, 20, '[TELEFON]']]);
});

test('wyrównanie: dwie maski bez odstępu to jeden zakres', () => {
  const we = 'Kod: 00-950Warszawa.';
  const wy = 'Kod: [KOD-POCZTOWY][MIEJSCOWOŚĆ].';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [[5, 19, '[KOD-POCZTOWY][MIEJSCOWOŚĆ]']]);
});

test('wyrównanie: trzy maski obok siebie, rozdzielone przecinkiem i spacją', () => {
  const we = 'ul. Lipowa 5, 00-950 Warszawa';
  const wy = '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [
    [0, 12, '[ADRES]'],
    [14, 20, '[KOD-POCZTOWY]'],
    [21, 29, '[MIEJSCOWOŚĆ]'],
  ]);
});

test('wyrównanie: maska obejmująca koniec wiersza, porównanie na wierszach oryginału', () => {
  const we = 'Wnioskodawca: Jan\nKowalski, tel. 600100200\n';
  const wy = 'Wnioskodawca: [IMIĘ I NAZWISKO], tel. [TELEFON]\n';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [
    [14, 26, '[IMIĘ I NAZWISKO]'],
    [33, 42, '[TELEFON]'],
  ]);
  // Wynik ma jeden wiersz mniej, raport i tak liczy dwa wiersze oryginału.
  const p = porownaj(we, we, wy);
  assert.equal(p.wiersze, 2);
  assert.deepEqual(p.liczby, liczby({ wiecej: 2 }));
  assert.deepEqual(
    p.zmiany.map((z) => [z.wiersz, z.nowy]),
    [
      [1, 'Wnioskodawca: [IMIĘ I NAZWISKO]»'],
      [2, '«[IMIĘ I NAZWISKO], tel. [TELEFON]'],
    ],
  );
});

test('wyrównanie: tekst po masce powtórzony w zakrytym fragmencie', () => {
  const we = 'Anna i Jan i Ola mieszkają razem.';
  const stary = '[IMIĘ I NAZWISKO] i Ola mieszkają razem.';
  const nowy = '[IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO] mieszkają razem.';
  const zakresyStare = wyrownaj(we, stary);
  assert.deepEqual(trojki(zakresyStare), [[0, 10, '[IMIĘ I NAZWISKO]']]);
  // Sam wynik dopuszcza dwa ułożenia „ i ”; bez drugiego wyniku wygrywa pierwsze możliwe.
  assert.deepEqual(trojki(wyrownaj(we, nowy)), [
    [0, 4, '[IMIĘ I NAZWISKO]'],
    [7, 16, '[IMIĘ I NAZWISKO]'],
  ]);
  // Drugi wynik rozstrzyga: „ i ” stoi tam, gdzie stary wynik ma tekst jawny.
  assert.deepEqual(trojki(wyrownaj(we, nowy, zakresyStare)), [
    [0, 10, '[IMIĘ I NAZWISKO]'],
    [13, 16, '[IMIĘ I NAZWISKO]'],
  ]);
  // Dlatego wiersz to „więcej zakryte” (doszła Ola), a nie „mieszane”.
  const p = porownaj(we, stary, nowy);
  assert.deepEqual(p.liczby, liczby({ wiecej: 1 }));
  assert.equal(p.zmiany[0].nowy, nowy);
});

test('wyrównanie: napis o postaci znacznika obecny w oryginale nie jest maską', () => {
  const we = 'Zgoda: [X] tak, Jan Nowak';
  const wy = 'Zgoda: [X] tak, [IMIĘ I NAZWISKO]';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [[16, 25, '[IMIĘ I NAZWISKO]']]);
  assert.deepEqual(trojki(wyrownaj(we, we)), []);
});

test('wyrównanie: znaki dopisane przez rdzeń przy masce należą do znacznika', () => {
  const we = '{"pesel": 85010112345}';
  const wy = '{"pesel": "[PESEL]"}';
  const zakresy = wyrownaj(we, wy);
  assert.deepEqual(trojki(zakresy), [[10, 21, '"[PESEL]"']]);
  assert.equal(odtworz(we, zakresy), wy);
});

test('wyrównanie: inny odstęp przy masce w starszym rdzeniu to ta sama redakcja', () => {
  const we = 'Jan Kowalski\tWarszawa\n';
  const stary = '[IMIĘ I NAZWISKO] Warszawa\n';
  const nowy = '[IMIĘ I NAZWISKO]\tWarszawa\n';
  assert.deepEqual(trojki(wyrownaj(we, stary)), [[0, 12, '[IMIĘ I NAZWISKO]']]);
  const p = porownaj(we, stary, nowy);
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 1 }));
  assert.equal(p.tylkoOdstepy, true);
});

test('wyrównanie: wynik, którego nie da się ułożyć na oryginale, to błąd, nie pominięcie', () => {
  assert.throws(() => wyrownaj('Jan Kowalski', '[IMIĘ I NAZWISKO] mieszka'), BladDopasowania);
  assert.throws(() => wyrownaj('abc', 'abd'), BladDopasowania);
  assert.throws(() => porownaj('Jan Kowalski', 'Jan Kowalski', '[PESEL] x'), BladDopasowania);
  // Starsze rdzenie poprawiały wielkość liter etykiety; komunikat wskazuje niepasujący odcinek.
  assert.throws(
    () => wyrownaj('krs: 0000123456, regon: 123456785', 'KRS: [KRS], regon: [REGON]'),
    /odcinek 1 z 3, "KRS: ", nie zaczyna oryginału/,
  );
});

test('wiersze: koniec tekstu po „\\n” nie daje pustego wiersza', () => {
  assert.deepEqual(wiersze('a\nbc\n'), [
    { od: 0, tekst: 'a' },
    { od: 2, tekst: 'bc' },
  ]);
  assert.deepEqual(wiersze(''), [{ od: 0, tekst: '' }]);
});

/** Pismo z wierszem na każdą kategorię: oryginał, stary i nowy wynik. */
const PISMO = [
  [
    'Wnioskodawca: Jan Kowalski',
    'Wnioskodawca: [IMIĘ I NAZWISKO]',
    'Wnioskodawca: [IMIĘ I NAZWISKO]',
  ],
  ['PESEL 85010112345', 'PESEL 85010112345', 'PESEL [PESEL]'],
  ['ul. Lipowa 5, Gdańsk', 'ul. Lipowa 5, [MIEJSCOWOŚĆ]', 'ul. Lipowa 5, [ADRES]'],
  ['Tel. 600100200, Anna Nowak', 'Tel. [TELEFON], Anna Nowak', 'Tel. 600100200, [IMIĘ I NAZWISKO]'],
  ['Bez danych.', 'Bez danych.', 'Bez danych.'],
  ['Kod 00-950', 'Kod [KOD-POCZTOWY]', 'Kod 00-950'],
];
const kolumna = (i) => PISMO.map((w) => w[i]).join('\n');

test('kategorie: każda z pięciu na swoim wierszu', () => {
  const p = porownaj(kolumna(0), kolumna(1), kolumna(2));
  assert.equal(p.wiersze, 6);
  assert.deepEqual(
    p.liczby,
    liczby({ 'bez-zmian': 2, wiecej: 1, mniej: 1, 'inny-znacznik': 1, mieszane: 1 }),
  );
  assert.deepEqual(
    p.zmiany.map((z) => [z.wiersz, z.kategoria]),
    [
      [2, 'wiecej'],
      [3, 'inny-znacznik'],
      [4, 'mieszane'],
      [6, 'mniej'],
    ],
  );
  assert.deepEqual(p.zmiany[0], {
    wiersz: 2,
    kategoria: 'wiecej',
    oryginal: 'PESEL 85010112345',
    stary: 'PESEL 85010112345',
    nowy: 'PESEL [PESEL]',
  });
  assert.equal(p.tylkoOdstepy, false);
});

test('kategorie: te same wyniki to same wiersze bez zmian', () => {
  const p = porownaj(kolumna(0), kolumna(1), kolumna(1));
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 6 }));
  assert.deepEqual(p.zmiany, []);
});

test('kategorie: koniec wiersza liczy się jak znak', () => {
  const we = 'Jan\nKowalski';
  // Stary zakrywa dwa wyrazy osobno, nowy jednym znacznikiem razem z końcem wiersza.
  const p = porownaj(we, '[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]', '[IMIĘ I NAZWISKO]');
  assert.deepEqual(p.liczby, liczby({ wiecej: 1, 'inny-znacznik': 1 }));
});

test('wydruk: długi wiersz przycięty do okolicy zmiany', () => {
  const we = `${'a'.repeat(100)} 85010112345 ${'b'.repeat(100)}`;
  const nowy = `${'a'.repeat(100)} [PESEL] ${'b'.repeat(100)}`;
  const [z] = porownaj(we, we, nowy, { margines: 3, szerokosc: 50 }).zmiany;
  assert.equal(z.oryginal, '…aa 85010112345 bb…');
  assert.equal(z.nowy, '…aa [PESEL] bb…');
});

test('raport: liczby na zbiór i razem, przykłady do limitu, błędy z nazwą', () => {
  const porownanie = porownaj(kolumna(0), kolumna(1), kolumna(2));
  const tenSam = porownaj(kolumna(0), kolumna(1), kolumna(1));
  const raport = zlozRaport({
    naglowek: ['Bilans: A → B'],
    wyniki: [
      { zbior: 'seria-x', nazwa: 'test-data/seria-x/txt/a.txt', porownanie },
      { zbior: 'seria-x', nazwa: 'test-data/seria-x/txt/b.txt', porownanie },
      { zbior: 'benchmark', nazwa: 'benchmark/os-1', porownanie: tenSam },
    ],
    bledy: [{ nazwa: 'test-data/seria-x/txt/c.txt', komunikat: 'nie pasuje' }],
    przyklady: 1,
  });
  const linie = raport.split('\n');
  assert.equal(linie[0], 'Bilans: A → B');
  const rzad = (nazwa) =>
    linie
      .find((l) => l.startsWith(`${nazwa} `))
      .split(/\s+/)
      .slice(1)
      .map(Number);
  // teksty, zmienione, wiersze, bez zmian, więcej, mniej, inny znacznik, mieszane
  assert.deepEqual(rzad('seria-x'), [2, 2, 12, 4, 2, 2, 2, 2]);
  assert.deepEqual(rzad('benchmark'), [1, 0, 6, 6, 0, 0, 0, 0]);
  assert.deepEqual(rzad('razem'), [3, 2, 18, 10, 2, 2, 2, 2]);
  assert.match(raport, /BŁĘDY DOPASOWANIA \(1\)/);
  assert.match(raport, /test-data\/seria-x\/txt\/c\.txt: nie pasuje/);
  assert.match(raport, /Zmienione: 8 z 18 wierszy oryginału, w 2 z 3 tekstów\./);
  assert.match(raport, /^MNIEJ ZAKRYTE: 2 wiersze, 1 przykład$/m);
  assert.equal((raport.match(/^ {2}test-data\/seria-x\/txt\/a\.txt:\d+$/gm) ?? []).length, 4);
  assert.match(raport, /^ {4}stary: {4}Kod \[KOD-POCZTOWY\]$/m);
});

test('raport: bez zmian mówi to wprost', () => {
  const raport = zlozRaport({
    wyniki: [{ zbior: 'a', nazwa: 'a.txt', porownanie: porownaj('x\ny', 'x\ny', 'x\ny') }],
  });
  assert.match(raport, /Bez zmian: oba rdzenie zakrywają to samo w każdym z 2 wierszy oryginału\./);
  assert.doesNotMatch(raport, /BŁĘDY/);
});
