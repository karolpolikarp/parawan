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

test('wyrównanie: maska przez koniec wiersza, którą druga wersja dzieli na dwie', () => {
  // Blok adresata: stary rdzeń zakrył nazwisko razem z ulicą jednym [ADRES], nowy osobno.
  const we = 'Pan\nTadeusz Baran\nMalinówka 88\n36-217 Malinówka\n';
  const stary = 'Pan\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\n';
  const nowy = 'Pan\n[IMIĘ I NAZWISKO]\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\n';
  // „\n” za [ADRES] stoi dwa razy; wygrywa ten, przy którym granice zgadzają się z nowym wynikiem.
  assert.deepEqual(trojki(wyrownaj(we, stary, wyrownaj(we, nowy))), [
    [4, 30, '[ADRES]'],
    [31, 37, '[KOD-POCZTOWY]'],
    [38, 47, '[MIEJSCOWOŚĆ]'],
  ]);
  const p = porownaj(we, stary, nowy);
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 2, mniej: 1, 'inny-znacznik': 1 }));
  assert.deepEqual(
    p.zmiany.map((z) => [z.wiersz, z.kategoria, z.stary, z.nowy]),
    [
      [2, 'mniej', '[ADRES]»', '[IMIĘ I NAZWISKO]'],
      [3, 'inny-znacznik', '«[ADRES]', '[ADRES]'],
    ],
  );
});

test('wyrównanie: przy remisie różnic wygrywają granice zgodne z drugą wersją', () => {
  // Nowy rdzeń zakrywa imię i nazwisko jedną maską przez koniec wiersza. Oba ułożenia starego
  // wyniku różnią się od nowego na tylu samych znakach, rozstrzyga zgodność granic.
  const we = 'Wnioskodawca:\nPan Jan\nKowalski\nul. Polna 1\n00-950 Warszawa\n';
  const stary = 'Wnioskodawca:\nPan Jan\nKowalski\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\n';
  const nowy = 'Wnioskodawca:\nPan [IMIĘ I NAZWISKO]\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\n';
  const p = porownaj(we, stary, nowy);
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 3, wiecej: 2 }));
  assert.deepEqual(
    p.zmiany.map((z) => [z.wiersz, z.kategoria, z.nowy]),
    [
      [2, 'wiecej', 'Pan [IMIĘ I NAZWISKO]»'],
      [3, 'wiecej', '«[IMIĘ I NAZWISKO]'],
    ],
  );
  const odwrotnie = porownaj(we, nowy, stary);
  assert.deepEqual(odwrotnie.liczby, liczby({ 'bez-zmian': 3, mniej: 2 }));
});

test('wyrównanie: najpierw najmniej znaków różnych od drugiej wersji, potem granice', () => {
  // Inny znacznik w drugiej wersji, więc granice nic nie rozstrzygają: decyduje liczba znaków.
  const we = 'Anna i Jan i Ola mieszkają razem.';
  const stary = '[OSOBY] i Ola mieszkają razem.';
  const nowy = '[IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO] mieszkają razem.';
  assert.deepEqual(trojki(wyrownaj(we, nowy, wyrownaj(we, stary))), [
    [0, 10, '[IMIĘ I NAZWISKO]'],
    [13, 16, '[IMIĘ I NAZWISKO]'],
  ]);
});

test('wyrównanie: oba wyniki dwuznaczne, ułożenia uzgadniane do skutku', () => {
  // Sztuczny tekst z powtórzeniami: pierwsze ułożenie starego wyniku prowadzi nowy w złe miejsce,
  // dopiero druga runda znajduje ułożenie, w którym nowy wynik tylko dokłada maskę.
  const we = 'Ewa i Ewa i i Ewa Gdańsk';
  const wiecejZakryty = '[IMIĘ] i [MIEJSCOWOŚĆ]';
  const mniejZakryty = '[IMIĘ] i [IMIĘ] Ewa [MIEJSCOWOŚĆ]';
  const kategorie = (stary, nowy) => porownaj(we, stary, nowy).zmiany.map((z) => z.kategoria);
  assert.deepEqual(kategorie(mniejZakryty, wiecejZakryty), ['wiecej']);
  assert.deepEqual(kategorie(wiecejZakryty, mniejZakryty), ['mniej']);
});

test('wyrównanie: napis o postaci znacznika obecny w oryginale nie jest maską', () => {
  const we = 'Zgoda: [X] tak, Jan Nowak';
  const wy = 'Zgoda: [X] tak, [IMIĘ I NAZWISKO]';
  assert.deepEqual(trojki(wyrownaj(we, wy)), [[16, 25, '[IMIĘ I NAZWISKO]']]);
  assert.deepEqual(trojki(wyrownaj(we, we)), []);
});

test('wyrównanie: znacznik z oryginału za tekstem powtórzonym wewnątrz maski', () => {
  // Spacja za maską stoi też w środku zakrytego imienia i nazwiska.
  assert.deepEqual(
    trojki(
      wyrownaj('Wnioskodawca: Jan Kowalski [X] zgoda', 'Wnioskodawca: [IMIĘ I NAZWISKO] [X] zgoda'),
    ),
    [[14, 26, '[IMIĘ I NAZWISKO]']],
  );
  // Nie pierwsze wystąpienie tekstu z „[X]” za nim, tylko to, przy którym ułożenie się domyka.
  assert.deepEqual(trojki(wyrownaj('Jan [X] Ola tak [X] Ola', '[IMIĘ I NAZWISKO] [X] Ola')), [
    [0, 15, '[IMIĘ I NAZWISKO]'],
  ]);
  // Gdy żadne takie ułożenie się nie domyka, napis „[X]” z wyniku jest maską.
  assert.deepEqual(trojki(wyrownaj('Jan [X] tak', '[IMIĘ I NAZWISKO] [X]')), [
    [0, 3, '[IMIĘ I NAZWISKO]'],
    [4, 11, '[X]'],
  ]);
  // Pismo już raz zanonimizowane: rdzeń zakrył napis znacznika razem z dalszym tekstem.
  assert.deepEqual(
    trojki(
      wyrownaj(
        'Pacjent: [IMIĘ I NAZWISKO] Kowalski, lat 40\n',
        'Pacjent: [IMIĘ I NAZWISKO], lat 40\n',
      ),
    ),
    [[9, 35, '[IMIĘ I NAZWISKO]']],
  );
});

test('kategorie: znacznik z oryginału za maską przez koniec wiersza', () => {
  const we = 'Pacjentka: Anna\nNowak\n[X] zgoda na kontakt\n';
  const stary = 'Pacjentka: [IMIĘ I NAZWISKO]\n[X] zgoda na kontakt\n';
  const nowy = 'Pacjentka: [IMIĘ I NAZWISKO]\nNowak\n[X] zgoda na kontakt\n';
  assert.deepEqual(trojki(wyrownaj(we, stary)), [[11, 21, '[IMIĘ I NAZWISKO]']]);
  const p = porownaj(we, stary, nowy);
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 1, mniej: 2 }));
  assert.deepEqual(
    p.zmiany.map((z) => [z.wiersz, z.kategoria, z.stary]),
    [
      [1, 'mniej', 'Pacjentka: [IMIĘ I NAZWISKO]»'],
      [2, 'mniej', '«[IMIĘ I NAZWISKO]'],
    ],
  );
  // Dane o zdrowiu przez dwa wiersze, pole wyboru w trzecim: w obie strony.
  const rozpoznanie =
    'Rozpoznanie: zaburzenia depresyjne nawracające,\nobecnie epizod umiarkowany\n' +
    '[X] skierowanie do poradni zdrowia psychicznego\n';
  const zakryte =
    'Rozpoznanie: [DANE O ZDROWIU]\n[X] skierowanie do poradni zdrowia psychicznego\n';
  const mniej = porownaj(rozpoznanie, zakryte, rozpoznanie);
  assert.deepEqual(mniej.liczby, liczby({ 'bez-zmian': 1, mniej: 2 }));
  assert.deepEqual(
    mniej.zmiany.map((z) => z.wiersz),
    [1, 2],
  );
  const wiecej = porownaj(rozpoznanie, rozpoznanie, zakryte);
  assert.deepEqual(wiecej.liczby, liczby({ 'bez-zmian': 1, wiecej: 2 }));
  // Starszy rdzeń zwinął tabulator przed „[X]”: wynik pasuje dopiero na rzucie odstępów, a „[X]”
  // dalej jest tekstem, nie maską zakrywającą nazwisko.
  const tab = porownaj(
    'Pacjent: Jan Nowak\t[X] tak\n',
    'Pacjent: [IMIĘ I NAZWISKO] [X] tak\n',
    'Pacjent: [IMIĘ I NAZWISKO]\t[X] tak\n',
  );
  assert.deepEqual(tab.liczby, liczby({ 'bez-zmian': 1 }));
  assert.equal(tab.tylkoOdstepy, true);
  // To samo przy ciągu spacji: znak w znak dałoby „[X]” nad samą spacją i nazwisko pod „[X]\t”.
  const spacje = 'Pacjent: Jan   [X]\tNowak\n';
  const zwiniety = 'Pacjent: [IMIĘ] [X] [NAZWISKO]\n';
  assert.deepEqual(trojki(wyrownaj(spacje, zwiniety)), [
    [9, 12, '[IMIĘ]'],
    [19, 24, '[NAZWISKO]'],
  ]);
  const p2 = porownaj(spacje, zwiniety, 'Pacjent: [IMIĘ]   [X]\t[NAZWISKO]\n');
  assert.deepEqual(p2.liczby, liczby({ 'bez-zmian': 1 }));
  assert.equal(p2.tylkoOdstepy, true);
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

test('wyrównanie: ciąg spacji zwinięty przy masce to ta sama redakcja, w obie strony', () => {
  const tylkoOdstepy = (we, stary, nowy) => {
    for (const [a, b] of [
      [stary, nowy],
      [nowy, stary],
    ]) {
      const p = porownaj(we, a, b);
      assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 1 }), JSON.stringify([a, b]));
      assert.equal(p.tylkoOdstepy, true);
    }
  };
  tylkoOdstepy(
    'Jan Kowalski  Warszawa\n',
    '[IMIĘ I NAZWISKO] Warszawa\n',
    '[IMIĘ I NAZWISKO]  Warszawa\n',
  );
  tylkoOdstepy(
    'Hanna Zhuk          Krzysztof Pawlak\n',
    '[IMIĘ I NAZWISKO] [IMIĘ I NAZWISKO]\n',
    '[IMIĘ I NAZWISKO]          [IMIĘ I NAZWISKO]\n',
  );
  tylkoOdstepy(
    'Najemca      Jan Kowalski\n',
    'Najemca [IMIĘ I NAZWISKO]\n',
    'Najemca      [IMIĘ I NAZWISKO]\n',
  );
  tylkoOdstepy(
    'Jan Kowalski Warszawa\n',
    '[IMIĘ I NAZWISKO] Warszawa\n',
    '[IMIĘ I NAZWISKO] Warszawa\n',
  );
});

test('kategorie: odstęp zakryty tylko w jednej wersji to inny podział, nie mniej ani więcej', () => {
  const kategoria = (we, stary, nowy) => porownaj(we, stary, nowy).zmiany.map((z) => z.kategoria);
  // Jedna maska na imię i nazwisko wobec dwóch: spacja między nimi jest zakryta tylko w starym.
  assert.deepEqual(
    kategoria(
      'Jan Kowalski mieszka\n',
      '[IMIĘ I NAZWISKO] mieszka\n',
      '[IMIĘ] [NAZWISKO] mieszka\n',
    ),
    ['inny-znacznik'],
  );
  // Nowa maska połknęła odstęp przed numerem: te same dane, inny zapis.
  assert.deepEqual(kategoria('tel.  600100200\n', 'tel.  [TELEFON]\n', 'tel.[TELEFON]\n'), [
    'inny-znacznik',
  ]);
  // Prawdziwe odsłonięcie obok zwiniętego odstępu dalej jest „mniej”.
  assert.deepEqual(
    kategoria(
      'Jan Kowalski  Warszawa\n',
      '[IMIĘ I NAZWISKO]  [MIEJSCOWOŚĆ]\n',
      '[IMIĘ I NAZWISKO] Warszawa\n',
    ),
    ['mniej'],
  );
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

/**
 * Najkrótszy czas wywołania w milisekundach, do trzech prób: kończy przy pierwszej mieszczącej się
 * w `limit`, więc przebieg zakłócony przez inne procesy nie przesądza o wyniku. Progi w testach
 * niżej mają zapas kilkudziesięciokrotny wobec pomiaru; przed poprawką te same wejścia trwały
 * sekundy.
 */
const najkrotszyCzas = (f, limit) => {
  let najkrotszy = Number.POSITIVE_INFINITY;
  for (let proba = 0; proba < 3 && najkrotszy >= limit; proba++) {
    const t0 = performance.now();
    f();
    najkrotszy = Math.min(najkrotszy, performance.now() - t0);
  }
  return najkrotszy;
};

const LIMIT_MS = 1000;
const polaWyboru = (ile) => 'Jan Kowalski [X] Anna Nowak [X] '.repeat(ile);
const maskiPol = (ile) => '[IMIĘ I NAZWISKO] [X] [IMIĘ I NAZWISKO] [X] '.repeat(ile);

test('wydajność: wiele „[X]” z oryginału i tabulator zwinięty w ostatnim polu', () => {
  // Akapit z 320 polami wyboru; starszy rdzeń zamienił tabulator przed ostatnim „[X]” na spację.
  // Ułożenie ścisłe znak w znak przeglądało tu kwadratowo wiele stanów (ok. 4 s).
  const akapit = () =>
    porownaj(
      `${polaWyboru(160)}Ola Nowak\t[X]\n`,
      `${maskiPol(160)}[IMIĘ I NAZWISKO] [X]\n`,
      `${maskiPol(160)}[IMIĘ I NAZWISKO]\t[X]\n`,
    );
  const p = akapit();
  assert.deepEqual(p.liczby, liczby({ 'bez-zmian': 1 }));
  assert.equal(p.tylkoOdstepy, true);
  assert.ok(najkrotszyCzas(akapit, LIMIT_MS) < LIMIT_MS);
  // To samo jako lista obecności w 600 wierszach, tabulator w ostatnim.
  const imiona = ['Jan', 'Anna', 'Piotr', 'Maria', 'Tomasz', 'Ewa', 'Krzysztof', 'Zofia'];
  const nazwiska = ['Kowalski', 'Nowak', 'Wiśniewski', 'Wójcik', 'Kamińska', 'Lewandowska'];
  let we = '';
  for (let i = 0; i < 600; i++) we += `${imiona[i % 8]} ${nazwiska[(i * 5) % 6]} [X]\n`;
  const wiersz = '[IMIĘ I NAZWISKO] [X]\n'.repeat(600);
  const lista = () =>
    porownaj(
      `${we}Ola Nowak\t[X]\n`,
      `${wiersz}[IMIĘ I NAZWISKO] [X]\n`,
      `${wiersz}[IMIĘ I NAZWISKO]\t[X]\n`,
    );
  const l = lista();
  assert.deepEqual(l.liczby, liczby({ 'bez-zmian': 601 }));
  assert.equal(l.tylkoOdstepy, true);
  assert.ok(najkrotszyCzas(lista, LIMIT_MS) < LIMIT_MS);
});

test('wydajność: wynik z wieloma „[X]”, którego nie da się ułożyć, to szybki błąd', () => {
  // Bez sprawdzenia, czy reszta wyniku jeszcze się mieści, cofanie przeglądało wszystkie
  // kombinacje ułożeń „[X]” (N=120: kilka sekund, N=300: ponad dwie minuty).
  const naKoncu = () => porownaj(polaWyboru(120), `${maskiPol(120)}Z`, polaWyboru(120));
  assert.throws(naKoncu, BladDopasowania);
  assert.ok(najkrotszyCzas(() => assert.throws(naKoncu, BladDopasowania), LIMIT_MS) < LIMIT_MS);
  const wSrodku = () =>
    porownaj(
      `${polaWyboru(120)}koniec\n`,
      `${maskiPol(60)}Z${maskiPol(60)}koniec\n`,
      `${polaWyboru(120)}koniec\n`,
    );
  assert.throws(wSrodku, /odcinek \d+ z \d+/);
  assert.ok(najkrotszyCzas(() => assert.throws(wSrodku, BladDopasowania), LIMIT_MS) < LIMIT_MS);
});

test('wyrównanie: dwuznaczną granicę maski w tabeli rozstrzygają znaki, nie długość odstępów', () => {
  // Kolumny tabeli wyrównane spacjami. Nowy wynik ma tylko „  ” między maskami, a ten ciąg stoi
  // w oryginale dwa razy. Ułożenie, w którym [ADRES] połyka komórkę „O,96”, zostawiało jawne pięć
  // spacji zgodnych ze starym wynikiem, ale przesuwało dane z jednej maski do drugiej.
  const sprawdz = (we, stary, nowy, oczekiwane, wydrukNowego) => {
    assert.deepEqual(
      wyrownaj(we, nowy, wyrownaj(we, stary)).map((z) => [z.znacznik, we.slice(z.od, z.do)]),
      oczekiwane,
    );
    const p = porownaj(we, stary, nowy);
    assert.deepEqual(
      p.zmiany.map((z) => [z.kategoria, z.stary, z.nowy]),
      [['wiecej', stary.trimEnd(), wydrukNowego]],
    );
    const odwrotnie = porownaj(we, nowy, stary);
    assert.deepEqual(
      odwrotnie.zmiany.map((z) => [z.kategoria, z.stary]),
      [['mniej', wydrukNowego]],
    );
  };
  const wiersz = 'ul. Okulickiego 12/40  O,96     cukrzyca insulinozależna,\n';
  const naAdres = [
    ['[ADRES]', 'ul. Okulickiego 12/40'],
    ['[DANE O ZDROWIU]', 'O,96     cukrzyca insulinozależna'],
  ];
  sprawdz(
    wiersz,
    '[ADRES]  O,96     cukrzyca insulinozależna,\n',
    '[ADRES]  [DANE O ZDROWIU],\n',
    naAdres,
    '[ADRES]  [DANE O ZDROWIU],',
  );
  // Inny znacznik w starym wyniku: granice nic nie dają, decydują same znaki.
  sprawdz(
    wiersz,
    '[ULICA]  O,96     cukrzyca insulinozależna,\n',
    '[ADRES]  [DANE O ZDROWIU],\n',
    naAdres,
    '[ADRES]  [DANE O ZDROWIU],',
  );
  // Stary wynik zakrywa diagnozę: oba ułożenia różnią się od niego na tylu samych znakach,
  // wygrywa to, w którym maski nie kończą się w połowie ciągu odstępów.
  sprawdz(
    'ul. Polna 1  0,96     cukrzyca\n',
    '[ADRES]  0,96     [DANE O ZDROWIU]\n',
    '[ADRES]  [DANE O ZDROWIU]\n',
    [
      ['[ADRES]', 'ul. Polna 1'],
      ['[DANE O ZDROWIU]', '0,96     cukrzyca'],
    ],
    '[ADRES]  [DANE O ZDROWIU]',
  );
  // Stary wynik zakrywa samo imię.
  sprawdz(
    'KOWALSKI Jan  1,38     leżał na przystanku\n',
    'KOWALSKI [IMIĘ I NAZWISKO]  1,38     leżał na przystanku\n',
    '[IMIĘ I NAZWISKO]  [DANE O ZDROWIU]\n',
    [
      ['[IMIĘ I NAZWISKO]', 'KOWALSKI Jan'],
      ['[DANE O ZDROWIU]', '1,38     leżał na przystanku'],
    ],
    '[IMIĘ I NAZWISKO]  [DANE O ZDROWIU]',
  );
  // Kolumny rozdzielone tabulatorami: tak samo.
  sprawdz(
    'Jan Kowalski\t\t0,96\t\tcukrzyca\n',
    '[IMIĘ I NAZWISKO]\t\t0,96\t\tcukrzyca\n',
    '[IMIĘ I NAZWISKO]\t\t[DANE O ZDROWIU]\n',
    [
      ['[IMIĘ I NAZWISKO]', 'Jan Kowalski'],
      ['[DANE O ZDROWIU]', '0,96\t\tcukrzyca'],
    ],
    '[IMIĘ I NAZWISKO]\t\t[DANE O ZDROWIU]',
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

test('wydruk: wiersz mieszany pokazuje każdy rodzaj zmiany, także daleko od pierwszej', () => {
  // Nowy zakrywa PESEL w kolumnie 36, ale odsłania imię i nazwisko w kolumnie 291.
  const w = 'w'.repeat(240);
  const we = `Leczona ${'z'.repeat(20)}, PESEL 85010112345, ${w}, Jan Kowalski.`;
  const stary = `Leczona ${'z'.repeat(20)}, PESEL 85010112345, ${w}, [IMIĘ I NAZWISKO].`;
  const nowy = `Leczona ${'z'.repeat(20)}, PESEL [PESEL], ${w}, Jan Kowalski.`;
  const [z] = porownaj(we, stary, nowy).zmiany;
  assert.equal(z.kategoria, 'mieszane');
  assert.match(z.stary, /PESEL 85010112345, w+…w*, \[IMIĘ I NAZWISKO\]\.$/);
  assert.match(z.nowy, /PESEL \[PESEL\], w+…w*, Jan Kowalski\.$/);
  // Wąskie okna: osobne fragmenty rozdzielone jednym „…”.
  const [waski] = porownaj(we, stary, nowy, { margines: 3, szerokosc: 50 }).zmiany;
  const w34 = 'w'.repeat(34);
  assert.equal(waski.oryginal, `…EL 85010112345, ${w34}…w, Jan …`);
  assert.equal(waski.stary, `…EL 85010112345, ${w34}…w, [IMIĘ I NAZWISKO]…`);
  assert.equal(waski.nowy, `…EL [PESEL], ${w34}…w, Jan …`);
  // Maska przez oba okna łączy je w jedno.
  const q = 'q'.repeat(80);
  const [razem] = porownaj(
    `aa Jan bb ${q} cc Ola dd`,
    `aa [IMIĘ] bb ${q} cc [IMIĘ] dd`,
    'aa [DANE] Ola dd',
    { margines: 3, szerokosc: 50 },
  ).zmiany;
  assert.equal(razem.kategoria, 'mieszane');
  assert.equal(razem.stary, `aa [IMIĘ] bb ${q} cc [IMIĘ] …`);
  assert.equal(razem.nowy, 'aa [DANE] Ola …');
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
