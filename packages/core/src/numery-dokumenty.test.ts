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
    ['prawo jazdy kategorii B, C nr 01234/15/1432 wydane przez starostę.', `prawo jazdy kategorii B, C nr ${PJ} wydane przez starostę.`],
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
  expect(long === 'Prawo jazdy: ABCDEFGHIJ1234567890XYZ' || long === `Prawo jazdy: ${PJ}`).toBe(true);
});

test('telefon z zagranicznym kodem kraju maskowany w całości', () => {
  masked([
    ['Kontakt z nim jest możliwy pod numerem +31 6 4127 3390.', `Kontakt z nim jest możliwy pod numerem ${T}.`],
    ['Telefon dłużnika: +49 1512 3456789.', `Telefon dłużnika: ${T}.`],
    ['h.carter@example.com, +44 113 496 0215', `[EMAIL], ${T}`],
    ['phone +1 212 555 0147', `phone ${T}`],
    ['Mobile / Telefon komórkowy: +48 512 330 914 (PL), +44 7700 900417 (UK)', `Mobile / Telefon komórkowy: ${T} (PL), ${T} (UK)`],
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
    ['Tel.: +44 20 7946 0958 12 maja 2024 r. był nieczynny.', `Tel.: ${T} 12 maja 2024 r. był nieczynny.`],
    ['Tel. +44 20 7946 0958 2024 r. zmiana numeru.', `Tel. ${T} 2024 r. zmiana numeru.`],
    ['Telefon: +44 113 496 0215 12.03.2024 r.', `Telefon: ${T} 12.03.2024 r.`],
    ['tel. +49 1512 3456789 12345', `tel. ${T} 12345`],
    ['tel. +44 20 7946 0958/59', `tel. ${T}`],
    ['Kontakt: +44 7700 900123 00-950 Warszawa', `Kontakt: ${T} [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['tel. +44 113 496 0215 698 555 112', `tel. ${T} ${T}`],
    ['Pani Vogt, office manager, mobile: +44 7700 900123', `Pani [IMIĘ I NAZWISKO], office manager, mobile: ${T}`],
    ['Kontakt do pani Vogt, która pracuje w biurze: +49 1512 3456789', `Kontakt do pani [IMIĘ I NAZWISKO], która pracuje w biurze: ${T}`],
  ]);
  // Wynik idempotentny: drugi przebieg nie dokłada masek.
  for (const t of ['Kontakt: +44 7700 900123 00-950 Warszawa', 'tel. +44 113 496 0215 698 555 112']) {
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
  masked([['Mother of two children born on 1 May 2015', 'Mother of two children born on [DATA-URODZENIA]']]);
});

test('rachunek po etykiecie złamany wierszem w środku grupy: wystarcza suma mod-97', () => {
  masked([['Nr rachunku: 61 1090 1014 0000 0712 19\n81 2874', 'Nr rachunku: [NR-KONTA]']]);
  // Zła suma przy łamaniu w środku grupy: dwie liczby z dwóch wierszy.
  keep(['Nr rachunku: 61 1090 1014 0000 0712 19\n81 2875']);
});

test('numer z sumą kontrolną złamany końcem wiersza', () => {
  masked([
    ['PESEL 3803028-\n   4237, zmarłym', 'PESEL [PESEL], zmarłym'],
    ['na rachunek bankowy nr 82 1940 1076 2003 1716\n7123 4312, wskazany', 'na rachunek bankowy nr [NR-KONTA], wskazany'],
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
    ['truck registration PO 4R718, trailer PZ 61093', 'truck registration [NR-REJESTRACYJNY], trailer [NR-REJESTRACYJNY]'],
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
    ['Seria i numer dokumentu tożsamości: ABA300000', 'Seria i numer dokumentu tożsamości: [NR-DOWODU]'],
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

test('telefon z kodem kraju i numer złamany wierszem: czas liniowy', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['TELEFON', 'PESEL', 'NR-KONTA'] });
    return performance.now() - t0;
  };
  const gen = (n: number): string =>
    Array.from({ length: n }, (_, i) => (i % 2 ? `+44 113 ${String(i).padStart(14, '1')} ` : `PESEL 12${'  '.repeat(20)}-\n 34 `)).join('');
  redactPII(gen(200));
  const [t1, t4] = bestTimes(time, gen(1000), gen(4000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);
