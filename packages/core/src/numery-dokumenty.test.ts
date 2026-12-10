// Numery i dokumenty: pełna maska numeru prawa jazdy, telefon z zagranicznym kodem kraju, numer
// złamany końcem wiersza, angielskie kotwice z pism dwujęzycznych, dopowiedzenie przy etykiecie
// dokumentu i zaimek dzierżawczy przed „nr”.
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const masked = (cases: [string, string][]): void => {
  for (const [input, want] of cases) expect(redactPII(input).redacted, input).toBe(want);
};
const keep = (texts: string[]): void => {
  for (const t of texts) expect(redactPII(t).redacted, t).toBe(t);
};

const PJ = '[PRAWO-JAZDY]';
const T = '[TELEFON]';

test('prawo jazdy: numer w całości, kategoria nie zjada początku numeru', () => {
  masked([
    ['Prawo jazdy kat. B nr AB12345 wydane w 2010.', `Prawo jazdy kat. B nr ${PJ} wydane w 2010.`],
    ['prawo jazdy nr E1234567', `prawo jazdy nr ${PJ}`],
    ['Prawo jazdy: SMITH803057D99XY.', `Prawo jazdy: ${PJ}.`],
    ['Prawo jazdy (brytyjskie): SMITH803057D99XY', `Prawo jazdy (brytyjskie): ${PJ}`],
    ['Driving licence no. SMITH803057D99XY', `Driving licence no. ${PJ}`],
    [
      'prawo jazdy kategorii B, C nr 01234/15/1432 wydane przez starostę.',
      `prawo jazdy kategorii B, C nr ${PJ} wydane przez starostę.`,
    ],
    ['prawo jazdy kat. B+E nr 12345/2020', `prawo jazdy kat. B+E nr ${PJ}`],
    ['prawo jazdy kat. B+E, C nr 12345678', `prawo jazdy kat. B+E, C nr ${PJ}`],
    ['Prawo jazdy kat. AM, B1 nr 00123/07/1405', `Prawo jazdy kat. AM, B1 nr ${PJ}`],
  ]);
  keep([
    'Prawo jazdy kat. B od 2015 r.',
    'Prawo jazdy kategorii B posiada od 10 lat.',
    'Prawo jazdy (kopia) 2 szt.',
    'Prawo jazdy, 2015 r.',
    'prawo jazdy Wydział Komunikacji nr 1011',
  ]);
  // Token dłuższy niż numer nie zostawia jawnego ogona: maska całości albo nic.
  const long = redactPII('Prawo jazdy: ABCDEFGHIJ1234567890XYZ').redacted;
  expect(long === 'Prawo jazdy: ABCDEFGHIJ1234567890XYZ' || long === `Prawo jazdy: ${PJ}`).toBe(
    true,
  );
});

test('telefon z zagranicznym kodem kraju maskowany w całości', () => {
  masked([
    [
      'Kontakt z nim jest możliwy pod numerem +31 6 4127 3390.',
      `Kontakt z nim jest możliwy pod numerem ${T}.`,
    ],
    ['Telefon dłużnika: +49 1512 3456789.', `Telefon dłużnika: ${T}.`],
    ['h.carter@example.com, +44 113 496 0215', `[EMAIL], ${T}`],
    ['phone +1 212 555 0147', `phone ${T}`],
    [
      'Mobile / Telefon komórkowy: +48 512 330 914 (PL), +44 7700 900417 (UK)',
      `Mobile / Telefon komórkowy: ${T} (PL), ${T} (UK)`,
    ],
    ['Kontakt z ojcem: +31 6 4128 7730 (komunikator)', `Kontakt z ojcem: ${T} (komunikator)`],
    ['My colleague (+49 521 9634 2205, l.vogt@example.com)', `My colleague (${T}, [EMAIL])`],
    ['tel. 0044 113 496 0215', `tel. ${T}`],
    ['tel. (+44) 20 7946 0958', `tel. ${T}`],
    ['tel. +48 512 330 914', `tel. ${T}`],
  ]);
  keep([
    'Zmiana r/r: +12 345 678 zł',
    'Saldo bilansu: +31 600 412 000',
    'Wynik: +1 234 567 890',
    'Temperatura +20 °C, przyrost +1 250 osób',
    '| +44 113 496 | +12 334 556 |',
    'Współrzędne +52.2297 21.0122',
    'Wzrost o +40 123 456 789 zł',
    'Biuro w Berlinie: +49 (0)30 1234 5678',
    'Kod +491512345678 w rejestrze',
    'Numer 0044 113 496 0215 bez kotwicy',
  ]);
});

test('zaimek dzierżawczy przed „nr” jest kotwicą telefonu', () => {
  masked([
    ['mój nr 698 555 112 jakby co', `mój nr ${T} jakby co`],
    ['twój nr 601 222 333', `twój nr ${T}`],
  ]);
  keep([
    'nowy nr 123 456 789 nadano sprawie',
    'art. 5 nr 123 456 789',
    'mój nr 123 456 789 zł',
    // „jej/jego” odsyłają w piśmie do dokumentu, nie do osoby.
    'Decyzja została doręczona stronie, a jej nr 512345678 widnieje w rejestrze EZD.',
    'Wniosek wpłynął 3 marca, jego nr 600123456 nadano w systemie.',
    'Zawarto umowę ubezpieczenia, jej nr 512 345 678 wskazano na polisie.',
    'Przesyłka została nadana, jej nr 723456789 jest w systemie śledzenia.',
  ]);
});

test('telefon z kodem kraju: liczba za numerem nie należy do numeru i nie odbiera mu maski', () => {
  masked([
    ['Tel. +44 20 7946 0958 8:00–16:00', `Tel. ${T} 8:00–16:00`],
    ['tel.: +44 20 7946 0958 7 dni w tygodniu', `tel.: ${T} 7 dni w tygodniu`],
    ['Kontakt: +49 151 23456789 2 razy dziennie', `Kontakt: ${T} 2 razy dziennie`],
    ['Phone +33 1 23 45 67 89 15 min before arrival', `Phone ${T} 15 min before arrival`],
    [
      'Tel.: +44 20 7946 0958 12 maja 2024 r. był nieczynny.',
      `Tel.: ${T} 12 maja 2024 r. był nieczynny.`,
    ],
    ['Tel. +44 20 7946 0958 2024 r. zmiana numeru.', `Tel. ${T} 2024 r. zmiana numeru.`],
    ['Telefon: +44 113 496 0215 12.03.2024 r.', `Telefon: ${T} 12.03.2024 r.`],
    ['tel. +49 1512 3456789 12345', `tel. ${T} 12345`],
    ['tel. +44 20 7946 0958/59', `tel. ${T}`],
    ['Kontakt: +44 7700 900123 00-950 Warszawa', `Kontakt: ${T} [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['tel. +44 113 496 0215 698 555 112', `tel. ${T} ${T}`],
    [
      'Pani Vogt, office manager, mobile: +44 7700 900123',
      `Pani [IMIĘ I NAZWISKO], office manager, mobile: ${T}`,
    ],
    [
      'Kontakt do pani Vogt, która pracuje w biurze: +49 1512 3456789',
      `Kontakt do pani [IMIĘ I NAZWISKO], która pracuje w biurze: ${T}`,
    ],
  ]);
  // Wynik idempotentny: drugi przebieg nie dokłada masek.
  for (const t of [
    'Kontakt: +44 7700 900123 00-950 Warszawa',
    'tel. +44 113 496 0215 698 555 112',
  ]) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
  }
  keep([
    'Ambasada RP w Londynie, tel. +44 20 7291 3520.',
    'Biuro w Berlinie, tel. +49 (0)30 1234 5678.',
    'Centrala, tel. +43 1 512 34 56',
    'Sekretariat Ambasady RP w Berlinie, tel. +49 30 223 130.',
    'Raport z serwera: UTC +1 2026-11-29 14:00 rozpoczęto kopię.',
    'Strefa czasowa GMT +1 2025-03-30 02 00 zmiana czasu.',
    '+1 2026-11-29 14',
    'Nadwyżka budżetowa: +12 345 678 901',
    'Wpływy +12 345 678 901 (dane wstępne)',
    'Prognoza: +70 123 456 789',
    'Odchylenie +123 456 789 012',
    'Koordynaty punktu: +52 2297 21 0122 (WGS84).',
    'Pozycja w KRS +30 123 456 7890',
    'Badanie: kurs +45 12 34 56 78 to kod kursu w USOS.',
  ]);
});

test('prawo jazdy: rok uzyskania kategorii i spójnik „a” to nie numer', () => {
  keep([
    'Wymagane: prawo jazdy kat. B, C 2019 r.',
    'Prawo jazdy kategorii C, CE 2015',
    'Prawo jazdy kategorii B, C1 2019 r., CE 2021 r.',
    'Driving licence category B 2010',
    'Driving licence B 2010, C 2015',
    'Driving licence 1990-2020',
    'prawo jazdy b 2015',
    'Kierowcy odebrano prawo jazdy, a 2019 rok był rekordowy.',
    'Zatrzymano mu prawo jazdy, a 3000 zł grzywny nałożono.',
    'Wydział Komunikacji wydaje prawa jazdy, a 1500 wniosków czeka.',
    'Mam prawo jazdy, a 2024 to rok egzaminu.',
    'Vehicle category CE 1234',
    'car rental agreement no. WE 12345',
  ]);
  masked([
    ['prawo jazdy kat. B, C nr 12345/15/1432', `prawo jazdy kat. B, C nr ${PJ}`],
    ['Driving licence B 01234/15/1432', `Driving licence B ${PJ}`],
    ['trailer: PZ 61093', 'trailer: [NR-REJESTRACYJNY]'],
  ]);
});

test('angielska data urodzenia: próg naboru i skrót „dob” małymi zostają jawne', () => {
  keep([
    'Pupils born on 1 January 2010 or later may apply.',
    'Kids born on 1 January 2020 or later are eligible.',
    'Liczba dob: 12.03.2024',
  ]);
  masked([
    [
      'Mother of two children born on 1 May 2015',
      'Mother of two children born on [DATA-URODZENIA]',
    ],
  ]);
});

test('rachunek po etykiecie złamany wierszem w środku grupy: wystarcza suma mod-97', () => {
  masked([['Nr rachunku: 61 1090 1014 0000 0712 19\n81 2874', 'Nr rachunku: [NR-KONTA]']]);
  // Zła suma przy łamaniu w środku grupy: dwie liczby z dwóch wierszy.
  keep(['Nr rachunku: 61 1090 1014 0000 0712 19\n81 2875']);
});

test('numer z sumą kontrolną złamany końcem wiersza', () => {
  masked([
    ['PESEL 3803028-\n   4237, zmarłym', 'PESEL [PESEL], zmarłym'],
    [
      'na rachunek bankowy nr 82 1940 1076 2003 1716\n7123 4312, wskazany',
      'na rachunek bankowy nr [NR-KONTA], wskazany',
    ],
    ['nr 82 1940 1076 2003 1716\n7123 4312, wskazany', 'nr [NR-KONTA], wskazany'],
    ['NIP: 526 025\n02 74', 'NIP: [NIP]'],
    ['KW nr WR1K/7267 8795/7', 'KW nr [NR-KW]'],
    ['VIN TMBJG7NE5L 0412283.', 'VIN [VIN].'],
  ]);
  keep([
    'PESEL 12345-\n678901 dalej',
    '82 1940 1076 2003 1716\n7123 4313 szt.',
    'rachunek 82 1940 1076 2003\n1716 7123 4312 99',
    'NIP 526 025\n02 75',
    'KW nr WR1K/1234 5678/9',
    'VIN: brak, nr nadwozia ABCDEFGH 12345',
    'VIN ABCDEFGHJK LMNPRST',
  ]);
});

test('angielskie kotwice: data urodzenia, tablica, PWZ', () => {
  const D = '[DATA-URODZENIA]';
  masked([
    ['Marta Wróbel, born July 14, 1991 in Nowy Sącz', `[IMIĘ I NAZWISKO], born ${D} in Nowy Sącz`],
    ['Date of birth / Data urodzenia: March 5, 1987', `Date of birth / Data urodzenia: ${D}`],
    ['I was born on 22 November 1984', `I was born on ${D}`],
    ['DOB: 14/07/1991, d.o.b. 3rd of May 2001', `DOB: ${D}, d.o.b. ${D}`],
    [
      'truck registration PO 4R718, trailer PZ 61093',
      'truck registration [NR-REJESTRACYJNY], trailer [NR-REJESTRACYJNY]',
    ],
    ['licence plate WE 12345', 'licence plate [NR-REJESTRACYJNY]'],
    ['licence to practise no. 5751816P', 'licence to practise no. [NR-UPRAWNIEŃ]'],
  ]);
  keep([
    'Chopin was born on 1 March 1810',
    'the project was born on March 5, 2020',
    'Contract made on March 5, 2026',
    'company registration number GB 12345678',
    'registration PLN 12000',
    'licence to practise no. 2008',
    'licence to practise no. 1234567',
  ]);
});

test('etykieta dokumentu z dopowiedzeniem i ogólne „Seria i numer dokumentu”', () => {
  masked([
    ['Karta pobytu (pobyt stały): BK2548095', 'Karta pobytu (pobyt stały): [NR-KARTY-POBYTU]'],
    ['paszport Republiki Białorusi nr MW1826225', 'paszport Republiki Białorusi nr [NR-PASZPORTU]'],
    ['paszport ukraiński nr MW1826225', 'paszport ukraiński nr [NR-PASZPORTU]'],
    ['03. Seria i numer dokumentu: WR1789448', '03. Seria i numer dokumentu: [NR-PASZPORTU]'],
    [
      'Seria i numer dokumentu tożsamości: ABA300000',
      'Seria i numer dokumentu tożsamości: [NR-DOWODU]',
    ],
    ['tablice tymczasowe o numerze KNT 3C47A', 'tablice tymczasowe o numerze [NR-REJESTRACYJNY]'],
  ]);
  keep([
    'Paszport (kopia): załącznik nr 3',
    'paszport Punktu Paszportowego nr 5',
    'Seria i numer dokumentu dostawy: WZ1234567',
    'Numer dokumentu: FV1234567',
    'tablice informacyjne o PIT 2024',
    'tablice tymczasowe UN 1203',
  ]);
});

test(
  'telefon z kodem kraju i numer złamany wierszem: czas liniowy',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s, { types: ['TELEFON', 'PESEL', 'NR-KONTA'] });
      return performance.now() - t0;
    };
    const gen = (n: number): string =>
      Array.from({ length: n }, (_, i) =>
        i % 2 ? `+44 113 ${String(i).padStart(14, '1')} ` : `PESEL 12${'  '.repeat(20)}-\n 34 `,
      ).join('');
    redactPII(gen(200));
    const [t1, t4] = bestTimes(time, gen(1000), gen(4000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

const D = '[NR-DOWODU]';
const KP = '[KOD-POCZTOWY]';
const MS = '[MIEJSCOWOŚĆ]';

test('OCR: litera zamiast cyfry w numerze przy etykiecie, z sumą kontrolną i w adresie, maska na całym zapisie', () => {
  masked([
    [
      'Proszę o kontakt: tel. 6O2 l18 437, e-mail niżej.',
      `Proszę o kontakt: tel. ${T}, e-mail niżej.`,
    ],
    ['tel. 5O1 449 230', `tel. ${T}`],
    ['tel. +48 6O1 227 48O', `tel. ${T}`],
    ['kom. 6O1227480', `kom. ${T}`],
    ['tel. 6O1-227-48O lub 5O2 3l3 444', `tel. ${T} lub ${T}`],
    ['tel. 601 227 480, 5O2 3l3 444', `tel. ${T}, ${T}`],
    ['tel. 22 6O1 22 33 wew. 1O', `tel. ${T} wew. 1O`],
    [
      'Tożsamość ustalono na podstawie dowodu osobistego CCG l87981 oraz paszportu.',
      `Tożsamość ustalono na podstawie dowodu osobistego ${D} oraz paszportu.`,
    ],
    ['Legitymuje się dowodem osobistym SNE26OOO7.', `Legitymuje się dowodem osobistym ${D}.`],
    ['Paszport: EA l234567', 'Paszport: [NR-PASZPORTU]'],
    ['PESEL: 9O0l0l12345', 'PESEL: [PESEL]'],
    ['NIP firmy 5260OOO118 dane', 'NIP firmy [NIP] dane'],
    ['REGON: l23456785', 'REGON: [REGON]'],
    ['Konto: 6l 1O2O 1026 0000 0402 0123 4567', 'Konto: [NR-KONTA]'],
    // kod pocztowy przy ulicy w tym samym albo poprzednim wierszu; numer domu i lokalu z literą OCR w całości
    ['ul. Grunwaldzka 2l1/4, 8O-266 Gdańsk', `[ADRES], ${KP} ${MS}`],
    ['ul. Głogowska 2l9/4, 60-1O4 Poznań', `[ADRES], ${KP} ${MS}`],
    ['os. Słoneczne 4/l2\n33-3OO Nowy Sącz', `[ADRES]\n${KP} ${MS}`],
    ['ul. Nadbystrzycka 4l m. 7\n2O-618 Lublin', `[ADRES]\n${KP} ${MS}`],
    ['Pani Anna Nowak, tel. 6O1 227 48O.', 'Pani [IMIĘ I NAZWISKO], tel. [TELEFON].'],
    // etykieta wersalikami bez dwukropka nie jest serią dokumentu
    ['NIP 526O250274', 'NIP [NIP]'],
    ['NIP 526 O25 02 74', 'NIP [NIP]'],
    ['NIP 526-O25-02-74', 'NIP [NIP]'],
    ['TEL 6O2 l18 437', `TEL ${T}`],
    ['GSM 6O2 l18 437', `GSM ${T}`],
    ['FAX 22 6O1 22 33', `FAX ${T}`],
    // etykieta w wierszu nad numerem (formularz ze skanu)
    ['Telefon:\n6O2 l18 437', `Telefon:\n${T}`],
    ['Telefon kontaktowy\n5O1 449 230', `Telefon kontaktowy\n${T}`],
    // grupy z łącznikiem: kod pocztowy nie zjada końca numeru
    ['tel. 6O2-l18-437', `tel. ${T}`],
    ['kom. 6O2-l18-437', `kom. ${T}`],
    ['tel. 6O2 l18-437', `tel. ${T}`],
    ['tel. +48 6O2-l18-437', `tel. ${T}`],
    ['tel. (+48) 6O2 l18 437', `tel. ${T}`],
    // przy etykiecie więcej liter OCR, także grupa z samych „O”
    [
      'Nr rachunku wnioskodawcy: 61 1O9O 1014 OOOO O712 1981 2874 / PESEL 44O51O1O12O / NIP: 526OOO1l18',
      'Nr rachunku wnioskodawcy: [NR-KONTA] / PESEL [PESEL] / NIP: [NIP]',
    ],
    // kod pocztowy z samych liter OCR w pierwszej grupie; lokal od „O”
    [
      'Jan Kowalski, zam. ul. Marszałkowska 1O m. 5, OO-95O Warszawa',
      `[IMIĘ I NAZWISKO], zam. [ADRES], ${KP} ${MS}`,
    ],
    ['Jan Kowalski, ul. Długa 5, 3O-OOl Kraków', `[IMIĘ I NAZWISKO], [ADRES], ${KP} ${MS}`],
    ['Jan Kowalski, ul. Długa 1l/O3, 8O-266 Gdańsk', `[IMIĘ I NAZWISKO], [ADRES], ${KP} ${MS}`],
    ['tel. 6O2 l18 437, fax 6O2 l18 438', `tel. ${T}, fax ${T}`],
  ]);
  // liczba typów w wyniku jak przy zapisie cyframi
  expect(
    [...redactPII('tel. 6O2 l18 437, PESEL: 9O0l0l12345').found].sort((a, b) =>
      a.type.localeCompare(b.type),
    ),
  ).toEqual([
    { type: 'PESEL', count: 1 },
    { type: 'TELEFON', count: 1 },
  ]);
});

test('OCR: bez etykiety, sumy i adresu ciąg z literą zostaje, blok urzędu z OCR jawny', () => {
  keep([
    'Kod błędu drukarki: 5O1 2l3 4O5',
    'Telefon zepsuty, kod 5O1 2l3 4O5',
    'Seria testu 5O2 3l3 444',
    'Model lodówki ZX-4O0',
    'kod produktu 2O-618 w specyfikacji',
    'Kod produktu: 2O-618 Lublin',
    'Dz.U. 2O24 poz. 1O',
    'pokój 1O1',
    'Zamówienie 9O0l0l12345 z dnia',
    'słowo lol 100 i Ool',
    // „I” poza mapą: „I10” to kod rozpoznania ICD-10, nie liczba
    'tel. dyżurny, sala I10 na parterze',
    // siedziba instytucji z kodem i telefonem po OCR jawna jak przy zapisie cyframi
    'Gdańskie Centrum Usług Wspólnych\nul. Partyzantów 74, 8O-254 Gdańsk\ntel. 58 524 l8 7O wew. 211',
    'MIEJSKI OŚRODEK POMOCY SPOŁECZNEJ W RADOMIU\nFilia nr 3, ul. Struga 5, 26-6l0 Radom\ntel. 48 362 4l 70',
    // drugi numer urzędu w tym samym wierszu i faks pod telefonem z grupą z samych liter
    'Urząd Miasta Gdańska\nul. Nowe Ogrody 8/12\n80-803 Gdańsk\ntel. 58 3O2 3O 3O, fax 58 3O2 3O 31',
    'Urząd Miasta Gdańska, ul. Nowe Ogrody 8/12, 80-803 Gdańsk, tel. 58 3O2 3O 3O, fax 58 3O2 3O 31',
    'Urząd Miasta Rzeszowa\nul. Rynek 1\n35-064 Rzeszów\ntel. 17 875 4O 0O, fax 17 875 4O 01',
    'Urząd Skarbowy w Lublinie\nul. Szeligowskiego 24\n2O-883 Lublin\ntel. 81 535 11 OO\nfaks 81 535 l1 O1',
    // bez etykiety kod przed numerem zostaje, a cyfry po samodzielnej literze nie są kodem
    'kod 12-3O4 w opisie',
    'Seria l18-437 partii',
  ]);
  expect(redactPII('kod 12-3O4, tel. 6O2 l18 437').redacted).toBe(`kod 12-3O4, tel. ${T}`);
  // litera OCR za odstępem nie należy do numeru domu
  expect(redactPII('ul. Długa 2 lO osób').redacted).toBe('[ADRES] lO osób');
});

test(
  'OCR: wiele numerów z literą OCR w jednym wierszu i w wielu wierszach: czas liniowy',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    const row = (i: number): string =>
      `Pani Anna Nowak, tel. 6O1 227 4${i % 10}O, ul. Polna 2l/${(i % 9) + 1}, 8O-266 Gdańsk`;
    for (const sep of ['\n', '; ']) {
      const gen = (n: number): string => Array.from({ length: n }, (_, i) => row(i)).join(sep);
      redactPII(gen(20));
      const [t1, t4] = bestTimes(time, gen(50), gen(200), 6);
      expect(t4 / t1, JSON.stringify(sep)).toBeLessThan(6);
    }
    // bez limitu liczby ciągów: każdy numer długiego rejestru zakryty, w wielu wierszach i w jednym
    for (const sep of ['\n', '; ']) {
      const n = 5000;
      const reg = Array.from(
        { length: n },
        (_, i) => `Pozycja: tel. 6O2 1${String(i % 100).padStart(2, '0')} 437`,
      ).join(sep);
      expect(
        redactPII(reg, { types: ['TELEFON'] }).redacted.split(T).length - 1,
        JSON.stringify(sep),
      ).toBe(n);
      const gen = (k: number): string =>
        Array.from(
          { length: k },
          (_, i) => `Pozycja: tel. 6O2 1${String(i % 100).padStart(2, '0')} 437`,
        ).join(sep);
      const [r1, r4] = bestTimes(time, gen(500), gen(2000), 6);
      expect(r4 / r1, `rejestr ${JSON.stringify(sep)}`).toBeLessThan(6);
    }
    // długi ciąg cyfr rozdzielonych spacją z jedną literą OCR po etykiecie
    const spaced = (n: number): string => `tel. 6O1 ${'1 '.repeat(n)}x`;
    const [s1, s4] = bestTimes(time, spaced(2000), spaced(8000), 6);
    expect(s4 / s1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

test(
  'OCR: wiersze z wieloma numerami z literą O/l kosztują kilka razy tyle co ten sam tekst cyframi, nie kilkadziesiąt',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    // Litera OCR w różnych miejscach numeru; ten sam tekst cyframi (`z` = false) to punkt odniesienia.
    const ocr = (d: string, i: number, z: boolean): string =>
      z
        ? [...d]
            .map((c, j) =>
              (i + j) % 3 === 0 && c === '0' ? 'O' : (i + j) % 3 === 1 && c === '1' ? 'l' : c,
            )
            .join('')
        : d;
    const tel = (i: number, z: boolean): string =>
      ocr(`60${i % 10} ${100 + (i % 900)} ${400 + (i % 500)}`, i, z);
    const wiersze = {
      // dziesięć telefonów w wierszu
      telefony: (n: number, z: boolean): string =>
        Array.from({ length: n }, (_, w) =>
          Array.from({ length: 10 }, (_, j) => `tel. ${tel(w * 10 + j, z)}`).join(', '),
        ).join('\n'),
      // PESEL, NIP i trzy telefony w każdym wierszu
      pesel: (n: number, z: boolean): string =>
        Array.from(
          { length: n * 2 },
          (_, i) =>
            `${i + 1}. PESEL ${ocr('44051401359', i, z)}, NIP ${ocr('5260250274', i, z)}, tel. ${tel(i, z)}, ${tel(i + 1, z)}, ${tel(i + 2, z)}`,
        ).join('\n'),
    };
    for (const [nazwa, gen] of Object.entries(wiersze)) {
      const zLitera = gen(40, true);
      const cyframi = gen(40, false);
      expect(zLitera, nazwa).not.toBe(cyframi);
      // wynik jak przy zapisie cyframi: każdy numer zakryty
      expect(redactPII(zLitera).redacted, nazwa).toBe(redactPII(cyframi).redacted);
      // przed grupowaniem ciągów wiersza stosunek wynosił ok. 20, po nim 3–6
      const [c, o] = bestTimes(time, cyframi, zLitera, 10);
      expect(o / c, nazwa).toBeLessThan(10);
    }
  },
  LIMIT_TESTU_CZASU,
);

test('telefon z kodem kraju i literą OCR w numerze: maska na całym zapisie, bez ogona', () => {
  masked([
    ['Kontakt: tel. +353 87 412 66O3 w godzinach pracy.', `Kontakt: tel. ${T} w godzinach pracy.`],
    ['Proszę dzwonić pod numerem +353 87 214 663O.', `Proszę dzwonić pod numerem ${T}.`],
    ['tel. +44 2O 7946 0958', `tel. ${T}`],
    ['tel. +49 l512 3456789, potem e-mail.', `tel. ${T}, potem e-mail.`],
  ]);
  keep([
    // bez plusa kraju cień nie powstaje, a bez kotwicy i sumy ciąg z literą zostaje jak dotąd
    'Kod błędu drukarki: 5O1 2l3 4O5',
    // więcej liter niż cyfr to nie numer
    'Wynik: +44 OOl',
  ]);
});

test('prawo jazdy: mała litera kategorii po „kat.” z kotwicą „nr” nie odbiera numerowi maski', () => {
  masked([
    ['prawo jazdy kat. b nr 04567/09/1234', `prawo jazdy kat. b nr ${PJ}`],
    [
      'Kierowca Jan Nowak, prawo jazdy kat. b nr 04567/09/1234, wydane przez Starostę.',
      `Kierowca [IMIĘ I NAZWISKO], prawo jazdy kat. b nr ${PJ}, wydane przez Starostę.`,
    ],
    ['prawo jazdy kategorii b, c nr 01234/15/1432', `prawo jazdy kategorii b, c nr ${PJ}`],
  ]);
  keep([
    // bez „kat.” albo bez „nr” mała litera dalej jest wyrazem zdania albo rok jest datą uprawnienia
    'prawo jazdy b 2015',
    'Kierowcy odebrano prawo jazdy, a 2019 rok był rekordowy.',
    'prawo jazdy kat. b 2015 r.',
  ]);
});

test(
  'prawo jazdy: długi ciąg małych liter kategorii po „kat.” przed „nr” ma czas liniowy',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    const gen = (n: number): string => `prawo jazdy kat. ${'b '.repeat(n)}nr 04567/09/1234`;
    expect(redactPII(gen(3)).redacted).toBe(`prawo jazdy kat. ${'b '.repeat(3)}nr ${PJ}`);
    redactPII(gen(200));
    const [t1, t4] = bestTimes(time, gen(2000), gen(8000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

test('telefon z literą OCR po etykiecie z dopiskiem w nawiasie, także złamanym końcem wiersza', () => {
  masked([
    ['Tel. (mąż, Pan Adam) 6O1 2l3 444.', `Tel. (mąż, Pan [IMIĘ I NAZWISKO]) ${T}.`],
    [
      'Tel. kontaktowy (siostra, Pani\nAnna Wilk) 5O1 236 884.',
      `Tel. kontaktowy (siostra, Pani\n[IMIĘ I NAZWISKO]) ${T}.`,
    ],
  ]);
  keep([
    'Partia towaru 5O1 236 884 przyjęta.',
    'Kod ICD I10, wynik 5O mg/dl.',
    // nawias bez etykiety numeru przed nim
    'Partia (magazyn B) 5O1 236 884 przyjęta.',
  ]);
});

// ── Audyt poprawek seria 5, runda 1 (2026-12-06): kotwica telefonu z dopowiedzeniem i nawias przy etykiecie ──
test('Audyt r1 poz. 16: numer zagraniczny z „00” po „tel. syna w Irlandii:” znika', () => {
  masked([
    ['tel. syna w Irlandii: 00353 87 412 6603', `tel. syna w Irlandii: ${T}`],
    ['tel. w Irlandii: 00353 87 412 6603', `tel. w Irlandii: ${T}`],
  ]);
  keep(['Tel. w godz. 8-16: 2024 r.', 'tel. w sprawie 2024 1234 5678']);
});
test('Audyt r1 poz. 27: dopisek w nawiasie z kropką skrótu przed numerem z błędem OCR, nawias zostaje', () => {
  masked([
    ['Tel. (kom.) 6O1 234 567.', `Tel. (kom.) ${T}.`],
    ['Tel. (kom.) 601 234 567.', `Tel. (kom.) ${T}.`],
    ['Tel. (w godz. 8-16) 6O1 234 567.', `Tel. (w godz. 8-16) ${T}.`],
    ['Tel. (pon.–pt.) 6O1 234 567.', `Tel. (pon.–pt.) ${T}.`],
    ['tel. (+48 601 234 567)', `tel. (${T})`],
  ]);
});

test('Audyt r2 poz. 22: prawo jazdy z kategorią po dwukropku i z datą wydania przed „nr”', () => {
  masked([
    ['Nr prawa jazdy: kat. B 01234/15/1201', `Nr prawa jazdy: kat. B ${PJ}`],
    [
      'Prawo jazdy kat. B wydane 12.05.2015 r., nr 01234/15/1201.',
      `Prawo jazdy kat. B wydane 12.05.2015 r., nr ${PJ}.`,
    ],
    [
      'Dowód osobisty wydany 12.05.2015 r. przez Prezydenta Miasta Krakowa, nr ABC123456.',
      'Dowód osobisty wydany 12.05.2015 r. przez Prezydenta Miasta Krakowa, nr [NR-DOWODU].',
    ],
  ]);
  keep([
    'Prawo jazdy kat. B wydaje starosta, decyzja z 12.05.2015 r., nr 1234/2015.',
    'Prawo jazdy kat. B wydane 12.05.2015 r., pokój nr 1011.',
  ]);
});
