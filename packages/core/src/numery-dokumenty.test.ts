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
    ['jej nr 601 222 333', `jej nr ${T}`],
  ]);
  keep(['nowy nr 123 456 789 nadano sprawie', 'art. 5 nr 123 456 789', 'jego nr 123 456 789 zł']);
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
