// Choroba po przyimku przyczynowym („z powodu”, „z uwagi na”, „ze względu na”, „w związku z”, „na skutek”,
// „wskutek”) przy konkretnej osobie. Dwie przyczyny wycieku:
// - rzeczownik „świadczenie” był brany za usługodawcę („świadczy usługi”), więc „Przyznano Annie
//   Kowalskiej świadczenie z powodu nerwicy” zostawało jawne, a to samo zdanie z „zasiłek” było zakryte;
// - po wycięciu frazy przyimek sprzed niej stawał przed „strony” („z uwagi na nerwicę strony”) i zdanie
//   wyglądało jak „na stronie”, „ze strony”.
// Usługodawca, przepis, statystyka, nagłówek, inne znaczenie słów i obie strony umowy zostają jak dotąd.
import { expect, test } from 'vitest';
import { redactPII } from './index';

const Z = '[DANE O ZDROWIU]';
const N = '[IMIĘ I NAZWISKO]';

type Przypadek = 'gen' | 'acc' | 'ins';
const PRZYIMKI: [string, Przypadek][] = [
  ['z powodu', 'gen'],
  ['z uwagi na', 'acc'],
  ['ze względu na', 'acc'],
  ['w związku z', 'ins'],
  ['na skutek', 'gen'],
  ['wskutek', 'gen'],
];
const ROZPOZNANIA: Record<Przypadek, string>[] = [
  { gen: 'nerwicy', acc: 'nerwicę', ins: 'nerwicą' },
  { gen: 'depresji', acc: 'depresję', ins: 'depresją' },
  { gen: 'cukrzycy', acc: 'cukrzycę', ins: 'cukrzycą' },
  { gen: 'schizofrenii', acc: 'schizofrenię', ins: 'schizofrenią' },
  { gen: 'padaczki', acc: 'padaczkę', ins: 'padaczką' },
  { gen: 'astmy', acc: 'astmę', ins: 'astmą' },
  { gen: 'autyzmu', acc: 'autyzm', ins: 'autyzmem' },
  {
    gen: 'stwardnienia rozsianego',
    acc: 'stwardnienie rozsiane',
    ins: 'stwardnieniem rozsianym',
  },
  { gen: 'choroby Alzheimera', acc: 'chorobę Alzheimera', ins: 'chorobą Alzheimera' },
  { gen: 'udaru mózgu', acc: 'udar mózgu', ins: 'udarem mózgu' },
];
const ramy = (slowo: string): string[] =>
  PRZYIMKI.flatMap(([p, c]) =>
    ROZPOZNANIA.map((d) => `Przyznano Annie Kowalskiej ${slowo} ${p} ${d[c]}.`),
  );

test('przyczyna: „świadczenie” przy osobie zakryte tak samo jak „zasiłek” (6 przyimków, 10 rozpoznań)', () => {
  const swiadczenie = ramy('świadczenie');
  const zasilek = ramy('zasiłek');
  const rozne: string[] = [];
  swiadczenie.forEach((s, i) => {
    const a = redactPII(s).redacted;
    const b = redactPII(zasilek[i]).redacted;
    // porównanie struktury wyniku: to samo zdanie po zamianie słowa na wspólny znak
    if (a.replace('świadczenie', '…') !== b.replace('zasiłek', '…') || !b.includes(Z))
      rozne.push(`${a} | ${b}`);
  });
  expect(rozne).toEqual([]);
});

/** Rzeczownik „świadczenie” (zasiłek, renta, pomoc osoby) i odbiorca świadczenia: choroba zakryta. */
const ZAKRYTE_SWIADCZENIE: [string, string][] = [
  [
    'Annie Kowalskiej przyznano świadczenie z uwagi na cukrzycę.',
    `${N} przyznano świadczenie z uwagi na ${Z}.`,
  ],
  [
    'Odmówiono Annie Kowalskiej świadczenia ze względu na nerwicę.',
    `Odmówiono ${N} świadczenia ze względu na ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń w związku z depresją.',
    `Pani ${N} korzysta ze świadczeń w związku z ${Z}.`,
  ],
  [
    'Wnioskodawczyni pobiera świadczenie z powodu nerwicy.',
    `Wnioskodawczyni pobiera świadczenie z powodu ${Z}.`,
  ],
  ['Synowi przyznano świadczenie z powodu autyzmu.', `Synowi przyznano świadczenie z powodu ${Z}.`],
  [
    'Pan Jan Nowak otrzymał świadczenie z ZUS z powodu nerwicy.',
    `Pan ${N} otrzymał świadczenie z ZUS z powodu ${Z}.`,
  ],
  [
    'Przyznano Annie Kowalskiej świadczenie w związku z leczeniem onkologicznym.',
    `Przyznano ${N} świadczenie w związku z ${Z}.`,
  ],
  // „świadczenie pracy” to praca tej osoby, nie usługa
  [
    'Pan Jan Nowak jest niezdolny do świadczenia pracy z powodu depresji.',
    `Pan ${N} jest niezdolny do świadczenia pracy z powodu ${Z}.`,
  ],
  // odbiorca świadczenia nie jest usługodawcą
  [
    'Świadczeniobiorca pobiera zasiłek z powodu depresji.',
    `Świadczeniobiorca pobiera zasiłek z powodu ${Z}.`,
  ],
  // nazwy świadczeń z ustaw („pomocy materialnej”, „pomocy społecznej”) to pomoc dla osoby
  [
    'Pani Anna Kowalska pobiera świadczenie pomocy materialnej z powodu astmy.',
    `Pani ${N} pobiera świadczenie pomocy materialnej z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń pomocy społecznej z powodu schizofrenii.',
    `Pani ${N} korzysta ze świadczeń pomocy społecznej z powodu ${Z}.`,
  ],
];

/** Choroba strony postępowania zaraz przed „strony”, „strona” po przyimku kończącym się na „na” albo „z”. */
const ZAKRYTE_STRONA: [string, string][] = [
  ['Zasiłek przyznano z uwagi na nerwicę strony.', `Zasiłek przyznano z uwagi na ${Z} strony.`],
  ['Zasiłek przyznano w związku z nerwicą strony.', `Zasiłek przyznano w związku z ${Z} strony.`],
  [
    'Zasiłek przyznano ze względu na nerwicę strony.',
    `Zasiłek przyznano ze względu na ${Z} strony.`,
  ],
  [
    'Świadczenie przyznano z uwagi na nerwicę strony.',
    `Świadczenie przyznano z uwagi na ${Z} strony.`,
  ],
  [
    'Świadczenie przyznano w związku z nerwicą strony.',
    `Świadczenie przyznano w związku z ${Z} strony.`,
  ],
  [
    'Z uwagi na nerwicę strony postępowanie zawieszono.',
    `Z uwagi na ${Z} strony postępowanie zawieszono.`,
  ],
  [
    'Ze względu na depresję strony organ wyznaczył nowy termin.',
    `Ze względu na ${Z} strony organ wyznaczył nowy termin.`,
  ],
];

/** Usługodawca: fraza nazywa usługę albo przedmiot pracy (wynik jak przed zmianą). */
const JAWNE_USLUGODAWCA: [string, string][] = [
  [
    'Pan Jan Nowak jest świadczeniodawcą terapii depresji.',
    `Pan ${N} jest świadczeniodawcą terapii depresji.`,
  ],
  [
    'Pan Jan Nowak, świadczeniodawca leczenia uzależnień, złożył ofertę.',
    `Pan ${N}, świadczeniodawca leczenia uzależnień, złożył ofertę.`,
  ],
  [
    'Pani Anna Kowalska świadcząca usługi z zakresu terapii depresji złożyła ofertę.',
    `Pani ${N} świadcząca usługi z zakresu terapii depresji złożyła ofertę.`,
  ],
  [
    'Ośrodek świadczy usługi całodobowej opieki pielęgniarskiej.',
    'Ośrodek świadczy usługi całodobowej opieki pielęgniarskiej.',
  ],
  [
    'Fundacja świadczy pomoc osobom z powodu depresji.',
    'Fundacja świadczy pomoc osobom z powodu depresji.',
  ],
  [
    'Pan Nowak świadczy usługi opiekuńcze z powodu depresji podopiecznych.',
    `Pan ${N} świadczy usługi opiekuńcze z powodu depresji podopiecznych.`,
  ],
  [
    'Pan Jan Nowak zajmuje się świadczeniem pomocy osobom z depresją.',
    `Pan ${N} zajmuje się świadczeniem pomocy osobom z depresją.`,
  ],
  [
    'Przedmiotem umowy z Panem Janem Nowakiem jest świadczenie specjalistycznych usług opiekuńczych dla osób z zaburzeniami psychicznymi.',
    `Przedmiotem umowy z Panem ${N} jest świadczenie specjalistycznych usług opiekuńczych dla osób z zaburzeniami psychicznymi.`,
  ],
];

/** Przepis, statystyka, warunek, nagłówek i inne znaczenie słów: bez osoby, której dotyczy choroba. */
const JAWNE_BEZ_OSOBY: string[] = [
  'Świadczenie z powodu choroby zawodowej przysługuje pracownikowi.',
  'Świadczenie przysługuje osobie, która nie pracuje z powodu nerwicy.',
  'W 2025 r. przyznano 120 świadczeń z powodu chorób nowotworowych.',
  'Według danych ZUS świadczenia z powodu depresji pobiera 12 tys. osób.',
  'Liczba świadczeń z powodu depresji wzrosła o 20 proc.',
  'Jeżeli świadczenie przyznano z powodu nerwicy, organ może je cofnąć.',
  'Rozdział 3. Świadczenia z powodu niepełnosprawności.',
  'Gmina wypłaca świadczenia z powodu depresji mieszkańców.',
  'Spadek sprzedaży z powodu depresji gospodarczej.',
  'Świadczenie wstrzymano z powodu awarii systemu.',
  'Wniosek o zasiłek z uwagi na nerwicę opublikowano na stronie internetowej urzędu.',
  'Zasiłek przyznano z uwagi na nerwicę, z drugiej strony brak dochodu.',
];

/**
 * Strony umowy: „strony” jako podmiot w liczbie mnogiej (orzeczenie w czasie przeszłym albo przyszłym)
 * i „strona” w mianowniku zaraz za frazą.
 */
const JAWNE_STRONY_UMOWY: string[] = [
  'W związku z COVID-19 strony zawarły aneks do umowy.',
  'Z uwagi na COVID-19 strony przedłużyły termin wykonania umowy.',
  'W związku z COVID-19 strony nie doszły do porozumienia.',
  'W związku z COVID-19 strony w drodze negocjacji ustaliły nowy termin.',
  'W związku z COVID-19 strony ustalą nowy harmonogram.',
  'Z uwagi na grypę strony mogłyby przełożyć spotkanie.',
  'Z uwagi na COVID-19 strona zamawiająca przedłużyła termin.',
  'W związku z COVID-19 strona, która nie może wykonać umowy, niezwłocznie informuje drugą stronę.',
];

test.each([...ZAKRYTE_SWIADCZENIE, ...ZAKRYTE_STRONA])(
  'przyczyna: choroba osoby zakryta: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each(JAWNE_USLUGODAWCA)('przyczyna: usługodawca zostaje jawny: %s', (input, expected) => {
  expect(redactPII(input).redacted).toBe(expected);
});

test.each([...JAWNE_BEZ_OSOBY, ...JAWNE_STRONY_UMOWY])(
  'przyczyna: bez osoby, której dotyczy choroba, tekst bez zmian: %s',
  (input) => {
    expect(redactPII(input).redacted).toBe(input);
  },
);

test('przyczyna: idempotencja wszystkich przypadków, także w trybie pseudonimów', () => {
  const wejscia = [
    ...ramy('świadczenie'),
    ...ramy('zasiłek'),
    ...[...ZAKRYTE_SWIADCZENIE, ...ZAKRYTE_STRONA, ...JAWNE_USLUGODAWCA].map(([i]) => i),
    ...JAWNE_BEZ_OSOBY,
    ...JAWNE_STRONY_UMOWY,
  ];
  const zle: string[] = [];
  for (const opcje of [undefined, { pseudonyms: true }]) {
    for (const t of wejscia) {
      const raz = redactPII(t, opcje).redacted;
      if (redactPII(raz, opcje).redacted !== raz)
        zle.push(`${opcje ? 'pseudonimy' : 'zwykły'}: ${t}`);
    }
  }
  expect(zle).toEqual([]);
});
